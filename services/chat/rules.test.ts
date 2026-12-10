// The shape of what the extraction may answer: a case, a case with candidate acts, or no case.
import assert from "node:assert/strict"
import { test } from "node:test"

// The module reaches the model client, which refuses to exist without rails; the parser needs none.
process.env.SUBQ_API_KEY ??= "test"
const { caseSource, confine, readCaseAnswer } = await import("./rules.ts")

test("a case is the scenario reader's request", () => {
    const reading = readCaseAnswer(
        JSON.stringify({
            act: { language: "ar", number: "7391", position: 2 },
            facts: [{ relation: "https://example.org/revenue", args: ["500000 MAD"] }],
            open: ["https://example.org/sector"],
        }),
    )
    assert.equal(reading.kind, "case")
    if (reading.kind !== "case") return
    assert.deepEqual(reading.request.act, { language: "ar", number: "7391", position: 2 })
    assert.deepEqual(reading.request.facts[0]!.args, [{ kind: "ind", text: "500000 MAD" }])
    assert.deepEqual(reading.request.open, ["https://example.org/sector"])
})

test("a case without an act keeps its candidates, and only the well-formed ones", () => {
    const reading = readCaseAnswer(
        JSON.stringify({
            act: null,
            candidates: [
                { language: "ar", number: "7391", position: 2 },
                { language: "ar" },
                { language: "ar", number: "7567", position: 10 },
            ],
        }),
    )
    assert.deepEqual(reading, {
        kind: "ambiguous",
        candidates: [
            { language: "ar", number: "7391", position: 2 },
            { language: "ar", number: "7567", position: 10 },
        ],
    })
})

test("no act and no candidate is no case; a malformed case is no case", () => {
    assert.deepEqual(readCaseAnswer('{"act": null}'), { kind: "none" })
    assert.deepEqual(readCaseAnswer('{"act": null, "candidates": []}'), { kind: "none" })
    assert.deepEqual(readCaseAnswer('{"act": {"language": "ar"}}'), { kind: "none" })
    assert.deepEqual(readCaseAnswer("not json"), { kind: "none" })
    assert.deepEqual(readCaseAnswer('```json\n{"act": null}\n```'), { kind: "none" })
})

test("a reading is held to the acts that have a companion", () => {
    const companions = [{ act: { language: "ar", number: "7391", position: 2 }, title: null, date: null, relations: [] }];
    const known = { language: "ar", number: "7391", position: 2 };
    const unknown = { language: "fr", number: "1", position: 0 };
    assert.deepEqual(confine({ kind: "case", request: { act: known, facts: [] } }, companions).kind, "case");
    assert.deepEqual(confine({ kind: "case", request: { act: unknown, facts: [] } }, companions), { kind: "none" });
    assert.deepEqual(confine({ kind: "ambiguous", candidates: [unknown, known] }, companions), { kind: "ambiguous", candidates: [known] });
    assert.deepEqual(confine({ kind: "ambiguous", candidates: [unknown] }, companions), { kind: "none" });
});

test("a case written back for the model reads as the same case", () => {
    const raw = JSON.stringify({
        act: { language: "ar", number: "7391", position: 2 },
        facts: [{ relation: "https://example.org/v#annualRevenues", args: ["acme", 600000, "https://example.org/v#sme", { type: "date", value: "2026-01-01" }] }],
        asOf: "2026-01-01",
        open: ["https://example.org/v#employees"],
    });
    const reading = readCaseAnswer(raw);
    assert.equal(reading.kind, "case");
    if (reading.kind !== "case") return;
    assert.deepEqual(readCaseAnswer(JSON.stringify(caseSource(reading.request))), reading);
});
