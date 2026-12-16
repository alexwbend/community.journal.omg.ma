// The akn enricher: each parsed text's body converted to an Akoma Ntoso act, by a model, under the
// conventions of services/akn/prompt.md (digits.solutions' guide, only the manifestation's identity
// journal's). Two attempts per text, each on a model lane (services/models/lanes.ts): the first on
// `akn`, and an answer that fails the gate — the schema, or fidelity both ways — goes back, with the
// check's findings, to `akn-retry`. Each lane runs on its first model whose key is set and whose
// account bills; a missing key moves the work to the lane's next model, and only a lane with none
// callable leaves its rows waiting (blocked, in the log) — never failed, never charged an attempt.
// Both requests are deterministic (the transform date is pinned to the body's own reading, not the
// wall clock), so no later run pays for either again: an answer that has arrived is judged out of
// the cache, whichever model of the lane wrote it. A conversion that passed is stored with the
// gate's numbers — only then: a failed act is never served. A text whose both attempts failed is
// rejected, in the run's log and in ModelCall, waiting for a backoffice eye. A row of another
// source is never touched: only texts without an act enter the queue at all.
//
// Requests to a provider with a Batch API (half price) are collected on a LATER tick (the batch
// state lives in the database); a provider without one (Hetzner) is called, and its answers judged
// in the same pass (services/models/attempts.ts). In drain mode the run walks the whole queue, a
// window at a time, past every text it is done with for this run (rejected, waiting on a batch,
// blocked): nothing at the head of the queue holds the rest back. Texts longer than AKN_MAX_CHARS
// (the long codes and finance laws) stay out: their document does not fit one answer — the
// chunked-conversion half the workload still holds. --dry judges cached answers, sends and stores
// nothing.
//
//   bun --env-file=secrets/pipeline.development.env enrichers/akn.ts ar/7185 [ar/2315 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/akn.ts --dry
import db from "../services/database"
import type { Prisma } from "../services/database/client/client"
import { judge, request, xmlOf, type Meta } from "../services/akn/convert"
import { store } from "../services/lake/artifact"
import { project } from "../services/lake/project"
import models from "../services/models"
import { settle, type Attempts } from "../services/models/attempts"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Language } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.AKN_BATCH ?? 20)
const MAX_CHARS = Number(process.env.AKN_MAX_CHARS ?? 40_000)
const CONCURRENCY = Number(process.env.AKN_CONCURRENCY ?? 4)
const DRY = process.argv.includes("--dry")

export interface Outcome {
    converted: number // answers that passed the gate, stored
    rejected: number // both attempts failed the gate
    tooLong: number // over AKN_MAX_CHARS — the chunked-conversion half
    submitted: number // sent to a Batch API now
    called: number // answered by a call now (and judged in the same pass)
    waiting: number // awaiting a batch not yet collected, this run's or an earlier one's
    blocked: number // no model of the attempt's lane can be called: waiting for a key
    open: number // a dry run: would be sent
    candidates: number
}

interface Candidate {
    language: string
    number: string
    position: number
    chars: number
    updatedAt: Date
    lines: unknown
    pdfStart: number | null
    pdfEnd: number | null
    Entry: {
        type: string
        issuer: string | null
        textNumber: string | null
        date: Date | null
        hijriDate: string | null
        title: string | null
        printedStart: number
        printedEnd: number | null
    }
    Issue: { date: Date | null }
}

const subject = (row: Candidate): string => `${row.language}/${row.number}#${row.position}`

const bodyOf = (row: Candidate): string =>
    Array.isArray(row.lines) ? (row.lines as { text: string }[]).map((line) => line.text).join("\n") : ""

// The request's metadata: the index row the body was cut from, plus the issue — in the shape
// digits.solutions sent its own conversions, under the names of its corpus.
function metaOf(row: Candidate): Meta & { today: string } {
    const iso = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null)
    return {
        position: row.position,
        issue: row.number,
        issueDate: iso(row.Issue.date),
        type: row.Entry.type,
        issuer: row.Entry.issuer,
        number: row.Entry.textNumber,
        date: iso(row.Entry.date),
        hijriDate: row.Entry.hijriDate,
        title: row.Entry.title,
        pageStart: row.Entry.printedStart,
        pageEnd: row.Entry.printedEnd,
        pdfPages: row.pdfStart !== null && row.pdfEnd !== null ? [row.pdfStart, row.pdfEnd] : null,
        // The transform date of FRBRdate, pinned to the body's own reading: a stable request
        // hashes to a stable cache key, so the same body is never paid for twice. digits' runner
        // stamped the run's day; the stored act carries its own honest date (createdAt).
        today: iso(row.updatedAt)!,
    }
}

const ATTEMPTS: Attempts<Candidate, { xml: string; check: ReturnType<typeof judge>["check"] }> = {
    lanes: ["akn", "akn-retry"],
    build: (row, model, findings) => request(model, subject(row), metaOf(row), bodyOf(row), findings),
    judge(row, answer) {
        const xml = xmlOf(answer.text)
        const verdict = judge(bodyOf(row), xml)
        return verdict.ok ? { ok: true, value: { xml: xml!, check: verdict.check } } : { ok: false, findings: verdict.findings }
    },
}

// One pass over some candidates: judge what the cache holds (answers an earlier run's batches
// brought), send what it does not, store what passed the gate.
export async function convertCandidates(rows: Candidate[], write = true): Promise<Outcome> {
    const outcome: Outcome = { converted: 0, rejected: 0, tooLong: 0, submitted: 0, called: 0, waiting: 0, blocked: 0, open: 0, candidates: rows.length }
    await models.poll({ purpose: "akn" })

    const fitting = rows.filter((row) => row.chars <= MAX_CHARS)
    outcome.tooLong = rows.length - fitting.length
    const settlement = await settle(models, fitting, ATTEMPTS, { write, concurrency: CONCURRENCY })
    outcome.submitted = settlement.submitted
    outcome.called = settlement.called
    for (const reason of settlement.blocked) console.log(`akn: ${reason}; those texts wait (nothing sent, nothing paid)`)

    const passed = settlement.rows.flatMap((item) => (item.state === "passed" ? [item] : []))
    outcome.converted = passed.length
    for (const item of settlement.rows) {
        if (item.state === "rejected") outcome.rejected++
        if (item.state === "waiting") outcome.waiting++
        if (item.state === "blocked") outcome.blocked++
        if (item.state === "open") outcome.open++
    }

    if (write && passed.length) {
        // The act enters the lake directly: its XML at the manifestation's key in R2, then the
        // spine row (the document's own FRBR URIs identify it — services/lake). The queue holds
        // only texts without an artifact, so a raced duplicate is an idempotent upsert.
        await project(
            passed.map(({ row, value, model }) => ({
                language: row.language,
                number: row.number,
                position: row.position,
                xml: value.xml,
                valid: value.check.valid,
                schemaError: value.check.schemaError ?? null,
                fidelity: value.check.fidelity,
                precision: value.check.precision,
                source: model,
                seededAt: null,
            })),
            { store },
        )
    }
    // A rejection is terminal for a month: the marker keeps the queue moving (its rows come back
    // when it expires, so a gate or model that improves is tried again).
    const rejected = settlement.rows.flatMap((item) => (item.state === "rejected" ? [item.row] : []))
    if (write && rejected.length)
        await db.text.updateMany({
            where: { OR: rejected.map((row) => ({ language: row.language, number: row.number, position: row.position })) },
            data: { aknRejectedAt: new Date() },
        })
    return outcome
}

function log(label: string, outcome: Outcome, ms: number): void {
    console.log(
        `akn: ${label}: ${outcome.converted} converted, ${outcome.rejected} rejected, ${outcome.submitted} submitted, ` +
            `${outcome.called} called, ${outcome.waiting} awaiting a batch, ${outcome.blocked} blocked, ` +
            `${outcome.tooLong} over the limit of ${outcome.candidates} candidate(s)` +
            `${DRY ? ` (dry run: ${outcome.open} would be sent; nothing sent or stored)` : ""}; ${ms} ms`,
    )
}

export async function convertIssue(language: Language, number: string, write = true): Promise<void> {
    const rows = await db.text.findMany({
        where: { language, number, state: "ok", chars: { not: null }, ...unconverted },
        include: { Entry: true, Issue: true },
    })
    const started = Date.now()
    log(`${language}/${number}`, await convertCandidates(rows as unknown as Candidate[], write), Date.now() - started)
}

// A text is converted once its act exists in the lake, whatever its verdict: an invalid act stays
// for review, never re-sent. A linked manifestation without its stored object still waits. A text
// the gate rejected leaves the queue for a month (the marker), then comes back: a better model or
// gate gets another chance.
const RECYCLE_MS = Number(process.env.AKN_RECYCLE_DAYS ?? 30) * 24 * 3_600_000
const unconverted: Prisma.TextWhereInput = {
    OR: [{ Manifestation: null }, { Manifestation: { key: null } }],
    AND: [{ OR: [{ aknRejectedAt: null }, { aknRejectedAt: { lt: new Date(Date.now() - RECYCLE_MS) } }] }],
}

// The queue: parsed texts with a body that fits one answer and no act, newest issues first (the
// order fully determined, so a window's offset is stable). `skip` counts the texts at the head of
// the queue this run is done with; a converted text leaves the queue, so it does not count.
let skip = 0

async function batch(): Promise<number> {
    const rows = await db.text.findMany({
        where: { state: "ok", chars: { not: null, lte: MAX_CHARS }, ...unconverted },
        include: { Entry: true, Issue: true },
        orderBy: [{ priority: "desc" }, { Issue: { priority: "desc" } }, { Issue: { date: "desc" } }, { language: "asc" }, { number: "asc" }, { position: "asc" }],
        skip,
        take: BATCH,
    })
    if (!rows.length) return 0
    try {
        const started = Date.now()
        const outcome = await convertCandidates(rows as unknown as Candidate[], !DRY)
        log(`batch`, outcome, Date.now() - started)
        skip += DRY ? rows.length : rows.length - outcome.converted - outcome.rejected
        return rows.length
    } catch (error) {
        if (!(error instanceof Stop)) throw error
        console.log(`akn: ${(error as Error).message}`)
        return 0 // no key after all: stopped cleanly, the queue waits
    }
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await convertIssue(language, number, !DRY)
    else await runStage("AKN", batch)
    await db.$disconnect()
}
