// The chat-facing shape: reading a scenario out of a question (or a model's JSON), and
// rendering an evaluation as the answer. Pure, so it runs everywhere; the solver's own tests
// live in scasp.test.ts.
import { describe, expect, test } from "bun:test"
import { readScenario, relationVocabulary, renderCase, renderEvaluation, evaluationView, termText } from "./chat"
import type { Evaluation, RuleBase } from "./types"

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
                content: {
                    kind: "atom",
                    atom: {
                        relation: "http://eurovoc.europa.eu/5314#prepareFinancialStatements",
                        args: [
                            { kind: "ind", iri: "https://example.org/acme" },
                            { kind: "ind", iri: "https://example.org/act#att_3__annex_3" },
                        ],
                    },
                },
                outcome: "proved",
                justification: {
                    rules: ["ps-1"],
                    overrides: [],
                    sources: ["#art_1"],
                    proof: ["holds_n_ps_1", "  applies_n_ps_1", "    r_prepareFinancialStatements_2('https://example.org/acme','https://example.org/act#att_3__annex_3')"],
                },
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
                justification: { rules: ["ps-3"], overrides: [], sources: [] },
            },
        ],
        missing: [{ atom: { relation: "https://example.org/revenue", args: [{ kind: "ind", iri: "https://example.org/acme" }] }, changes: "ps-3" }],
    }

    test("every verdict is grouped, named and given its why", () => {
        const text = renderEvaluation({ language: "ar", number: "7391", position: 2 }, evaluation, ["ps-3: an alternative is recorded, not carried"], {
            title: "Décret n° 2-23-700",
            date: "2025-01-23",
        })
        expect(text).toContain("Act ar/7391/2 - Décret n° 2-23-700")
        expect(text).toContain("Published 2025-01-23.")
        expect(text).toContain("Decided by the oracle engine, as of 2025-01-23.")
        expect(text).toContain("What applies (1):")
        expect(text).toContain("ps-1  [obligation] prepare financial statements (acme, annex 3) - art 1")
        expect(text).toContain("because: prepare financial statements (acme, annex 3)")
        expect(text).toContain("What does not apply (1):")
        expect(text).toContain("ps-2  [permission] the statement - art 2")
        expect(text).toContain("overridden by: ps-prohib-1")
        expect(text).toContain("Undecided (1):")
        expect(text).toContain("ps-3  [prohibition] the statement")
        expect(text).toContain("would be decided by: revenue (acme)")
        expect(text).toContain("ps-3: an alternative is recorded, not carried")
        // The solver's internals never reach the reader.
        expect(text).not.toContain("holds_n_ps_1")
    })

    test("the same answer as data: groups by outcome, raw modality, sources, why kinds", () => {
        const view = evaluationView({ language: "ar", number: "7391", position: 2 }, evaluation, ["a note"])
        expect(view.backend).toBe("oracle")
        expect(view.asOf).toBe("2025-01-23")
        expect(view.groups.map((group) => group.outcome)).toEqual(["proved", "refuted", "unknown"])
        const proved = view.groups[0]!.items[0]!
        expect(proved.norm).toBe("ps-1")
        expect(proved.modality).toBe("Obligation")
        expect(proved.content).toBe("prepare financial statements (acme, annex 3)")
        expect(proved.sources).toEqual([{ id: "#art_1", text: "art 1" }])
        expect(proved.why).toEqual([{ kind: "because", items: ["prepare financial statements (acme, annex 3)"] }])
        expect(view.groups[1]!.items[0]!.why).toEqual([{ kind: "overridden", items: ["ps-prohib-1"] }])
        expect(view.groups[2]!.items[0]!.why).toEqual([{ kind: "needs", items: ["revenue (acme)"] }])
        expect(view.notes).toEqual(["a note"])
    })

    test("a proved-apply case has no 'does not apply' noise, and an empty one says so", () => {
        const actsEverywhere = renderEvaluation({ language: "ar", number: "1", position: 0 }, { backend: "scasp", norms: [], missing: [] })
        expect(actsEverywhere).toContain("Decided by the s(CASP) engine.")
        expect(actsEverywhere).toContain("no statements the evaluator can decide")
    })
})

describe("renderCase", () => {
    test("the case is echoed in the answer's own words", () => {
        const text = renderCase({
            act: { language: "ar", number: "7391", position: 2 },
            facts: [{ relation: "https://example.org/revenue", args: [{ kind: "ind", iri: "https://example.org/acme" }, { kind: "ind", text: "500000 MAD" }] }],
            open: ["https://example.org/sector"],
        })
        expect(text).toBe("Your case:\n  revenue (acme, 500000 MAD)\n  open: sector")
        expect(renderCase({ act: { language: "ar", number: "1", position: 0 }, facts: [] })).toBe("")
    })
})

describe("relationVocabulary", () => {
    test("each relation once, with its widest arity and examples", () => {
        const base: RuleBase = {
            norms: [
                {
                    id: "n1",
                    template: "t",
                    deontic: { modality: "Obligation", content: { kind: "atom", atom: { relation: "https://example.org/keep", args: [{ kind: "var", name: "U" }] } } },
                    condition: {
                        kind: "and",
                        formulas: [
                            { kind: "atom", atom: { relation: "https://example.org/revenue", args: [{ kind: "var", name: "U" }, { kind: "ind", text: "500000 MAD" }] } },
                            {
                                kind: "neg",
                                strong: false,
                                formula: { kind: "atom", atom: { relation: "https://example.org/revenue", args: [{ kind: "var", name: "U" }, { kind: "ind", text: "100000 MAD" }] } },
                            },
                        ],
                    },
                    strength: "defeasible",
                    sources: [],
                },
            ],
            overrides: [],
            findings: [],
        }
        const vocabulary = relationVocabulary(base)
        const revenue = vocabulary.find((use) => use.relation === "https://example.org/revenue")!
        expect(revenue.arity).toBe(2)
        expect(revenue.examples).toHaveLength(2)
        expect(revenue.examples[0]).toBe("https://example.org/revenue(?U, 500000 MAD)")
        expect(vocabulary.map((use) => use.relation).sort()).toEqual(["https://example.org/keep", "https://example.org/revenue"])
    })
})

describe("termText", () => {
    test("terms read as their name or value", () => {
        expect(termText({ kind: "ind", iri: "https://example.org/acme" })).toBe("acme")
        expect(termText({ kind: "ind", iri: "https://example.org/act#att_3__annex_3" })).toBe("annex 3")
        expect(termText({ kind: "ind", text: "acme" })).toBe("acme")
        expect(termText({ kind: "data", type: "string", value: "500000 MAD" })).toBe("500000 MAD")
        expect(termText({ kind: "var", name: "U" })).toBe("U")
        expect(termText({ kind: "fun", name: "f", args: [{ kind: "data", type: "number", value: "1" }] })).toBe("f(1)")
    })
})
