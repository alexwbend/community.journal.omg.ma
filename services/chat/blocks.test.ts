// The shared message vocabulary: what a stored message keeps, and the English flattening the
// contract calls canonical.
import assert from "node:assert/strict"
import { test } from "node:test"
import { blocksText, readBlocks } from "./blocks.ts"
import type { Block } from "./blocks.ts"

const evaluation: Block = {
    kind: "evaluation",
    text: "Act ar/7391/2\nDecided by the s(CASP) engine.",
    act: { language: "ar", number: "7391", position: 2 },
    title: null,
    date: null,
    backend: "scasp",
    groups: [
        {
            outcome: "proved",
            items: [{ norm: "ps-1", modality: "Obligation", content: "keep registers", sources: [{ id: "#art_1", text: "art 1" }], why: [] }],
        },
    ],
    notes: [],
}

test("readBlocks keeps the known kinds and drops anything else", () => {
    const stored = [
        { kind: "text", text: "hello" },
        { kind: "mystery", value: 1 },
        null,
        "not a block",
        { kind: "suggestions", items: ["What next?"] },
    ]
    assert.deepEqual(readBlocks(stored), [
        { kind: "text", text: "hello" },
        { kind: "suggestions", items: ["What next?"] },
    ])
    assert.deepEqual(readBlocks(undefined), [])
    assert.deepEqual(readBlocks("text"), [])
})

test("blocksText reads prose, the evaluator's text and failures; references and suggestions are attachments", () => {
    const blocks: Block[] = [
        { kind: "text", text: "A confined answer [1].", markdown: true },
        { kind: "references", entries: [{ n: 1, language: "ar", issue: "1", position: 0, title: null, date: null }] },
        evaluation,
        { kind: "suggestions", items: ["And then?"] },
        { kind: "error", text: "the engine failed" },
    ]
    assert.equal(blocksText(blocks), "A confined answer [1].\n\nAct ar/7391/2\nDecided by the s(CASP) engine.\n\nthe engine failed")
})

test("a steer says what it waits for and what could be said", () => {
    const text = blocksText([
        { kind: "steer", reason: "facts", detail: ["annual revenues at least (acme, 500000 MAD)"], options: [{ label: "annual revenues at least", fill: "annual revenues at least " }] },
    ])
    assert.match(text, /To decide the rest, tell me:/)
    assert.match(text, /annual revenues at least \(acme, 500000 MAD\)/)
    assert.match(text, /\(e\.g\. annual revenues at least\)/)
})

test("nothing to say is an empty string, not a blank message", () => {
    assert.equal(blocksText([]), "")
    assert.equal(blocksText([{ kind: "references", entries: [] }]), "")
})
