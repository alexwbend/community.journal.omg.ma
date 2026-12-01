// Examples are rows of digits.solutions' entries.csv, with the issue they sit in.
import { expect, test } from "bun:test"
import { normalizeType } from "./types"
import { entryFlags, verifyEntries, type EntryFacts, type IssueFacts } from "./verify"

const day = (value: string) => new Date(`${value}T00:00:00Z`)

function entry(position: number, fields: Partial<Omit<EntryFacts, "date">> & { date?: string }): EntryFacts {
    return {
        position, type: "arrêté", textNumber: null, title: "un titre", printedStart: 1, printedEnd: null,
        ...fields, date: fields.date ? day(fields.date) : null,
    }
}

const issue = (date: string, printedFirst: number | null = null, printedLast: number | null = null): IssueFacts => ({
    date: day(date), printedFirst, printedLast,
})

const bis6838 = issue("2019-12-14", 11085, 11196)
const issue7559 = issue("2026-11-09", 8391, 8460)

test("7559#1, an arrêté of the minister: nothing to flag", () => {
    const facts = entry(1, { textNumber: "2193.26", date: "2026-10-26", title: "بتفويض الإمضاء", printedStart: 8395, printedEnd: 8396 })
    expect(entryFlags(facts, issue7559)).toEqual([])
})

test("6838-bis#1, the finance law, as corrected by hand, and #2: nothing to flag", () => {
    const law = entry(1, {
        type: "dahir", textNumber: "1.19.125", date: "2019-12-13", title: "بتنفيذ قانون المالية رقم 70.19 للسنة المالية 2020",
        printedStart: 11086, printedEnd: 11194,
    })
    const decree = entry(2, { type: "décret", textNumber: "2.19.846", date: "2019-12-13", printedStart: 11195, printedEnd: 11196 })
    expect(verifyEntries([law, decree], bis6838)).toEqual(new Map([[1, []], [2, []]]))
})

test("6838-bis#1 as first read (11195-11196, the next entry's pages): the rules cannot see it", () => {
    // Inside the issue's pages and in order: only the comparison with the body, or with the
    // text's own length, finds it. Verification stays quiet, and says so here.
    const law = entry(1, { type: "dahir", textNumber: "1.19.125", date: "2019-12-13", printedStart: 11195, printedEnd: 11196 })
    const decree = entry(2, { type: "décret", textNumber: "2.19.846", date: "2019-12-13", printedStart: 11195, printedEnd: 11196 })
    expect(verifyEntries([law, decree], bis6838).get(1)).toEqual([])
})

test("number-shape: 2324#1, `I.57.084` read for `1.57.084`", () => {
    const facts = entry(1, { type: "dahir", textNumber: "I.57.084", printedStart: 1110, printedEnd: 1111 })
    expect(entryFlags(facts, issue("1957-05-10"))).toEqual(["number-shape", "date-missing"])
})

test("number-year and date-too-old: 2306#3, dahir 1.56.215 dated 1943", () => {
    const facts = entry(3, { type: "dahir", textNumber: "1.56.215", date: "1943-05-31", printedStart: 4 })
    expect(entryFlags(facts, issue("1957-01-04"))).toEqual(["number-year", "date-too-old"])
})

test("the year may be one off, across the century too", () => {
    const base = { type: "décret", date: "2000-01-03" }
    expect(entryFlags(entry(1, { ...base, textNumber: "2.99.1121" }), issue("2000-01-20"))).toEqual([])
    expect(entryFlags(entry(1, { ...base, textNumber: "2.00.9" }), issue("2000-01-20"))).toEqual([])
    expect(entryFlags(entry(1, { ...base, textNumber: "2.98.9" }), issue("2000-01-20"))).toEqual(["number-year"])
})

test("the French edition writes its numbers with hyphens", () => {
    const facts = entry(1, { type: "dahir", textNumber: "1-19-125", date: "2019-12-13" })
    expect(entryFlags(facts, issue("2019-12-14"))).toEqual([])
})

test("the Competition Council's numbers, and a plain number", () => {
    const council = entry(30, { textNumber: "63/ق/2021", date: "2021-06-18", printedStart: 5605 })
    expect(entryFlags(council, issue("2021-07-19", 5567, 5625))).toEqual([])
    expect(entryFlags(entry(1, { type: "décision", textNumber: "64", date: "2021-07-02" }), issue("2021-07-19"))).toEqual([])
})

test("page-range: 7005#31, 6510 to 5625", () => {
    const facts = entry(31, { textNumber: "64", date: "2021-07-02", printedStart: 6510, printedEnd: 5625 })
    expect(entryFlags(facts, issue("2021-07-19", 5567, 5625))).toEqual(["page-outside", "page-range"])
})

test("page-outside: 6952#7 starts on page 8 in an issue of pages 583 to 612", () => {
    const facts = entry(7, { textNumber: "3048.20", date: "2020-12-17", printedStart: 8, printedEnd: 9 })
    expect(entryFlags(facts, issue("2021-01-14", 583, 612))).toEqual(["page-outside"])
})

test("no printed range known, no page-outside", () => {
    expect(entryFlags(entry(1, { textNumber: "3048.20", date: "2020-12-17", printedStart: 8 }), issue("2021-01-14"))).toEqual([])
})

test("type-unknown: an empty type, and `notice`, which is not in the vocabulary", () => {
    expect(entryFlags(entry(1, { type: "" }), issue("2019-12-26"))).toEqual(["type-unknown"])
    expect(entryFlags(entry(11, { type: "notice" }), issue("1958-04-25"))).toEqual(["type-unknown"])
    expect(entryFlags(entry(1, { type: "other" }), issue("1958-04-25"))).toEqual([])
})

test("date-missing is for numbered types only; date-after-issue; title-missing", () => {
    expect(entryFlags(entry(1, { type: "avis" }), issue("2019-12-26"))).toEqual([])
    expect(entryFlags(entry(1, { type: "décret", textNumber: "2.19.1" }), issue("2019-12-26"))).toEqual(["date-missing"])
    expect(entryFlags(entry(1, { type: "avis", date: "2019-12-27" }), issue("2019-12-26"))).toEqual(["date-after-issue"])
    expect(entryFlags(entry(1, { type: "other", title: "  " }), issue("2019-12-26"))).toEqual(["title-missing"])
    expect(entryFlags(entry(1, { type: "other", title: null }), issue("2019-12-26"))).toEqual(["title-missing"])
})

test("page-backwards: an entry starting before the one above it, whatever the input order", () => {
    const at = (position: number, printedStart: number) => entry(position, { type: "avis", printedStart })
    const entries = [at(3, 120), at(1, 100), at(2, 130)]
    const flags = verifyEntries(entries, issue("2019-12-26"))
    expect(flags.get(1)).toEqual([])
    expect(flags.get(2)).toEqual([])
    expect(flags.get(3)).toEqual(["page-backwards"])
})

test("types: digits.solutions' spellings reach the vocabulary", () => {
    expect(normalizeType("decision")).toBe("décision")
    expect(normalizeType("decisión")).toBe("décision")
    expect(normalizeType("decision-conjointe")).toBe("décision conjointe")
    expect(normalizeType("decision_conjointe")).toBe("décision conjointe")
    expect(normalizeType("decree")).toBe("décret")
    expect(normalizeType("decret")).toBe("décret")
    expect(normalizeType("arrete")).toBe("arrêté")
    expect(normalizeType("arrête-conjoint")).toBe("arrêté conjoint")
    expect(normalizeType("arrete-conjoint")).toBe("arrêté conjoint")
    expect(normalizeType("arreter")).toBe("arrêté")
    expect(normalizeType("decret-loi")).toBe("décret-loi")
    expect(normalizeType("dahir-loi")).toBe("dahir-loi")
    expect(normalizeType("loi organique")).toBe("loi organique")
    expect(normalizeType("قرار مشترك")).toBe("arrêté conjoint")
    expect(normalizeType("")).toBe("")
    expect(normalizeType("notice")).toBe("notice")
})
