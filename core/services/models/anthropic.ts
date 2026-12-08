// Anthropic: the Messages API for single calls, the Message Batches API (half price) for bulk work.
// Plain fetch against the documented HTTP API: core needs four endpoints, and owning the retry
// and credit handling (provider.ts) matters more here than the SDK's conveniences.
//
//   POST /v1/messages                       one message
//   POST /v1/messages/batches               create a batch: { requests: [{ custom_id, params }] }
//   GET  /v1/messages/batches/{id}          processing_status: in_progress | canceling | ended
//   GET  /v1/messages/batches/{id}/results  JSONL: { custom_id, result: { type, message | error } }
//
// https://platform.claude.com/docs/en/build-with-claude/batch-processing,
// https://platform.claude.com/docs/en/api/errors, https://platform.claude.com/docs/en/api/rate-limits
import type { Usage } from "./prices"
import {
    CreditExhausted,
    ModelError,
    Transient,
    base64,
    message,
    retryAfter,
    send,
    type BatchApi,
    type BatchResult,
    type HttpOptions,
    type ModelRequest,
    type Provider,
    type Reply,
} from "./provider"

const VERSION = "2026-10-21"
const PROBE_MODEL = "claude-haiku-5-5"

export interface AnthropicOptions extends HttpOptions {
    apiKey?: string // default ANTHROPIC_API_KEY
    baseUrl?: string // default https://api.anthropic.com
}

// The Messages API body of a request.
export function body(request: ModelRequest): Record<string, unknown> {
    const images = (request.images ?? []).map((image) => ({
        type: "image",
        source: { type: "base64", media_type: image.mediaType, data: base64(image.data) },
    }))
    return {
        model: request.model,
        max_tokens: request.maxTokens,
        ...(request.system ? { system: request.system } : {}),
        // Images before the text that refers to them, as Anthropic recommends.
        messages: [{ role: "user", content: [...images, { type: "text", text: request.prompt }] }],
        ...request.parameters,
    }
}

function usage(message: any): Usage {
    const usage = message?.usage ?? {}
    const cacheWriteTokens = usage.cache_creation_input_tokens ?? 0
    const cacheReadTokens = usage.cache_read_input_tokens ?? 0
    return {
        inputTokens: (usage.input_tokens ?? 0) + cacheWriteTokens + cacheReadTokens,
        outputTokens: usage.output_tokens ?? 0,
        cacheWriteTokens,
        cacheReadTokens,
    }
}

// Out of credit: a 400 whose message mentions the credit balance ("Your credit balance is too low
// to access the Anthropic API"), a 402 billing_error, or the 429 of a reached monthly spend cap
// (no retry-after; access resumes next month or when the cap is raised).
function classify(status: number, headers: Headers, body: any): Error | undefined {
    if (status >= 200 && status < 300) return undefined
    const type = body?.error?.type
    const text = message(body)
    if (status === 400 && /credit balance/i.test(text)) return new CreditExhausted("anthropic", text)
    if (status === 402 || type === "billing_error") return new CreditExhausted("anthropic", text)
    if (status === 429 && body?.error?.details?.error_code === "enforced_spend_limit_reached")
        return new CreditExhausted("anthropic", text)
    if (headers.get("x-should-retry") === "false") return new ModelError(`anthropic ${status}: ${text}`, status)
    if (status === 408 || status === 409 || status === 429 || status >= 500)
        return new Transient(`anthropic ${status}: ${text}`, retryAfter(headers))
    return new ModelError(`anthropic ${status}: ${text}`, status)
}

export function anthropic(options: AnthropicOptions = {}): Provider {
    const baseUrl = options.baseUrl ?? "https://api.anthropic.com"

    function headers(): Record<string, string> {
        const key = options.apiKey ?? process.env.ANTHROPIC_API_KEY
        if (!key) throw new ModelError("ANTHROPIC_API_KEY is not set")
        return { "x-api-key": key, "anthropic-version": VERSION, "content-type": "application/json" }
    }

    async function messages(params: Record<string, unknown>): Promise<Reply> {
        const response = await send(`${baseUrl}/v1/messages`, { method: "POST", headers: headers(), body: JSON.stringify(params) }, classify, options)
        return { response, usage: usage(response) }
    }

    const batches: BatchApi = {
        maxItems: 100_000,
        maxBytes: 200 * 1024 * 1024, // the API's limit is 256 MB; requests are measured approximately
        async submit(items) {
            const requests = items.map((item) => ({ custom_id: item.customId, params: body(item.request) }))
            const batch = await send(
                `${baseUrl}/v1/messages/batches`,
                { method: "POST", headers: headers(), body: JSON.stringify({ requests }) },
                classify,
                { ...options, timeoutMs: options.timeoutMs ?? 30 * 60_000, idempotent: false },
            )
            if (typeof batch?.id !== "string") throw new ModelError(`anthropic: batch created without an id: ${JSON.stringify(batch)}`)
            return batch.id
        },
        async ended(id) {
            const batch = await send(`${baseUrl}/v1/messages/batches/${id}`, { headers: headers() }, classify, options)
            return batch?.processing_status === "ended"
        },
        async *results(id): AsyncIterable<BatchResult> {
            const response = await send(`${baseUrl}/v1/messages/batches/${id}/results`, { headers: headers() }, classify, {
                ...options,
                timeoutMs: options.timeoutMs ?? 60 * 60_000,
                raw: true,
            })
            for await (const line of lines(response)) {
                const entry = JSON.parse(line)
                const result = entry.result ?? {}
                if (result.type === "succeeded") {
                    yield { customId: entry.custom_id, type: "succeeded", response: result.message, usage: usage(result.message) }
                } else if (result.type === "errored") {
                    const error = result.error?.error ?? result.error
                    const text = `${error?.type ?? "error"}: ${error?.message ?? JSON.stringify(result.error)}`
                    // A request refused for lack of credit is not the item's fault: it does not use a try.
                    const credit = error?.type === "billing_error" || /credit balance/i.test(text)
                    yield { customId: entry.custom_id, type: credit ? "skipped" : "errored", error: text }
                } else {
                    yield { customId: entry.custom_id, type: "skipped", error: String(result.type ?? "no result") }
                }
            }
        },
    }

    return {
        name: "anthropic",
        available: () => (options.apiKey ?? process.env.ANTHROPIC_API_KEY ? null : "no ANTHROPIC_API_KEY"),
        call: (request) => messages(body(request)),
        text(response: any) {
            return (response?.content ?? [])
                .filter((block: any) => block?.type === "text")
                .map((block: any) => block.text)
                .join("")
        },
        stopReason: (response: any) => response?.stop_reason ?? null,
        async probe() {
            await messages({ model: PROBE_MODEL, max_tokens: 16, messages: [{ role: "user", content: "ping" }] })
        },
        batches,
    }
}

// The lines of a streamed response body.
async function* lines(response: Response): AsyncIterable<string> {
    const decoder = new TextDecoder()
    let buffered = ""
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        buffered += decoder.decode(chunk, { stream: true })
        let newline: number
        while ((newline = buffered.indexOf("\n")) >= 0) {
            const line = buffered.slice(0, newline).trim()
            buffered = buffered.slice(newline + 1)
            if (line) yield line
        }
    }
    buffered += decoder.decode()
    if (buffered.trim()) yield buffered.trim()
}
