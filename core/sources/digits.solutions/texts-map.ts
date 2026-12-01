// What the texts seed makes of digits.solutions' texts (its laboratory/corpus folder): a Text's
// fields from a row of texts.csv and the body file texts/<id>.txt. Pure, so it is tested without
// a database (texts-map.test.ts).
//
// The row's columns come from extract.py (text-layer issues) and vision_text.py (scanned
// pages, transcribed by a vision model). The body file holds one printed line per line, and a
// "[page N]" line where a page break falls inside the text (N as digits.solutions computed it,
// not always the PDF page: extract.py writes a number one above the printed page, vision_text.py
// the printed page or "?"). Those marker lines are kept in `lines`: they are digits.solutions'
// reading as it was, and the later enricher replaces it, so nothing is lost or invented here.
export type SeedText = {
    language: string
    number: string // the issue's, as digits.solutions writes it (the seed maps it to ours)
    position: number
    csvNumber: string | null // the text's own number, as extracted (checked against the Entry's)
    csvType: string
    pdfStart: number | null
    pdfEnd: number | null
    located: string | null
    articles: number | null
    imagePages: number | null
    opening: string | null
    closing: string | null
    checks: string[]
    vision: boolean
    declaredChars: number | null // what texts.csv says, checked against the file
    declaredLines: number | null
}

// An entry id "7073-bis#1" as its issue and position.
export function parseId(id: string): { issue: string; position: number } {
    const match = /^(.+)#(\d+)$/.exec(id.trim())
    if (!match) throw new Error(`text id: not <issue>#<position>: ${JSON.stringify(id)}`)
    return { issue: match[1]!, position: Number(match[2]) }
}

// The body file of an entry id: "6922#6" → "texts/6922-6.txt", "7073-bis#1" → "texts/7073-bis-1.txt".
export function textFile(id: string): string {
    return `texts/${id.trim().replace("#", "-")}.txt`
}

// "11-12" → 11 and 12, "7" → 7 and 7, "" (a vision text with no pages found) → nulls. Anything
// else is `invalid` and gives nulls too: extract.py wrote "-2757-4" for three texts (7088#13,
// 7299#20, 7299#22) whose page offset it got wrong, and those pages mean nothing.
export function pdfRange(value: string | undefined): { start: number | null; end: number | null; invalid: boolean } {
    const trimmed = (value ?? "").trim()
    if (trimmed === "") return { start: null, end: null, invalid: false }
    const match = /^(\d+)(?:-(\d+))?$/.exec(trimmed)
    if (!match || Number(match[1]) < 1) return { start: null, end: null, invalid: true }
    const start = Number(match[1])
    return { start, end: match[2] ? Number(match[2]) : start, invalid: false }
}

// digits.solutions' free-text checks and the codes they stand for. extract.py writes the first
// three and the image one, vision_text.py the last two; anything else (a note by hand, like "cut
// by hand after the signature…") stays as `other:<text>`, cut to 80 characters. The seed adds
// `pdf-pages-invalid` itself, for a pdf_pages value that is no page range.
const CHECKS: [RegExp, string][] = [
    [/^title block not found on the start page$/, "title-block-missing"],
    [/^title not found in the transcription$/, "title-block-missing"],
    [/^unusual opening$/, "opening-unusual"],
    [/^no closing formula in the last words$/, "closing-missing"],
    [/^\d+ pages? without text \(images, need OCR\)/, "image-pages"],
    [/^printed page numbers differ from the index/, "printed-pages-differ"],
]

export function checkCodes(checks: string | undefined): string[] {
    const codes: string[] = []
    for (const message of (checks ?? "").split("; ")) {
        const trimmed = message.trim()
        if (trimmed === "") continue
        const known = CHECKS.find(([pattern]) => pattern.test(trimmed))
        const code = known ? known[1] : `other:${trimmed.slice(0, 80)}`
        if (!codes.includes(code)) codes.push(code)
    }
    return codes
}

// Whether the body came from a paid vision read, whoever paid. vision_text.py writes `vision` in
// title_block when it found the text's title in its transcription (all 16 such texts of the
// corpus), and its own message in checks when it did not (title_block is then "no", like
// extract.py's); the text-layer extractor never writes either. A text-layer text with image pages
// ("need OCR") is not vision: those pages are missing from it, not transcribed.
export function isVision(row: Record<string, string>): boolean {
    return row.title_block?.trim() === "vision" || (row.checks ?? "").split("; ").includes("title not found in the transcription")
}

// The state a seeded text starts in: ok when digits.solutions found nothing wrong, else review.
export function seedState(checks: string[]): string {
    return checks.length === 0 ? "ok" : "review"
}

function text(value: string | undefined): string | null {
    const trimmed = (value ?? "").replaceAll("\u0000", "").trim()
    return trimmed === "" ? null : trimmed
}

function integer(value: string | undefined, what: string): number | null {
    const trimmed = (value ?? "").trim()
    if (trimmed === "") return null
    if (!/^\d+$/.test(trimmed)) throw new Error(`${what}: not an integer: ${JSON.stringify(value)}`)
    return Number(trimmed)
}

export function seedText(language: string, row: Record<string, string>): SeedText {
    const { issue, position } = parseId(row.id!)
    const { start, end, invalid } = pdfRange(row.pdf_pages)
    const where = `${language}/${row.id}`
    return {
        language,
        number: issue,
        position,
        csvNumber: text(row.number),
        csvType: (row.type ?? "").trim(),
        pdfStart: start,
        pdfEnd: end,
        located: text(row.title_block),
        articles: integer(row.articles, `${where} articles`),
        imagePages: integer(row.image_pages, `${where} image_pages`),
        opening: text(row.opening),
        closing: text(row.closing),
        checks: invalid ? [...checkCodes(row.checks), "pdf-pages-invalid"] : checkCodes(row.checks),
        vision: isVision(row),
        declaredChars: integer(row.chars, `${where} chars`),
        declaredLines: integer(row.lines, `${where} lines`),
    }
}

// A body file's lines and counts. The file is the text and one final line break; the counts are
// the ones extract.py makes (characters as Python counts them, code points; lines of the text
// without that final break, none for an empty text). NUL cannot be stored and is dropped.
export function bodyLines(file: string): { lines: { text: string }[]; chars: number; lineCount: number } {
    const body = (file.endsWith("\n") ? file.slice(0, -1) : file).replaceAll("\u0000", "")
    const lines = body === "" ? [] : body.split("\n").map((text) => ({ text }))
    let chars = 0
    for (const _ of body) chars++
    return { lines, chars, lineCount: lines.length }
}
