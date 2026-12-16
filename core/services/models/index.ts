// Paid model calls for the stages: vision through OpenRouter, conversion through Anthropic. Every
// call goes through here, so that:
//
//   nothing is paid twice     answers are kept in ModelCall, keyed by purpose, subject, model
//                             and the hash of the exact request; the same request is answered
//                             from there, with no network call
//   bulk work is half price   submit() sends requests through the provider's Batch API, poll()
//                             collects the answers into ModelCall. The batch state is in the
//                             database: a restarted stage polls the batches already submitted
//                             and never sends them again; failed requests are sent again in a
//                             later batch, up to MODEL_MAX_TRIES failures
//   no credit is not a crash  a provider that refuses to bill is paused (ModelPause): calls wait,
//                             one probe every MODEL_PROBE_MS (15 min) checks the credit, and they
//                             resume by themselves. The stage keeps running meanwhile
//
// Spending limits are the provider's (set in its console), not this service's.
//
// Transient failures (429, 5xx, dropped connections) are retried in provider.ts, as long as
// retry-after asks. The tables are described in README.md, for stages in other languages.
//
//   import models from "../services/models"
//   const answer = await models.call({ purpose: "index", subject: "ar/7559", model: "qwen/qwen3.7-flash", ... })
import { createHash } from "node:crypto"
import defaultDb from "../database"
import type { Prisma, PrismaClient } from "../database/client/client"
import { Stop, stopped } from "../stage"
import { anthropic } from "./anthropic"
import { hetzner } from "./hetzner"
import { imported } from "./imported"
import { LANES, laneModels, type Lane } from "./lanes"
import { createLeases, type Lease } from "./lease"
import { openrouter } from "./openrouter"
import { PRICES, cost, type Price } from "./prices"
import { CreditExhausted, ModelError, OutcomeUnknown, type ModelRequest, type Provider } from "./provider"
import { subquadratic } from "./subquadratic"

export { PRICES, cost, type Price, type Rates, type Usage } from "./prices"
export { LANES, laneModels, type Lane, type LaneName } from "./lanes"
export {
    CreditExhausted,
    ModelError,
    OutcomeUnknown,
    Transient,
    Unreachable,
    type BatchApi,
    type BatchResult,
    type ModelImage,
    type ModelRequest,
    type Provider,
    type Reply,
} from "./provider"

// A request went to a model whose provider cannot be called (no key), or a lane has no model that
// can. A Stop, never a failure: no request was sent, so nothing spends a row's attempts on it —
// the work waits for a key, and a lane with a stand-in never gets here (resolve).
export class Unavailable extends Stop {}

// The model a lane uses now, or why none can.
export interface Choice {
    model: string | null
    reason: string | null // set when model is null: every model of the lane, and why it was passed over
    standIn: boolean // not the lane's first model
}

export interface ModelResult {
    model: string // the model that answered (an imported row: the model that read the page)
    text: string
    stopReason: string | null // the stage decides what to do with "max_tokens" or "refusal"
    response: unknown
    inputTokens: number
    outputTokens: number
    costUsd: number // what this answer cost when it was paid for
    provider: string
    cached: boolean // answered from ModelCall, nothing paid now
    batchId: string | null
}

export interface SubmitSummary {
    submitted: number // sent now
    cached: number // already answered
    inFlight: number // in a batch not yet collected
    exhausted: number // failed MODEL_MAX_TRIES times: left alone
    batches: string[] // ModelBatch ids created
}

export interface PollSummary {
    pending: number // batches still running at the provider
    ended: number // batches collected now
    succeeded: number
    errored: number
    skipped: number
    stuck: number // batches interrupted while being submitted (README: stuck batches)
}

export interface Models {
    // The answer to `request`: from the cache, else from the model (and then cached).
    call(request: ModelRequest): Promise<ModelResult>
    // The cached answer to `request`, or null. Never calls a model.
    cached(request: ModelRequest): Promise<ModelResult | null>
    // The newest cached answer filed under a purpose, a subject and (when set) a model, whose
    // stored request (images by their hash, as in ModelCall.request) passes `match`, or null.
    // Never calls a model. Without a model, every model's answers are candidates: the reader
    // (services/pages) looks a page up this way before paying again. For requests whose images
    // are derived from a source (a rendered PDF page): the image's bytes change with the renderer,
    // not with the question, and the image need not be made to find the answer.
    latest(
        key: { purpose: string; subject: string; model?: string },
        match?: (request: Record<string, unknown>) => boolean,
    ): Promise<ModelResult | null>
    // Sends the requests that are not answered, not in flight and not exhausted, in batches.
    submit(requests: ModelRequest[]): Promise<SubmitSummary>
    // Checks the submitted batches (of one purpose, or all) and collects those that ended.
    poll(options?: { purpose?: string }): Promise<PollSummary>
    // Whether `request` sits in a batch not yet collected. Never calls a model.
    inFlight(request: ModelRequest): Promise<boolean>
    // A lane's models, in order (lanes.ts): every model allowed to answer its work.
    lane(name: string): string[]
    // The model a lane uses now: its first whose provider has a key and is not paused for credit;
    // with every callable one paused, the first callable (its calls wait for credit); with none
    // callable, no model and the reason. A stand-in is logged once per process. `unreachable`:
    // models whose provider stopped answering this run (attempts.ts), passed over like no key.
    resolve(name: string, unreachable?: ReadonlySet<string>): Promise<Choice>
    // Whether the model's provider has a Batch API (submit), or is called one request at a time.
    batchable(model: string): boolean
    // USD paid by this process so far (calls and collected batches; cache hits are free).
    readonly spent: number
}

export interface ModelsOptions {
    db?: PrismaClient
    providers?: Record<string, Provider> // by name; default Anthropic and OpenRouter
    prices?: Record<string, Price> // default PRICES
    lanes?: Record<string, Lane> // default LANES
    probeMs?: number // default MODEL_PROBE_MS, else 15 minutes
    creditWaitMs?: number // how long a call waits for paused credit before ending the run: default MODEL_CREDIT_WAIT_MS, else 15 minutes (0: wait forever)
    modelConcurrency?: number // cross-process model calls at once, through the database: default MODEL_CONCURRENCY, else no cap
    maxTries?: number // default MODEL_MAX_TRIES, else 3
    signal?: AbortSignal // gives up waiting for credit; default: the stage's SIGINT/SIGTERM
    log?: (line: string) => void
}

// A ModelBatch left `submitting` longer than this was interrupted.
const STUCK_MS = 60 * 60_000

function sha256(data: string | Uint8Array): string {
    return createHash("sha256").update(data).digest("hex")
}

// JSON with object keys sorted at every level, so equal requests hash equally.
export function canonical(value: unknown): string {
    return JSON.stringify(value, (_, inner) =>
        inner && typeof inner === "object" && !Array.isArray(inner)
            ? Object.fromEntries(Object.keys(inner).sort().map((key) => [key, inner[key]]))
            : inner,
    )
}

// The request as kept in ModelCall.request, and the input of its hash: images by their sha256.
export function summarize(request: ModelRequest): Record<string, unknown> {
    return {
        model: request.model,
        system: request.system ?? null,
        prompt: request.prompt,
        images: (request.images ?? []).map((image) => ({ mediaType: image.mediaType, sha256: sha256(image.data) })),
        maxTokens: request.maxTokens,
        parameters: request.parameters ?? {},
    }
}

export function inputHash(request: ModelRequest): string {
    return sha256(canonical(summarize(request)))
}

// A batch item's custom_id: the sha256 of its cache key (64 hex characters, as the APIs allow).
function customId(key: Key): string {
    return sha256(JSON.stringify([key.purpose, key.subject, key.model, key.inputHash]))
}

interface Key {
    purpose: string
    subject: string
    model: string
    inputHash: string
}

interface Prepared {
    request: ModelRequest
    key: Key
    customId: string
    summary: Record<string, unknown>
    price: Price
    provider: Provider
}

function number(name: string, fallback: number | null): number | null {
    const value = process.env[name]
    if (value === undefined || value.trim() === "") return fallback
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative number, not "${value}"`)
    return parsed
}

function chunk<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = []
    for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size))
    return chunks
}

function sleep(ms: number, signal: AbortSignal, provider: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const abort = () => {
            clearTimeout(timer)
            reject(new Stop(`stopped while waiting for ${provider} credit`))
        }
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", abort)
            resolve()
        }, ms)
        if (signal.aborted) abort()
        else signal.addEventListener("abort", abort, { once: true })
    })
}

export function createModels(options: ModelsOptions = {}): Models {
    const db = options.db ?? defaultDb
    const providers = options.providers ?? { anthropic: anthropic(), hetzner: hetzner(), openrouter: openrouter(), subquadratic: subquadratic(), "digits.solutions": imported() }
    const prices = options.prices ?? PRICES
    const lanes = options.lanes ?? LANES
    const probeMs = options.probeMs ?? number("MODEL_PROBE_MS", 15 * 60_000)!
    // A provider out of credit waits, but not forever: past this the stage ends cleanly and the
    // next run retries, instead of holding a DAG-run to its timeout.
    const creditWaitMs = options.creditWaitMs ?? number("MODEL_CREDIT_WAIT_MS", 15 * 60_000)!
    const maxTries = options.maxTries ?? number("MODEL_MAX_TRIES", 3)!
    const signal = options.signal ?? stopped
    const log = options.log ?? ((line: string) => console.log(line))
    // Off unless asked for: with a cap, calls go through the database's leases (a slot and a claim
    // per request), so separate stage processes share one budget and never pay twice.
    const modelConcurrency = options.modelConcurrency ?? number("MODEL_CONCURRENCY", 0)!
    const leases = modelConcurrency > 0 ? createLeases(db, modelConcurrency, signal, log) : null

    let spent = 0
    // One wait per provider in this process: concurrent calls share it, and its log lines.
    const waiting = new Map<string, Promise<void>>()

    function prepare(request: ModelRequest): Prepared {
        const price = prices[request.model]
        if (!price) throw new ModelError(`unknown model ${request.model}: add it to services/models/prices.ts`)
        const provider = providers[price.provider]
        if (!provider) throw new ModelError(`no provider ${price.provider} for ${request.model}`)
        const summary = summarize(request)
        const key = { purpose: request.purpose, subject: request.subject, model: request.model, inputHash: sha256(canonical(summary)) }
        return { request, key, customId: customId(key), summary, price, provider }
    }

    // A request is only ever sent to a provider that can take it: no key is a Stop, not an error
    // the stage would count against the row it was working on.
    function checkAvailable(provider: Provider, model: string): void {
        const reason = provider.available?.() ?? null
        if (reason) throw new Unavailable(`${model}: ${reason}; its work waits (nothing sent, nothing paid)`)
    }

    // --- Lanes --------------------------------------------------------------------------------

    function lane(name: string): string[] {
        return laneModels(name, prices, lanes)
    }

    const announced = new Set<string>()

    async function resolve(name: string, unreachable?: ReadonlySet<string>): Promise<Choice> {
        const models = lane(name)
        const passed: string[] = []
        const callable: { model: string; provider: Provider }[] = []
        for (const model of models) {
            const provider = providers[prices[model]!.provider]
            const reason = unreachable?.has(model)
                ? `${prices[model]!.provider} did not answer this run`
                : provider
                  ? (provider.available?.() ?? null)
                  : `no provider ${prices[model]!.provider}`
            if (reason) passed.push(`${model}: ${reason}`)
            else callable.push({ model, provider: provider! })
        }
        if (!callable.length)
            return { model: null, reason: `lane ${name}: no model can be called (${passed.join("; ")})`, standIn: false }
        let chosen = callable[0]!
        for (const candidate of callable) {
            const paused = await db.modelPause.findUnique({ where: { provider: candidate.provider.name } })
            if (!paused) {
                chosen = candidate
                break
            }
            passed.push(`${candidate.model}: ${candidate.provider.name} is out of credit`)
        }
        const standIn = chosen.model !== models[0]
        const note = `${name}:${chosen.model}`
        if (standIn && !announced.has(note)) {
            announced.add(note)
            log(`models: lane ${name} uses ${chosen.model}, standing in (${passed.join("; ")})`)
        }
        return { model: chosen.model, reason: null, standIn }
    }

    function batchable(model: string): boolean {
        const price = prices[model]
        return Boolean(price && providers[price.provider]?.batches)
    }

    async function inFlight(request: ModelRequest): Promise<boolean> {
        const { key } = prepare(request)
        return (await db.modelBatchItem.count({ where: { ...key, state: "submitted" } })) > 0
    }

    // --- Credit -------------------------------------------------------------------------------

    async function whilePaused(provider: Provider): Promise<void> {
        if (waiting.has(provider.name) || (await db.modelPause.findUnique({ where: { provider: provider.name } })))
            await wait(provider)
    }

    async function pause(provider: Provider, reason: string): Promise<void> {
        await db.modelPause.upsert({
            where: { provider: provider.name },
            // Timestamps from this clock, which the probe schedule is computed with.
            create: { provider: provider.name, reason, since: new Date(), lastProbeAt: new Date() },
            update: { reason },
        })
        if (!waiting.has(provider.name))
            log(`models: ${provider.name} is out of credit (${reason}); waiting, probing every ${Math.round(probeMs / 1000)} s`)
        return wait(provider)
    }

    function wait(provider: Provider): Promise<void> {
        let current = waiting.get(provider.name)
        if (!current) {
            current = probeUntilBack(provider).finally(() => waiting.delete(provider.name))
            waiting.set(provider.name, current)
        }
        return current
    }

    // Probes once every probeMs until the provider bills again. Processes sharing the database
    // share the pause: whoever moves lastProbeAt first probes; the others see the row go.
    async function probeUntilBack(provider: Provider): Promise<void> {
        const deadline = creditWaitMs > 0 ? Date.now() + creditWaitMs : Infinity
        for (;;) {
            const paused = await db.modelPause.findUnique({ where: { provider: provider.name } })
            if (!paused) {
                log(`models: ${provider.name} is billing again; resuming`)
                return
            }
            if (Date.now() >= deadline)
                throw new Stop(
                    `${provider.name} still out of credit after ${Math.round(creditWaitMs / 60_000)} min; ending this run (the next one retries)`,
                )
            const due = Math.min(paused.lastProbeAt.getTime() + probeMs - Date.now(), deadline - Date.now())
            if (due > 0) {
                await sleep(due, signal, provider.name)
                continue
            }
            const claimed = await db.modelPause.updateMany({
                where: { provider: provider.name, lastProbeAt: paused.lastProbeAt },
                data: { lastProbeAt: new Date(), probes: { increment: 1 } },
            })
            if (claimed.count === 0) continue
            const probe = paused.probes + 1
            const minutes = Math.round((Date.now() - paused.since.getTime()) / 60_000)
            try {
                await provider.probe()
            } catch (error) {
                log(
                    error instanceof CreditExhausted
                        ? `models: ${provider.name} still out of credit (probe ${probe}, paused ${minutes} min)`
                        : `models: ${provider.name} probe ${probe} failed, still paused: ${(error as Error).message}`,
                )
                continue
            }
            await db.modelPause.deleteMany({ where: { provider: provider.name } })
            log(`models: ${provider.name} credit is back (probe ${probe}, paused ${minutes} min); resuming`)
            return
        }
    }

    // --- Calls --------------------------------------------------------------------------------

    function result(row: {
        model: string
        provider: string
        response: unknown
        inputTokens: number
        outputTokens: number
        costUsd: unknown
        batchId: string | null
    }, cached: boolean): ModelResult {
        const provider = providers[row.provider]
        return {
            model: row.model,
            text: provider?.text(row.response) ?? "",
            stopReason: provider?.stopReason(row.response) ?? null,
            response: row.response,
            inputTokens: row.inputTokens,
            outputTokens: row.outputTokens,
            costUsd: Number(row.costUsd),
            provider: row.provider,
            cached,
            batchId: row.batchId,
        }
    }

    async function lookup(prepared: Prepared): Promise<ModelResult | null> {
        const row = await db.modelCall.findUnique({ where: { purpose_subject_model_inputHash: prepared.key } })
        return row ? result(row, true) : null
    }

    async function call(request: ModelRequest): Promise<ModelResult> {
        const prepared = prepare(request)
        const hit = await lookup(prepared)
        if (hit) return hit
        checkAvailable(prepared.provider, request.model)
        for (;;) {
            await whilePaused(prepared.provider)
            // The cross-process budget (when MODEL_CONCURRENCY is set): a slot, then the claim on
            // this exact request, so a second stage waits for the answer instead of paying again.
            const slot = leases ? await leases.slot() : null
            let claim: Lease | null = null
            let credit: CreditExhausted | null = null
            let reply
            try {
                if (leases) {
                    claim = await leases.claim(`call:${prepared.customId}`)
                    const answered = await lookup(prepared)
                    if (answered) return answered
                }
                try {
                    reply = await prepared.provider.call(request)
                } catch (error) {
                    if (!(error instanceof CreditExhausted)) throw error
                    credit = error
                }
                if (!credit) {
                    const costUsd = cost(prepared.price, reply!.usage)
                    spent += costUsd
                    const row = {
                        ...prepared.key,
                        provider: prepared.provider.name,
                        request: prepared.summary as Prisma.InputJsonValue,
                        response: reply!.response as Prisma.InputJsonValue,
                        inputTokens: reply!.usage.inputTokens,
                        outputTokens: reply!.usage.outputTokens,
                        costUsd,
                        batchId: null,
                    }
                    // Another process may have stored the same answer meanwhile: the first one stays.
                    await db.modelCall.createMany({ data: [row], skipDuplicates: true })
                    return result(row, false)
                }
            } finally {
                await claim?.release()
                await slot?.release()
            }
            // Out of credit: wait outside the leases (a paused call must hold neither).
            if (credit) await pause(prepared.provider, credit.message)
        }
    }

    // --- Batches ------------------------------------------------------------------------------

    // The customIds among `prepared` that have an answer, and the batch history of the others.
    async function state(prepared: Prepared[]) {
        const answered = new Set<string>()
        const inFlight = new Set<string>()
        const errored = new Map<string, number>()
        const groups = Map.groupBy(prepared, (p) => `${p.key.purpose}\u0000${p.key.model}`)
        for (const group of groups.values()) {
            const { purpose, model } = group[0]!.key
            for (const part of chunk([...new Set(group.map((p) => p.key.subject))], 1000)) {
                const where = { purpose, model, subject: { in: part } }
                const calls = await db.modelCall.findMany({ where, select: { subject: true, inputHash: true } })
                for (const row of calls) answered.add(customId({ purpose, model, ...row }))
                const items = await db.modelBatchItem.findMany({ where, select: { subject: true, inputHash: true, state: true } })
                for (const row of items) {
                    const id = customId({ purpose, model, subject: row.subject, inputHash: row.inputHash })
                    if (row.state === "submitted") inFlight.add(id)
                    if (row.state === "errored") errored.set(id, (errored.get(id) ?? 0) + 1)
                }
            }
        }
        return { answered, inFlight, errored }
    }

    // Approximate size of a request in a batch body: its text, its images in base64, and room
    // for the rest.
    function size(prepared: Prepared): number {
        const images = (prepared.request.images ?? []).reduce((total, image) => total + Math.ceil(image.data.length / 3) * 4, 0)
        return prepared.request.prompt.length * 3 + (prepared.request.system?.length ?? 0) * 3 + images + 2048
    }

    async function submit(requests: ModelRequest[]): Promise<SubmitSummary> {
        const summary: SubmitSummary = { submitted: 0, cached: 0, inFlight: 0, exhausted: 0, batches: [] }
        const unique = new Map<string, Prepared>()
        for (const request of requests) {
            const prepared = prepare(request)
            unique.set(prepared.customId, prepared)
        }
        const { answered, inFlight, errored } = await state([...unique.values()])
        const pending: Prepared[] = []
        for (const prepared of unique.values()) {
            if (answered.has(prepared.customId)) summary.cached++
            else if (inFlight.has(prepared.customId)) summary.inFlight++
            else if ((errored.get(prepared.customId) ?? 0) >= maxTries) summary.exhausted++
            else pending.push(prepared)
        }

        const groups = Map.groupBy(pending, (p) => `${p.provider.name}\u0000${p.key.purpose}`)
        for (const group of groups.values()) checkAvailable(group[0]!.provider, group[0]!.request.model)
        for (const group of groups.values()) {
            const provider = group[0]!.provider
            const api = provider.batches
            if (!api) throw new ModelError(`${provider.name} has no batch API: use call()`)
            // Split at the provider's limits, by count and by approximate size.
            let current: Prepared[] = []
            let bytes = 0
            const parts: Prepared[][] = []
            for (const prepared of group) {
                const itemBytes = size(prepared)
                if (current.length && (current.length >= api.maxItems || bytes + itemBytes > api.maxBytes)) {
                    parts.push(current)
                    current = []
                    bytes = 0
                }
                current.push(prepared)
                bytes += itemBytes
            }
            if (current.length) parts.push(current)
            for (const part of parts) {
                summary.batches.push(await submitBatch(provider, group[0]!.key.purpose, part))
                summary.submitted += part.length
            }
        }
        return summary
    }

    // Records the batch and its items, then sends it. The rows come first so that an
    // interrupted submission leaves a trace (state `submitting`) instead of a batch the database
    // does not know about.
    async function submitBatch(provider: Provider, purpose: string, part: Prepared[]): Promise<string> {
        for (;;) {
            await whilePaused(provider)
            const batch = await db.modelBatch.create({
                data: {
                    provider: provider.name,
                    purpose,
                    items: part.length,
                    Items: {
                        createMany: {
                            data: part.map((p) => ({ customId: p.customId, ...p.key, request: p.summary as Prisma.InputJsonValue })),
                        },
                    },
                },
            })
            try {
                const providerBatchId = await provider.batches!.submit(part.map((p) => ({ customId: p.customId, request: p.request })))
                await db.modelBatch.update({ where: { id: batch.id }, data: { providerBatchId, state: "submitted" } })
                log(`models: ${provider.name} batch ${providerBatchId}: ${part.length} ${purpose} request(s) submitted`)
                return batch.id
            } catch (error) {
                if (error instanceof OutcomeUnknown) {
                    // The provider may have the batch: keep its items in flight rather than risk
                    // paying for them twice.
                    await db.modelBatch.update({ where: { id: batch.id }, data: { error: error.message } })
                    log(`models: batch ${batch.id} may or may not have reached ${provider.name}: left submitting (README: stuck batches)`)
                    throw error
                }
                // Refused: the provider has no such batch.
                await db.modelBatch.delete({ where: { id: batch.id } })
                if (!(error instanceof CreditExhausted)) throw error
                await pause(provider, error.message)
            }
        }
    }

    async function poll(options: { purpose?: string } = {}): Promise<PollSummary> {
        const summary: PollSummary = { pending: 0, ended: 0, succeeded: 0, errored: 0, skipped: 0, stuck: 0 }
        const purpose = options.purpose ? { purpose: options.purpose } : {}

        const stuck = await db.modelBatch.findMany({
            where: { ...purpose, state: "submitting", createdAt: { lt: new Date(Date.now() - STUCK_MS) } },
        })
        for (const batch of stuck)
            log(
                `models: batch ${batch.id} (${batch.provider}, ${batch.items} ${batch.purpose} request(s)) was interrupted ` +
                    `while being submitted on ${batch.createdAt.toISOString()}; its requests stay in flight (README: stuck batches)`,
            )
        summary.stuck = stuck.length

        const batches = await db.modelBatch.findMany({ where: { ...purpose, state: "submitted" }, orderBy: { createdAt: "asc" } })
        for (const batch of batches) {
            const provider = providers[batch.provider]
            if (!provider?.batches) throw new ModelError(`batch ${batch.id}: no batch API for provider ${batch.provider}`)
            if (!(await provider.batches.ended(batch.providerBatchId!))) {
                summary.pending++
                continue
            }
            const collected = await collect(batch, provider)
            summary.ended++
            summary.succeeded += collected.succeeded
            summary.errored += collected.errored
            summary.skipped += collected.skipped
        }
        return summary
    }

    // Stores an ended batch's answers in ModelCall and each item's outcome. Safe to run again
    // after an interruption: answers already stored are kept, and the counts are recomputed.
    async function collect(
        batch: { id: string; providerBatchId: string | null; purpose: string; provider: string },
        provider: Provider,
    ) {
        const items = await db.modelBatchItem.findMany({ where: { batchId: batch.id } })
        const unanswered = new Map(items.map((item) => [item.customId, item]))
        const counts = { succeeded: 0, errored: 0, skipped: 0 }
        let batchCost = 0
        let calls: Prisma.ModelCallCreateManyInput[] = []
        let done: string[] = []
        const flush = async () => {
            if (!done.length) return
            await db.$transaction([
                db.modelCall.createMany({ data: calls, skipDuplicates: true }),
                db.modelBatchItem.updateMany({
                    where: { batchId: batch.id, customId: { in: done } },
                    data: { state: "succeeded", error: null },
                }),
            ])
            calls = []
            done = []
        }

        try {
            for await (const outcome of provider.batches!.results(batch.providerBatchId!)) {
                const item = unanswered.get(outcome.customId)
                if (!item) continue
                unanswered.delete(outcome.customId)
                if (outcome.type === "succeeded") {
                    const price = prices[item.model]
                    const costUsd = price ? cost(price, outcome.usage, { batch: true }) : (outcome.usage.costUsd ?? 0)
                    batchCost += costUsd
                    spent += costUsd
                    calls.push({
                        purpose: item.purpose,
                        subject: item.subject,
                        model: item.model,
                        inputHash: item.inputHash,
                        provider: provider.name,
                        request: item.request as Prisma.InputJsonValue,
                        response: outcome.response as Prisma.InputJsonValue,
                        inputTokens: outcome.usage.inputTokens,
                        outputTokens: outcome.usage.outputTokens,
                        costUsd,
                        batchId: batch.id,
                    })
                    done.push(item.customId)
                    counts.succeeded++
                    if (done.length >= 500) await flush()
                } else {
                    await db.modelBatchItem.update({
                        where: { batchId_customId: { batchId: batch.id, customId: item.customId } },
                        data: { state: outcome.type, error: outcome.error },
                    })
                    counts[outcome.type]++
                }
            }
            await flush()
        } catch (error) {
            // Results are kept 29 days (Anthropic): past that the batch cannot be collected.
            if (!(error instanceof ModelError && error.status === 404)) throw error
            await flush()
            await db.modelBatchItem.updateMany({
                where: { batchId: batch.id, state: "submitted" },
                data: { state: "skipped", error: "results no longer available" },
            })
            await db.modelBatch.update({
                where: { id: batch.id },
                data: { state: "failed", error: error.message, endedAt: new Date() },
            })
            log(`models: ${provider.name} batch ${batch.providerBatchId}: results no longer available; its requests can be sent again`)
            return { succeeded: counts.succeeded, errored: counts.errored, skipped: counts.skipped + unanswered.size }
        }

        if (unanswered.size) {
            await db.modelBatchItem.updateMany({
                where: { batchId: batch.id, customId: { in: [...unanswered.keys()] } },
                data: { state: "skipped", error: "no result" },
            })
            counts.skipped += unanswered.size
        }
        await db.modelBatch.update({
            where: { id: batch.id },
            data: { state: "ended", ...counts, costUsd: batchCost, endedAt: new Date() },
        })
        log(
            `models: ${provider.name} batch ${batch.providerBatchId} (${batch.purpose}) ended: ${counts.succeeded} succeeded, ` +
                `${counts.errored} errored, ${counts.skipped} skipped, $${batchCost.toFixed(4)}`,
        )
        return counts
    }

    async function latest(
        key: { purpose: string; subject: string; model: string },
        match: (request: Record<string, unknown>) => boolean = () => true,
    ): Promise<ModelResult | null> {
        const rows = await db.modelCall.findMany({ where: key, orderBy: { createdAt: "desc" } })
        const row = rows.find((row) => match(row.request as Record<string, unknown>))
        return row ? result(row, true) : null
    }

    return {
        call,
        cached: (request) => lookup(prepare(request)),
        latest,
        submit,
        poll,
        inFlight,
        lane,
        resolve,
        batchable,
        get spent() {
            return spent
        },
    }
}

// The instance the stages use, configured from the environment.
const models = createModels()
export default models
