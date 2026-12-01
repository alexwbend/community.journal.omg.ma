import express from "express"
import { readFileSync } from "node:fs"
import path from "node:path"

// The corpus's concept vocabulary, adopted whole from its publisher (core/ontology: EuroVoc,
// plain SKOS) and served as published — the resource the acts' TLCConcept hrefs live in, and the
// reference the annotations and LegalRuleML passes both cite. Not a JSON:API document: the
// turtle is the answer, any SKOS tool reads it straight.
const router = express.Router()

const FILE = path.join(import.meta.dirname, "../core/ontology/eurovoc.ttl")
let cache: string | null = null

// GET /ontology/eurovoc
router.get("/eurovoc", (_request, response) => {
    if (cache === null) cache = readFileSync(FILE, "utf8")
    response.type("text/turtle; charset=utf-8").send(cache)
})

export default router
