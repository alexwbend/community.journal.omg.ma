// A page's glyphs (layer.ts) → its lines in reading order. Ported from digits.solutions'
// corpus/text.py, which does this with pdfminer, and for the same reason: pdftotext (and pdf.js's
// text content) reorder right-to-left text themselves and reverse the Arabic ligature glyphs, so
// `الاقتصاد` comes out as `االقتصاد`. Here a ligature keeps its logical text and lines are rebuilt:
//
//   - glyphs sharing a baseline form a line, split where a gap is as wide as a column gutter, so a
//     justified line stays one line; a glyph or two set off the baseline (a raised ر) join the line
//     around them;
//   - an Arabic line's glyphs are taken right to left, and runs of left-to-right text (Latin words,
//     numbers) are put back left to right; a line with no more Arabic than Latin letters is read
//     left to right as drawn;
//   - a page is read as two columns: right first in the Arabic edition, left first in the French
//     one; a line crossing the gutter is full width and closes the column block above it;
//   - the running header or footer (the gazette's title, issue and page number) is left out, as the
//     vision prompt asks the model to: the page's printed number is returned separately.
//
// Line-level repairs of the Arabic fonts' maps (text.py): parentheses set from context, the space
// glyph that bold titles map to a parenthesis, a final letter set off its word, fake bold (each
// glyph drawn twice), tatweel and presentation forms.
import type { Language } from "../../sources/sgg.gov.ma/editions"
import type { Glyph, Layer } from "./layer"

export interface Line {
    text: string
    // Where the line comes from: "text" (the PDF's text layer), "text:shifted" (the old French layer,
    // decoded), or the vision model that read the page ("google/gemini-3.8-flash").
    source: string
    confidence: number // 0 to 1: see confidence() below, and vision.ts
    title: boolean // a heading: the bold title font (text layer), marked "## " by the model (vision)
    // Text layer only, as hints: never needed to read the page.
    bold?: boolean // more than half of the line's glyphs are (a font the PDF draws as) bold
    top?: number // the baseline's distance from the top of the page (turned upright for rotated text), as a fraction of its height
    column?: "right" | "left" | "full"
}

interface Segment {
    glyphs: Glyph[]
    x0: number
    x1: number
    top: number // points from the top: the highest glyph top of the segment
    baseline: number
    size: number
    text: string
    bold: boolean
    title: boolean
    garbled: boolean
    confidence: number
    column: "right" | "left" | "full"
}

// Fonts whose glyph-to-character map cannot be trusted at all: decorative Arabic fonts of the topic
// headings (text.py's _GARBLED). Their lines are kept, with a low confidence.
const KNOWN_FAMILIES = /SakkalMajalla|TimesNewRoman|Times New Roman|Simplified|Arial|Traditional|Calibri|Times|Helvetica|Minion|Myriad|Adobe/
const GARBLED_CONFIDENCE = 0.3

export function linesOf(layer: Layer, language: Language, source = "text"): Line[] {
    const glyphs = layer.glyphs.filter((glyph) => glyph.text !== "" && glyph.size > 0)
    // Text in each orientation read in its own frame (layer.ts): upright text first, then rotated
    // blocks (landscape tables), the larger first.
    const quarters = [...Map.groupBy(glyphs, (glyph) => glyph.quarter)].sort(
        ([a, one], [b, other]) => Number(b === 0) - Number(a === 0) || other.length - one.length,
    )
    return quarters.flatMap(([quarter, glyphs]) => {
        const width = quarter % 2 ? layer.height : layer.width
        const height = quarter % 2 ? layer.width : layer.height
        const segments = rowsOf(glyphs).flatMap((row) => segmentsOf(row, width))
        const ordered = order(segments, width, language)
        const header = quarter === 0 ? running(ordered, height) : new Set<Segment>()
        return ordered
            .filter((segment) => !header.has(segment))
            .map((segment) => ({
                text: segment.text,
                source,
                confidence: segment.confidence,
                title: segment.title,
                bold: segment.bold,
                top: round(segment.baseline / height),
                column: segment.column,
            }))
    })
}

function round(value: number): number {
    return Math.round(value * 10_000) / 10_000
}

// Glyphs grouped by baseline: within a third of their size (at least 1.5 pt) of the row's first glyph.
function rowsOf(glyphs: Glyph[]): Glyph[][] {
    const sorted = [...glyphs].sort((a, b) => a.y - b.y || a.x0 - b.x0)
    let rows: Glyph[][] = []
    for (const glyph of sorted) {
        const row = rows.at(-1)
        if (row && Math.abs(row[0]!.y - glyph.y) <= Math.max(1.5, 0.3 * glyph.size)) row.push(glyph)
        else rows.push([glyph])
    }
    // A glyph or two set off their line's baseline (a raised ر) join the nearest line spanning them.
    for (const row of rows.filter((row) => row.filter((glyph) => glyph.text.trim()).length <= 2)) {
        const glyph = row[0]!
        const hosts = rows.filter(
            (other) =>
                other !== row &&
                other.length > 2 &&
                Math.abs(other[0]!.y - glyph.y) <= 0.8 * glyph.size &&
                Math.min(...other.map((o) => o.x0)) <= glyph.x0 &&
                glyph.x1 <= Math.max(...other.map((o) => o.x1)),
        )
        if (hosts.length) {
            const host = hosts.reduce((best, other) => (Math.abs(other[0]!.y - glyph.y) < Math.abs(best[0]!.y - glyph.y) ? other : best))
            host.push(...row)
            row.length = 0
        }
    }
    rows = rows.filter((row) => row.length)
    return rows
}

// A row's segments: split where the gap is gutter-wide (2.5 sizes), or wider than 0.6 size across the
// middle of the page.
function segmentsOf(row: Glyph[], width: number): Segment[] {
    row.sort((a, b) => a.x0 - b.x0)
    const size = [...row].map((glyph) => glyph.size).sort((a, b) => a - b)[Math.floor(row.length / 2)]!
    const parts: Glyph[][] = [[row[0]!]]
    for (let at = 1; at < row.length; at++) {
        const previous = row[at - 1]!
        const glyph = row[at]!
        const gap = glyph.x0 - previous.x1
        if (gap > 2.5 * size || (gap > 0.6 * size && previous.x1 <= width / 2 + 6 && glyph.x0 >= width / 2 - 6)) parts.push([glyph])
        else parts.at(-1)!.push(glyph)
    }
    const segments: Segment[] = []
    for (const part of parts) {
        const segment = segmentOf(part, size)
        if (segment) segments.push(segment)
    }
    return segments
}

function segmentOf(part: Glyph[], size: number): Segment | null {
    // Fake bold: the same glyph drawn twice a fraction of a point apart («تتصصررييحح»): keep one.
    const glyphs = part.filter((glyph, at) => {
        const previous = part[at - 1]
        return !(
            previous &&
            glyph.text === previous.text &&
            glyph.text.trim() &&
            Math.abs(glyph.x0 - previous.x0) < 0.08 * size &&
            Math.abs(glyph.y - previous.y) < 0.5 &&
            Math.abs(glyph.x1 - previous.x1) < 0.08 * size
        )
    })
    // Spaces where the gap between two glyphs is wider than 0.18 size.
    const texts: string[] = []
    glyphs.forEach((glyph, at) => {
        const previous = glyphs[at - 1]
        if (previous && glyph.x0 - previous.x1 > 0.18 * size && previous.text !== " " && glyph.text !== " ") texts.push(" ")
        texts.push(glyph.text)
    })

    const heavy = glyphs.filter((glyph) => glyph.text.trim())
    const kinds = heavy.map((glyph) => kind(glyph.text))
    const rtl = kinds.filter((k) => k === "R").length
    const ltr = kinds.filter((k) => k === "L").length
    const arabic = rtl > 0 && rtl >= ltr

    let text = clean(arabic ? logical(texts.reverse()) : texts.join(""))
    const bold = heavy.length > 0 && heavy.filter((glyph) => glyph.bold).length > heavy.length / 2
    const title = bold && size >= 12.5
    if (arabic) {
        // Some fonts map to the Persian forms of yeh and kaf, which Arabic text never uses.
        text = joinLetters(text.replace(/\u06cc/g, "\u064a").replace(/\u06a9/g, "\u0643"))
        // text.py repairs title-size lines only; smaller bold headings («تفويض(الإمضاء») have the
        // same defect.
        text = bold ? titleSpaces(text) : parentheses(text)
    }
    if (!text) return null

    const garbled = arabic && heavy.filter((glyph) => !KNOWN_FAMILIES.test(glyph.family)).length > heavy.length / 2
    return {
        glyphs,
        x0: glyphs[0]!.x0,
        x1: glyphs.at(-1)!.x1,
        top: Math.min(...glyphs.map((glyph) => glyph.y - glyph.size)),
        baseline: glyphs[0]!.y,
        size,
        text,
        bold,
        title,
        garbled,
        confidence: confidence(heavy, garbled),
        column: "full",
    }
}

// A line's confidence: the mean of its glyphs' (1, or the share of the votes a glyph-table correction
// rests on, 0.8 for decoded French accents), and GARBLED_CONFIDENCE for a decorative font's line.
function confidence(glyphs: Glyph[], garbled: boolean): number {
    if (garbled) return GARBLED_CONFIDENCE
    if (!glyphs.length) return 1
    const mean = glyphs.reduce((sum, glyph) => sum + (glyph.text === "\ufffd" ? 0 : glyph.confidence), 0) / glyphs.length
    return Math.round(mean * 1000) / 1000
}

// --- Bidi -----------------------------------------------------------------------------------------

type Kind = "R" | "L" | "N" | "S" | ""

// Bidi classes R and AL (Hebrew, Arabic letters and their punctuation; not the Arabic comma, a
// common separator, nor the harakat, non-spacing marks), EN and AN (digits), CS, ES and ET.
const RTL = /[\u0590-\u05ff\u0608\u060b\u060d\u061b-\u064a\u066d-\u066f\u0671-\u06d5\u06e5\u06e6\u06ee\u06ef\u06fa-\u06ff\u0700-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const LETTER = /\p{L}/u
const DIGIT = /[0-9\u0660-\u0669\u06f0-\u06f9]/
const SEPARATOR = /^[.,/:\u060c\u00a0+\-#$%\u00b0\u066a]/

// "R" right-to-left letter, "L" left-to-right letter, "N" digit, "S" number separator, "" neutral.
function kind(glyph: string): Kind {
    for (const char of glyph) {
        if (DIGIT.test(char)) return "N"
        if (RTL.test(char)) return "R"
        if (LETTER.test(char)) return "L"
    }
    return SEPARATOR.test(glyph) ? "S" : ""
}

// Glyph texts in right-to-left visual order → logical text (text.py's _logical). A simplified bidi
// pass for right-to-left lines: a Latin run extends to its last Latin letter before the next Arabic
// letter, taking digits and neutrals in between; a digit run takes only single number separators
// between digits, so `1445 (20` stays two runs, and spaces between groups of thousands (seen from the
// right, a group of three digits then a space then a digit: «420 592 000»; text.py reverses those).
function logical(glyphs: string[]): string {
    const kinds = glyphs.map(kind)
    const out: string[] = []
    let at = 0
    while (at < glyphs.length) {
        if (kinds[at] !== "L" && kinds[at] !== "N") {
            out.push(glyphs[at]!)
            at++
            continue
        }
        let end = at
        let next = at + 1
        let group = kinds[at] === "N" ? 1 : 0 // digits since the last separator
        while (next < glyphs.length) {
            const thousands = glyphs[next] === " " && group === 3 && kinds[next + 1] === "N"
            if (kinds[next] === "N") {
                end = next
                group++
            } else if ((kinds[next] === "S" && kinds[next + 1] === "N") || thousands) group = 0
            else break
            next++
        }
        if (kinds[at] === "L" || kinds[next] === "L" || kinds.slice(at, end + 1).includes("L")) {
            next = end + 1
            while (next < glyphs.length && kinds[next] !== "R") {
                if (kinds[next] === "L") end = next
                next++
            }
        }
        out.push(glyphs.slice(at, end + 1).reverse().join(""))
        at = end + 1
    }
    return out.join("")
}

// --- Repairs --------------------------------------------------------------------------------------

function clean(text: string): string {
    // Presentation forms (Arabic ﺄﻣﻴﻨﺎﺕ, Latin ﬁ) to letters.
    if (/[\ufb00-\ufb06\ufb50-\ufdff\ufe70-\ufeff]/.test(text)) text = text.normalize("NFKC")
    return text
        .replace(/\ufffd/g, "") // a ligature glyph mapped to nothing: the word reads right without it
        .replace(/[\u00a0]/g, " ")
        .replace(/[\u200e\u200f]/g, "")
        .replace(/\u0640+/g, "") // tatweel, used for justification
        .replace(/[\u0000-\u001f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
}

// In bold title lines the space glyph is often mapped to a parenthesis: «مرسوم(رقم(2.21.481(صادر». A
// real parenthesis opens after a space or at the start of the line, and closes after digits, before
// a space, a punctuation mark or the end; any other parenthesis wedged between characters is a space.
// Unlike text.py, a parenthesis is judged by its role, not by the shape the font gives it (these
// lines also come with a visual «)» for the opening one: «1448 )26( أكتوبر( 2026(», «الأولى((1448
// )9(نوفمبر((2026(»), and the closing one is the last that could close before the next one that
// could open; an opening one never closed is a space too.
function titleSpaces(text: string): string {
    const PUNCTUATION = " .\u060c,\u061b:"
    const opens = (at: number) => (at === 0 || text[at - 1] === " ") && at + 1 < text.length && !" ()".includes(text[at + 1]!)
    const closes = (at: number) => at > 0 && /\d/.test(text[at - 1]!) && (at + 1 === text.length || PUNCTUATION.includes(text[at + 1]!))
    // Whether a parenthesis after `at` could close the one open, before any could open another.
    const later = (at: number) => {
        for (let next = at + 1; next < text.length; next++) {
            if (text[next] !== "(" && text[next] !== ")") continue
            if (opens(next)) return false
            if (closes(next)) return true
        }
        return false
    }
    const out: string[] = []
    let open = -1 // where the open parenthesis is, in out
    for (let at = 0; at < text.length; at++) {
        const c = text[at]!
        if (c !== "(" && c !== ")") {
            out.push(c)
            continue
        }
        if (open < 0 && opens(at)) {
            open = out.length
            out.push("(")
        } else if (open >= 0 && closes(at) && !later(at)) {
            open = -1
            out.push(")")
        } else out.push(" ")
    }
    if (open >= 0) out[open] = " "
    return out.join("").replace(/ {2,}/g, " ").trim()
}

// A final letter set off its word by a wide glyph advance («لجن ة», «مبل غ»): an Arabic letter alone
// between a word and a space or the end, which is never a word by itself (و is, and a letter followed
// by a digit or a bracket labels something), joins the word before it.
function joinLetters(text: string): string {
    return text.replace(/(?<=[\u0621-\u064a])\s([\u0621-\u0647\u0649-\u064a])(?=\s|$|[.\u060c,\u061b:])(?!\s*[\d(\-\u2013])/g, "$1")
}

// The PDFs map parentheses to their visual or logical shape inconsistently: set them from context.
function parentheses(text: string): string {
    const out = [...text]
    for (let at = 0; at < out.length; at++) {
        const c = out[at]!
        if (c !== "(" && c !== ")") continue
        const before = at > 0 ? out[at - 1]! : " "
        const after = at + 1 < out.length ? out[at + 1]! : " "
        if (' «»"-–'.includes(before) && after !== " ") out[at] = "("
        else if (' .,:;،؛«»"-–'.includes(after) && before !== " ") out[at] = ")"
    }
    return out.join("")
}

// --- Reading order --------------------------------------------------------------------------------

// Two-column reading order: blocks of column lines separated by full-width lines; in a block, the
// right column first in Arabic, the left one first in French.
function order(segments: Segment[], width: number, language: Language): Segment[] {
    const middle = width / 2
    for (const segment of segments) {
        if (segment.x0 < middle - 10 && segment.x1 > middle + 10) segment.column = "full"
        else segment.column = (segment.x0 + segment.x1) / 2 >= middle ? "right" : "left"
    }
    const first = language === "fr" ? "left" : "right"
    const second = language === "fr" ? "right" : "left"
    const sorted = [...segments].sort((a, b) => a.top - b.top)
    const ordered: Segment[] = []
    let block: Segment[] = []
    const flush = () => {
        ordered.push(...block.filter((segment) => segment.column === first))
        ordered.push(...block.filter((segment) => segment.column === second))
        block = []
    }
    for (const segment of sorted) {
        if (segment.column === "full") {
            flush()
            ordered.push(segment)
        } else block.push(segment)
    }
    flush()
    return ordered
}

// The running header or footer: a line near the top (or the bottom) of the page, short, carrying
// the gazette's title (as in enrichers/inspection.ts), with the other segments on its baseline (the
// issue number and date, the page number).
const TITLE = /الجريدة\s*الرسمية|BULLETIN\s+OFFICIEL/i
const HEADER_BAND = 0.15
const FOOTER_BAND = 0.88

function running(segments: Segment[], height: number): Set<Segment> {
    const band = segments.filter((segment) => segment.baseline / height <= HEADER_BAND || segment.baseline / height >= FOOTER_BAND)
    const titled = band.filter((segment) => {
        const text = segment.text.replace(/[\u0640\u0860-\u08ff]/g, "")
        return TITLE.test(text) && text.split(/\s+/).length <= 20
    })
    return new Set(band.filter((segment) => titled.some((title) => Math.abs(title.baseline - segment.baseline) <= 0.5 * title.size)))
}
