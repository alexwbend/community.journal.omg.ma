// OpenRouter: OpenAI-compatible chat completions, images sent as data URLs. Used for vision
// (Qwen, Gemini). Plain fetch, like anthropic.ts.
//
//   POST /api/v1/chat/completions   { model, messages, max_completion_tokens }
//
// Every response carries `usage.cost`, what OpenRouter charged in USD, which the cache keeps.
// OpenRouter also has a Batch API, but it takes images only as public URLs, not base64, and the
// page images are private (R2): calls go one by one, which stages run several at a time.
//
// https://openrouter.ai/docs/api/api-reference/chat/send-chat-completion-request.md,
// https://openrouter.ai/docs/api_reference/errors-and-debugging.md,
// https://openrouter.ai/docs/api_reference/limits.md (Handling 402 errors)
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

const PROBE_MODEL = "qwen/qwen3.7-flash"

export interface OpenRouterOptions extends HttpOptions {
    apiKey?: string // default OPENROUTER_API_KEY
    baseUrl?: string // default https://openrouter.ai/api/v1
}

// The chat completions body of a request. OpenRouter advises the text first, then the images.
export function body(request: ModelRequest): Record<string, unknown> {
    const images = (request.images ?? []).map((image) => ({
        type: "image_url",
        image_url: { url: `data:${image.mediaType};base64,${base64(image.data)}` },
    }))
    return {
        model: request.model,
        messages: [
            ...(request.system ? [{ role: "system", content: request.system }] : []),
            { role: "user", content: [{ type: "text", text: request.prompt }, ...images] },
        ],
        max_completion_tokens: request.maxTokens,
        ...request.parameters,
    }
}

function usage(response: any): Usage {
    const usage = response?.usage ?? {}
    return {
        inputTokens: usage.prompt_tokens ?? 0,
        outputTokens: usage.completion_tokens ?? 0,
        cacheReadTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
        cacheWriteTokens: usage.prompt_tokens_details?.cache_write_tokens ?? 0,
        ...(typeof usage.cost === "number" ? { costUsd: usage.cost } : {}),
    }
}

// Out of credit: a 402, unless it is the in-flight budget (too many requests running at once),
// which comes with a retry-after and clears by itself. A 200 can still carry an error raised
// during generation, which is retried.
function classify(status: number, headers: Headers, body: any): Error | undefined {
    const text = message(body)
    if (status >= 200 && status < 300) {
        const error = body?.error ?? body?.choices?.[0]?.error
        return error ? new Transient(`openrouter: ${error.message ?? JSON.stringify(error)}`) : undefined
    }
    if (status === 402) {
        const wait = retryAfter(headers)
        if (body?.error?.metadata?.limit_source === "openrouter_in_flight_budget" && wait !== undefined)
            return new Transient(`openrouter 402: ${text}`, wait)
        return new CreditExhausted("openrouter", text)
    }
    if (status === 408 || status === 429 || status >= 500) return new Transient(`openrouter ${status}: ${text}`, retryAfter(headers))
    return new ModelError(`openrouter ${status}: ${text}`, status)
}

export function openrouter(options: OpenRouterOptions = {}): Provider {
    const baseUrl = options.baseUrl ?? "https://openrouter.ai/api/v1"

    async function complete(params: Record<string, unknown>): Promise<Reply> {
        const key = options.apiKey ?? process.env.OPENROUTER_API_KEY
        if (!key) throw new ModelError("OPENROUTER_API_KEY is not set")
        const response = await send(
            `${baseUrl}/chat/completions`,
            {
                method: "POST",
                headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
                body: JSON.stringify(params),
            },
            classify,
            options,
        )
        return { response, usage: usage(response) }
    }

    return {
        name: "openrouter",
        available: () => (options.apiKey ?? process.env.OPENROUTER_API_KEY ? null : "no OPENROUTER_API_KEY"),
        call: (request) => complete(body(request)),
        text(response: any) {
            const content = response?.choices?.[0]?.message?.content
            if (typeof content === "string") return content
            if (Array.isArray(content)) return content.map((part: any) => part?.text ?? "").join("")
            return ""
        },
        stopReason: (response: any) => response?.choices?.[0]?.finish_reason ?? null,
        async probe() {
            // Some providers refuse fewer than 16 output tokens.
            await complete({ model: PROBE_MODEL, messages: [{ role: "user", content: "ping" }], max_completion_tokens: 16 })
        },
    }
}
