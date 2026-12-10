import assert from "node:assert/strict"
import { test } from "node:test"
import { latest, readHints, readSources, scopeMode, scopeText, scoped, storedHints } from "./scope.ts"
import { blocksText, readBlocks } from "./blocks.ts"

test("references keep only the address, and the same source twice is one", () => {
    const read = readSources([
        { language: "ar", issue: "7391", position: 2, title: "a title the client made up" },
        { language: "ar", issue: "7391", position: 2 },
        { language: "ar", issue: "7391", position: 2, eId: "art_3" },
    ])
    assert.ok("sources" in read)
    assert.deepEqual(read.sources, [
        { language: "ar", issue: "7391", position: 2 },
        { language: "ar", issue: "7391", position: 2, eId: "art_3" },
    ])
})

test("a reference that cannot be read is refused with its reason", () => {
    for (const bad of [{ language: "en", issue: "1", position: 1 }, { language: "ar", issue: "", position: 1 }, { language: "ar", issue: "1", position: 1.5 }, { language: "ar", issue: "1", position: 1, eId: 'x" OR "1' }, "ar/1/1"]) {
        assert.ok("reason" in readSources([bad]), JSON.stringify(bad))
    }
    assert.ok("reason" in readSources(Array.from({ length: 13 }, (_, position) => ({ language: "ar", issue: "1", position }))))
    assert.deepEqual(readSources(undefined), { sources: [] })
})

test("hints are read whole, and an unknown or malformed one is refused, never ignored", () => {
    assert.deepEqual(readHints({ widen: true, language: "fr", type: "décret", from: "2020-01-01", to: "2021-12-31", asOf: "2021-06-30", note: "  read strictly  " }), {
        hints: { widen: true, language: "fr", type: "décret", from: "2020-01-01", to: "2021-12-31", asOf: "2021-06-30", note: "read strictly" },
    })
    assert.deepEqual(readHints({ widen: false, note: "", language: null }), { hints: {} })
    assert.ok("reason" in readHints({ scope: "corpus" }))
    assert.ok("reason" in readHints({ from: "2020-13-45" }))
    assert.ok("reason" in readHints({ from: "2021-01-01", to: "2020-01-01" }))
    assert.ok("reason" in readHints({ note: "x".repeat(501) }))
    assert.deepEqual(storedHints("nonsense"), {})
})

test("the scope is the references alone unless the professional widens it", () => {
    const sources = [{ language: "ar", issue: "7391", position: 2 }]
    assert.equal(scopeMode([], {}), "corpus")
    assert.equal(scopeMode([], { widen: true }), "corpus")
    assert.equal(scopeMode(sources, {}), "references")
    assert.equal(scopeMode(sources, { widen: true }), "first")
    assert.equal(scoped([], {}), false)
    assert.equal(scoped([], { widen: true }), false)
    assert.equal(scoped([], { language: "ar" }), true)
    assert.equal(scoped(sources, {}), true)
})

test("the last day read is the earlier of the period's end and the date the question stands at", () => {
    assert.equal(latest({}), undefined)
    assert.equal(latest({ to: "2021-12-31" }), "2021-12-31")
    assert.equal(latest({ to: "2021-12-31", asOf: "2021-06-30" }), "2021-06-30")
    assert.equal(latest({ to: "2021-01-31", asOf: "2021-06-30" }), "2021-01-31")
})

test("a scope block survives storage and flattens to words", () => {
    const sources = [{ language: "ar", issue: "7391", position: 2, title: "Décret 2.23.700", eId: "art_3", label: "Article 3" }]
    const hints = { language: "ar" as const, from: "2020-01-01", note: "read strictly" }
    const stored = readBlocks(JSON.parse(JSON.stringify([{ kind: "text", text: "What applies?" }, { kind: "scope", mode: "references", sources, hints }])))
    assert.equal(stored.length, 2)
    assert.equal(
        blocksText(stored),
        ["What applies?", "", "Scope: only the referenced sources.", "  Décret 2.23.700 — Article 3", "  hints: edition ar; published from 2020-01-01", "  note: read strictly"].join("\n"),
    )
    assert.equal(scopeText("first", [], {}), "Scope: the referenced sources first, then the corpus.")
})
