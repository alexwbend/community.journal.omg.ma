// The normalizer on the documents it must carry: the XML reader against its own small grammar,
// the four OASIS specimens and the two companions this corpus already generated. Each shape the
// IR promises is read back out of a document that states it: the nested deontic operators, the
// overrides, the strengths, the alternatives, the function expressions, the sources.
//
//   bun test services/evaluate
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { normalize } from "./normalize"
import { attribute, child, parse, textOf } from "./xml"

const DIRECTORY = path.join(import.meta.dirname, "examples")
const SPECIMENS = path.join(import.meta.dirname, "..", "rules", "examples")
const specimen = (name: string): string => readFileSync(path.join(SPECIMENS, `${name}-normal.lrml`), "utf8")
const companion = (name: string): string => readFileSync(path.join(DIRECTORY, `${name}.lrml`), "utf8")

test("the XML reader keeps attributes, entities, CDATA and text, and refuses a mismatched close", () => {
    const document = `<?xml version="1.0"?>
<!-- a comment -->
<root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="xsd:string">
  <empty/>
  <child key="a&quot;b">text &amp; more</child>
  <data><![CDATA[<raw> & text]]></data>
</root>`
    const root = parse(document)
    const element = child(root, "root")!
    expect(attribute(element, "type")).toBe("xsd:string")
    expect(child(element, "empty")!.children).toEqual([])
    expect(attribute(child(element, "child")!, "key")).toBe('a"b')
    expect(textOf(child(element, "child")!)).toBe("text & more")
    expect(textOf(child(element, "data")!)).toBe("<raw> & text")
    expect(() => parse("<a><b></a>")).toThrow("closing a inside b")
})

test("every OASIS specimen and both shipped companions normalizes without throwing", () => {
    for (const name of ["ex3-deontic", "ex8-defeasible", "ex11-maternity_alternatives", "ex12-USC_17_504_context"]) {
        expect(() => normalize(specimen(name))).not.toThrow()
    }
    for (const name of ["ar-7391-2", "ar-7567-10"]) expect(() => normalize(companion(name))).not.toThrow()
})

test("ex3: the deontic operators nest, the condition keeps its shapes, the override is an edge", () => {
    const base = normalize(specimen("ex3-deontic"))
    const ps1 = base.norms.find((norm) => norm.id === "ps1")!
    expect(ps1.deontic.modality).toBe("Prohibition")
    // Our convention reads a Prohibition as its positive act, and says it did.
    expect(ps1.deontic.content.kind).toBe("atom")
    expect(base.findings).toContain("ps1: Prohibition wraps a strong negation; read as the positive act")
    expect(ps1.condition.kind).toBe("and")
    if (ps1.condition.kind === "and") expect(ps1.condition.formulas.map((formula) => formula.kind)).toEqual(["violation", "deontic", "or"])
    expect(base.overrides).toContainEqual({ over: "ps2", under: "ps1" })
    // A construct the IR cannot carry is a finding, never silence.
    expect(base.findings.some((finding) => finding.includes("SuborderList"))).toBe(true)
})

test("ex8: strengths come from the rule, its elements and its context", () => {
    const base = normalize(specimen("ex8-defeasible"))
    const strength = (id: string) => base.norms.find((norm) => norm.id === id)!.strength
    expect(strength("ps1")).toBe("strict") // the Context's StrictStrength
    expect(strength("ps2")).toBe("defeater") // the Rule's strength attribute
    expect(strength("cs1")).toBe("defeasible") // the default
    expect(strength("cs2")).toBe("defeater")
    expect(base.overrides).toContainEqual({ over: "cs2", under: "cs1" })
})

test("ex11: alternatives are a recorded gap, and a function expression is a fun term", () => {
    const base = normalize(specimen("ex11-maternity_alternatives"))
    expect(base.findings.some((finding) => finding.includes("alternatives maternity-alts are not carried: literal, freelancer, employer"))).toBe(true)
    expect(JSON.stringify(base.norms)).toContain('"kind":"fun"')
})

test("ex12: eleven statements, six overrides, no unread construct", () => {
    const base = normalize(specimen("ex12-USC_17_504_context"))
    expect(base.norms).toHaveLength(11)
    expect(base.overrides).toHaveLength(6)
    expect(base.findings).toEqual([])
})

test("the accounting companion: thirteen norms, its override, every anchor an eId", () => {
    const base = normalize(companion("ar-7391-2"))
    expect(base.norms).toHaveLength(13)
    expect(base.overrides).toEqual([{ over: "cs-3", under: "cs-2" }])
    const anchors = base.norms.flatMap((norm) => norm.sources)
    expect(anchors.length).toBeGreaterThan(0)
    expect(anchors.every((anchor) => anchor.startsWith("#"))).toBe(true)
    // The constitutive statements carry no Association; the prescriptive ones do.
    expect(base.norms.filter((norm) => norm.deontic.modality !== "Constitutive").every((norm) => norm.sources.length > 0)).toBe(true)
    // The polarity rewrite is recorded, not silent.
    expect(base.findings).toContain("ps-9: Prohibition wraps a strong negation; read as the positive act")
})

test("the delegation companion: six norms, four overrides, prohibitions read as positive acts", () => {
    const base = normalize(companion("ar-7567-10"))
    expect(base.norms).toHaveLength(6)
    expect(base.overrides).toHaveLength(4)
    expect(base.overrides).toContainEqual({ over: "ps-perm-2", under: "ps-prohib-3" }) // the counter-override
    const prohibitions = base.norms.filter((norm) => norm.deontic.modality === "Prohibition")
    expect(prohibitions).toHaveLength(3)
    expect(prohibitions.every((norm) => norm.deontic.content.kind === "atom")).toBe(true)
    expect(base.findings.filter((finding) => finding.includes("Prohibition wraps"))).toHaveLength(3)
    // The bearer is a named person, kept as an individual.
    expect(prohibitions[0]!.deontic.bearer).toEqual({ kind: "ind", iri: "http://journal.omg.ma/ontology/person/ridwan-arsh" })
})
