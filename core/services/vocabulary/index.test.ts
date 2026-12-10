// The vocabulary against its own rules and the shipped artifact: every seed term is
// well-formed and validates clean, an IRI resolves only in this vocabulary's namespaces, an
// atom passes only when its arity and argument kinds fit the term, and a name that carries a
// value, unit or comparator is linted.
//
//   bun test services/vocabulary
import { expect, test } from "bun:test"
import { accepts, canonical, checkUses, lintName, load, localName, resolve, validate } from "."
import type { Term, Vocabulary } from "./types"

const SHIPPED = load()

test("the shipped artifact is a well-formed registry", () => {
    expect(validate(SHIPPED)).toEqual([])
    expect(SHIPPED.terms.length).toBeGreaterThan(0)
    expect(SHIPPED.namespace.endsWith("#")).toBe(true)
})

test("a term resolves in its canonical namespace, an alias namespace, or its own alias IRI", () => {
    const term = SHIPPED.terms.find((candidate) => candidate.id === "holdsRole")!
    expect(resolve(SHIPPED, canonical(term, SHIPPED))).toBe(term)
    // The companions mint under the ontology base before the vocabulary moved: read, not lost.
    expect(resolve(SHIPPED, "http://journal.omg.ma/ontology/holdsRole")).toBe(term)
    // A namespace this vocabulary never owned does not resolve by coincidence of local name.
    expect(resolve(SHIPPED, "http://example.org/holdsRole")).toBeUndefined()
    expect(resolve(SHIPPED, "http://eurovoc.europa.eu/100267")).toBeUndefined()
})

test("a per-term alias resolves too, and only for its own term", () => {
    const vocabulary: Vocabulary = {
        namespace: "https://example.org/vocab#",
        version: "test",
        terms: [
            { id: "parentOf", kind: "relation", labels: { en: "parent of" }, definition: "A person is a parent of another.", signature: { args: ["person", "person"] }, status: "shared", aliases: ["https://example.org/old/isParentOf"] },
        ],
    }
    expect(resolve(vocabulary, "https://example.org/old/isParentOf")?.id).toBe("parentOf")
    expect(resolve(vocabulary, "https://example.org/old/isChildOf")).toBeUndefined()
})

test("an atom is accepted only when its arity and argument kinds fit", () => {
    const relation = SHIPPED.terms.find((candidate) => candidate.id === "holdsRole")!
    expect(accepts(relation, ["any", "any", "any", "any", "any"])).toBeNull()
    expect(accepts(relation, ["person", "DelegateForSignature", "organization", "date", "date"], SHIPPED)).toBeNull()
    expect(accepts(relation, ["person", "role", "organization", "date"])).toContain("takes 5 argument(s)")
    expect(accepts(relation, ["person", "role", "organization", "date", "date", "text"])).toContain("takes 5 argument(s)")
    expect(accepts(relation, ["person", "role", "organization", "number", "date"])).toContain("argument 4 is date")
    // Unknown kinds never contradict: a variable or an unclassified individual passes.
    expect(accepts(relation, ["any", "any", "any", "any", "any"])).toBeNull()
})

test("a variadic signature lets the last kind repeat", () => {
    const list: Term = { id: "cites", kind: "relation", labels: { en: "cites" }, definition: "A document cites another.", signature: { args: ["document", "document"], variadic: true }, status: "candidate" }
    expect(accepts(list, ["document", "document"])).toBeNull()
    expect(accepts(list, ["document", "document", "document", "document"])).toBeNull()
    expect(accepts(list, ["document"])).toContain("at least 2")
    expect(accepts(list, ["document", "document", "text"])).toContain("argument 3 is document")
})

test("only a relation is a predicate", () => {
    const role = SHIPPED.terms.find((candidate) => candidate.id === "DelegateForSignature")!
    expect(accepts(role, ["person", "organization"])).toContain("not a predicate")
})

test("a name carrying a value, unit or comparator is linted", () => {
    const findings = (id: string) => lintName(id).join(" | ")
    expect(lintName("annualRevenue")).toEqual([])
    expect(lintName("holdsRole")).toEqual([])
    expect(findings("annualRevenuesExceed")).toContain("encodes a comparison")
    expect(findings("annualRevenuesAtMost")).toContain("encodes a comparison")
    expect(findings("periodDurationEighteenMonths")).toContain("carries a unit")
    expect(findings("article5314")).toContain("not letters only")
    expect(findings("feeIn$")).toContain("not letters only")
})

test("the registry's own findings name each broken term", () => {
    const broken: Vocabulary = {
        namespace: "https://example.org/vocab",
        version: "test",
        aliases: ["https://example.org/old"],
        terms: [
            { id: "annualRevenuesExceed", kind: "relation", labels: { en: "exceeds" }, definition: "", signature: { args: ["amount", "unknown"] }, status: "shared" },
            { id: "annualRevenuesExceed", kind: "relation", labels: { en: "again" }, definition: "Duplicate.", status: "deprecated" },
        ],
    }
    const findings = validate(broken)
    expect(findings.some((finding) => finding.includes("must end with # or /"))).toBe(true)
    expect(findings.some((finding) => finding.includes("alias namespace"))).toBe(true)
    expect(findings.some((finding) => finding.includes("duplicate term"))).toBe(true)
    expect(findings.some((finding) => finding.includes("shared but lacks"))).toBe(true)
    expect(findings.some((finding) => finding.includes("no definition"))).toBe(true)
    expect(findings.some((finding) => finding.includes("argument type unknown"))).toBe(true)
    expect(findings.some((finding) => finding.includes("deprecated without replacedBy"))).toBe(true)
    expect(findings.some((finding) => finding.includes("encodes a comparison"))).toBe(true)
})

test("a use check separates proposals from contradictions", () => {
    const check = checkUses(SHIPPED, [
        { iri: "https://journal.omg.ma/ontology/vocab#holdsRole", args: ["person", "DelegateForSignature", "organization", "date", "date"] },
        { iri: "https://journal.omg.ma/ontology/vocab#holdsRole", args: ["person"] },
        { iri: "https://journal.omg.ma/ontology/vocab#annualRevenuesExceed", args: ["document", "amount"] },
        { iri: "https://journal.omg.ma/ontology/vocab#newRelation", args: ["document"] },
        { iri: "https://journal.omg.ma/ontology/vocab#newRelation", args: ["document"] },
    ])
    expect(check.uses).toBe(5)
    expect(check.resolved).toBe(2)
    expect(check.unresolved).toEqual(["https://journal.omg.ma/ontology/vocab#annualRevenuesExceed", "https://journal.omg.ma/ontology/vocab#newRelation"])
    expect(check.mismatched).toHaveLength(1)
    expect(check.mismatched[0]!.findings[0]).toContain("takes 5 argument(s)")
    expect(check.unnamed.map((entry) => entry.term)).toContain("annualRevenuesExceed")
})

test("local names are read after the last separator", () => {
    expect(localName("https://journal.omg.ma/ontology/vocab#holdsRole")).toBe("holdsRole")
    expect(localName("http://journal.omg.ma/ontology/isDelegateOf")).toBe("isDelegateOf")
    expect(localName(":rel1")).toBe("rel1")
})
