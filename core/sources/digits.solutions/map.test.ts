import { expect, test } from "bun:test"
import { indexState, issueNumbers, parseDate, printedRange, seedEntry } from "./map"

test("dates: complete ones only", () => {
    expect(parseDate("2019-12-13")).toBe("2019-12-13")
    for (const partial of ["", "1957", "1957-08", "1961-03-", "1964-07-08, 1964-07-10, 1964-07-27", "2019-02-30", "2019-00-10"]) {
        expect(parseDate(partial)).toBeNull()
    }
})

test("an entry: type normalised, blanks null, pages integers", () => {
    const entry = seedEntry("ar", {
        id: "6838-bis#1", issue: "6838-bis", issue_date: "2019-12-14", order: "1", section: "", type: "decision",
        issuer: "", number: "1.19.125", date: "2019-12-13", hijri_date: "16 من ربيع الآخر 1441", title: "بتنفيذ قانون المالية",
        page_start: "11086", page_end: "11194", page_note: "", text: "ظهير شريف",
    })
    expect(entry).toMatchObject({
        language: "ar", number: "6838-bis", position: 1, section: null, type: "décision", issuer: null,
        textNumber: "1.19.125", date: "2019-12-13", printedStart: 11086, printedEnd: 11194, pageNote: null, raw: "ظهير شريف",
    })
})

test("issue status and printed pages", () => {
    expect(indexState("ok", 86)).toBe("ok")
    expect(indexState("ok", 0)).toBe("none")
    expect(indexState("check", 14)).toBe("review")
    expect(indexState("no index", 0)).toBe("none")
    expect(indexState("needs OCR", 0)).toBeNull()
    expect(indexState("no entries", 0)).toBeNull()
    expect(printedRange({ issue: "7559", first_page: "8391", last_page: "8460" })).toEqual({ first: 8391, last: 8460 })
    expect(printedRange({ issue: "7460-bis", first_page: "-12", last_page: "150" })).toEqual({ first: -12, last: 150 })
    expect(printedRange({ issue: "1", first_page: "", last_page: "" })).toEqual({ first: null, last: null })
})

test("a supplement's other spellings", () => {
    expect(issueNumbers("6168-bis")).toEqual(["6168-bis", "bis-6168", "6168bis"])
    expect(issueNumbers("7559")).toEqual(["7559"])
})
