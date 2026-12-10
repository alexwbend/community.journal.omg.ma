// Location enricher: turns each index entry's printed pages into PDF pages and confirms that a
// heading for the text sits at its start page (services/location has the rules). Free: it reads
// what inspection and reading stored (Page: printed numbers, lines) and never opens a PDF.
//
// Per issue, in one transaction:
//
//   - Text, one row per entry: pdfStart, pdfEnd, located (number | title | rank | unconfirmed |
//     needs-vision), startLine, and the state the texts enricher starts from: pending
//     (confirmed), needs-vision (the start page cannot be read for free) or review (unconfirmed).
//     The body is not read here (source stays null); its checks are flags of this stage
//     (services/flags), recorded with the Text row. A row seeded from digits.solutions
//     is never written: its checks are digits.solutions' (stage `texts`), and its pages are
//     compared with ours and the comparison is logged;
//   - Flags (services/flags): `page-unconfirmed` (an entry flag) recorded where the start page
//     the index gives reads as text but shows no heading for the entry, and resolved where it
//     does not (where the page cannot be read the rule proves nothing and never sets it); each
//     text's checks recorded (or resolved when gone). What other stages raise is not touched;
//   - Issue.locationState: ok (every entry confirmed), partial (some need vision or are
//     unconfirmed), waiting (no index, or pages not read yet: reading sets it back to pending once it
//     has read the issue), error (with locationAttempts and locationError).
//
// Picks issues whose index is stored (indexState ok, or review: stored but flagged, which is where a
// check against the body helps most) and read (readingState ok), whose locationState is pending (or
// error, with attempts left), newest first. Its run mode comes from LOCATION_ONCE (see
// services/stage). Given issues as arguments, it locates exactly those, whatever their state and
// LOCATION_ONCE, one at a time:
//
//   bun --env-file=secrets/pipeline.development.env enrichers/location.ts ar/6838-bis fr/7552
import db from "../services/database"
import { Prisma } from "../services/database/client/client"
import type { TransactionClient } from "../services/database/client/client"
import { detections, record, splitChecks, type Detection, type Subject } from "../services/flags"
import { LOCATION_FLAG } from "../services/index/verify"
import { locate, type EntryInput, type Location, type PageInput } from "../services/location"
import type { Line } from "../services/pages"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import { languageOf, type Edition } from "../sources/sgg.gov.ma/editions"
import { SOURCE as SEED } from "../sources/digits.solutions/map"

const BATCH = Number(process.env.LOCATION_BATCH ?? 20)
const MAX_ATTEMPTS = Number(process.env.LOCATION_MAX_ATTEMPTS ?? 3)

// Index states whose entries are stored.
const INDEXED = ["ok", "review"]
const CONFIRMED = new Set(["number", "title", "rank"])

export interface Outcome {
    state: "ok" | "partial" | "waiting"
    reason?: string // why waiting
    locations: Location[]
    located: Record<string, number>
    flagged: number // entries flagged page-unconfirmed
    seeded: { position: number; ours: [number | null, number | null]; theirs: [number | null, number | null]; located: string | null }[]
    orphans: { page: number; number: string; text: string }[]
}

function textState(location: Location): string {
    if (CONFIRMED.has(location.located)) return "pending"
    return location.located === "needs-vision" ? "needs-vision" : "review"
}

// Locates one issue's entries; writes the outcome unless `write` is false.
export async function locateIssue(language: Edition, number: string, write = true): Promise<Outcome> {
    const where = { language_number: { language, number } }
    const issue = await db.issue.findUniqueOrThrow({
        where,
        select: { pages: true, printedFirst: true, printedLast: true, indexState: true, readingState: true },
    })
    const entries = await db.entry.findMany({
        where: { language, number },
        orderBy: { position: "asc" },
        select: { position: true, type: true, textNumber: true, title: true, printedStart: true },
    })
    const pages = await db.page.findMany({
        where: { language, number },
        orderBy: { index: "asc" },
        select: { index: true, printed: true, image: true, readable: true, lines: true, readAt: true },
    })

    const empty = { locations: [], located: {}, flagged: 0, seeded: [], orphans: [] }
    const waiting = !INDEXED.includes(issue.indexState)
        ? `index ${issue.indexState}`
        : !entries.length
          ? "no entries"
          : !pages.length || issue.pages === null
            ? "not inspected"
            : issue.readingState !== "ok" || pages.some((page) => page.readAt === null)
              ? `reading ${issue.readingState}`
              : null
    if (waiting) {
        if (write) await db.issue.update({ where, data: { locationState: "waiting", locationError: null } })
        return { state: "waiting", reason: waiting, ...empty }
    }

    const { entries: locations, orphans } = locate(
        { language: languageOf(language), pages: issue.pages!, printedFirst: issue.printedFirst, printedLast: issue.printedLast },
        pages.map((page): PageInput => ({ ...page, lines: (page.lines as Line[] | null) ?? null })),
        entries as EntryInput[],
    )

    const texts = new Map(
        (
            await db.text.findMany({
                where: { language, number },
                select: { position: true, source: true, pdfStart: true, pdfEnd: true, located: true, startLine: true },
            })
        ).map((text) => [text.position, text]),
    )

    const located: Record<string, number> = {}
    const seeded: Outcome["seeded"] = []
    const subjects: Subject[] = [] // this run's look: each entry's two subjects, entry then text
    const found: (readonly Detection[] | null)[] = []
    const textWrites: ((client: TransactionClient) => Prisma.PrismaPromise<unknown>)[] = []
    let flagged = 0
    for (const location of locations) {
        located[location.located] = (located[location.located] ?? 0) + 1
        const { position } = location
        const fields = {
            pdfStart: location.pdfStart,
            pdfEnd: location.pdfEnd,
            located: location.located,
            startLine: location.startLine,
        }
        const text = texts.get(position)
        const key = { language_number_position: { language, number, position } }
        // Every entry is looked at (and every text we own or will write); what this stage does
        // not raise on one is resolved, what other stages raised is left alone (record below).
        const unconfirmed = location.indexPage === false
        if (unconfirmed) flagged++
        subjects.push({ subject: "entry", language, number, position })
        found.push(unconfirmed ? detections([LOCATION_FLAG]) : [])
        if (text?.source === SEED) {
            seeded.push({ position, ours: [location.pdfStart, location.pdfEnd], theirs: [text.pdfStart, text.pdfEnd], located: text.located })
            continue
        }
        subjects.push({ subject: "text", language, number, position })
        found.push(splitChecks(location.checks))
        if (!text || text.source === null) {
            // Ours, body not read yet: the location is all there is.
            const data = { ...fields, state: textState(location), attempts: 0, error: null }
            textWrites.push((client) => client.text.upsert({ where: key, create: { language, number, position, ...data }, update: data }))
        } else if (
            text.pdfStart !== fields.pdfStart ||
            text.pdfEnd !== fields.pdfEnd ||
            text.located !== fields.located ||
            text.startLine !== fields.startLine
        ) {
            // A body read by the texts enricher from other pages: to be read again.
            textWrites.push((client) => client.text.update({ where: key, data: { ...fields, state: "pending", attempts: 0, error: null } }))
        }
    }

    const state = locations.every((location) => CONFIRMED.has(location.located)) ? "ok" : "partial"
    if (write) {
        await db.$transaction(
            async (tx) => {
                for (const textWrite of textWrites) await textWrite(tx)
                for (const flagWrite of record(tx, "location", subjects, found)) await flagWrite
                await tx.issue.update({ where, data: { locationState: state, locationError: null, locatedAt: new Date() } })
            },
            { timeout: 60_000, maxWait: 10_000 },
        )
    }
    return { state, locations, located, flagged, seeded, orphans }
}

function log(label: string, outcome: Outcome, ms: number): void {
    if (outcome.state === "waiting") {
        console.log(`location: ${label}: waiting (${outcome.reason})`)
        return
    }
    const counts = Object.entries(outcome.located)
        .map(([how, count]) => `${how} ${count}`)
        .join(", ")
    const exact = outcome.seeded.filter((s) => s.ours[0] === s.theirs[0] && s.ours[1] === s.theirs[1]).length
    const compared = outcome.seeded.length
        ? `; digits.solutions' pages: ${exact} of ${outcome.seeded.length} the same` +
          outcome.seeded
              .filter((s) => s.ours[0] !== s.theirs[0] || s.ours[1] !== s.theirs[1])
              .map((s) => `, #${s.position} ours ${s.ours.join("-")} theirs ${s.theirs.join("-")}`)
              .join("")
        : ""
    const orphans = outcome.orphans.length
        ? `; titles with no entry: ${outcome.orphans.map((orphan) => `p${orphan.page} ${orphan.number}`).join(", ")}`
        : ""
    console.log(
        `location: ${label}: ${outcome.state}, ${outcome.locations.length} entries (${counts}), ` +
            `${outcome.flagged} page-unconfirmed${compared}${orphans}; ${ms} ms`,
    )
}

async function run(language: Edition, number: string): Promise<void> {
    const label = `${language}/${number}`
    try {
        const started = Date.now()
        log(label, await locateIssue(language, number), Date.now() - started)
    } catch (error) {
        if (error instanceof Stop) throw error // no vision model with a key: the issue keeps its attempts
        console.error(`location: ${label}: ${(error as Error).message}`)
        await db.issue.update({
            where: { language_number: { language, number } },
            data: {
                locationState: "error",
                locationAttempts: { increment: 1 },
                locationError: String(error).slice(0, 200),
            },
        })
    }
}

async function batch(): Promise<number> {
    const issues = await db.issue.findMany({
        where: {
            indexState: { in: INDEXED },
            readingState: "ok",
            OR: [{ locationState: "pending" }, { locationState: "error", locationAttempts: { lt: MAX_ATTEMPTS } }],
        },
        orderBy: [{ priority: "desc" }, { date: "desc" }],
        take: BATCH,
        select: { language: true, number: true },
    })
    for (const { language, number } of issues) await run(language as Edition, number)
    return issues.length
}

if (import.meta.main) {
    const named = targets()
    if (named.length) for (const { language, number } of named) await run(language, number)
    else await runStage("LOCATION", batch)
    await db.$disconnect()
}
