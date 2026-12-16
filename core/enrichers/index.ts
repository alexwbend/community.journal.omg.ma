// The index enricher: reads each issue's index — its first pages, through the page reader
// (services/pages: a text layer is free, a scanned page is paid to a vision model, and digits.solutions'
// imported transcriptions are served first) — into Entry rows, one per published text, with the
// flags of stage `index` (services/index: the grammar, and the verification whose failures became
// the entry flags). It is the one enricher for every issue, whatever the kind of page — the
// reader hides that — and it reads only what nobody read yet: issues whose indexState is pending,
// the seed having filled the rest (a row of another source is never written: an issue it indexed
// that is given by name is compared and logged instead).
//
// Per issue, in one transaction:
//
//   - Entry rows, one per parsed entry (position, section, type, issuer, number, both dates,
//     title, printed start and end, pageNote, raw), written with the reading's source ("text", or
//     the vision model that read the scanned pages): created where there is no row, updated where
//     ours differs, and our rows beyond the parsed ones deleted — a re-read that parses fewer
//     entries does not leave the rest behind;
//   - flags (services/flags), stage `index`: every entry of ours verified against the issue
//     (services/index/verify.ts) and what the read raised recorded — or resolved where gone; a
//     row of another source keeps its own flags;
//   - Issue: indexState (ok, review — the read flagged it — none, no index found among the first
//     pages), indexSource ("text" or the vision model), indexedAt, and — where entries were found
//     — the issue's printed pages, from the pages' printed numbers and the entries
//     (services/index/grammar.ts, scan.py's offset vote). Whatever was written puts the issue
//     back to the location enricher's queue. A read that parses no entry is an error to try
//     again; a thrown Stop (no model with a key, a SIGTERM) ends the run cleanly.
//
// Running it again changes nothing: a row, the issue or a flag is written only where it differs.
//
// Picks inspected issues whose indexState is pending (or error, with attempts left), newest
// first. Its run mode comes from INDEX_ONCE (see services/stage). Given issues as arguments, it
// indexes exactly those, whatever their state and INDEX_ONCE, one at a time:
//
//   bun --env-file=secrets/pipeline.development.env enrichers/index.ts ar/7559 fr/7004
//
// --dry: parse and compare without writing anything (the shadow run against what digits.solutions
// indexed, or against what an earlier read of ours stored).
import db from "../services/database"
import type { TransactionClient } from "../services/database/client/client"
import { detections, record, type Detection, type Subject } from "../services/flags"
import { scanIssue, type ParsedEntry, type Scan } from "../services/index/grammar"
import { spanOf, spanQuestions, spanState } from "../services/index/span"
import { verifyEntries, type EntryFacts } from "../services/index/verify"
import models, { ModelError } from "../services/models"
import pages, { type PageReading } from "../services/pages"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import { languageOf, type Edition } from "../sources/sgg.gov.ma/editions"
import { SOURCE as SEED } from "../sources/digits.solutions/map"

const BATCH = Number(process.env.INDEX_BATCH ?? 10)
const MAX_ATTEMPTS = Number(process.env.INDEX_MAX_ATTEMPTS ?? 3)
// Issues read side by side. The paid page reads they share are capped by services/pages' own
// semaphore (PAGES_VISION_CONCURRENCY), so this only decides how many issues are in flight.
const CONCURRENCY = Number(process.env.INDEX_CONCURRENCY ?? 3)
// A row that spent its attempts is tried again after this long: whatever exhausted it may be
// fixed by then, and nothing else would ever bring it back.
const RECYCLE_MS = Number(process.env.INDEX_RECYCLE_HOURS ?? 168) * 3_600_000
// Recycled rows get a slice of every batch, so the newest-first order cannot starve them.
const RECYCLE_BATCH = Number(process.env.INDEX_RECYCLE_BATCH ?? 2)
// Retryable errors get one too: otherwise a wave of failures at the newest end of the queue
// keeps the never-tried pending rows out of every batch (measured: 13 h, no pending row picked).
const RETRY_BATCH = Number(process.env.INDEX_RETRY_BATCH ?? 2)
const READ_PAGES = 12 // an index never spans more (grammar.ts)
const GATE_LANE = "categorize" // the decision lane (services/models/lanes.ts): SubQ Snap

export interface Outcome {
    state: Scan["state"]
    reason: string | null
    entries: number
    flagged: number
    byCode: Record<string, number>
    changed: { inserted: number; updated: number; unchanged: number; deleted: number } | null
    // rows of another source (digits.solutions') the read was compared with, never written.
    compared: { equal: number; total: number; examples: string[] }
}

// A row this stage owns: written by the reader ("text") or by a vision model, never someone else's.
const owned = (source: string): boolean => source !== SEED

// A section banner, whichever wording the row kept: arabic scan.py's "general"/"special", or the
// French banner as digits.solutions' vision read it. Anything else in a French row's section is a
// topic caption of its model's own — not comparable to what the grammar names.
function banners(section: string | null): string | null {
    if (/^textes\s+g[eé]n[eé]raux$/i.test(section ?? "")) return "general"
    if (/^textes\s+particuli[eè]res?$/i.test(section ?? "")) return "special"
    return section
}
const isBanner = (section: string | null): boolean => /^(textes\s+(g[eé]n[eé]raux|particuli[eè]res?)|general|special)$/i.test(section ?? "")

function day(date: Date | null): string | null {
    return date ? date.toISOString().slice(0, 10) : null
}

// Whether the stored row differs from what this read parsed, in the fields this stage writes.
function differs(
    row: {
        section: string | null
        type: string
        issuer: string | null
        textNumber: string | null
        date: Date | null
        hijriDate: string | null
        title: string | null
        printedStart: number
        printedEnd: number | null
        pageNote: string | null
        raw: string | null
    },
    entry: ParsedEntry,
): boolean {
    return (
        row.section !== entry.section || row.type !== entry.type || row.issuer !== entry.issuer || row.textNumber !== entry.textNumber
        || day(row.date) !== entry.date || row.hijriDate !== entry.hijriDate || row.title !== entry.title
        || row.printedStart !== entry.printedStart || row.printedEnd !== entry.printedEnd || row.pageNote !== entry.pageNote
        || row.raw !== entry.raw
    )
}

// Indexes one issue; writes the outcome unless `write` is false.
export async function indexIssue(language: Edition, number: string, write = true): Promise<Outcome> {
    const issue = await db.issue.findUniqueOrThrow({
        where: { language_number: { language, number } },
        select: { pages: true, date: true, hasIndex: true, indexState: true, indexSource: true, printedFirst: true, printedLast: true },
    })
    // The index's pages go to vision as one request: one reasoning pass over the index, not one per page.
    const read = (to: number, options: { vision?: boolean; batch?: boolean } = {}) =>
        pages.readRange(language, number, 1, Math.min(issue.pages ?? 1, to), { batch: true, ...options })
    const parse = (readings: Awaited<ReturnType<typeof read>>): Scan =>
        scanIssue(
            languageOf(language),
            issue.pages!,
            readings.map((page) => ({ from: page.source, model: page.model, printed: page.printed, lines: page.lines })),
        )

    // The last page of the index, per a decision model (SubQ Snap): one decision over the first
    // pages' text and the images of those that have none, one noul per page. It only chooses
    // which pages are worth paying to read - the grammar stays the authority on entries, and a
    // caller that finds nothing in the decided span pays for the rest anyway (below). Null when
    // no decision can be made (no key, no model): the caller keeps its own ladder.
    async function span(readings: PageReading[]): Promise<number | null> {
        const choice = await models.resolve(GATE_LANE)
        if (!choice.model) return null
        const blind = readings.filter((reading) => reading.source === "none")
        const images = await pages.images(language, number, blind.map((reading) => reading.index))
        const imageAt = new Map(blind.map((reading, position) => [reading.index, position + 1]))
        try {
            const answer = await models.call({
                purpose: "index-span",
                subject: `${language}/${number}`,
                model: choice.model,
                prompt: JSON.stringify({ state: spanState(readings, imageAt), questions: spanQuestions(readings, imageAt) }),
                images: blind.map((reading) => ({ mediaType: "image/png", data: images.get(reading.index)! })),
                maxTokens: 1,
            })
            return spanOf(JSON.parse(answer.text))
        } catch (error) {
            if (!(error instanceof ModelError)) throw error
            console.log(`index: ${language}/${number}: the page decision failed (${error.message}); reading the first pages`)
            return null
        }
    }

    // Free first: the text layers reading stored, and cached transcriptions (digits.solutions'
    // imports included) — a vision read is paid for only when the free pass cannot see the whole
    // index: a page of it nobody could read (an image cover), or none of the starting pages shows
    // a heading on an issue inspection could not rule the index out of. The paid pass reads no
    // more of the issue than the index needs — the body is location's and texts' to ask for.
    let readings = await read(READ_PAGES, { vision: false })
    let scan = parse(readings)
    const blocked = () =>
        readings.slice(0, scan.pages).some((page) => page.source === "none") || scan.state === "error"
        || (scan.state === "none" && issue.hasIndex !== false)
    if (blocked()) {
        const last = await span(readings)
        if (last !== null) {
            readings = last > 0 ? await read(last) : readings
            scan = parse(readings)
            // The decision undershot: the index was not where it said. Pay for the rest before
            // giving up, exactly as the ladder below does.
            if (last < READ_PAGES && blocked()) {
                readings = await read(READ_PAGES)
                scan = parse(readings)
            }
        } else {
            readings = await read(4)
            scan = parse(readings)
            if (blocked()) {
                readings = await read(READ_PAGES)
                scan = parse(readings)
            }
        }
    }
    const ours = scan.model ?? "text" // the reading's source, on Entry.source too

    const outcome: Outcome = {
        state: scan.state,
        reason: scan.reason,
        entries: scan.entries.length,
        flagged: 0,
        byCode: {},
        changed: null,
        compared: { equal: 0, total: 0, examples: [] },
    }
    // The read answers for the issue even where nothing was parsed, and both states are written —
    // the early return left them pending, and the drain re-picked the same issue forever, into the
    // run's timeout: error is a failure to try again, attempts bounded by the batch's pick (run's
    // thrown errors ride the same field); none is a verdict — no index among the first pages —
    // not a retry, the scans being deterministic on their cached readings.
    if (scan.state !== "ok" && scan.state !== "review") {
        if (write) {
            const data: Record<string, unknown> = { indexState: scan.state, indexedAt: new Date() }
            if (issue.indexSource !== ours) data.indexSource = ours
            if (scan.state === "error") Object.assign(data, { indexError: scan.reason, indexAttempts: { increment: 1 } })
            else data.indexError = null
            await db.issue.update({ where: { language_number: { language, number } }, data })
        }
        return outcome
    }

    // The flags of this stage's entries: verification against the issue, range included.
    const facts: EntryFacts[] = scan.entries.map((entry) => ({
        position: entry.position,
        type: entry.type,
        textNumber: entry.textNumber,
        date: entry.date ? new Date(`${entry.date}T00:00:00Z`) : null,
        title: entry.title,
        printedStart: entry.printedStart,
        printedEnd: entry.printedEnd,
    }))
    const flags = verifyEntries(facts, { date: issue.date, printedFirst: scan.printedFirst, printedLast: scan.printedLast })

    const existing = await db.entry.findMany({
        where: { language, number },
        select: {
            position: true, source: true, section: true, type: true, issuer: true, textNumber: true, date: true,
            hijriDate: true, title: true, printedStart: true, printedEnd: true, pageNote: true, raw: true,
        },
    })
    const byPosition = new Map(existing.map((row) => [row.position, row]))
    const writes: ((tx: TransactionClient) => unknown)[] = []
    const subjects: Subject[] = []
    const found: (readonly Detection[] | null)[] = []
    const changed = { inserted: 0, updated: 0, unchanged: 0, deleted: 0 }
    let touched = false // an Entry row written or deleted

    for (const entry of scan.entries) {
        const row = byPosition.get(entry.position)
        if (row && !owned(row.source)) {
            // digits.solutions' reading of the same issue: compared, and left as it is. Its French
            // index rows (read from vision, as entries) keep the section banner as printed — "TEXTES
            // GÉNÉRAUX" — where the grammar, like the Arabic scan, says "general"; and the banner
            // reached only some of its rows, so a row without a section is compared without one.
            outcome.compared.total++
            const equal =
                (row.section === null || !isBanner(row.section) || banners(row.section) === entry.section)
                && row.type === entry.type && row.textNumber === entry.textNumber && row.printedStart === entry.printedStart
            if (equal) outcome.compared.equal++
            else if (outcome.compared.examples.length < 6)
                outcome.compared.examples.push(
                    `#${entry.position} ours ${entry.type} ${entry.textNumber ?? "–"} p${entry.printedStart}, theirs ${row.type} ${row.textNumber ?? "–"} p${row.printedStart}`,
                )
            continue
        }
        subjects.push({ subject: "entry", language, number, position: entry.position })
        const codes = flags.get(entry.position) ?? []
        found.push(detections(codes))
        for (const code of codes) {
            outcome.flagged++
            outcome.byCode[code] = (outcome.byCode[code] ?? 0) + 1
        }
        const data = {
            section: entry.section,
            type: entry.type,
            issuer: entry.issuer,
            textNumber: entry.textNumber,
            date: entry.date ? new Date(`${entry.date}T00:00:00Z`) : null,
            hijriDate: entry.hijriDate,
            title: entry.title,
            printedStart: entry.printedStart,
            printedEnd: entry.printedEnd,
            pageNote: entry.pageNote,
            raw: entry.raw,
        }
        const where = { language_number_position: { language, number, position: entry.position } }
        if (!row) {
            writes.push((tx) => tx.entry.create({ data: { language, number, position: entry.position, ...data, source: ours, seededAt: new Date() } }))
            changed.inserted++
            touched = true
        } else if (differs(row, entry)) {
            writes.push((tx) => tx.entry.update({ where, data }))
            changed.updated++
            touched = true
        } else changed.unchanged++
    }

    // Our rows this read no longer has: deleted, and their flags (this stage's own) resolved.
    const parsed = new Set(scan.entries.map((entry) => entry.position))
    for (const [position, row] of byPosition) {
        if (owned(row.source) && !parsed.has(position)) {
            subjects.push({ subject: "entry", language, number, position })
            found.push(null)
            writes.push((tx) => tx.entry.delete({ where: { language_number_position: { language, number, position } } }))
            changed.deleted++
            touched = true
        }
    }
    outcome.changed = changed

    if (write) {
        // The issue itself, written only where it differs.
        const data: Record<string, unknown> = {}
        if (issue.indexState !== scan.state) data.indexState = scan.state
        if (issue.indexSource !== ours) data.indexSource = ours
        if (scan.entries.length && (issue.printedFirst !== scan.printedFirst || issue.printedLast !== scan.printedLast)) {
            data.printedFirst = scan.printedFirst
            data.printedLast = scan.printedLast
        }
        if (touched) Object.assign(data, { locationState: "pending", locationAttempts: 0, locationError: null })
        if (Object.keys(data).length) {
            data.indexedAt = new Date()
            await db.$transaction(
                async (tx) => {
                    for (const execute of writes) await execute(tx)
                    for (const flagWrite of record(tx, "index", subjects, found)) await flagWrite
                    await tx.issue.update({ where: { language_number: { language, number } }, data })
                },
                { timeout: 60_000, maxWait: 10_000 },
            )
        }
    }
    return outcome
}

function log(label: string, outcome: Outcome, ms: number): void {
    if (outcome.state === "none" || outcome.state === "error") {
        console.log(`index: ${label}: ${outcome.state} (${outcome.reason})`)
        return
    }
    const codes = Object.entries(outcome.byCode).sort((a, b) => b[1] - a[1]).map(([code, n]) => `${code} ${n}`).join(", ")
    const changed = outcome.changed!
    const compared = outcome.compared.total
        ? `; digits.solutions' rows: ${outcome.compared.equal} of ${outcome.compared.total} the same` +
          (outcome.compared.examples.length ? ` (${outcome.compared.examples.join("; ")})` : "")
        : ""
    console.log(
        `index: ${label}: ${outcome.state}${outcome.reason ? ` (${outcome.reason})` : ""}, ${outcome.entries} entries, ` +
            `${outcome.flagged} flagged${codes ? ` (${codes})` : ""}; ours: inserted ${changed.inserted}, updated ${changed.updated}, ` +
            `unchanged ${changed.unchanged}, deleted ${changed.deleted}${compared}; ${ms} ms`,
    )
}

async function run(language: Edition, number: string, write = true): Promise<void> {
    const label = `${language}/${number}`
    try {
        const started = Date.now()
        log(label, await indexIssue(language, number, write), Date.now() - started)
    } catch (error) {
        // No vision model with a key: the run ends cleanly and the issue keeps its
        // attempts — nothing was wrong with it (6,380 issues spent theirs on a missing key once).
        if (error instanceof Stop) throw error
        if (write) {
            console.error(`index: ${label}: ${(error as Error).message}`)
            await db.issue.update({
                where: { language_number: { language, number } },
                // indexedAt is the last attempt, not only a success: the report's throughput
                // leaves error rows out (services/stage/report.ts), and the recycle reads it.
                data: { indexState: "error", indexAttempts: { increment: 1 }, indexError: String(error).slice(0, 200), indexedAt: new Date() },
            })
        } else console.error(`index: ${label}: ${(error as Error).message}`)
    }
}

// Runs `task` over `items`, `size` at a time; issues are independent, so they interleave. A
// failure stops new items but lets the ones in flight finish (a Stop must not kill paid calls).
async function pool<T>(items: T[], size: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    let failure: unknown
    const worker = async () => {
        while (!failure && next < items.length) {
            const item = items[next++]!
            try {
                await task(item)
            } catch (error) {
                failure ??= error
            }
        }
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker))
    if (failure) throw failure
}

async function batch(): Promise<number> {
    // Attempts spent: brought back after RECYCLE_MS, a slice of every batch so the newest-first
    // order below cannot starve them.
    const recycled =
        RECYCLE_BATCH > 0
            ? await db.issue.findMany({
                  where: {
                      inspectionState: "ok",
                      indexState: "error",
                      indexAttempts: { gte: MAX_ATTEMPTS },
                      OR: [{ indexedAt: null }, { indexedAt: { lt: new Date(Date.now() - RECYCLE_MS) } }],
                  },
                  orderBy: { indexedAt: { sort: "asc", nulls: "first" } },
                  take: RECYCLE_BATCH,
                  select: { language: true, number: true },
              })
            : []
    const retried =
        RETRY_BATCH > 0
            ? await db.issue.findMany({
                  where: { inspectionState: "ok", indexState: "error", indexAttempts: { lt: MAX_ATTEMPTS } },
                  orderBy: [{ indexAttempts: "asc" }, { priority: "desc" }, { date: "desc" }],
                  take: RETRY_BATCH,
                  select: { language: true, number: true },
              })
            : []
    const fresh = await db.issue.findMany({
        where: { inspectionState: "ok", indexState: "pending" },
        orderBy: [{ priority: "desc" }, { date: "desc" }],
        take: Math.max(0, BATCH - recycled.length - retried.length),
        select: { language: true, number: true },
    })
    const issues = [...recycled, ...retried, ...fresh]
    if (recycled.length)
        console.log(`index: recycling ${recycled.map((issue) => `${issue.language}/${issue.number}`).join(", ")} (attempts spent, quiet for ${Math.round(RECYCLE_MS / 3_600_000)} h)`)
    await pool(issues, CONCURRENCY, ({ language, number }) => run(language as Edition, number))
    return issues.length
}

if (import.meta.main) {
    const dry = process.argv.includes("--dry")
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await run(language, number, !dry)
    else await runStage("INDEX", batch)
    await db.$disconnect()
}
