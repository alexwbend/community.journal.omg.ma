// A page read by a vision model: the request (prompt and rendered page) and the answer's lines.
//
// The prompt is digits.solutions' page transcription prompt (corpus/vision_text.py), which was
// measured on the gazette: verbatim, in reading order, titles of published texts marked "## ", the
// running header left out, and the printed page number on a first line of its own, so the PDF-to-
// printed offset of a scanned issue is read, not assumed. Adapted here to:
//
//   - both editions: the French one is read left column first, with its own headings and titles;
//   - lines: one printed line per output line, an index entry's page number kept at the end of the
//     entry's last line, so `index` reads a scanned index like a text-layer one;
//   - a word the model cannot read is marked [?], which lowers that line's confidence.
//
// The answer is plain text, not JSON: as cheap as the transcription itself (no escaping of Arabic
// text), and the format digits' cached transcriptions (vision-pages/) are in.
import { PROVIDER as IMPORTED } from "../models/imported"
import { PRICES } from "../models/prices"
import type { ModelRequest } from "../models"
import { languageOf, type Edition, type Language } from "../../sources/sgg.gov.ma/editions"
import type { Line } from "./lines"

export const PURPOSE = "page"
export const MAX_TOKENS = 32_000
// As digits sent them: temperature 0 is what its measurement of Gemini 3.8 Flash was made with.
export const PARAMETERS = { temperature: 0 }
// Anthropic's API refuses `temperature` (version 2026-10-21) and its models refuse disabled
// thinking: a transcription asks for little of it.
export const ANTHROPIC_PARAMETERS = { output_config: { effort: "low" } }
// SubQ's API refuses any temperature but 1: the field is left out for it (the default is 1).
export const SUBQUADRATIC_PARAMETERS = {}

// The parameters a vision request carries, by the API that serves its model (the vision lane may
// stand one provider's model in for another's: services/models/lanes.ts).
export function parametersFor(model: string | undefined): Record<string, unknown> {
    const provider = model === undefined ? undefined : PRICES[model]?.provider
    if (provider === "anthropic") return ANTHROPIC_PARAMETERS
    if (provider === "subquadratic") return SUBQUADRATIC_PARAMETERS
    return PARAMETERS
}

// Confidence of a line as the model gave it, and of a line holding a word marked [?]. On a hand-
// checked page of BO 6342 (about 450 words), Gemini 3.8 Flash misread none and Qwen 3.7 Flash 1%.
export const CONFIDENCE = 0.9
export const UNSURE = 0.5

const EDITIONS = {
    ar: {
        name: "Arabic edition",
        order: "right column first, top to bottom, then the left column; full-width blocks where they fall",
        articles: "«المادة ...», «الفصل ...»",
        titles: "the bold heading such as «ظهير شريف رقم 1.92.138 صادر في ... بتنفيذ القانون رقم 9.88 ...», «مرسوم رقم ...», «قرار ...»",
        banners: "«نصوص عامة», «نصوص خاصة»",
    },
    fr: {
        name: "French edition, the official translation",
        order: "left column first, top to bottom, then the right column; full-width blocks where they fall",
        articles: "«Article ...», «ARTICLE PREMIER»",
        titles: "the bold heading such as «Dahir n° 1-92-138 du ... portant promulgation de la loi n° 9-88 ...», «Décret n° ...», «Arrêté ...»",
        banners: "«TEXTES GÉNÉRAUX», «TEXTES PARTICULIERS»",
    },
} as const

export function prompt(language: Language): string {
    const edition = EDITIONS[language]
    return `You transcribe one page of Morocco's Bulletin officiel (${edition.name}), a scanned image.

Transcribe ALL the text of the page verbatim, in reading order (${edition.order}). Copy every word,
number and punctuation mark exactly as printed: do not translate, correct, summarise or complete
anything. Write each printed line as one output line: do not join printed lines, do not split them.
Keep article headings (${edition.articles}) on their own line. In an index (table of contents), keep
each entry's page number at the end of the entry's last line.

Mark the TITLE of every published text that starts on this page (${edition.titles}) by putting "## "
at the start of each of its lines. Section banners (${edition.banners}) also get "## ".
Leave out the running header (newspaper name, issue number and date, page number) from the text.
Where a word cannot be read, write your best reading followed by [?].

Answer in plain text, no JSON and no code fence: the first line is exactly «PRINTED_PAGE: <the page
number printed in the header, digits only, or NONE>», then the transcription.`
}

// The subject is the issue's identity in ModelCall and the cache: the edition key, never the
// language it reads as (ar-conventions/12 and ar/12 are different issues).
export function subject(edition: Edition, number: string, index: number): string {
    return `${edition}/${number}#p${index}`
}

export function request(edition: Edition, number: string, index: number, model: string, png: Uint8Array): ModelRequest {
    return {
        purpose: PURPOSE,
        subject: subject(edition, number, index),
        model,
        prompt: prompt(languageOf(edition)),
        images: [{ mediaType: "image/png", data: png }],
        maxTokens: MAX_TOKENS,
        parameters: parametersFor(model),
    }
}

// One request for several pages: the same rules, each page's answer opening with a marker line.
// One reasoning pass over a whole index instead of one per page.
export function batchPrompt(language: Language, pages: number[]): string {
    return `You transcribe ${pages.length} consecutive pages of Morocco's Bulletin officiel (${EDITIONS[language].name}), scanned images given in order.

${prompt(language)}

For this request the rules above apply to EACH page, and the answer is: for each page, in order, exactly
=== PDF_PAGE: <n> ===
PRINTED_PAGE: <the page number printed in the header, digits only, or NONE>
<the transcription of that page>

The pages in order are ${pages.join(", ")}: the first image is PDF_PAGE ${pages[0]}, the last is PDF_PAGE ${pages[pages.length - 1]}.`
}

export function batchRequest(edition: Edition, number: string, pages: number[], model: string, images: Map<number, Uint8Array>): ModelRequest {
    return {
        purpose: PURPOSE,
        subject: `${edition}/${number}#p${pages[0]}-${pages[pages.length - 1]}`,
        model,
        prompt: batchPrompt(languageOf(edition), pages),
        images: pages.map((index) => ({ mediaType: "image/png", data: images.get(index)! })),
        maxTokens: MAX_TOKENS,
        parameters: parametersFor(model),
    }
}

// A batched answer split per page: the section after each page's marker, kept only when it opens
// with the PRINTED_PAGE line (anything else is not a transcription; that page is read alone).
export function split(text: string, pages: number[]): Map<number, string> {
    const body = text
        .trim()
        .replace(/^```[a-z]*\n?/, "")
        .replace(/\n?```$/, "")
    const sections = new Map<number, string>()
    let current: number | null = null
    let lines: string[] = []
    const flush = () => {
        if (current === null) return
        const section = lines.join("\n").trim()
        if (/^PRINTED_PAGE/.test(section)) sections.set(current, section)
    }
    for (const line of body.split("\n")) {
        const marker = /^=+\s*PDF_PAGE:\s*(\d+)\s*=+$/i.exec(line.trim())
        if (marker && pages.includes(Number(marker[1]))) {
            flush()
            current = Number(marker[1])
            lines = []
        } else if (current !== null) lines.push(line)
    }
    flush()
    return sections
}

// Whether a stored answer (ModelCall.request) is one of digits.solutions's imported transcriptions:
// the request is not ours — its prompt and its render were digits.solutions' — but it asked the
// same question of the same page (the seed files each row by its subject). Those pages were paid
// for; reading them again would only pay twice.
export function imported(stored: Record<string, unknown>): boolean {
    return stored.imported === IMPORTED
}

// Whether a request kept in ModelCall (images by their hash) asked what request() asks now. A page's
// image is not compared: its bytes change with pdf.js or the canvas, not with the question, and
// rendering a page only to find its answer in the cache would need the PDF each time.
export function sameQuestion(stored: Record<string, unknown>, language: Language): boolean {
    return (
        stored.prompt === prompt(language) &&
        stored.maxTokens === MAX_TOKENS &&
        (stored.system ?? null) === null &&
        JSON.stringify(stored.parameters ?? {}) ===
            JSON.stringify(parametersFor(typeof stored.model === "string" ? stored.model : undefined))
    )
}

export interface Answer {
    printed: number | null
    lines: Line[]
}

// The model's answer → the printed page number and the lines. Throws when the first line is not the
// PRINTED_PAGE line: the answer is not a transcription. An answer cut short (stopReason max_tokens)
// keeps its lines, at UNSURE confidence.
export function parse(text: string, model: string, complete = true): Answer {
    const body = text
        .trim()
        .replace(/^```[a-z]*\n?/, "")
        .replace(/\n?```$/, "")
        .trim()
    const [first = "", ...rest] = body.split("\n")
    const match = /PRINTED_PAGE:\s*(\d+)/.exec(first)
    if (!match && !first.includes("PRINTED_PAGE")) throw new Error(`no PRINTED_PAGE line: ${JSON.stringify(first.slice(0, 80))}`)
    const lines: Line[] = []
    for (const raw of rest) {
        const title = raw.startsWith("## ")
        const unsure = raw.includes("[?]")
        const text = raw
            .replace(/^## /, "")
            .replace(/\s*\[\?\]/g, "")
            .trim()
        if (!text) continue
        lines.push({ text, source: model, confidence: unsure || !complete ? UNSURE : CONFIDENCE, title })
    }
    return { printed: match ? Number(match[1]) : null, lines }
}
