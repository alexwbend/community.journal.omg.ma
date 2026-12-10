// SubQ's inference (https://api.subq.ai/v1): the OpenAI-compatible Chat Completions API over
// Savant 1.4 (prices.ts). It reasons before it answers, and the reasoning is billed as output
// but never returned as content. No batch API today, so bulk work drains through call(), as on
// Hetzner: the models service keeps its cache and credit-pause semantics around it.
//
//   POST /v1/chat/completions   messages (system + user, images as image_url parts)
//
// The chat engine (services/chat/model.ts) speaks to the same endpoint with the same envs
// (SUBQ_API_KEY, SUBQ_API_URL), and files what it spends in the same ModelCall tables.
//
// SubQ's concurrency limit is per API key, so this provider can hold a pool of them
// (SUBQ_API_KEYS, comma- or whitespace-separated): requests go out round-robin over the pool, and
// a key that answers "out of credit" is set aside for the next one.
import type { Usage } from "./prices"
import {
    CreditExhausted,
    ModelError,
    Transient,
    base64,
    message,
    retryAfter,
    send,
    type HttpOptions,
    type ModelRequest,
    type Provider,
    type Reply,
} from "./provider"

export interface SubquadraticOptions extends HttpOptions {
    apiKey?: string // default SUBQ_API_KEY: a pool of one
    apiKeys?: string[] // several keys, each with its own concurrency limit; default SUBQ_API_KEYS
    baseUrl?: string // default SUBQ_API_URL, else https://api.subq.ai/v1
}

// The pool a provider draws its keys from. An explicit apiKeys wins, then an explicit apiKey (a
// pool of one, as before), then the envs: SUBQ_API_KEYS is the pool, SUBQ_API_KEY the old single
// key. Keys are trimmed, empty parts dropped and duplicates removed (a repeated key would only
// round-robin onto itself and would be marked spent twice).
function keyPool(options: SubquadraticOptions): string[] {
    const split = (value: string | undefined): string[] => (value ?? "").split(/[\s,]+/).map((key) => key.trim()).filter(Boolean)
    let keys = split(process.env.SUBQ_API_KEYS)
    if (!keys.length) keys = split(process.env.SUBQ_API_KEY)
    if (options.apiKey) keys = [options.apiKey]
    if (options.apiKeys) keys = options.apiKeys
    return [...new Set(keys.map((key) => key.trim()).filter(Boolean))]
}

// The chat completions body of a request.
export function body(request: ModelRequest): Record<string, unknown> {
    const content = [
        ...(request.images ?? []).map((image) => ({
            type: "image_url",
            image_url: { url: `data:${image.mediaType};base64,${base64(image.data)}` },
        })),
        { type: "text", text: request.prompt },
    ]
    return {
        model: request.model,
        max_tokens: request.maxTokens,
        messages: [
            ...(request.system ? [{ role: "system", content: request.system }] : []),
            { role: "user", content },
        ],
        ...request.parameters,
    }
}

// A decision model's name (SubQ Snap). It answers on the decision API, not chat completions.
export const decides = (model: string): boolean => model.startsWith("subq-snap")

// The decision body of a request: its prompt is the JSON of the state to judge and the named
// questions to ask about it (snap's own contract, docs.subq.ai: Decisions API). Images go
// beside the state as base64 objects, in the order the questions name them.
export function decisionBody(request: ModelRequest): Record<string, unknown> {
    const asked = JSON.parse(request.prompt) as { state: unknown; questions: Record<string, unknown> }
    return {
        model: request.model,
        state: asked.state,
        questions: asked.questions,
        ...((request.images ?? []).length
            ? { images: request.images!.map((image) => ({ mediaType: image.mediaType, base64: base64(image.data) })) }
            : {}),
        ...request.parameters,
    }
}

function usage(reply: any): Usage {
    const usage = reply?.usage ?? {}
    return {
        inputTokens: usage.prompt_tokens ?? usage.input_tokens ?? 0,
        outputTokens: usage.completion_tokens ?? usage.output_tokens ?? 0,
        cacheWriteTokens: 0,
        cacheReadTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    }
}

function text(answer: any): string {
    // A decision's answer is its structured answers; a chat answer is its message's content.
    if (answer?.answers && typeof answer.answers === "object") return JSON.stringify(answer.answers)
    const content = answer?.choices?.[0]?.message?.content
    if (typeof content === "string") return content
    if (Array.isArray(content)) return content.map((part: any) => (typeof part === "string" ? part : String(part?.text ?? ""))).join("")
    return ""
}

// Out of credit: a 402, or the 429 OpenAI-compatible APIs use for a spent quota. A rejected key
// (401) or a forbidden route (403) never was a wait state: it fails loudly instead of pausing the
// stage for credit. 429 without the quota code is a rate limit, 5xx their side: both retried.
function classify(status: number, headers: Headers, reply: any): Error | undefined {
    if (status >= 200 && status < 300) return undefined
    // The decision API nests its errors as { detail: { error_type, message } }.
    const note = typeof reply?.detail?.message === "string" ? reply.detail.message : message(reply)
    const code = reply?.error?.code ?? reply?.error?.type ?? reply?.detail?.error_type
    if (status === 402 || code === "insufficient_quota" || code === "billing_error") return new CreditExhausted("subquadratic", note)
    if (status === 401 || status === 403) return new ModelError(`subquadratic ${status}: ${note}`, status)
    if (status === 408 || status === 409 || status === 429 || status >= 500) return new Transient(`subquadratic ${status}: ${note}`, retryAfter(headers))
    return new ModelError(`subquadratic ${status}: ${note}`, status)
}

export function subquadratic(options: SubquadraticOptions = {}): Provider {
    const baseUrl = options.baseUrl ?? process.env.SUBQ_API_URL ?? "https://api.subq.ai/v1"
    const keys = keyPool(options)
    // Keys SubQ answered "out of credit" for, for the life of this provider (a process): never
    // spend a request on them again. Only CreditExhausted marks one, never a rate limit or 5xx.
    const spent = new Set<string>()
    // Round-robin: every request starts at the next key, so concurrent calls spread over the pool.
    let next = 0

    // The next key to try, round-robin, skipping spent ones; undefined when every key is spent.
    function take(): string | undefined {
        for (let seen = 0; seen < keys.length; seen++) {
            const key = keys[next++ % keys.length]!
            if (!spent.has(key)) return key
        }
        return undefined
    }

    function headers(key: string): Record<string, string> {
        return { authorization: `Bearer ${key}`, "content-type": "application/json" }
    }

    // One request, with the next key. Credit is per key, so a key that answers out of credit is
    // set aside and the same request goes out again with the next unspent key; only when none is
    // left does CreditExhausted reach the models service (which pauses the provider). Any other
    // failure is send()'s to retry or throw, and never spends the key.
    async function post(path: string, params: Record<string, unknown>): Promise<Reply> {
        for (;;) {
            if (!keys.length) throw new ModelError("SUBQ_API_KEY is not set")
            const key = take()
            if (!key) throw new CreditExhausted("subquadratic", "every SubQ key is out of credit")
            try {
                const response = await send(`${baseUrl}${path}`, { method: "POST", headers: headers(key), body: JSON.stringify(params) }, classify, options)
                return { response, usage: usage(response) }
            } catch (error) {
                if (!(error instanceof CreditExhausted)) throw error
                spent.add(key)
            }
        }
    }

    async function complete(params: Record<string, unknown>): Promise<Reply> {
        return post("/chat/completions", params)
    }

    async function decide(params: Record<string, unknown>): Promise<Reply> {
        return post("/systemone", params)
    }

    return {
        name: "subquadratic",
        available: () => {
            if (!keys.length) return "no SUBQ_API_KEY"
            if (keys.every((key) => spent.has(key))) return "every SubQ key is out of credit"
            return null
        },
        call: (request) => (decides(request.model) ? decide(decisionBody(request)) : complete(body(request))),
        text,
        stopReason: (response: any) => (response?.answers ? "stop" : (response?.choices?.[0]?.finish_reason ?? null)),
        async probe() {
            // A probe is the credit question itself: every key is worth another try, even one
            // this process set aside earlier (the models service pauses the provider as a whole).
            spent.clear()
            // Savant reasons before it answers and the reasoning shares max_tokens, which the
            // provider wants above 16k or absent (as the chat engine asks it).
            await complete({
                model: "subq-savant-1.4",
                messages: [{ role: "user", content: "ping" }],
                max_tokens: 16_384,
            })
        },
    }
}
