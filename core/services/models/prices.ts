// The models core may call, which provider serves each, and what each costs: USD per million
// tokens (MTok). A model must be listed here to be called, so a typo in a stage never reaches a
// paid API, and every call's cost can be counted against MODEL_BUDGET_USD.
//
// Sources, read on 2026-12-01:
//   Anthropic   https://platform.claude.com/docs/en/about-claude/pricing (model pricing, batch
//               processing: half price on input and output, combinable with prompt caching)
//   OpenRouter  https://openrouter.ai/api/v1/models (the `pricing` of each slug, USD per token)
//
// OpenRouter reports what it charged in each response (`usage.cost`); that figure is used when
// present, and the rates below only when it is missing. Anthropic reports tokens only, so its
// rates here are what the cache and the budget count. Check them when a price changes.

export type ProviderName = "anthropic" | "openrouter" | (string & {})

// USD per MTok.
export interface Rates {
    input: number
    output: number
    cacheWrite?: number // prompt cache writes (Anthropic: 5-minute writes)
    cacheRead?: number // prompt cache hits
}

export interface Price extends Rates {
    provider: ProviderName
    // Higher rates for long prompts: the last tier whose `above` the prompt's input tokens
    // exceed applies to the whole request.
    tiers?: (Rates & { above: number })[]
    // Multiplier for requests sent through the provider's Batch API.
    batch?: number
}

export const PRICES: Record<string, Price> = {
    // Conversion to Akoma Ntoso: Sonnet first, Opus for what Sonnet gets wrong.
    "claude-sonnet-5-5": { provider: "anthropic", input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1, batch: 0.5 },
    "claude-opus-5-5": { provider: "anthropic", input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2, batch: 0.5 },
    // Also the probe that checks whether Anthropic credit is back.
    "claude-haiku-5-5": {
        provider: "anthropic",
        input: 0.1,
        output: 0.5,
        cacheWrite: 0.125,
        cacheRead: 0.01,
        tiers: [{ above: 100_000, input: 0.5, output: 2.5, cacheWrite: 0.625, cacheRead: 0.05 }],
        batch: 0.5,
    },

    // Vision (scanned indexes, page transcription), through OpenRouter. Qwen is also the probe.
    "qwen/qwen3.7-flash": {
        provider: "openrouter",
        input: 0.03,
        output: 0.13,
        cacheWrite: 0.038,
        cacheRead: 0.006,
        tiers: [
            { above: 31_999, input: 0.1, output: 0.4, cacheWrite: 0.125, cacheRead: 0.02 },
            { above: 255_999, input: 0.2, output: 0.8, cacheWrite: 0.25, cacheRead: 0.04 },
        ],
    },
    "google/gemini-3.8-flash": { provider: "openrouter", input: 0.825, output: 4.125, cacheWrite: 0.0417, cacheRead: 0.0825 },
}

// Tokens of one response. `inputTokens` counts the whole prompt, cache reads and writes included.
export interface Usage {
    inputTokens: number
    outputTokens: number
    cacheWriteTokens?: number
    cacheReadTokens?: number
    costUsd?: number // what the provider says it charged, when it says
}

// What a response cost, in USD.
export function cost(price: Price, usage: Usage, options: { batch?: boolean } = {}): number {
    if (usage.costUsd !== undefined) return usage.costUsd
    let rates: Rates = price
    for (const tier of price.tiers ?? []) if (usage.inputTokens > tier.above) rates = tier
    const cacheWrite = usage.cacheWriteTokens ?? 0
    const cacheRead = usage.cacheReadTokens ?? 0
    const uncached = Math.max(0, usage.inputTokens - cacheWrite - cacheRead)
    const total =
        uncached * rates.input +
        cacheWrite * (rates.cacheWrite ?? rates.input) +
        cacheRead * (rates.cacheRead ?? rates.input) +
        usage.outputTokens * rates.output
    return (total / 1_000_000) * (options.batch ? (price.batch ?? 1) : 1)
}
