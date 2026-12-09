// Hetzner's inference service (https://inference.hetzner.com/v1): the OpenAI-compatible Chat
// Completions API over the models Hetzner serves — GLM 5.3 and its flash variant (the flash also
// reads images), Kolibri 1, and BGE-M3 for embeddings (a lane of its own, not this provider's).
// Plain fetch, like the other providers here: no batch half exists on Hetzner today, so bulk work
// drains through call() — the models service keeps its cache (nothing paid twice) and
// credit-pause semantics around whichever provider serves the request.
//
//   POST /v1/chat/completions    messages (system + user, images as image_url parts)
//   GET  /v1/models             the cheap probe: billing check
//
// They are reasoning models at heart: max_tokens includes the thinking, and `reasoning_effort` (an
// OpenAI-style parameter, accepted: low | medium | high) keeps it measured.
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

export interface HetznerOptions extends HttpOptions {
    apiKey?: string // default HETZNER_KEY
    baseUrl?: string // default https://inference.hetzner.com/v1
}

// The Chat Completions body of a request.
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
        ...(request.system ? { messages: [{ role: "system", content: request.system }, { role: "user", content }] } : { messages: [{ role: "user", content }] }),
        ...request.parameters,
    }
}

function usage(reply: any): Usage {
    const usage = reply?.usage ?? {}
    return {
        inputTokens: usage.prompt_tokens ?? 0,
        outputTokens: usage.completion_tokens ?? 0,
        cacheWriteTokens: 0,
        cacheReadTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    }
}

function text(answer: any): string {
    const content = answer?.choices?.[0]?.message?.content
    if (typeof content === "string") return content
    if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : String(part?.text ?? ""))).join("")
    return ""
}

// Hetzner meters the account by model bundles: 402 means the bundle is spent — the one wait
// state. A rejected key (401) or a forbidden route (403) never was: the answer fails loudly
// instead of pausing the stage for credit — nothing at the console changes on its own.
// 429 is a rate or request limit (their documents speak of a per-minute limit), 5xx their side.
function classify(status: number, headers: Headers, reply: any): Error | undefined {
    if (status >= 200 && status < 300) return undefined
    const note = message(reply)
    if (status === 402) return new CreditExhausted("hetzner", note)
    if (status === 401 || status === 403) return new ModelError(`hetzner ${status}: ${note}`, status)
    if (status === 408 || status === 429 || status >= 500) return new Transient(`hetzner ${status}: ${note}`, retryAfter(headers))
    return new ModelError(`hetzner ${status}: ${note}`, status)
}

export function hetzner(given: HetznerOptions = {}): Provider {
    // Two tries, not six: a Hetzner that times out (minutes a try) hands its lane to the next
    // model (attempts.ts: Unreachable) instead of holding the run for half an hour.
    const options: HetznerOptions = { attempts: 2, ...given }
    const baseUrl = options.baseUrl ?? process.env.HETZNER_INFERENCE_URL ?? "https://inference.hetzner.com/v1"

    function headers(): Record<string, string> {
        const key = options.apiKey ?? process.env.HETZNER_KEY
        if (!key) throw new ModelError("HETZNER_KEY is not set")
        return { authorization: `Bearer ${key}`, "content-type": "application/json" }
    }

    return {
        name: "hetzner",
        available: () => (options.apiKey ?? process.env.HETZNER_KEY ? null : "no HETZNER_KEY"),
        call: async (request: ModelRequest) => {
            const response = await send(`${baseUrl}/chat/completions`, { method: "POST", headers: headers(), body: JSON.stringify(body(request)) }, classify, options)
            return { response, usage: usage(response) }
        },
        text,
        stopReason: (response: any) => response?.choices?.[0]?.finish_reason ?? null,
        probe: () => send(`${baseUrl}/models`, { method: "GET", headers: headers() }, classify, options).then(() => undefined),
    }
}
