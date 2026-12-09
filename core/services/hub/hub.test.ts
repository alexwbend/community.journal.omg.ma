// The work hub's rules from fixtures: who may answer, what attaches, what stays pending and why —
// above all, that an ambiguity is recorded and never resolved by picking one.
//
//   bun test services/hub
import { expect, test } from "bun:test"
import {
    attachmentEdge, candidatesOf, citedEdge, enactedEdge, judgedEdge, merge, numberKey, poolOf, promulgated, referenceOf, resolveRepost,
    type Published, type Repost,
} from "."

const d = (day: string) => new Date(`${day}T00:00:00Z`)

const DAHIR = "/akn/ma/act/dahir/2014-08-22/1-14-146"
const LOI = "/akn/ma/act/loi/2014-08-22/81-14"
const DECRET = "/akn/ma/act/decret/2022-04-01/2-22-208"

const dahir: Published = {
    key: "ar/6291/1", work: DAHIR, name: "dahir", actor: null, number: "1.14.146", date: d("2014-08-22"), version: d("2014-09-15"),
    title: "ظهير شريف رقم 1.14.146 صادر في 25 من شوال 1435 (22 أغسطس 2014) بتنفيذ القانون رقم 81.14 بتغيير القانون رقم 15.95",
}
const dahirFr: Published = { ...dahir, key: "fr/6291/1", number: "1-14-146", title: "Dahir n° 1-14-146 du 25 chaoual 1435 (22 août 2014) portant promulgation de la loi n° 81-14 modifiant la loi n° 15-95" }
const decret: Published = { key: "ar/7082/2", work: DECRET, name: "decret", actor: null, number: "2.22.208", date: d("2022-04-01"), version: d("2022-04-14"), title: "مرسوم رقم 2.22.208" }

const pool = poolOf([dahir, dahirFr, decret])

const repost = (over: Partial<Repost>): Repost => ({
    kind: "adala", key: "uploads/x.pdf", name: "decret", number: "2.22.208", language: "ar", version: d("2026-11-27"), published: null, ...over,
})

test("numbers compare without their typography: dots, slashes, leading zeros, Arabic-Indic digits", () => {
    expect(numberKey("2.22.431 ")).toBe("2-22-431")
    expect(numberKey("03.23")).toBe(numberKey("3-23"))
    expect(numberKey("026.26")).toBe("26-26")
    expect(numberKey("٢.٢٢.٤٣١")).toBe("2-22-431")
    expect(numberKey("63/ق/2021")).toBe("63-ق-2021")
    expect(numberKey(null)).toBeNull()
    expect(numberKey("")).toBeNull()
})

test("a dahir's title names the law it promulgates, in either edition; other titles promulgate nothing", () => {
    expect(promulgated(dahir.title)).toEqual({ name: "loi", number: "81.14" })
    expect(promulgated(dahirFr.title)).toEqual({ name: "loi", number: "81-14" })
    expect(promulgated("ظهير شريف رقم 1.11.171 بتنفيذ القانون التنظيمي رقم 27.11 المتعلق بمجلس النواب")).toEqual({ name: "loi-organique", number: "27.11" })
    expect(promulgated("Dahir n° 1-15-07 portant promulgation de la loi-cadre n° 99-12")).toEqual({ name: "loi-cadre", number: "99-12" })
    expect(promulgated("ظهير شريف رقم 1.20.01 بتعيين")).toBeNull()
    expect(promulgated(null)).toBeNull()
})

test("the pool: the gazette's acts and the laws their dahirs carry — both editions, one work", () => {
    expect(candidatesOf(pool, ["dahir"], "1-14-146").map((c) => c.work)).toEqual([DAHIR])
    const loi = candidatesOf(pool, ["loi"], "81.14")
    expect(loi.map((c) => c.work)).toEqual([LOI])
    expect(loi[0]!.versions).toEqual(["2014-09-15"])
    // A body's own numbering is not national: a regulator's circular never answers for a number.
    const own = poolOf([{ ...decret, key: "x", work: "/akn/ma/act/circulaire/ammc/2024-02-01/01-24", name: "circulaire", actor: "ammc", number: "01/24" }])
    expect(own.byNumber.size).toBe(0)
})

test("a repost attaches by name and number when exactly one work answers; its expression is its own", () => {
    const resolution = resolveRepost(repost({}), [], pool)
    expect(resolution).toMatchObject({ outcome: "attached", work: DECRET, evidence: "number", reason: null })
    expect(resolution.expression).toBe(`${DECRET}/ara@2026-11-27`)
    // A version-less repost (marchespublics gives no dates) attaches, without an expression IRI.
    expect(resolveRepost(repost({ kind: "procurement", version: null, language: "fr" }), [], pool).expression).toBeNull()
})

test("no candidate: the row stays pending, unmatched — never a near number, never another name", () => {
    expect(resolveRepost(repost({ number: "2.22.209" }), [], pool)).toMatchObject({ outcome: "unmatched", work: null, reason: "no work answers" })
    expect(resolveRepost(repost({ name: "arrete" }), [], pool)).toMatchObject({ outcome: "unmatched", work: null })
    expect(resolveRepost(repost({ number: null }), [], pool)).toMatchObject({ outcome: "unmatched", reason: "no number" })
})

test("several candidates: ambiguous, every candidate recorded, none picked", () => {
    // The Arabic and French index lines of one decree disagreeing on its date mint two works.
    const split = poolOf([decret, { ...decret, key: "fr/7082/2", work: "/akn/ma/act/decret/2022-04-02/2-22-208" }])
    const resolution = resolveRepost(repost({}), [], split)
    expect(resolution).toMatchObject({ outcome: "ambiguous", work: null, expression: null, reason: "several works answer" })
    expect(resolution.candidates).toEqual(["/akn/ma/act/decret/2022-04-01/2-22-208", "/akn/ma/act/decret/2022-04-02/2-22-208"])
})

test("then date: a date of the evidence's own settles it only when it leaves exactly one", () => {
    const split = poolOf([decret, { ...decret, key: "fr/7082/2", work: "/akn/ma/act/decret/2022-04-02/2-22-208", version: d("2022-04-21") }])
    expect(resolveRepost(repost({ published: d("2022-04-21") }), [], split)).toMatchObject({ outcome: "attached", work: "/akn/ma/act/decret/2022-04-02/2-22-208", evidence: "number+date" })
    expect(resolveRepost(repost({ published: d("2022-04-01") }), [], split)).toMatchObject({ outcome: "attached", work: DECRET, evidence: "number+date" })
    // A date that matches neither, or both, leaves it ambiguous.
    expect(resolveRepost(repost({ published: d("2023-01-01") }), [], split).outcome).toBe("ambiguous")
    const both = poolOf([decret, { ...decret, key: "fr", work: "/akn/ma/act/decret/2022-04-02/2-22-208", version: d("2022-04-14") }])
    expect(resolveRepost(repost({ published: d("2022-04-14") }), [], both).outcome).toBe("ambiguous")
})

test("adala: the CrossCheck pairing attaches — and must agree with the number rule and the name", () => {
    expect(resolveRepost(repost({ number: null }), [DECRET], pool)).toMatchObject({ outcome: "attached", work: DECRET, evidence: "crosscheck" })
    expect(resolveRepost(repost({}), [DECRET, DECRET], pool)).toMatchObject({ outcome: "attached", evidence: "crosscheck" })
    // Paired with two texts of different works: ambiguous.
    expect(resolveRepost(repost({}), [DECRET, DAHIR], pool)).toMatchObject({ outcome: "ambiguous", reason: "crosscheck pairs several works" })
    // The pairing is on number alone: a dahir paired with an adala décret is a conflict, not an answer.
    expect(resolveRepost(repost({ number: "1.14.146" }), [DAHIR], pool)).toMatchObject({ outcome: "ambiguous", reason: "crosscheck pairs a dahir, the row is a decret" })
    // Pairing and number answering different works: ambiguous, both recorded.
    const other = "/akn/ma/act/decret/2022-04-01/2-22-999"
    const disagree = resolveRepost(repost({}), [other], pool)
    expect(disagree).toMatchObject({ outcome: "ambiguous", reason: "crosscheck and number disagree" })
    expect(disagree.candidates).toEqual([DECRET, other])
})

test("hasAttachment: a promulgating dahir and its law, once, whichever edition says so", () => {
    const edges = merge([attachmentEdge({ ...dahir, kind: "entry" }), attachmentEdge({ ...dahirFr, kind: "entry" }), attachmentEdge({ ...decret, kind: "entry" })])
    expect(edges).toHaveLength(1)
    expect(edges[0]).toMatchObject({ subject: DAHIR, relation: "hasAttachment", target: LOI, object: LOI, outcome: "resolved" })
    expect(edges[0]!.evidence).toEqual([{ kind: "entry", key: "ar/6291/1" }, { kind: "entry", key: "fr/6291/1" }])
})

test("enactedAs: a bill and the act of its enacted name and number, dated on or after it", () => {
    const bill = { kind: "version", key: "chambredesrepresentants.ma/81.14/1", work: "/akn/ma/bill/projet-de-loi/2014-05-02/81-14", name: "projet-de-loi", number: "81.14", date: d("2014-05-02") }
    expect(enactedEdge(bill, pool)).toMatchObject({ relation: "enactedAs", target: "/akn/ma/act/loi/81-14", outcome: "resolved", object: LOI })
    expect(enactedEdge({ ...bill, number: "60.26" }, pool)).toMatchObject({ outcome: "unmatched", object: null })
    // Two acts answer; the bill's date leaves the one after it.
    const twice = poolOf([dahir, { ...dahir, key: "ar/1/1", work: "/akn/ma/act/dahir/1995-01-01/1-95-1", date: d("1995-01-01") }])
    expect(enactedEdge(bill, twice)).toMatchObject({ outcome: "resolved", object: LOI, candidates: ["/akn/ma/act/loi/1995-01-01/81-14", LOI] })
    expect(enactedEdge({ ...bill, date: null }, twice)).toMatchObject({ outcome: "ambiguous", object: null })
    // Not a bill that becomes an act: no edge.
    expect(enactedEdge({ ...bill, name: "rapport-commission" }, pool)).toBeNull()
})

test("judges: the kind of law the ruling names, and its number", () => {
    const decision = { kind: "decision", key: "2161", work: "/akn/ma/judgment/controle-de-constitutionnalite/cour-constitutionnelle/2026-07-14/297-26" }
    expect(judgedEdge(decision, { kind: "loi", number: "081.14" }, pool)).toMatchObject({ target: "/akn/ma/act/loi/81-14", outcome: "resolved", object: LOI })
    // An organic law is looked for as one: the ordinary law of the same number does not answer.
    expect(judgedEdge(decision, { kind: "loi organique", number: "81.14" }, pool)).toMatchObject({ target: "/akn/ma/act/loi-organique/81-14", outcome: "unmatched" })
})

test("cites: a dateless href resolves by number; its own attachment and itself are no edge", () => {
    const act = { kind: "entry", key: "ar/7082/2", work: DECRET }
    const ref = { href: "/akn/ma/act/loi/81-14", targetDoctype: "loi", targetNumber: "81-14", targetDate: null }
    expect(citedEdge(act, ref, pool)).toMatchObject({ relation: "cites", target: "/akn/ma/act/loi/81-14", object: LOI, outcome: "resolved" })
    expect(citedEdge({ kind: "entry", key: "ar/6291/1", work: DAHIR, attachment: LOI }, ref, pool)).toBeNull()
    expect(citedEdge(act, { href: "/akn/ma/act/decret/2-22-208", targetDoctype: "decret", targetNumber: "2-22-208", targetDate: null }, pool)).toBeNull()
    // A cited law not in the corpus is still an edge, unresolved.
    expect(citedEdge(act, { href: "/akn/ma/act/loi/15-95", targetDoctype: "loi", targetNumber: "15-95", targetDate: null }, pool)).toMatchObject({ outcome: "unmatched", object: null })
    // An href that names no act of the vocabulary is no edge at all.
    expect(citedEdge(act, { href: "/akn/ontology/x", targetDoctype: null, targetNumber: null, targetDate: null }, pool)).toBeNull()
    expect(referenceOf("loi", "15.95", "1996-08-01")).toBe("/akn/ma/act/loi/1996-08-01/15-95")
})
