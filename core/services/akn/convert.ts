// The conversion itself (the paid half of core: Akoma Ntoso conversion): the request to send, and
// the judgement of the answer. digits.solutions ran this exact design over its corpus with
// akn_batch.py — prompt.md as the system (the conventions), the index metadata and the source text
// as the user message, the answer the XML act — and checked every answer with the gate here in
// akn/index.ts; a conversion that failed went back, with the check's findings, to the retry model.
// Here it is the akn enricher's half (enrichers/akn.ts): convert.ts holds what a stage outside the
// pipeline could also want to run — the prompts, the answer's XML, and the verdict — model-free and
// database-free, so the shapes can be tested on their own.
//
// The conventions are digits.solutions' prompt.md, unchanged except where the guide says "ours":
// the manifestation — the XML itself — is journal.omg.ma's, so the FRBRauthor #journal and the
// <proprietary source="#journal"> say journal.omg.ma where digits' 28 documents say digits.solutions.
// The two worked examples that follow the guide in the system prompt are digits' pairs verbatim
// (7082-2: a décret; 6291-1: a dahir promulgating an amending law), authored under the unadapted
// guide — the answer-format line below notes the difference and the rules above say the rest.

import { readFileSync } from "node:fs"
import path from "node:path"
import type { ModelRequest } from "../models/provider"
import { checkAct, type Check } from "./index"

// The guide with the Check section stripped: the pipeline works the check, not the model — as
// digits' batch runner also stripped it before sending.
const GUIDE = readFileSync(path.join(import.meta.dir, "prompt.md"), "utf8")
    .replace(/## Check[\s\S]*\s*$/, "")
    .trimEnd()

// Two worked pairs, source text with its converted act, as digits.solutions published them.
const EXAMPLES = ["7082-2", "6291-1"]
    .map((name) => {
        const caption = name === "6291-1" ? "a dahir promulgating an amending law" : "a décret"
        const source = readFileSync(path.join(import.meta.dir, "examples", `${name}.txt`), "utf8")
        const document = readFileSync(path.join(import.meta.dir, "examples", `${name}.xml`), "utf8")
        return `Example: ${caption} (source, then the converted act)\n<source>\n${source}\n</source>\n<document>\n${document}\n</document>`
    })
    .join("\n\n")

// The index row the texts were cut from, plus the issue — the metadata digits.solutions sent its
// conversions: the shapes come from Entry and Issue, the values converted to the primitives the
// corpus stores them as. `today` pins the FRBRdate transform, and is the caller's to decide
// (the enricher pins it to the body's reading, so the request hash stays stable).
export interface Meta {
    position: number
    issue: string // the issue's number
    issueDate: string | null // YYYY-MM-DD
    type: string
    issuer: string | null
    number: string | null // the text's own number ("1.19.125", "63/ق/2021"), not the issue's
    date: string | null // YYYY-MM-DD, of the text
    hijriDate: string | null
    title: string | null
    pageStart: number | null
    pageEnd: number | null
    pdfPages: [number, number] | null // the issue's PDF pages the body was cut from
    today: string // YYYY-MM-DD, of the transform
}

export function systemPrompt(): string {
    return (
        GUIDE +
        "\n\n" +
        EXAMPLES +
        "\n\nThe examples were authored before the rules above were adapted: their manifestations " +
        "attribute themselves to digits.solutions; yours attribute the manifestation to journal.omg.ma " +
        "exactly as the rules say (#journal, journal.omg.ma) — everything else in the examples shows the " +
        "conventions.\n\nAnswer with the XML document only, from <?xml or <akomaNtoso to </akomaNtoso>: no " +
        "explanation, no code fence. It is checked automatically: schema validity, and word-for-word " +
        "fidelity to the source both ways (every source word kept, in order; no word added outside " +
        "<meta> and <preface>)."
    )
}

export function userPrompt(meta: Meta, source: string, findings?: string): string {
    const row = {
        id: `${meta.issue}#${meta.position}`,
        issue: meta.issue,
        issue_date: meta.issueDate,
        type: meta.type,
        issuer: meta.issuer,
        number: meta.number,
        date: meta.date,
        hijri_date: meta.hijriDate,
        title: meta.title,
        page_start: meta.pageStart,
        page_end: meta.pageEnd,
        pdf_pages: meta.pdfPages ? meta.pdfPages.join("..") : null,
        today: meta.today,
    }
    let out =
        "Index metadata:\n" +
        JSON.stringify(row, null, 1) +
        "\n\nSource text:\n<source>\n" +
        source +
        "\n</source>"
    if (findings) {
        out +=
            "\n\nA previous conversion of this text failed the automatic check: " +
            findings +
            "\nAvoid that: keep every source word, in order, and add none."
    }
    return out
}

// The texts ran ~150k tokens in digits' answers at worst (chars * 2 covers one char per output
// token with margin to spare); below 16000 the floor leaves room for the structure around words.
export function maxTokens(chars: number): number {
    return Math.min(128_000, Math.max(16_000, chars * 2))
}

// The reasoning models read the same dial differently: their thinking takes the output tokens
// too (digits' Anthropic texts were billed answers; GLM's and Savant's come with their reasoning
// inside), and its medium effort thinks at length over a legal conversion — a 16k cap cuts the
// document and the gate bounces it into a retry that caps the same way. Their floor rises.
// GLM/Kolibri come vendor-prefixed; SubQ's Savant is named plainly (subq-savant-1.4).
const REASONING_FLOOR = 32_000
const reasons = (model: string): boolean => /(z-ai|Aleph-Alpha|baai)\//.test(model) || model.startsWith("subq-")
export function requestTokens(model: string, chars: number): number {
    return reasons(model) ? Math.min(128_000, Math.max(REASONING_FLOOR, chars * 2)) : maxTokens(chars)
}

// The effort dial follows the serving API: Anthropic reads output_config.effort, the
// OpenAI-shaped services (Hetzner's, OpenRouter's, SubQ's) read reasoning_effort. Digits'
// conversions ran at medium on Anthropic; medium it stays on whichever carries it.
function parameters(model: string): Record<string, unknown> {
    return reasons(model) ? { reasoning_effort: "medium" } : { output_config: { effort: "medium" } }
}

export function request(model: string, subject: string, meta: Meta, source: string, findings?: string): ModelRequest {
    return {
        purpose: "akn",
        subject,
        model,
        system: systemPrompt(),
        prompt: userPrompt(meta, source, findings),
        maxTokens: requestTokens(model, source.length),
        parameters: parameters(model),
    }
}

// The XML document in a model's answer: code fences dropped, cut from the declaration or the root
// element to the closing tag. No document: null — the caller counts it a failed conversion.
export function xmlOf(answer: string): string | null {
    let text = answer.trim()
    text = text.replace(/^```(?:xml)?\s*/, "").replace(/\s*```$/, "")
    const starts = [text.indexOf("<?xml"), text.indexOf("<akomaNtoso")].filter((at) => at >= 0)
    const end = text.lastIndexOf("</akomaNtoso>")
    if (!starts.length || end < 0) return null
    return text.slice(Math.min(...starts), end + "</akomaNtoso>".length) + "\n"
}

export interface Verdict {
    ok: boolean
    findings: string // what a retry needs to know, pass or fail
    check: Check // the gate's numbers, stored with the act (AknManifestation)
}

const MIN_FIDELITY = 98
const MIN_PRECISION = 98

// The gate of the workload's decided: the schema must validate, and fidelity must hold both ways.
export function judge(source: string, xml: string | null): Verdict {
    if (!xml) return { ok: false, findings: "no akomaNtoso document in the answer", check: invalid(0) }
    const check = checkAct(source, xml)
    const ok = check.valid && check.fidelity >= MIN_FIDELITY && check.precision >= MIN_PRECISION
    const findings =
        `schema ${check.valid ? "valid" : `invalid (${check.schemaError ?? "?"})`}, ` +
        `fidelity ${check.fidelity}% of source words kept, ${check.precision}% of document words from the source`
    return { ok, findings, check }
}

// The check of an answer that held no document: numbers a stored row must never show.
function invalid(words: number): Check {
    return {
        valid: false,
        schemaError: "no akomaNtoso document in the answer",
        fidelity: 0,
        precision: 0,
        articles: 0,
        refs: 0,
        words: { source: words, document: 0 },
    }
}
