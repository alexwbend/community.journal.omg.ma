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
        return JSON.stringify(ranked.slice(0, 2).map(({ option }) => option))
    },
}

// An OpenAI-compatible chat endpoint for real runs; not exercised by the test suite
// (no key or network there), so it is marked untested rather than claimed working.
export function http(options: { baseUrl: string; apiKey: string; model: string }): ModelAdapter {
    return {
        id: `http:${options.model}`,
        async call(prompt) {
            const response = await fetch(`${options.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
                method: "POST",
                headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
                body: JSON.stringify({ model: options.model, messages: [{ role: "user", content: prompt }], temperature: 0 }),
            })
            if (!response.ok) throw new Error(`model ${options.model}: HTTP ${response.status} ${await response.text()}`)
            const body = (await response.json()) as { choices?: { message?: { content?: string } }[] }
            return body.choices?.[0]?.message?.content ?? ""
        },
    }
}
