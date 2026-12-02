import express from "express"
import { readFileSync } from "node:fs"
import path from "node:path"
import database from "../services/database"
import { handler } from "./jsonapi"

// The corpus's concept vocabulary, adopted whole from its publisher (core/ontology: EuroVoc,
// plain SKOS) and served as published — the resource the acts' TLCConcept hrefs live in, and the
// reference the annotations and LegalRuleML passes both cite. `/ontology/eurovoc` is the scheme
// as turtle (any SKOS tool reads it); `.json` the machine digest (labels, tree, deprecation)
// the browsers read; `/corpus` the links between the vocabulary and the corpus' acts. These are
// not JSON:API documents; they are the vocabulary's own.
const router = express.Router()

const DIRECTORY = path.join(import.meta.dirname, "../core/ontology")
let scheme: string | null = null
let digest: string | null = null

// GET /ontology/eurovoc
router.get("/eurovoc", (_request, response) => {
    if (scheme === null) scheme = readFileSync(path.join(DIRECTORY, "eurovoc.ttl"), "utf8")
    response.type("text/turtle; charset=utf-8").send(scheme)
})

// GET /ontology/eurovoc.json: the machine digest — concept, labels, alt-labels, tree.
router.get("/eurovoc.json", (_request, response) => {
    if (digest === null) digest = readFileSync(path.join(DIRECTORY, "eurovoc.json"), "utf8")
    response.type("application/json; charset=utf-8").send(digest)
})

interface Digest {
    version: string
    released: string
    concepts: Record<string, { pref: Record<string, string>; alt?: Record<string, string[]>; broader: string[]; top: boolean; deprecated: boolean }>
}

const load = (): Digest => {
    if (digest === null) digest = readFileSync(path.join(DIRECTORY, "eurovoc.json"), "utf8")
    return JSON.parse(digest)
}

// The concepts a stored act carries, as parsed on request — the counts stay true to the acts
// at any corpus size, until the annotation pass' own derived index takes over (its page's design).
async function annotated(digest_: Digest) {
    const acts = await database.aknDocument.findMany({ select: { language: true, number: true, position: true, xml: true } })
    const subtree: Record<string, number> = {} // rolled up the tree: a concept counts its descendants
    const sources: Record<string, { language: string; number: string; position: number }[]> = {}
    let annotated = 0
    for (const act of acts) {
        const seen = new Set<string>()
        for (const match of act.xml.matchAll(/eurovoc\.europa\.eu\/([a-z0-9_-]+)/g)) {
            const id = match[1]!
            if (!seen.has(id)) {
                seen.add(id)
                ;(sources[id] ??= []).push({ language: act.language, number: act.number, position: act.position })
            }
        }
        if (seen.size) annotated++
        for (const id of seen) {
            let current: string | undefined = id
            while (current) {
                subtree[current] = (subtree[current] ?? 0) + 1
                current = digest_.concepts[current]?.broader.find((broader) => digest_.concepts[broader])
            }
        }
    }
    return { acts: { total: acts.length, annotated }, sources, subtree }
}

// GET /ontology/eurovoc/corpus: the vocabulary's corpus metadata — how many acts carry each
// concept (tree rolled up), which ones, and the corpus' annotation coverage.
router.get(
    "/eurovoc/corpus",
    handler(async (_request, response) => {
        response.type("application/json; charset=utf-8").send(JSON.stringify(await annotated(load())))
    }),
)

export default router
