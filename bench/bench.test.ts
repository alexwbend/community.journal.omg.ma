import assert from "node:assert/strict"
import { test } from "node:test"
import { parseOptions, sha } from "./lib"
import { mcq } from "./scorers"
import fixture from "./tasks/smoke"
import { permute } from "./transforms"

test("mcq scorer: exact set, partial credit and false-positive penalty", () => {
    const item = { id: "a", question: "q", options: ["x", "y", "z"], answers: ["x", "y"] }
    const metrics = mcq.score([
        { item, prediction: { selected: ["x", "y"] } }, // exact
        { item, prediction: { selected: ["x"] } }, // partial
        { item, prediction: { selected: ["x", "y", "z"] } }, // over-selected
        { item, prediction: { selected: [] } }, // empty
    ])
    assert.equal(metrics.n, 4)
    assert.equal(metrics.acc, 0.25)
    assert.equal(Number(metrics.f1_like_1!.toFixed(4)), 0.6167)
    assert.equal(metrics.pmpa_1, 0.5)
})

test("permutation keeps the gold valid because answers are option texts", async () => {
    const items = await fixture.load()
    const permuted = await permute(7)(fixture).load()
    assert.deepEqual(
        permuted.map((item) => [...(item.answers ?? [])].sort()),
        items.map((item) => [...(item.answers ?? [])].sort()),
    )
    for (const item of permuted) for (const answer of item.answers ?? []) assert.ok(item.options?.includes(answer))
})

test("parseOptions rejects anything that is not a JSON array of strings", () => {
    assert.deepEqual(parseOptions('["a","b"]'), ["a", "b"])
    assert.deepEqual(parseOptions("not json"), [])
    assert.deepEqual(parseOptions('{"a":1}'), [])
})

test("the config hash is stable", () => {
    assert.equal(sha("suite"), sha("suite"))
    assert.notEqual(sha("suite"), sha("suite2"))
})
