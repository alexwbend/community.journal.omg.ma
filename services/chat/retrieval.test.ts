import assert from "node:assert/strict";
import { test } from "node:test";
import type { Passage } from "./retrieval.ts";

// The module reaches the database client, which is only built here, never connected.
const { around, citedNumbers } = await import("./retrieval.ts");

const passage = (issue: string): Passage => ({ kind: "entry", language: "ar", issue, position: 1, title: null, date: null, text: "" });

test("references are the passages the answer cites, under the numbers it cited", () => {
    const passages = [passage("1"), passage("2"), passage("3")];
    assert.deepEqual(citedNumbers("As [3] says, and [1]; [9] is not a passage.", passages).map(({ n, passage }) => [n, passage.issue]), [[1, "1"], [3, "3"]]);
});

test("an answer that cites nothing has no references", () => {
    assert.deepEqual(citedNumbers("The corpus does not hold it.", [passage("1"), passage("2")]), []);
});

test("a long text is shown around the words that found it", () => {
    const text = `${"a".repeat(5000)} الصفقات العمومية ${"b".repeat(5000)}`;
    const shown = around(text, "الصفقات", 3000);
    assert.equal(shown.length, 3000);
    assert.ok(shown.includes("الصفقات العمومية"));
    // No match in the text (the title matched): the passage starts where the text does.
    assert.equal(around(text, "absent", 10), "aaaaaaaaaa");
});
