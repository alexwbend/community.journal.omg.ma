// The citation edges of a stored act: its <ref> elements read out of the document, and its own
// FRBR work identity — the two halves the citation graph rides on (enrichers/refs fills the Ref
// table from them). Pure: the extractor never touches the database or a model, so its reading of
// a document is testable on its own, the way the gate and the conversion prompts are.
import { readFileSync } from "node:fs"
import path from "node:path"

// The Akoma Ntoso naming convention as the acts' hrefs follow it:
// /akn/{country}/{docType}/{name}/[{date}/]{number-with-dashes} — the number the texts' own
// numbers carry (2.21.928 → 2-21-928), optional pieces tolerated by the grammar.
export interface Work {
    doctype: string | null // the name segment: dahir, loi, decret, arrete, ...
    date: string | null // YYYY-MM-DD when the work's date is part of the identity
    number: string | null // the text's own number with the dots gone: "9-88"
}

export function parseWork(href: string): Work {
    const parts = href.split("/").map((part) => part.trim()).filter(Boolean)
    // Only an act's FRBR path names a work; organisations and other ontologies don't.
    if (parts[0] !== "akn" || !parts.slice(0, 4).includes("act")) return { doctype: null, date: null, number: null }
    const tail = parts.slice(parts.indexOf("act") + 1)
    const date = tail.find((part) => /^\d{4}-\d{2}-\d{2}$/.test(part)) ?? null
    const number = [...tail].reverse().find((part) => part !== date && /[-\d]/.test(part) && part !== "!main") ?? null
    const doctype = tail.find((part) => part !== date && part !== number) ?? null
    return { doctype, date, number }
}

export interface Reference extends Work {
    href: string // exactly as the document stores it
    eId: string | null // the ref's own anchor, when it carries one
    term: string | null // its label: the words the act wrapped it around
}

// Every <ref> of an act, in document order: href as stored, its anchor and label when present,
// and the work the naming convention reads out of the href.
export function parseReferences(xml: string): Reference[] {
    const references: Reference[] = []
    for (const match of xml.matchAll(/<ref\b([^>]*)>([\s\S]*?)<\/ref>/g)) {
        const attributes = match[1]!
        const href = attributes.match(/\bhref="([^"]*)"/)?.[1]
        if (!href) continue
        const eId = attributes.match(/\beId="([^"]*)"/)?.[1] ?? null
        const term = match[2]!.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim() || null
        references.push({ href, eId, term, ...parseWork(href) })
    }
    return references
}

// The act's own identity, as its FRBRWork names it: the inverse of what its references cite —
// this is the half resolutions match against. Null when the document is not what the naming
// convention expects (it always is, in this corpus, by construction of the conversions).
export function parseSelf(xml: string): (Work & { uri: string }) | null {
    const uri =
        xml.match(/<FRBRWork>[\s\S]*?<FRBRuri value="([^"]*)"/)?.[1] ?? xml.match(/<FRBRWork>[\s\S]*?<FRBRthis value="([^"]*)"/)?.[1]?.replace(/\/!main$/, "") ?? null
    return uri ? { uri, ...parseWork(uri) } : null
}

// The references of a worked pair, for the tests: the corpus' own documents are the harness.
export const EXAMPLES = path.join(import.meta.dirname, "examples")
export const examples = (name: string): string => readFileSync(path.join(EXAMPLES, `${name}.xml`), "utf8")
