// The texts enricher: reads each located text's page range through the page reader and cuts its
// body out (services/texts: the extractor, ported from digits.solutions' corpus/extract.py), with
// its checks as flags of stage `texts`. Free: it reads what inspection, reading and location
// stored, and a page the free reader cannot read marks the text `needs-vision` and leaves the
// reading for later, on demand and under a budget (decided) — a run pays for nothing unless
// TEXTS_VISION=true lets the page reader buy the range's vision pages.
//
// Locations are taken from locate's own reading (locateIssue, without writing), so the queue and
// an issue named on the command line share one path; where digits.solutions extracted a body too,
// its text keeps what it got from paid vision, and a text-layer body loses to ours once ours
// passes its checks — its mistakes are still compared and logged (the accuracy test the workload
// page names). A re-read that cuts the same body changes nothing.
//
//   bun --env-file=secrets/pipeline.development.env enrichers/texts.ts ar/7122 [ar/7509-bis …]
//   --dry: read, cut and compare, but write nothing.
import db from "../services/database"
import type { TransactionClient } from "../services/database/client/client"
import { detections as toDetections, record, type Detection, type Subject } from "../services/flags"
import { locateIssue } from "./location"
import pages from "../services/pages"
import { extractText } from "../services/texts"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Edition } from "../sources/sgg.gov.ma/editions"
import { SOURCE as SEED } from "../sources/digits.solutions/map"

const BATCH = Number(process.env.TEXTS_BATCH ?? 20)
const VISION = process.env.TEXTS_VISION === "true"
// Texts of one issue cut side by side; their paid page reads share PAGES_VISION_CONCURRENCY.
const CONCURRENCY = Number(process.env.TEXTS_CONCURRENCY ?? 4)
const DRY = process.argv.includes("--dry")

// The starts location confirmed: number, title or rank (services/location).
const CONFIRMED = new Set(["number", "title", "rank"])

export interface Outcome {
    read: number
    ok: number
    review: number
    needsVision: number
    waiting: number
    written: number
    unchanged: number
    kept: number // digits.solutions' bodies from paid vision, kept as they are
    won: number // digits.solutions' text-layer bodies ours replaced (ours passed the checks)
    digits: { position: number; ours: number; theirs: number }[] // the compared, digits.solutions' chars vs ours
    checks: Record<string, number>
}

const empty = (): Outcome => ({ read: 0, ok: 0, review: 0, needsVision: 0, waiting: 0, written: 0, unchanged: 0, kept: 0, won: 0, digits: [], checks: {} })

interface Body {
    position: number
    source: string | null
    vision: boolean
    state: string
    lines: unknown
    chars: number | null
    lineCount: number | null
    articles: number | null
    opening: string | null
    closing: string | null
    attempts: number
}

// Runs `task` over `items`, `size` at a time.
async function pool<T>(items: T[], size: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker))
}

// Cuts one issue's located texts; writes the bodies unless `write` is false.
export async function extractIssue(language: Edition, number: string, write = true): Promise<Outcome> {
    const outcome = empty()
    const { locations } = await locateIssue(language, number, false)
    const byPosition = new Map((await db.text.findMany({
        where: { language, number },
        select: {
            position: true, source: true, vision: true, state: true, lines: true, chars: true, lineCount: true,
            articles: true, opening: true, closing: true, attempts: true,
        },
    })).map((row) => [row.position, row as Body]))
    const subjects: Subject[] = []
    const found: (readonly Detection[] | null)[] = []
    const writes: ((tx: TransactionClient) => unknown)[] = []
    const at = new Map(locations.map((location) => [location.position, location]))

    // One text's body. Texts of an issue are independent rows, so they run side by side; the paid
    // page reads they share are capped by services/pages' own semaphore.
    const extract = async (location: (typeof locations)[number]): Promise<void> => {
        const body = byPosition.get(location.position)
        const detail = location as { located: string | null; pdfStart: number | null; pdfEnd: number | null; startLine: number | null }
        if (detail.pdfStart === null || detail.pdfEnd === null || !CONFIRMED.has(detail.located ?? "")) {
            if (body && body.state === "pending") outcome.waiting++
            return
        }
        const next = at.get(location.position + 1) as { pdfStart: number | null; startLine: number | null; located: string | null } | undefined
        const range = await pages.readRange(language, number, detail.pdfStart!, detail.pdfEnd!, { vision: VISION })
        const unreadable = range.find((page) => page.source === "none")
        if (unreadable) {
            if (!body) return
            // A paid pass that still could not read the page spends one of its attempts; the free
            // pass just parks the text (no attempt is counted against it).
            if (write && body.source !== SEED && (body.state !== "needs-vision" || VISION)) {
                writes.push((tx) => tx.text.update({
                    where: { language_number_position: { language, number, position: location.position } },
                    data: { state: "needs-vision", error: null, attempts: VISION ? { increment: 1 } : 0 },
                }))
            }
            outcome.needsVision++
            return
        }
        outcome.read++
        const extraction = extractText({
            startLine: detail.startLine,
            titleBlock: true,
            pages: range.map((page) => ({ index: page.index, lines: page.lines })),
            next: next?.pdfStart !== null && next?.pdfStart !== undefined && CONFIRMED.has(next.located ?? "")
                ? { pdfStart: next.pdfStart!, startLine: next.startLine, confirmed: true }
                : null,
        })
        if (extraction.state === "ok") outcome.ok++
        else outcome.review++
        for (const code of extraction.checks) outcome.checks[code] = (outcome.checks[code] ?? 0) + 1
        if (!body) return
        if (body.source === SEED) {
            if (body.vision) {
                outcome.kept++
                return
            }
            const theirs = (body.chars ?? 0)
            outcome.digits.push({ position: location.position, ours: extraction.chars, theirs })
            if (extraction.state !== "ok") return // ours wins once it passes the checks (decided)
            outcome.won++
        }
        const data = {
            lines: extraction.lines.map((text) => ({ text })),
            chars: extraction.chars,
            lineCount: extraction.lines.length,
            articles: extraction.articles,
            opening: extraction.opening,
            closing: extraction.closing,
            state: extraction.state,
        }
        // Unchanged when the stored body is exactly this cut — idempotence like the seed's.
        const stored = Array.isArray(body.lines) ? (body.lines as { text: string }[]).map((line) => line.text).join("\n") : null
        const same =
            stored === extraction.lines.join("\n") && body.chars === extraction.chars && body.lineCount === extraction.lines.length
            && body.articles === extraction.articles && body.state === extraction.state && body.opening === extraction.opening
            && body.closing === extraction.closing
        subjects.push({ subject: "text", language, number, position: location.position })
        found.push(toDetections(extraction.checks))
        // Unchanged once the row is this reading (its source says the text layer read it).
        if (same && body.source === "text") {
            outcome.unchanged++
            return
        }
        if (write) {
            writes.push((tx) => tx.text.update({
                where: { language_number_position: { language, number, position: location.position } },
                data: { ...data, source: "text", vision: false, error: null, attempts: 0 },
            }))
        }
        outcome.written++
    }
    // A page of texts is flushed as it finishes: an interrupted run keeps what it wrote, instead
    // of losing a whole issue's work to one transaction at the end.
    const flush = async (): Promise<void> => {
        const pageWrites = writes.splice(0)
        const pageSubjects = subjects.splice(0)
        const pageFound = found.splice(0)
        if (!write || (!pageWrites.length && !pageSubjects.length)) return
        await db.$transaction(async (tx) => {
            for (const execute of pageWrites) await execute(tx)
            for (const flagWrite of record(tx, "texts", pageSubjects, pageFound)) await flagWrite
        }, { timeout: 60_000, maxWait: 10_000 })
    }
    const PAGE = Number(process.env.TEXTS_PAGE ?? 25)
    for (let at = 0; at < locations.length; at += PAGE) {
        await pool(locations.slice(at, at + PAGE), CONCURRENCY, extract)
        await flush()
    }
    await flush()
    return outcome
}

function log(label: string, outcome: Outcome, ms: number): void {
    const checks = Object.entries(outcome.checks).sort((a, b) => b[1] - a[1]).map(([code, n]) => `${code} ${n}`).join(", ")
    const compared = outcome.digits.length
        ? `; digits.solutions' bodies: ours within ${Math.max(...(outcome.digits.length ? outcome.digits.map((row) => Math.abs(1 - row.ours / Math.max(1, row.theirs))) : [0]))} chars at worst, ${outcome.digits.filter((row) => Math.abs(1 - row.ours / Math.max(1, row.theirs)) < 0.05).length} of ${outcome.digits.length} within 5%`
        : ""
    console.log(
        `texts: ${label}: ${outcome.read} read, ${outcome.ok} ok, ${outcome.review} review, ${outcome.needsVision} needs-vision, ${outcome.waiting} waiting; ` +
            `${DRY ? "dry run: " : ""}written ${outcome.written}, unchanged ${outcome.unchanged}, digits.solutions' kept ${outcome.kept}, ours won ${outcome.won}` +
            `${checks ? ` (${checks})` : ""}${compared}; ${ms} ms`,
    )
}

async function run(language: Edition, number: string): Promise<void> {
    const label = `${language}/${number}`
    try {
        const started = Date.now()
        log(label, await extractIssue(language, number, !DRY), Date.now() - started)
    } catch (error) {
        if (error instanceof Stop) throw error // no vision model with a key: the run ends cleanly
        console.error(`texts: ${label}: ${(error as Error).message}`)
    }
}

// The queue: issues whose located texts wait for their bodies, newest first. With vision on, the
// parked ones come back too, until their paid attempts are spent: a page the free reader could
// not read is what the paid pass is for, but a paid pass that still cannot read it is not retried
// forever.
const MAX_VISION_ATTEMPTS = 3

async function batch(): Promise<number> {
    const issues = await db.$queryRawUnsafe<{ language: string; number: string }[]>(
        `SELECT t.language, t.number, count(*)::int AS pending FROM "Text" t
         JOIN "Issue" i ON i.language = t.language AND i.number = t.number
         WHERE t."pdfStart" IS NOT NULL AND ${
             VISION ? `t.state IN ('pending', 'needs-vision') AND (t.state = 'pending' OR t.attempts < ${MAX_VISION_ATTEMPTS})` : `t.state = 'pending'`
         }
         GROUP BY t.language, t.number, i.priority, i.date
         ORDER BY i.priority DESC, i.date DESC
         LIMIT ${Number(BATCH)}`,
    )
    let started = 0
    for (const { language, number } of issues) {
        await run(language as Edition, number)
        started++
    }
    return started
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await run(language, number)
    else await runStage("TEXTS", batch)
    await db.$disconnect()
}
