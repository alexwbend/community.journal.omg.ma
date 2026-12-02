// The extractor of the citation edges, on the corpus' own worked pairs: what digits.solutions'
// documents reference and how their own identity reads. The molecules again — hrefs, anchors,
// labels, the naming convention — pure, no database, no model.
//
//   bun test services/akn
import { expect, test } from "bun:test"
import { examples, parseReferences, parseSelf, parseWork } from "./refs"

test("the naming convention: name, date, number — in any omission the grammar allows", () => {
    expect(parseWork("/akn/ma/act/decret/2-21-928")).toEqual({ doctype: "decret", date: null, number: "2-21-928" })
    expect(parseWork("/akn/ma/act/loi/1989-10-11/9-88")).toEqual({ doctype: "loi", date: "1989-10-11", number: "9-88" })
    expect(parseWork("/akn/ma/act/dahir/1-14-146")).toEqual({ doctype: "dahir", date: null, number: "1-14-146" })
    expect(parseWork("/ontology/organization/ma/roi")).toEqual({ doctype: null, date: null, number: null })
})

test("the décret's references read out of its document", () => {
    const references = parseReferences(examples("7082-2"))
    const cited = references.map((reference) => reference.href)
    // Its preamble cites the amended décret and the two lois it applies; its article cites the
    // décret and the first loi again. Every <ref> is an edge — repeats and all.
    expect(cited).toEqual(["/akn/ma/act/decret/2-21-928", "/akn/ma/act/loi/98-15", "/akn/ma/act/loi/99-15", "/akn/ma/act/decret/2-21-928", "/akn/ma/act/loi/98-15"])
    expect(references.map((reference) => reference.term).slice(0, 3)).toEqual([
        expect.stringContaining("المرسوم رقم 2.21.928"),
        expect.stringContaining("القانون رقم 98.15"),
        expect.stringContaining("القانون رقم 99.15"),
    ])
    expect(references[1]).toMatchObject({ doctype: "loi", number: "98-15", date: null })
})

test("the dahir promulgating an amending law: its citations and the law it attaches", () => {
    const references = parseReferences(examples("6291-1"))
    expect(references.map((reference) => `${reference.doctype}/${reference.number}`)).toEqual([
        "loi/81-14",
        "loi/15-95",
        "dahir/1-96-83",
        "loi/15-95", // the attached law's preface cites it again — every <ref> counts
        "dahir/1-96-83",
    ])
})

test("an act's own identity reads by the same convention", () => {
    expect(parseSelf(examples("7082-2"))).toEqual({ uri: "/akn/ma/act/decret/2022-04-01/2-22-208", doctype: "decret", date: "2022-04-01", number: "2-22-208" })
    const promulgation = parseSelf(examples("6291-1"))
    expect(promulgation).toMatchObject({ doctype: "dahir", date: "2014-08-22", number: "1-14-146" })
})
