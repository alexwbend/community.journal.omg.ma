// The mechanical gate every converted act passes before it counts as one (checkAct), the way
// digits.solutions judged its 28 and the way ours will be judged: validity against the OASIS
// Akoma Ntoso 3.0 schema, then fidelity to the source text, both ways. Ported from its
// laboratory/corpus/akn/check.py, with its rules:
//
//   schema     xmllint against the OASIS Standard akomantoso30.xsd (2018), vendored beside this
//              file (schema/, with the xml.xsd it imports) so the image carries it; AKN_XSD
//              overrides. A schema that cannot be read stops the run: a missing file is ours,
//              never the answer's fault, so no paid answer is rejected for it
//   words      everything compares words, not characters: page markers ([page 12]) out, the
//              markdown-table syntax of vision transcriptions out (line breaks in cells,
//              separator rows), harakat and tatweel out
//   walk       the words of an act are its text runs in document order, the <meta> and <preface>
//              subtrees excepted — the preface's docTitle is the index's, not the source's
//   fidelity   difflib's matching blocks without autojunk: the share of source words kept, in
//              order, and the share of document words that come from the source (nothing added)
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Vendored, as the rules gate vendors LegalRuleML's (services/rules/schema): the gate runs where
// the pipeline runs, and tooling.omg.ma is not there.
const SCHEMA = process.env.AKN_XSD ?? fileURLToPath(new URL("./schema/akomantoso30.xsd", import.meta.url))

// The words of a text, as check.py reckons them.
const PAGE_MARKER = /\[page \d+\]/g
const TABLE_RULE = /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/m
const LINE_BREAK = /<br\s*\/?>/gi
const HARAKAT = /[\u064B-\u0652\u0640]/g

export function wordsOf(text: string): string[] {
    return text
        .replace(PAGE_MARKER, " ")
        .replace(LINE_BREAK, " ")
        .replace(TABLE_RULE, " ")
        .replace(HARAKAT, "")
        .match(/[\p{L}\p{N}./_-]+/gu) ?? []
}

// Digits' entity codes, since no XML parser walks these documents.
function decode(text: string): string {
    return text
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&")
}

// The text runs of an XML document, in order — a token walk, the <meta> and <preface> subtrees
// left out — and its article and ref counts. Well-formed input, or what each run holds is wrong.
export function documentParts(xml: string): { words: string[]; articles: number; refs: number } {
    const words: string[] = []
    let articles = 0
    let refs = 0
    const open: string[] = []
    const skip = (): boolean => open.includes("meta") || open.includes("preface")
    for (const token of xml.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>|[^<]+/g) ?? []) {
        if (token.startsWith("<!--")) continue
        if (token.startsWith("<![CDATA[")) {
            if (!skip()) words.push(...wordsOf(decode(token.slice(9, -3))))
            continue
        }
        if (!token.startsWith("<")) {
            if (!skip()) words.push(...wordsOf(decode(token)))
            continue
        }
        const name = (/^<\/?(\p{L}[\w.-]*)/u.exec(token)?.[1] ?? "").toLowerCase()
        if (token.startsWith("</")) {
            const found = open.lastIndexOf(name)
            if (found >= 0) open.length = found
            continue
        }
        if (name === "article") articles++
        if (name === "ref") refs++
        if (!/\/>$/.test(token)) open.push(name)
    }
    return { words, articles, refs }
}

// The size of difflib's matching blocks between two word lists, autojunk off (its get_matching_blocks,
// reduced to the sum it feeds a ratio) — the same numbers check.py scored digits.solutions' 28 with.
export function matchingSize(one: string[], two: string[]): number {
    const b2j = new Map<string, number[]>()
    two.forEach((word, j) => {
        const list = b2j.get(word)
        if (list) list.push(j)
        else b2j.set(word, [j])
    })
    const longest = (alo: number, ahi: number, blo: number, bhi: number): { i: number; j: number; size: number } => {
        let best = { i: alo, j: blo, size: 0 }
        let j2len = new Map<number, number>()
        for (let i = alo; i < ahi; i++) {
            const next = new Map<number, number>()
            for (const j of b2j.get(one[i]!) ?? []) {
                if (j < blo) continue
                if (j >= bhi) break
                const length = (j2len.get(j - 1) ?? 0) + 1
                next.set(j, length)
                if (length > best.size || (length === best.size && i - length + 1 < best.i)) best = { i: i - length + 1, j: j - length + 1, size: length }
            }
            j2len = next
        }
        return best
    }
    let total = 0
    const queue = [{ alo: 0, ahi: one.length, blo: 0, bhi: two.length }]
    for (let at = 0; at < queue.length && queue.length < 1000; at++) {
        const { alo, ahi, blo, bhi } = queue[at]!
        const { i, j, size } = longest(alo, ahi, blo, bhi)
        if (!size) continue
        total += size
        queue.push({ alo, ahi: i, blo, bhi: j }, { alo: i + size, ahi, blo: j + size, bhi })
    }
    return total
}

export interface Check {
    valid: boolean
    schemaError: string | null
    fidelity: number // % of source words kept in the document, in order
    precision: number // % of document words that come from the source
    articles: number
    refs: number
    words: { source: number; document: number }
}

// Validity against the OASIS schema (xmllint reads the document on stdin).
export function validate(xml: string): { valid: boolean; error: string | null } {
    if (!existsSync(SCHEMA)) throw new Error(`akn: the Akoma Ntoso schema is missing at ${SCHEMA}`)
    const result = spawnSync("xmllint", ["--nonet", "--noout", "--schema", SCHEMA, "-"], { input: xml, encoding: "utf8" })
    if (result.error) throw new Error(`xmllint could not run: ${result.error.message}`)
    const errors = (result.stderr ?? "").split("\n").filter((line) => line && !line.includes("validates"))
    return { valid: result.status === 0, error: errors.join(" | ").slice(0, 400) || null }
}

export function checkAct(source: string, xml: string): Check {
    const source_ = wordsOf(source)
    const document = documentParts(xml)
    const matched = matchingSize(source_, document.words)
    const { valid, error } = validate(xml)
    return {
        valid,
        schemaError: error,
        fidelity: Math.round((1000 * matched) / Math.max(1, source_.length)) / 10,
        precision: Math.round((1000 * matched) / Math.max(1, document.words.length)) / 10,
        articles: document.articles,
        refs: document.refs,
        words: { source: source_.length, document: document.words.length },
    }
}
