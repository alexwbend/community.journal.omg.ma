// The lanes' rules (lanes.ts), with no database and no provider.
//
//   bun test services/models/lanes.test.ts
import { expect, test } from "bun:test"
import { LANES, laneModels, type Lane } from "./lanes"
import { PRICES, type Price } from "./prices"

const prices: Record<string, Price> = {
    seeing: { provider: "a", images: true, input: 1, output: 4 },
    "seeing-dear": { provider: "b", images: true, input: 1, output: 40 },
    blind: { provider: "b", input: 1, output: 1 },
}

test("a lane's models come in order, each once", () => {
    const lanes: Record<string, Lane> = { work: { models: ["blind", "seeing", "blind"] } }
    expect(laneModels("work", prices, lanes, {})).toEqual(["blind", "seeing"])
})

test("MODELS_<LANE> replaces the list; the legacy dial goes first", () => {
    const lanes: Record<string, Lane> = { "the-work": { models: ["blind", "seeing"], legacy: "OLD_MODEL" } }
    expect(laneModels("the-work", prices, lanes, { MODELS_THE_WORK: " seeing ,blind" })).toEqual(["seeing", "blind"])
    expect(laneModels("the-work", prices, lanes, { OLD_MODEL: "seeing" })).toEqual(["seeing", "blind"])
})

test("a lane sending images refuses a model that does not read them", () => {
    const lanes: Record<string, Lane> = { vision: { models: ["seeing", "blind"], images: true } }
    expect(() => laneModels("vision", prices, lanes, {})).toThrow("does not read")
})

test("an unknown model or lane is configuration, and throws", () => {
    expect(() => laneModels("work", prices, { work: { models: ["typo"] } }, {})).toThrow("unknown model typo")
    expect(() => laneModels("nowhere", prices, {}, {})).toThrow("unknown model lane")
})

test("a stand-in over the ceiling is dropped; the first model is exempt", () => {
    const lanes: Record<string, Lane> = {
        cheap: { models: ["seeing", "seeing-dear"], images: true, ceiling: 10 },
        chosen: { models: ["seeing-dear", "seeing"], images: true, ceiling: 10 },
    }
    expect(laneModels("cheap", prices, lanes, {})).toEqual(["seeing"])
    expect(laneModels("chosen", prices, lanes, {})).toEqual(["seeing-dear", "seeing"])
})

test("fallback: false keeps the first model only", () => {
    expect(laneModels("strict", prices, { strict: { models: ["blind", "seeing"], fallback: false } }, {})).toEqual(["blind"])
})

test("every shipped lane holds under the shipped prices", () => {
    for (const name of Object.keys(LANES)) expect(laneModels(name, PRICES, LANES, {}).length).toBeGreaterThan(0)
    // Vision stands Gemini and Sonnet in behind Savant; Opus is over its ceiling.
    expect(laneModels("vision", PRICES, LANES, {})).toEqual(["subq-savant-1.4", "google/gemini-3.8-flash", "claude-sonnet-5-5"])
})
