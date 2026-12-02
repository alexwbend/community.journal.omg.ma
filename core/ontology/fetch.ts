// The ontology publish step: EuroVoc, adopted whole (every concept, every relation of the
// release), carried into the repo as the concept vocabulary the annotations and the LegalRuleML
// pass both reference — their acts' TLCConcept hrefs point at EuroVoc's own IRIs
// (http://eurovoc.europa.eu/…), so journal annotates into the standard's namespace, never a
// homemade one. The labels are kept in the languages this corpus serves its machines (en, fr):
// EuroVoc publishes no Arabic, so the Arabic labels are a separate, conscious mapping project
// recorded on the workload page — never improvised here.
//
// The run downloads the release the EU Vocabularies portal names current, streams it, and writes:
//   eurovoc.ttl    the published vocabulary: the whole scheme, plain SKOS, deterministic order —
//                  what the api serves at /ontology/eurovoc, readable by any SKOS tool;
//   eurovoc.json   the machine digest: concept, labels, hierarchy — what the enrichers read
//                  (nothing parses at runtime);
//   version.json   the release's identity: version, date, source, license.
// Re-run on a new release: a vocabulary change is a version (a new file set), which here means a
// commit of all three, not an edit.
//
//   bun run ontology/fetch.ts [source.rdf]
//     With the source given, the download is skipped (a re-publish from a kept download).
import { RdfXmlParser } from "rdfxml-streaming-parser"
import type { Quad, Quad_Object } from "@rdfjs/types"
import { unzipSync } from "fflate"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

const SKOS = "http://www.w3.org/2004/02/skos/core#"
const OWL_DEPRECATION = "http://www.w3.org/2002/07/owl#deprecated"
const SCHEME = "http://eurovoc.europa.eu/100141"
const LANGUAGES = ["en", "fr"] as const
type Language = (typeof LANGUAGES)[number]
const DIRECTORY = import.meta.dir

// The release being adopted. Update all three together when the portal names a new current.
const VERSION = "4.24"
const RELEASED = "2026-07-09"
const SOURCE =
    "https://op.europa.eu/o/opportal-service/euvoc-download-handler?cellarURI=http%3A%2F%2Fpublications.europa.eu%2Fresource%2Fcellar%2F9f2bd600-ae7b-11e7-837e-01aa75ed71a1.0001.10%2FDOC_1&fileName=eurovoc_skos.zip"
const LICENSE = "CC-BY 4.0, Publications Office of the European Union"

interface Concept {
    pref: Partial<Record<Language, string>>
    alt: Partial<Record<Language, string[]>>
    definition: Partial<Record<Language, string>>
    broader: string[]
    schemes: string[]
    top: boolean
    deprecated: boolean
}

const fresh = (): Concept => ({ pref: {}, alt: {}, definition: {}, broader: [], schemes: [], top: false, deprecated: false })

const literal = (value: Quad_Object): { text: string; language: string } | null =>
    value.termType === "Literal" ? { text: value.value, language: value.language } : null

const kept = (language: string): language is Language => (LANGUAGES as readonly string[]).includes(language)

function quote(text: string): string {
    return '"' + text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n|\r/g, " ") + '"'
}

// Streams the release's quads into a model: one entry per subject that carries one of the labels
// or tree relations — concepts and their thesaurus nodes; the label resources and odd metadata
// subjects carry none of these, and so drop out by themselves.
async function read(quads: RdfXmlParser): Promise<Map<string, Concept>> {
    const concepts = new Map<string, Concept>()
    for await (const quad of quads as unknown as AsyncIterable<Quad>) {
        if (quad.subject.termType !== "NamedNode") continue
        const concept = concepts.get(quad.subject.value) ?? fresh()
        const predicate = quad.predicate.value
        const object = quad.object
        if (predicate === `${SKOS}prefLabel`) {
            const value = literal(object)
            if (value && kept(value.language)) concept.pref[value.language] = value.text
        } else if (predicate === `${SKOS}altLabel`) {
            const value = literal(object)
            if (value && kept(value.language)) (concept.alt[value.language] ??= []).push(value.text)
        } else if (predicate === `${SKOS}definition`) {
            const value = literal(object)
            if (value && kept(value.language)) concept.definition[value.language] = value.text
        } else if (predicate === `${SKOS}broader` && object.termType === "NamedNode") {
            concept.broader.push((object as { value: string }).value)
        } else if (predicate === `${SKOS}inScheme` && object.termType === "NamedNode") {
            const scheme = (object as { value: string }).value
            if (scheme.startsWith("http://eurovoc.europa.eu/") && !concept.schemes.includes(scheme)) concept.schemes.push(scheme)
        } else if (predicate === `${SKOS}topConceptOf` && object.termType === "NamedNode") {
            const scheme = (object as { value: string }).value
            concept.top = true
            if (scheme.startsWith("http://eurovoc.europa.eu/") && !concept.schemes.includes(scheme)) concept.schemes.push(scheme)
        } else if (predicate === OWL_DEPRECATION) {
            concept.deprecated = literal(object)?.text === "true"
        }
        concepts.set(quad.subject.value, concept)
    }
    // The vocabulary is its concepts: keep everything with a place in the scheme (labels or tree).
    for (const [id, concept] of concepts)
        if (Object.keys(concept.pref).length === 0 && concept.broader.length === 0 && concept.schemes.length === 0) concepts.delete(id)
    return concepts
}

const numeric = (id: string): number => Number(id.replace("http://eurovoc.europa.eu/", "")) || 0

function turtle(concepts: Map<string, Concept>): string {
    const ids = [...concepts.keys()].sort((left, right) => numeric(left) - numeric(right))
    const lines: string[] = []
    lines.push(
        "# EuroVoc — the multilingual thesaurus of the Publications Office of the European Union.",
        `# Adopted by journal.omg.ma as the concept vocabulary its acts are annotated against,`,
        `# release ${VERSION} (published ${RELEASED}): every concept and relation, plain SKOS,`,
        `# labels in ${LANGUAGES.join(" and ")} — the languages this corpus serves. ${LICENSE}.`,
        "# Generated by core/ontology/fetch.ts; the acts' TLCConcept hrefs use EuroVoc's own IRIs.",
        "# Arabic labels are a mapping project of their own (see the workload page in Notion).",
        "",
        "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .",
        "",
    )
    for (const id of ids) {
        const concept = concepts.get(id)!
        const statements: string[] = []
        for (const language of LANGUAGES) if (concept.definition[language]) statements.push(`    skos:definition ${quote(concept.definition[language]!)}@${language} ;`)
        const pref = LANGUAGES.filter((language) => concept.pref[language]).map((language) => `${quote(concept.pref[language]!)}@${language}`)
        if (pref.length) statements.push(`    skos:prefLabel ${pref.join(", ")} ;`)
        for (const language of LANGUAGES) {
            const alternatives = concept.alt[language]
            if (alternatives?.length) statements.push(`    skos:altLabel ${alternatives.map(quote).join(", ")}@${language} ;`)
        }
        if (concept.broader.length) statements.push(`    skos:broader ${concept.broader.map((broader) => `<${broader}>`).join(", ")} ;`)
        const schemes = concept.schemes.length ? concept.schemes : [SCHEME]
        statements.push(`    skos:inScheme ${schemes.map((scheme) => `<${scheme}>`).join(", ")} ;`)
        if (concept.top) statements.push(`    skos:topConceptOf ${concept.schemes.map((scheme) => `<${scheme}>`).join(", ")} ;`)
        if (concept.deprecated) statements.push("    owl:deprecated true ;")
        lines.push(`<${id}> a skos:Concept ;`)
        lines.push(...statements)
        lines.push("    .")
        lines.push("")
    }
    return lines.join("\n")
}

interface Digest {
    version: string
    released: string
    languages: string[]
    license: string
    concepts: Record<string, { pref: Partial<Record<Language, string>>; alt: Partial<Record<Language, string[]>>; definition?: Partial<Record<Language, string>>; broader: string[]; top: boolean; deprecated: boolean }>
}

function digest(concepts: Map<string, Concept>): Digest {
    const entries: Digest["concepts"] = {}
    for (const [id, concept] of concepts) {
        const shorten = (uri: string) => uri.replace("http://eurovoc.europa.eu/", "")
        entries[shorten(id)] = {
            pref: concept.pref,
            alt: concept.alt,
            ...(Object.keys(concept.definition).length ? { definition: concept.definition } : {}),
            broader: concept.broader.map(shorten),
            top: concept.top,
            deprecated: concept.deprecated,
        }
    }
    return { version: VERSION, released: RELEASED, languages: [...LANGUAGES], license: LICENSE, concepts: entries }
}

let rdf: Buffer
const source = process.argv[2]
if (source) {
    rdf = Buffer.from(await Bun.file(source).arrayBuffer())
} else {
    console.log(`downloading EuroVoc ${VERSION}…`)
    const archive = Buffer.from(await (await fetch(SOURCE)).arrayBuffer())
    const files = unzipSync(archive)
    const name = Object.keys(files).find((file) => file.endsWith(".rdf"))
    if (!name) throw new Error("no rdf inside eurovoc_skos.zip")
    rdf = Buffer.from(files[name]!)
    console.log(`extracted ${name}, ${(rdf.length / 1e6).toFixed(1)} MB`)
}

const quads = new RdfXmlParser()
const parsed = read(quads)
// Feed the parser as a stream, so a 435 MB release never sits whole in its hands.
const CHUNK = 1 << 20
for (let at = 0; at < rdf.length; at += CHUNK) quads.write(rdf.subarray(at, Math.min(at + CHUNK, rdf.length)))
await quads.end()

const concepts = await parsed
console.log(`${concepts.size} concepts in the scheme`)

writeFileSync(join(DIRECTORY, "eurovoc.ttl"), turtle(concepts))
const json = JSON.stringify(digest(concepts))
writeFileSync(join(DIRECTORY, "eurovoc.json"), json)
writeFileSync(
    join(DIRECTORY, "version.json"),
    JSON.stringify({ vocabulary: "eurovoc", version: VERSION, released: RELEASED, source: SOURCE, license: LICENSE, concepts: concepts.size }, null, 2) + "\n",
)
console.log("published: eurovoc.ttl, eurovoc.json, version.json")
