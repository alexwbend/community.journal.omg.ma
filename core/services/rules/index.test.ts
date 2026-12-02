// The gate on the OASIS specimens themselves: the four specimens all validate against the
// schema from the inside of this service (the same copy the shipped image carries), and the
// grounding and confinement molecules read true behavior out of the documents' own shapes —
// the act stand-in exercises the anchor checking exactly as an act anchors its provisions.
//
//   bun test services/rules
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { checkRules, judge, validate } from "."

const DIRECTORY = path.join(import.meta.dirname, "examples")
const specimen = (name: string): string => readFileSync(path.join(DIRECTORY, `${name}-normal.lrml`), "utf8")

// A stand-in act whose eIds the specimens' anchors resolve against — the ex12 anchors use
// long US-code paths, so the bare() tails are what matter here.
const ACT = `<akomaNtoso><act>
<article eId="art_1"><num>1</num></article>
<article eId="art_2"><num>2</num></article>
<article eId="att_1__art_546"><num>546</num></article>
<paragraph eId="art_3__para_2"><p/></paragraph>
</act></akomaNtoso>`
const actWith = (...ids: string[]): string => `<akomaNtoso><act>${ids.map((id) => `<article eId="${id}" />`).join("")}</act></akomaNtoso>`

test("the four OASIS specimens validate against the schema this service ships", () => {
    for (const name of ["ex3-deontic", "ex8-defeasible", "ex11-maternity_alternatives", "ex12-USC_17_504_context"])
        expect(validate(specimen(name)).valid).toBe(true)
})

test("validate: a broken document carries its error", () => {
    const verdict = validate("<not-a-document/>")
    expect(verdict.valid).toBe(false)
    expect(verdict.error).toBeTruthy()
})

test("grounding: anchors that the act holds, and anchors that it does not", () => {
    // ex12's sources anchor long US-code paths; their bare tails name provisions, none present.
    const nowhere = checkRules(actWith("something"), specimen("ex12-USC_17_504_context"))
    expect(nowhere.grounded).toBe(false)

    // Our own convention: sameAs carries the eId; the act holds it — attachment prefixes too.
    const LRML = (anchor: string) => `<?xml version="1.0"?>
<lrml:LegalRuleML xmlns:lrml="http://docs.oasis-open.org/legalruleml/ns/v1.0/" xmlns:ruleml="http://ruleml.org/spec">
  <lrml:hasLegalSources><lrml:LegalSources>
    <lrml:hasLegalSource><lrml:LegalSource key="ls1" sameAs="${anchor}"/></lrml:hasLegalSource>
  </lrml:LegalSources></lrml:hasLegalSources>
  <lrml:hasAssociations><lrml:Associations>
    <lrml:Association key="a1">
      <lrml:appliesModality iri="http://docs.oasis-open.org/legalruleml/ns/v1.0/deontic/Obligation"/>
      <lrml:appliesSource keyref="#ls1"/>
    </lrml:Association>
  </lrml:Associations></lrml:hasAssociations>
</lrml:LegalRuleML>`

    // Anchored on the act's own id, however prefixed, reads grounded (schema validity comes
    // second here — this molecule is about the anchors).
    expect(checkRules(ACT, LRML("#art_1")).ungrounded).toEqual([])
    expect(checkRules(ACT, LRML("#att_1__art_546")).ungrounded).toEqual([])
    expect(checkRules(ACT, LRML("http://our.corpus/act/2315#art_3__para_2")).ungrounded).toEqual([])
    expect(checkRules(ACT, LRML("#art_99")).ungrounded).toEqual(["#art_99"])
})

test("confinement: the deontic terms are LegalRuleML's own", () => {
    const check = checkRules(ACT, specimen("ex3-deontic"))
    // The specimen's own vocabulary is example-space (example.org/deontic/vocab#ob1): the gate
    // reads the term's name through whatever prefix declares it — ob1 is not Obligation, so the
    // document would not pass ours; its own example shapes it teaches from are still instructive.
    expect(check.confined).toBe(false)
    expect(check.obligations).toBe(0)
})

test("judge: a full document that passes — and the findings when it does not", () => {
    const verdict = judge(ACT, specimen("ex3-deontic"))
    expect(verdict.ok).toBe(false)
    expect(verdict.findings).toContain("modalities outside LegalRuleML's vocabulary")
    const none = judge(ACT, null)
    expect(none.ok).toBe(false)
    expect(none.findings).toContain("no LegalRuleML document")
})
