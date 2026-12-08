// The akn enricher: each parsed text's body converted to an Akoma Ntoso act, by a model, through
// the Batch API (half price), under the conventions of services/akn/prompt.md (digits.solutions'
// guide, only the manifestation's identity journal's). The first attempt is AKN_MODEL (Sonnet); an
// answer that fails the gate — the schema, or fidelity both ways — goes back, with the check's
// findings, to AKN_RETRY_MODEL (Opus). Two attempts per text, and both requests are deterministic
// (the transform date is pinned to the body's own reading, not the wall clock), so no later run
// pays for either again: an answer that has already arrived is judged out of the cache. A
// conversion that passed is stored with the gate's numbers — only then: a failed act is never
// served. A text whose both attempts failed leaves the queue: rejected, in the run's log and in
// ModelCall, waiting for a backoffice eye. A row of another source is never touched: only texts
// without an act enter the queue at all.
//
// Requests are collected on the NEXT tick (the batch state lives in the database): a run judges
// what the earlier batches brought, sends what its queue still lacks, and exits — drain mode ends
// once nothing was converted or submitted; a text waiting on a batch counts as pending, not as
// done. Without ANTHROPIC_API_KEY the stage stops itself right away, nothing paid; the queue
// waits (the steps ahead keep filling bodies), and once the key is set the next tick drains itself.
// Texts longer than AKN_MAX_CHARS (the long codes and finance laws) stay out: their document does
// not fit one answer — the chunked-conversion half the workload still holds. --dry judges cached
// answers, sends and stores nothing.
//
//   bun --env-file=secrets/pipeline.development.env enrichers/akn.ts ar/7185 [ar/2315 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/akn.ts --dry
import db from "../services/database"
import { judge, request, xmlOf, type Meta } from "../services/akn/convert"
import models, { ModelError } from "../services/models"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Language } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.AKN_BATCH ?? 20)
const MAX_CHARS = Number(process.env.AKN_MAX_CHARS ?? 40_000)
const MODEL = process.env.AKN_MODEL ?? "claude-sonnet-5-5"
const RETRY_MODEL = process.env.AKN_RETRY_MODEL ?? "claude-opus-5-5"
const CONCURRENCY = Number(process.env.AKN_CONCURRENCY ?? 4)
const DRY = process.argv.includes("--dry")

export interface Outcome {
    converted: number // answers that passed the gate, stored
    rejected: number // both attempts failed the gate; out of the queue
    tooLong: number // over AKN_MAX_CHARS — the chunked-conversion half
    submitted: number // sent to the Batch API now
    waiting: number // awaiting a batch not yet collected, this run's or an earlier one's
    candidates: number
}

const empty = (candidates: number): Outcome => ({ converted: 0, rejected: 0, tooLong: 0, submitted: 0, waiting: 0, candidates })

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

// One pass over the queue: judge what the cache holds (answers an earlier run's batches brought),
// send what it does not, store what passed the gate.
export async function convertCandidates(rows: Candidate[], write = true): Promise<Outcome> {
    const outcome = empty(rows.length)
    const collected = await models.poll({ purpose: "akn" })

    const requests: ReturnType<typeof request>[] = []
    const passed: (Candidate & { model: string; xml: string; check: ReturnType<typeof judge>["check"] })[] = []
    for (const row of rows) {
        if (row.chars > MAX_CHARS) {
            outcome.tooLong++
            continue
        }
        const text = bodyOf(row)
        let findings: string | undefined
        for (const model of [MODEL, RETRY_MODEL]) {
            const built = request(model, subject(row), metaOf(row), text, findings)
            const answer = await models.cached(built)
            if (!answer) {
                // Unpaid and uncollected: this is the attempt that goes out now (submit() also
                // recognises one already in flight and sends nothing).
                requests.push(built)
                break
            }
            const verdict = judge(text, xmlOf(answer.text))
            if (verdict.ok) {
                passed.push({ ...row, model, xml: xmlOf(answer.text)!, check: verdict.check })
                outcome.converted++
                break
            }
            if (model === RETRY_MODEL) {
                outcome.rejected++ // both attempts have answered, both failed the gate
                break
            }
            findings = verdict.findings // the check's findings, to the stronger model
        }
    }

    if (!write) return outcome

    if (passed.length) {
        // The queue holds only texts with no act (AknDocument: none), so these are all creates —
        // never overwriting a row of another source. skipDuplicates rides out any race.
        await db.aknDocument.createMany({
            data: passed.map((row) => ({
                language: row.language,
                number: row.number,
                position: row.position,
                xml: row.xml,
                valid: row.check.valid,
                schemaError: row.check.schemaError,
                fidelity: row.check.fidelity,
                precision: row.check.precision,
                source: row.model,
            })),
            skipDuplicates: true,
        })
    }
    // The provider of the attempt names the key it needs (services/models: the model's price
    // names its provider, the provider its env) — a missing one stops the stage cleanly, its
    // own message: nothing pays, the queue waits. Modelless providers (the imported cache have
    // none of this; the anthropic and hetzner dials each name theirs.
    // Any request may be a claude re-read waiting on a candidate whose cached first attempt failed
    // the gate, not only the batch's first (a GLM one): every model's key is checked, or the queue
    // waits — the first request's check let a claude one through to the provider, which crashed
    // the run where it was to stop politely.
    const keyless = [...new Set(requests.map((request) => noKey(request.model)).filter((message): message is string => message !== null))]
    if (keyless.length) throw new Stop(keyless.join("; "))
    try {
        const summary = await models.submit(requests)
        outcome.submitted = summary.submitted
        outcome.waiting = collected.pending + summary.inFlight
    } catch (error) {
        if (!(error instanceof ModelError) || !error.message.includes("no batch API")) throw error
        // Hetzner serves no batch half today: the same requests drain through call(), the models
        // service's own cache (nothing paid twice), budget cap and credit pauses holding the line,
        // a few at a time so the request limits are kept politely.
        let cursor = 0
        await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, requests.length) }, async () => {
                for (;;) {
                    const at = cursor++
                    if (at >= requests.length) return
                    await models.call(requests[at]!)
                    outcome.submitted++
                }
            }),
        )
    }
    return outcome
}

function noKey(model: string): string | null {
    if (model.startsWith("z-ai/") || model.startsWith("Aleph-Alpha/") || model.startsWith("baai/"))
        return process.env.HETZNER_KEY ? null : "no HETZNER_KEY; conversions wait for one (nothing paid)"
    if (model.startsWith("claude-")) return process.env.ANTHROPIC_API_KEY ? null : "no ANTHROPIC_API_KEY; conversions wait for one (nothing paid)"
    return null
}

function log(label: string, outcome: Outcome, ms: number): void {
    const keyless = process.env.ANTHROPIC_API_KEY ? "" : " (no ANTHROPIC_API_KEY; the queue waits for one)"
    console.log(
        `akn: ${label}: ${outcome.converted} converted, ${outcome.rejected} rejected, ` +
            `${outcome.submitted} submitted, ${outcome.waiting} awaiting a batch, ${outcome.tooLong} over the limit` +
            ` of ${outcome.candidates} candidate(s)${DRY ? " (dry run: nothing sent or stored)" : ""}${keyless}; ${ms} ms`,
    )
}

export async function convertIssue(language: Language, number: string, write = true): Promise<void> {
    const rows = await db.text.findMany({
        where: { language, number, state: "ok", chars: { not: null }, AknDocument: null },
        include: { Entry: true, Issue: true },
    })
    const started = Date.now()
    log(`${language}/${number}`, await convertCandidates(rows as unknown as Candidate[], write), Date.now() - started)
}

// The queue: parsed texts with a body and no act, newest issues first. Re-sent each tick until the
// batch that carries them ends; rejected and over-limit texts return nothing to grow the count on,
// so drain mode ends without waiting on the long tail.
async function batch(): Promise<number> {
    const rows = await db.text.findMany({
        where: { state: "ok", chars: { not: null }, AknDocument: null },
        include: { Entry: true, Issue: true },
        orderBy: { Issue: { date: "desc" } },
        take: BATCH,
    })
    try {
        const outcome = await convertCandidates(rows as unknown as Candidate[], !DRY)
        log(`batch`, outcome, 0)
        return outcome.converted + outcome.submitted
    } catch (error) {
        if (!(error instanceof Stop)) throw error
        console.log(`akn: ${(error as Error).message}`)
        return 0 // the queue is not the stage's business to fail on: stopped cleanly
    }
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await convertIssue(language, number, !DRY)
    else await runStage("AKN", batch)
    await db.$disconnect()
}
