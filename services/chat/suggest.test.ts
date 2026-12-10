// Suggestions are offers: the parser keeps only short, distinct, single-line questions.
import assert from "node:assert/strict"
import { test } from "node:test"

// The module reaches the model client, which refuses to exist without rails; the parser needs none.
process.env.SUBQ_API_KEY ??= "test"
const { parseSuggestions } = await import("./suggest.ts")

test("the array is read out of prose and fences, trimmed of quotes", () => {
    assert.deepEqual(
        parseSuggestions('```json\n["What does article 3 say?", "Which rules apply to a company with 500000 MAD?"]\n```'),
        ["What does article 3 say?", "Which rules apply to a company with 500000 MAD?"],
    )
    assert.deepEqual(parseSuggestions('Here: ["  \\"Quelle est la   règle ?\\"  "]'), ["Quelle est la règle ?"])
})

test("at most three, no duplicates, no empty lines", () => {
    const items = parseSuggestions('["One question here", "One question here", "", "Another question there", "A third question?", "A fourth question!"]')
    assert.deepEqual(items, ["One question here", "Another question there", "A third question?"])
})

test("anything that is not a list of short strings is no suggestion", () => {
    assert.deepEqual(parseSuggestions("no json here"), [])
    assert.deepEqual(parseSuggestions('{"items": ["question?"]}'), [])
    assert.deepEqual(parseSuggestions('["short", 42, null, "' + "x".repeat(200) + '"]'), [])
})
