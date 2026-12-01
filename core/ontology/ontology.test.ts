// The published vocabulary as it must always be: the whole EuroVoc release, internally closed
// and matchable with its own version record. The ontology is data others annotate against, so
// the invariants are structural: every concept has its place in the tree, every broader link
// resolves inside the scheme, the digest and the version record agree, and the concepts a
// reader names (the ones the workload page was decided over) exist with labels to read.
//
//   bun test ontology
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const DIRECTORY = import.meta.dir
const version = JSON.parse(readFileSync(join(DIRECTORY, "version.json"), "utf8")) as { vocabulary: string; concepts: number; version: string }
const digest = JSON.parse(readFileSync(join(DIRECTORY, "eurovoc.json"), "utf8")) as {
    version: string
    released: string
    languages: string[]
    concepts: Record<string, { pref: Record<string, string>; alt?: Record<string, string[]>; broader: string[]; top: boolean; deprecated: boolean }>
}

test("the release record of the vocabulary", () => {
    expect(version.vocabulary).toBe("eurovoc")
    expect(digest.version).toBe(version.version)
    // The scheme travels whole: what the version record says is what the digest holds.
    expect(Object.keys(digest.concepts).length).toBe(version.concepts)
    expect(Object.keys(digest.concepts).length).toBeGreaterThan(7000)
    expect(digest.languages).toEqual(["en", "fr"])
})

test("the tree is closed: every broader link resolves inside the scheme", () => {
    const concepts = digest.concepts
    const dangling = Object.entries(concepts).flatMap(([id, concept]) =>
        concept.broader.filter((broader) => !concepts[broader]).map((broader) => `${id} → ${broader}`),
    )
    expect(dangling).toEqual([])

    const roots = Object.entries(concepts).filter(([, concept]) => concept.top)
    expect(roots.length).toBeGreaterThan(15) // the domains of the thesaurus
})

test("the concepts are labelled in the languages this corpus serves", () => {
    let labelled = 0
    for (const concept of Object.values(digest.concepts)) if (concept.pref.en || concept.pref.fr) labelled++
    // The whole scheme is processed: virtually every concept carries our languages' labels.
    expect(labelled).toBeGreaterThan(Object.keys(digest.concepts).length * 0.97)
})

test("the concepts the corpus will be asked about exist, with labels to answer", () => {
    // The vocabulary was adopted whole precisely so that these lookups never come back empty.
    const named: Record<string, string> = { "3929": "ownership", "2606": "loan", "549": "insurance law", "234": "joint ownership" }
    for (const [id, label] of Object.entries(named)) expect(digest.concepts[id]?.pref.en?.toLowerCase()).toContain(label.toLowerCase())
})

test("the published turtle is the mirror of the digest", () => {
    const turtle = readFileSync(join(DIRECTORY, "eurovoc.ttl"), "utf8")
    expect(turtle).toContain(`release ${version.version}`)
    expect(turtle).toContain("<http://eurovoc.europa.eu/3929>")
    expect(turtle).toMatch(/skos:prefLabel "ownership"@en, "propriété des biens"@fr ;/)
    // Both faces agree on the count of concepts they publish.
    expect(turtle.match(/a skos:Concept/g)?.length).toBe(Object.keys(digest.concepts).length)
})
