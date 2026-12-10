// The EDITIONS contracts the corpus runs on (editions.ts): the two general editions are the
// interface the archive launched with, kept bit-for-bit; every edition owns a disjoint key — the
// value of Issue.language and the R2 prefix of its issues' PDFs — so a number of one edition can
// never read as (or overwrite) an issue of another; and the api's and the enrichment stages'
// vocabulary (LANGUAGES, isLanguage) names the general editions alone.
import { expect, test } from "bun:test"
import { EDITIONS, EDITION_KEYS, isEdition, isLanguage, key, LANGUAGES, languageOf } from "./editions"

test("the general editions are the keys the archive launched with", () => {
    expect(EDITIONS.ar).toEqual({
        label: "النشرة العامة", path: "/arabe", moduleid: "3111", tabid: "847",
    })
    expect(EDITIONS.fr).toEqual({
        label: "Édition de traduction officielle", path: "", moduleid: "2873", tabid: "775",
    })
})

test("LANGUAGES and isLanguage speak of the general editions alone", () => {
    expect(LANGUAGES).toEqual(["ar", "fr"])
    expect(["ar", "fr"].every(isLanguage)).toBe(true)
    expect(isLanguage("ar-conventions")).toBe(false)
    expect(isLanguage("fr-conventions")).toBe(false)
    expect(isLanguage("conventions")).toBe(false)
})

test("languageOf names the language an edition reads as, not its identity", () => {
    expect(languageOf("ar")).toBe("ar")
    expect(languageOf("fr")).toBe("fr")
    expect(languageOf("ar-conventions")).toBe("ar")
    expect(languageOf("fr-conventions")).toBe("fr")
    // The mapping is for linguistic decisions only: the edition key stays the identity.
    expect(key("ar-conventions", "12")).toBe("ar-conventions/12.pdf")
})

test("every edition owns a disjoint key space", () => {
    // The acquisition passes iterate EDITION_KEYS: every edition EDITIONS acquires is listed.
    expect(EDITION_KEYS).toEqual(["ar", "fr", "ar-conventions", "fr-conventions"])
    // A key must not carry `key()`'s separator, or two editions could share a prefix
    // (`ar-x` would put `ar-x/1.pdf` under the general `ar/` space).
    for (const edition of EDITION_KEYS) expect(edition).toMatch(/^[a-z]+(-[a-z]+)*$/)
    // A qualified key can never read as a general edition's PDF.
    for (const edition of EDITION_KEYS) if (edition !== "ar" && edition !== "fr") {
        expect(key(edition, "12")).not.toStartWith("ar/")
        expect(key(edition, "12")).not.toStartWith("fr/")
        expect(isEdition(edition)).toBe(true)
    }
    expect(key("ar-conventions", "12")).toBe("ar-conventions/12.pdf")
    expect(key("fr-conventions", "21")).toBe("fr-conventions/21.pdf")
})
