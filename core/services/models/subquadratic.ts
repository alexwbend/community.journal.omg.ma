// SubQ's inference (https://api.subq.ai/v1): the OpenAI-compatible Chat Completions API over
// Savant 1.4 (prices.ts). It reasons before it answers, and the reasoning is billed as output
// but never returned as content. No batch API today, so bulk work drains through call(), as on
// Hetzner: the models service keeps its cache and credit-pause semantics around it.
//
//   POST /v1/chat/completions   messages (system + user, images as image_url parts)
//
// The chat engine (services/chat/model.ts) speaks to the same endpoint with the same envs
// (SUBQ_API_KEY, SUBQ_API_URL), and files what it spends in the same ModelCall tables.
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
    apiKey?: string // default SUBQ_API_KEY
    baseUrl?: string // default SUBQ_API_URL, else https://api.subq.ai/v1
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

    function headers(): Record<string, string> {
        const key = options.apiKey ?? process.env.SUBQ_API_KEY
        if (!key) throw new ModelError("SUBQ_API_KEY is not set")
        return { authorization: `Bearer ${key}`, "content-type": "application/json" }
    }

    async function complete(params: Record<string, unknown>): Promise<Reply> {
        const response = await send(`${baseUrl}/chat/completions`, { method: "POST", headers: headers(), body: JSON.stringify(params) }, classify, options)
        return { response, usage: usage(response) }
    }

    async function decide(params: Record<string, unknown>): Promise<Reply> {
        const response = await send(`${baseUrl}/systemone`, { method: "POST", headers: headers(), body: JSON.stringify(params) }, classify, options)
        return { response, usage: usage(response) }
    }

    return {
        name: "subquadratic",
        available: () => (options.apiKey ?? process.env.SUBQ_API_KEY ? null : "no SUBQ_API_KEY"),
        call: (request) => (decides(request.model) ? decide(decisionBody(request)) : complete(body(request))),
        text,
        stopReason: (response: any) => (response?.answers ? "stop" : (response?.choices?.[0]?.finish_reason ?? null)),
        async probe() {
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
