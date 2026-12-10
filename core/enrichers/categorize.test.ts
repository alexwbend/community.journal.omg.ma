// The categorization cache's pure parts (enrichers/categorize.ts): the key a text is cached
// under, the state a decision reads, and the fixed question set. No database, no model.
//
//   bun test enrichers/categorize.test.ts
import { expect, test } from "bun:test"
import { AREAS, keyOf, questions, stateOf } from "./categorize"

const entry = {
    language: "ar",
    number: "7000",
    position: 1,
    section: "TEXTES GÉNÉRAUX",
    type: "décret",
    issuer: "Ministère de la justice",
    textNumber: "2.24.1",
    date: new Date("2024-01-02"),
    hijriDate: null,
    title: "مرسوم رقم 2.24.1",
    pageNote: null,
}

test("keyOf: the same text normalizes to the same key; type and issuer distinguish", () => {
    expect(keyOf({ ...entry, title: "  مرسوم   رقم 2.24.1 " })).toBe(keyOf(entry))
    expect(keyOf({ ...entry, type: "arrêté" })).not.toBe(keyOf(entry))
    expect(keyOf({ ...entry, issuer: "Autre" })).not.toBe(keyOf(entry))
    // Dates and pages are not part of the key: a reprinted text is the same text.
    const reprinted = { ...entry, date: null, textNumber: null }
    expect(keyOf(reprinted)).toBe(keyOf(entry))
})

test("questions: the fixed set, one noul per area, within snap's limits", () => {
    const asked = questions()
    expect((asked.kind as any).type).toBe("choice")
    expect(typeof (asked.kind as any).criteria).toBe("object") // an option → description map
    expect((asked.section as any).type).toBe("choice")
    expect((asked.issuer as any).type).toBe("choice")
    expect((asked.significance as any).type).toBe("score")
    expect(Array.isArray((asked.significance as any).criteria)).toBe(true)
    const areas = Object.keys(asked).filter((name) => name.startsWith("area_"))
    expect(areas.length).toBe(AREAS.length)
    expect(Object.keys(asked).length).toBeLessThanOrEqual(256) // snap's per-call question limit
    // Every question is fully specified.
    for (const question of Object.values(asked) as any[]) expect(question.instructions).toBeTruthy()
})

test("stateOf: the entry's fields, the date as a day", () => {
    expect(stateOf(entry)).toMatchObject({
        title: entry.title,
        type: "décret",
        issuer: entry.issuer,
        date: "2024-01-02",
        edition: "ar",
    })
    expect(stateOf({ ...entry, date: null })).toMatchObject({ date: null })
})
