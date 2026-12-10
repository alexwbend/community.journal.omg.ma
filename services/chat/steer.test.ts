// Steering is an offer: which act, or which facts - never a guess, and never an assumed value.
import assert from "node:assert/strict"
import { test } from "node:test"
import { actSteer, factsSteer } from "./steer.ts"
import type { Evaluation, NormVerdict, Outcome } from "../../core/services/evaluate"

const verdict = (norm: string, outcome: Outcome): NormVerdict => ({
    norm,
    modality: "Obligation",
    content: { kind: "true" },
    outcome,
    justification: { rules: [norm], overrides: [], sources: [] },
})

const evaluation = (outcome: Outcome): Evaluation => ({
    backend: "oracle",
    norms: [verdict("ps-1", "proved"), verdict("ps-2", outcome)],
    missing: [
        {
            atom: {
                relation: "https://example.org/annualRevenuesExceed",
                args: [
                    { kind: "ind", iri: "https://example.org/acme" },
                    { kind: "data", type: "number", value: "1000000" },
                ],
            },
            changes: "ps-2",
        },
    ],
})

test("nothing undecided, nothing to steer", () => {
    assert.equal(factsSteer(evaluation("proved")), null)
})

test("the missing facts are named, and a chip fills the relation with no value assumed", () => {
    const steer = factsSteer(evaluation("unknown"))
    assert.ok(steer)
    assert.equal(steer.reason, "facts")
    assert.deepEqual(steer.detail, ["annual revenues exceed (acme, 1000000)"])
    assert.deepEqual(steer.options, [{ label: "annual revenues exceed - e.g. 1000000", fill: "annual revenues exceed " }])
})

test("open relations are offered too, at most three chips", () => {
    const steer = factsSteer(evaluation("unknown"), ["https://example.org/sector", "https://example.org/employees", "https://example.org/capital"])
    assert.ok(steer)
    assert.equal(steer.options.length, 3)
    assert.equal(steer.options[1]!.fill, "sector ")
})

test("an unclear act is a question with the acts' titles, and a re-ask that keeps the case", () => {
    const steer = actSteer(
        [
            { language: "ar", number: "7391", position: 2 },
            { language: "ar", number: "7567", position: 10 },
        ],
        [
            { act: { language: "ar", number: "7391", position: 2 }, title: "Décret n° 2-23-700" },
            { act: { language: "ar", number: "7567", position: 10 }, title: null },
        ],
    )
    assert.equal(steer.reason, "act")
    assert.deepEqual(steer.options, [
        { label: "Décret n° 2-23-700", send: "Apply act ar/7391/2 to my case." },
        { label: "ar/7567/10", send: "Apply act ar/7567/10 to my case." },
    ])
})
