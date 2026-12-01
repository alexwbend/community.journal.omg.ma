// The body extractor: the lines an entry's page range holds, cut to the text the entry announces,
// with its checks. Ported from digits.solutions' corpus/extract.py — its three ideas:
//
//   title   a text starts after its title block and the body runs to the NEXT text's block or a
//           section banner. Location already found the blocks (services/location: `startLine` is
//           the line after the block), so the cut here starts there and ends at the next text's
//           start: the page range ends at the next text's first page (pdfEnd), and when the next
//           block opens that page — its bold lines sit at the very top — the text ends the page
//           before (decided on the workload page; moves 101 ends in the located set). Otherwise
//           the body ends just before the next text's block, wherever it sits on the page;
//   markers a body marks its page breaks as extract.py's files do: a "[page N]" line (N, the PDF
//           page) before the first line of every page but the first — what the corpus and the
//           Akoma Ntoso gate expect;
//   checks the words every Moroccan legal text opens with and the closing formula its end shows
//           (the first 12 words and last 60 words; harakat out of the opening), and the title
//           block itself. The codes are the rules table's (services/flags): title-block-missing,
//           opening-unusual, closing-missing.
import type { Detection } from "../flags"
import type { Line } from "../pages"

// extract.py's formulas. An opening is any of these in the first 12 words; a closing, any of
// those in the last 60.
const OPENINGS = ["الحمد لله", "إن ", "ان ", "رئيس الحكومة", "وزير", "بناء على", "الوزير", "والي بنك المغرب", "المجلس", "يصادق"]
const CLOSINGS = ["وحرر", "حرر ب", "الإمضاء", "الامضاء", "وقعه بالعطف", "ينشر هذا", "تنشر هذه", "يسند تنفيذ"]

export const HARAKAT = /[\u064B-\u0652]/g

// The pages of the range as the reader returns them: the pages in order, `index` 1-based.
export interface Page {
    index: number
    lines: Line[]
}

// The next entry in index order — where its block sits, per location (pdfEnd convention), and
// whether its start was confirmed at all (unconfirmed: the cut runs to the range's end).
export interface Next {
    pdfStart: number
    startLine: number | null
    confirmed: boolean
}

export interface Input {
    startLine: number | null // where the body begins on the first page (location's Text.startLine)
    titleBlock: boolean // location found the entry's title block (by number, title or rank)
    pages: Page[]
    next: Next | null
}

export interface Extraction {
    state: "ok" | "review"
    lines: string[] // one printed line per line, "[page N]" between pages
    chars: number // the body's code points
    articles: number // lines of المادة/فصل count
    opening: string // the first eight words
    closing: string // the last eight words
    checks: string[] // the rules' codes (severity the table carries)
}

// Where the next text's block begins on its page: above its line-after-block..., its bold lines
// (the reader marks a body title bold: Line.title). An opening block has no line above it.
function blockStart(page: Page, after: number | null): number | null {
    if (after === null) return null
    let start = Math.min(after, page.lines.length)
    while (start > 0 && page.lines[start - 1]!.title) start--
    return start
}

export function extractText(input: Input): Extraction {
    // The cut's end: the range's last page is the next text's start; where its block opens that
    // very page, the text ends the page before (decided), elsewhere right before the block.
    const pages = [...input.pages]
    let stopAt: { index: number; line: number } | null = null
    if (input.next?.confirmed && pages.length) {
        const last = pages.at(-1)!
        if (input.next.pdfStart === last.index) {
            const start = blockStart(last, input.next.startLine)
            if (start !== null) {
                if (start > 0) stopAt = { index: last.index, line: start }
                else pages.pop() // the next block opens the page: the text ends the page before
            }
        }
    }
    const from = input.startLine ?? 0
    const out: string[] = []
    let previous: number | null = null
    for (const page of pages) {
        const first = page.index === pages[0]!.index
        let at = first ? Math.max(0, from) : 0
        const stop = stopAt?.index === page.index ? stopAt.line : page.lines.length
        for (; at < stop && at < page.lines.length; at++) {
            if (previous !== null && previous !== page.index) out.push(`[page ${page.index}]`)
            previous = page.index
            out.push(page.lines[at]!.text)
        }
    }
    while (out.length && out.at(-1)!.startsWith("[page")) out.pop()

    const words = out.filter((line) => !line.startsWith("[page")).join(" ").split(/\s+/)
    const opening = words.slice(0, 8).join(" ")
    const closing = words.slice(-8).join(" ")
    const checks: string[] = []
    if (!input.titleBlock) checks.push("title-block-missing")
    if (!OPENINGS.some((formula) => words.slice(0, 12).join(" ").replace(HARAKAT, "").includes(formula))) checks.push("opening-unusual")
    if (!CLOSINGS.some((formula) => words.slice(-60).join(" ").includes(formula))) checks.push("closing-missing")
    const body = out.join("\n")
    return {
        state: checks.length ? "review" : "ok",
        lines: out,
        chars: [...body].length,
        articles: (body.match(/^المادة\s|^الفصل\s/gm) ?? []).length,
        opening,
        closing,
        checks,
    }
}

export function detections(checks: readonly string[]): Detection[] {
    return checks.map((code) => ({ code, detail: null }))
}
