// What a model provider implements (anthropic.ts, openrouter.ts; fake.ts in the tests), the
// errors it reports, and the HTTP helper both real providers send their requests through.
//
// A provider only speaks to its API. Caching, pausing on exhausted credit, the spending limit
// and batch state are services/models/index.ts's job, the same for every provider.
import type { Usage } from "./prices"

export interface ModelImage {
    mediaType: string // "image/png", "image/jpeg", "image/webp"
    data: Uint8Array
}

// One request to a model. `purpose` and `subject` are not sent: they file the answer in the
// cache ("akn", "ar/7559#p3"). Everything else is sent, and hashed into the cache key.
export interface ModelRequest {
    purpose: string
    subject: string
    model: string
    system?: string
    prompt: string
    images?: ModelImage[]
    maxTokens: number
    // Other request fields, passed to the provider's API as they are (Anthropic's
    // `output_config`, OpenRouter's `reasoning`, ...).
    parameters?: Record<string, unknown>
}

export interface Reply {
    response: unknown // the provider's JSON, as returned
    usage: Usage
}

export type BatchResult =
    | { customId: string; type: "succeeded"; response: unknown; usage: Usage }
    // `errored` counts as one of the item's tries; `skipped` (expired, canceled, no credit) does
    // not, since the model never answered.
    | { customId: string; type: "errored" | "skipped"; error: string }

export interface BatchApi {
    maxItems: number
    maxBytes: number
    submit(items: { customId: string; request: ModelRequest }[]): Promise<string> // the provider's batch id
    ended(providerBatchId: string): Promise<boolean>
    results(providerBatchId: string): AsyncIterable<BatchResult>
}

export interface Provider {
    readonly name: string
    // Why this provider cannot be called right now (its key is not set), or null when it can.
    // Asked before a request is sent and when a lane picks its model (services/models/lanes.ts):
    // a missing key is never a request's failure, only a reason to use another model or wait.
    // Not implemented: always available.
    available?(): string | null
    call(request: ModelRequest): Promise<Reply>
    // The answer's text, and why it stopped ("end_turn", "stop", "max_tokens", "refusal", ...).
    text(response: unknown): string
    stopReason(response: unknown): string | null
    // A minimal, cheap call: resolves when the account can be billed again, throws
    // CreditExhausted while it cannot.
    probe(): Promise<void>
    batches?: BatchApi
}

// The provider refuses to bill the account: credit used up, spending cap reached. Not a failure
// of the request: models waits for credit and sends it again.
export class CreditExhausted extends Error {
    constructor(readonly provider: string, message: string) {
        super(`${provider}: ${message}`)
    }
}

// A request the provider rejected for good (invalid request, authentication), or a transient
// failure that outlived its retries.
export class ModelError extends Error {
    constructor(message: string, readonly status?: number) {
        super(message)
    }
}

// The provider did not answer: timeouts, dropped connections or 5xx outlived every retry. Not the
// request's fault: a lane sends it to its next model (services/models/attempts.ts).
export class Unreachable extends ModelError {}

// A request that may or may not have reached the provider: the connection dropped or timed out
// after it was sent. Thrown instead of retrying when the request is not idempotent (creating a
// batch), since sending it again could pay for it twice.
export class OutcomeUnknown extends Error {}

// A failure worth retrying: 429, 5xx, a dropped connection, a timeout.
export class Transient extends Error {
    constructor(message: string, readonly retryAfterMs?: number) {
        super(message)
    }
}

export interface HttpOptions {
    attempts?: number // per request, transient failures included (default 6)
    baseMs?: number // first backoff, doubled on each retry up to a minute (default 1 s)
    timeoutMs?: number // per attempt (default 10 min)
    idempotent?: boolean // false: a dropped connection throws OutcomeUnknown instead of retrying
}

// How a provider reads an HTTP answer (its status, headers and parsed body): nothing when it
// succeeded, else the error to throw.
export type Classify = (status: number, headers: Headers, body: any) => Error | undefined

// Sends one request and returns its response, retrying transient failures with exponential
// backoff, or as long as the provider's retry-after header asks. `raw` returns the Response
// itself (a stream of batch results) once its status is classified as a success.
export async function send(
    url: string,
    init: RequestInit,
    classify: Classify,
    options: HttpOptions & { raw: true },
): Promise<Response>
export async function send(url: string, init: RequestInit, classify: Classify, options?: HttpOptions): Promise<any>
export async function send(
    url: string,
    init: RequestInit,
    classify: Classify,
    options: HttpOptions & { raw?: boolean } = {},
): Promise<any> {
    const attempts = options.attempts ?? 6
    const baseMs = options.baseMs ?? 1_000
    for (let attempt = 1; ; attempt++) {
        let failure: Error
        try {
            const response = await fetch(url, { ...init, signal: AbortSignal.timeout(options.timeoutMs ?? 10 * 60_000) })
            if (options.raw && response.ok) return response
            const text = await response.text()
            let body: unknown = text
            try {
                body = text ? JSON.parse(text) : null
            } catch {}
            const error = classify(response.status, response.headers, body)
            if (!error) return body
            failure = error
        } catch (error) {
            // fetch throws on a dropped connection or a timeout: both are transient, but whether
            // the provider acted on the request is unknown.
            if (error instanceof CreditExhausted || error instanceof ModelError) throw error
            if (options.idempotent === false) throw new OutcomeUnknown(`${url}: ${(error as Error).message}`)
            failure = new Transient(`${url}: ${(error as Error).message}`)
        }
        if (!(failure instanceof Transient)) throw failure
        if (attempt >= attempts) throw new Unreachable(`${failure.message} (after ${attempts} attempts)`)
        const backoff = Math.min(60_000, baseMs * 2 ** (attempt - 1)) * (0.75 + Math.random() / 2)
        await new Promise((resolve) => setTimeout(resolve, failure.retryAfterMs ?? backoff))
    }
}

// retry-after, in seconds or as an HTTP date.
export function retryAfter(headers: Headers): number | undefined {
    const value = headers.get("retry-after")
    if (!value) return undefined
    const seconds = Number(value)
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
    const date = Date.parse(value)
    return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now())
}

// The error message in a provider's error body, whatever its shape.
export function message(body: any): string {
    return body?.error?.message ?? (typeof body === "string" ? body.slice(0, 500) : JSON.stringify(body)?.slice(0, 500) ?? "")
}

export function base64(data: Uint8Array): string {
    return Buffer.from(data).toString("base64")
}
