// Model adapters: the only part of the bench that talks to a model.
import type { ModelAdapter } from "./lib"

// Deterministic stand-in for tests and dry suites: picks the two options sharing the
// most words with the prompt. Deliberately imperfect, so metrics are not all 1.
export const mock: ModelAdapter = {
    id: "mock",
    async call(prompt, item) {
        const words = new Set(prompt.toLowerCase().split(/\W+/).filter((word) => word.length > 2))
        const ranked = (item.options ?? [])
            .map((option) => ({ option, score: option.toLowerCase().split(/\W+/).filter((word) => words.has(word)).length }))
            .sort((one, other) => other.score - one.score)
        return { text: JSON.stringify(ranked.slice(0, 2).map(({ option }) => option)) }
    },
}

// SubQ's OpenAI-compatible endpoint (api.subq.ai): the deployment's key arrives as
// SUBQ_API_KEY, never in the image; SUBQ_MODEL picks the model (savant by default).
export function subq(options: { apiKey?: string; baseUrl?: string; model?: string } = {}): ModelAdapter {
    const apiKey = options.apiKey ?? process.env.SUBQ_API_KEY
    if (!apiKey) throw new Error("the subq adapter needs SUBQ_API_KEY")
    // SubQ only accepts temperature 1 (it refuses 0), so the run is not greedy.
    return http({
        baseUrl: options.baseUrl ?? process.env.SUBQ_BASE_URL ?? "https://api.subq.ai/v1",
        apiKey,
        model: options.model ?? process.env.SUBQ_MODEL ?? "subq-savant-1.4",
        temperature: 1,
    })
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A concurrent run meets rate limits and transient 5xx: retry those a few times,
// honoring Retry-After, instead of burning the item as a permanent failure.
export async function send(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, init)
        const transient = response.status === 429 || response.status >= 500
        if (!transient || attempt === 4) return response
        const retryAfter = Number(response.headers.get("retry-after"))
        await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt)
    }
}

// An OpenAI-compatible chat endpoint for real runs; not exercised by the test suite
// (no key or network there), so it is marked untested rather than claimed working.
export function http(options: { baseUrl: string; apiKey: string; model: string; temperature?: number }): ModelAdapter {
    return {
        id: `http:${options.model}`,
        async call(prompt) {
            const response = await send(`${options.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
                method: "POST",
                headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
                body: JSON.stringify({ model: options.model, messages: [{ role: "user", content: prompt }], temperature: options.temperature ?? 0 }),
            })
            if (!response.ok) throw new Error(`model ${options.model}: HTTP ${response.status} ${await response.text()}`)
            const body = (await response.json()) as { choices?: { message?: { content?: string } }[]; usage?: Record<string, number> }
            return { text: body.choices?.[0]?.message?.content ?? "", usage: body.usage }
        },
    }
}
