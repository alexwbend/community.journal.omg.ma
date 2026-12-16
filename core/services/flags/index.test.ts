// The rules and the code split, as data: the split is what Stage texts/location pipe through
// (`heading-on-page:2`, `offset-extrapolated`, digits.solutions' `other:<note>`), and the rules
// are what every raised code must be in, with one stage and one subject.
import { expect, test } from "bun:test"
import { CODES, RULES, type Rule } from "./rules"
import { detections, splitCheck, splitChecks, type Detection } from "."

test("splitCheck", () => {
    expect(splitCheck("closing-missing")).toEqual({ code: "closing-missing", detail: null } satisfies Detection)
    expect(splitCheck("heading-on-page:118")).toEqual({ code: "heading-on-page", detail: { page: 118 } } satisfies Detection)
    expect(splitCheck("offset-extrapolated")).toEqual({ code: "offset", detail: { offset: "extrapolated" } } satisfies Detection)
    expect(splitCheck("other:les deux premiers pages sont des images")).toEqual({
        code: "other",
        detail: { note: "les deux premiers pages sont des images" },
    } satisfies Detection)
})

test("splitChecks and detections keep order", () => {
    expect(splitChecks(["page-unknown", "offset-neighbour"])).toEqual([
        { code: "page-unknown", detail: null },
        { code: "offset", detail: { offset: "neighbour" } },
    ])
    expect(detections(["date-missing", "number-shape"])).toEqual([
        { code: "date-missing", detail: null },
        { code: "number-shape", detail: null },
    ])
})

test("the rules cover the codes the stages raise", () => {
    // services/index/verify.ts FLAGS, the entries' index verification.
    for (const code of [
        "type-unknown", "number-missing", "number-shape", "number-year", "date-missing", "date-after-issue",
        "date-too-old", "page-outside", "page-backwards", "page-range", "title-missing", "page-unconfirmed",
    ]) {
        expect(RULES.find((rule) => rule.code === code), code).toBeDefined()
    }
    // services/location's text checks, and the texts pipeline's short strings.
    for (const from of ["page-unknown", "page-outside-pdf", "offset-corrected", "start-on-previous-page", "heading-on-page:9"]) {
        expect(CODES).toContain(splitCheck(from).code)
    }
    // sources/digits.solutions/texts-map.ts's seed checks (its `other:` notes split to `other`).
    for (const code of ["title-block-missing", "opening-unusual", "closing-missing", "image-pages", "printed-pages-differ", "pdf-pages-invalid"]) {
        expect(CODES, code).toContain(code)
    }
})

test("one stage, one subject, one severity per code", () => {
    expect(new Set(CODES).size).toBe(RULES.length)
    for (const rule of RULES as readonly Rule[]) {
        expect(rule.stage).toBeOneOf(["index", "texts", "location", "crosscheck"])
        expect(rule.subject).toBeOneOf(["entry", "text"])
        expect(rule.severity).toBeOneOf(["serious", "warning", "note"])
        expect(rule.meaning).not.toBe("")
    }
})
