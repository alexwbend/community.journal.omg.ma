// The chat-facing shape: reading a scenario out of a question, and rendering an evaluation as
// the answer. Pure, so it runs everywhere; the solver's own tests live in scasp.test.ts.
import { describe, expect, test } from "bun:test"
import { readScenario, renderEvaluation, termText } from "./chat"
import type { Evaluation } from "./types"

const block = (value: unknown): string => "Which norms apply?\n\n```json\n" + JSON.stringify(value, null, 2) + "\n```\n"

describe("readScenario", () => {
    test("a question without a block is an ordinary question", () => {
        expect(readScenario("What does article 3 say about accounting?")).toEqual({ kind: "none" })
        expect(readScenario("```\nnot json\n```")).toEqual({ kind: "none" })
        expect(readScenario('```json\n{"other": 1}\n```')).toEqual({ kind: "none" })
    })

    test("a block with an act is a scenario, its terms in every shape", () => {
        const reading = readScenario(
            block({
                act: { language: "ar", number: "7391", position: 2 },
                facts: [
                    { relation: "https://example.org/company", args: ["https://example.org/acme", "acme"] },
                    { relation: "https://example.org/revenue", args: [{ type: "string", value: "500000 MAD" }, 12] },
                    { relation: "https://example.org/period", args: [{ fun: "https://example.org/days", args: [30] }] },
                ],
                asOf: "2025-01-23",
                open: ["https://example.org/revenue"],
            }),
        )
        expect(reading.kind).toBe("scenario")
        if (reading.kind !== "scenario") return
        expect(reading.request.act).toEqual({ language: "ar", number: "7391", position: 2 })
        expect(reading.request.asOf).toBe("2025-01-23")
        expect(reading.request.open).toEqual(["https://example.org/revenue"])
        expect(reading.request.facts[0]!.args).toEqual([
            { kind: "ind", iri: "https://example.org/acme" },
            { kind: "ind", text: "acme" },
        ])
        expect(reading.request.facts[1]!.args).toEqual([
            { kind: "data", type: "string", value: "500000 MAD" },
            { kind: "data", type: "number", value: "12" },
        ])
        expect(reading.request.facts[2]!.args).toEqual([{ kind: "fun", name: "https://example.org/days", args: [{ kind: "data", type: "number", value: "30" }] }])
    })

    test("a malformed scenario is said, not ignored", () => {
        expect(readScenario(block({ act: { language: "ar" } }))).toMatchObject({ kind: "invalid", reason: expect.stringContaining("act.number") })
        expect(readScenario(block({ act: { language: "ar", number: "1", position: 0 }, facts: [{ relation: "r", args: [{ var: "X" }] }] }))).toMatchObject({
            kind: "invalid",
            reason: expect.stringContaining("ground"),
        })
        expect(readScenario(block({ act: { language: "ar", number: "1", position: 0 }, asOf: "yesterday" }))).toMatchObject({
            kind: "invalid",
            reason: expect.stringContaining("asOf"),
        })
    })
})

describe("renderEvaluation", () => {
    const evaluation: Evaluation = {
        backend: "oracle",
        asOf: "2025-01-23",
        norms: [
            {
                norm: "ps-1",
                modality: "Obligation",
                content: { kind: "true" },
                outcome: "proved",
                justification: { rules: ["ps-1"], overrides: [], sources: ["#art_1"], proof: ["holds_n_ps_1", "  applies_n_ps_1"] },
            },
            {
                norm: "ps-2",
                modality: "Permission",
                content: { kind: "true" },
                outcome: "refuted",
                justification: { rules: ["ps-2"], overrides: ["ps-prohib-1->ps-2"], sources: ["#art_2"] },
            },
            {
                norm: "ps-3",
                modality: "Prohibition",
                content: { kind: "true" },
                outcome: "unknown",
                justification: { rules: ["ps-3"], overrides: [], sources: ["#art_3"] },
            },
        ],
        missing: [{ atom: { relation: "https://example.org/revenue", args: [{ kind: "ind", iri: "https://example.org/acme" }] }, changes: "ps-3" }],
    }

    test("every verdict carries its outcome, sources, overrides, proof and deciding fact", () => {
        const text = renderEvaluation({ language: "ar", number: "7391", position: 2 }, evaluation, ["ps-3: an alternative is recorded, not carried"])
        expect(text).toContain("ar/7391/2")
        expect(text).toContain("oracle backend as of 2025-01-23")
        expect(text).toContain("ps-1 (obligation): proved")
        expect(text).toContain("sources: #art_1")
        expect(text).toContain("holds_n_ps_1")
        expect(text).toContain("ps-2 (permission): refuted")
        expect(text).toContain("overrides applied: ps-prohib-1->ps-2")
        expect(text).toContain("ps-3 (prohibition): unknown")
        expect(text).toContain("would be decided by:")
        expect(text).toContain("revenue(https://example.org/acme)")
        expect(text).toContain("ps-3: an alternative is recorded, not carried")
    })

    test("terms read as their name or value", () => {
        expect(termText({ kind: "ind", iri: "https://example.org/acme" })).toBe("https://example.org/acme")
        expect(termText({ kind: "ind", text: "acme" })).toBe("acme")
        expect(termText({ kind: "data", type: "string", value: "500000 MAD" })).toBe("500000 MAD")
        expect(termText({ kind: "var", name: "U" })).toBe("U")
        expect(termText({ kind: "fun", name: "f", args: [{ kind: "data", type: "number", value: "1" }] })).toBe("f(1)")
    })
})
