// A page's text layer as glyphs: each glyph's character, the code it is drawn with, its font and
// its place on the page. Read from pdf.js's operator list rather than its text content, because
// the text content hides what the fixes below need:
//
//   - the glyph code and the font of every character. getTextContent only returns strings, mapped
//     through the font's ToUnicode, and the gazette's fonts have broken maps. With the document
//     option fontExtraProperties, each glyph of a showText operation carries its original code
//     (the CID for Type0 fonts), and the font object its name, encoding and type;
//   - the glyphs in drawing order. getTextContent runs its own bidi pass on each text run, which
//     cannot be undone; lines.ts rebuilds lines from the glyphs instead, as digits' text.py does
//     with pdfminer.
//
// The operator list only carries the text state operators, so positions are computed here the way
// pdf.js's canvas renderer computes them (showText in display/canvas.js): the current transform,
// the text matrix, and per glyph its advance, character and word spacing, horizontal scale and
// TJ adjustments.
//
// Fixes applied per glyph, the PDFs' own defects (digits.solutions, corpus/README.md):
//
//   - simple fonts whose ToUnicode maps a printable ASCII code wrongly (EVDSJF+SakkalMajalla maps
//     the code of `6` to `1`): the encoding is preferred for printable ASCII, as poppler does;
//   - Type0 fonts whose map loses or swaps letters (SakkalMajalla-Bold, the heading font; `ذ` read
//     as `د` in the regular font): glyphs.csv, the true character of each (font family, glyph id),
//     voted across 120 issues by digits' glyphs.py;
//   - the old French layer that shows glyph ids as characters (`%8//(7,12)),&,(/` for BULLETIN
//     OFFICIEL): decoded by shifted.ts when the page asks for it.
import { readFileSync } from "node:fs"
import { AnnotationMode, OPS, Util, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs"

export interface Glyph {
    text: string // the character(s), fixes applied; "" when the font maps the code to nothing
    raw: string // the character(s) the font's own map gives
    code: number // the code drawn: the CID for Type0 fonts, the byte for simple fonts
    family: string // the font's name without its subset prefix: "SakkalMajalla-Bold"
    composite: boolean // a Type0 font
    bold: boolean
    // Quarter turns the glyph's baseline is rotated by, clockwise: 0 upright, 1 running down the page,
    // 2 upside down, 3 running up (tables printed in landscape on a portrait page). Positions are in
    // the glyph's upright frame: the page turned so that its baseline runs left to right (frame()).
    quarter: number
    x0: number // left edge, in points from the frame's left
    x1: number // right edge
    y: number // baseline, in points from the frame's top
    size: number // font size, in points
    confidence: number // 1, or less when a fix had to guess
}

export interface Layer {
    glyphs: Glyph[]
    width: number // points
    height: number
}

type Matrix = number[]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

interface State {
    ctm: Matrix
    font: Font | null
    fontSize: number
    fontDirection: number
    charSpacing: number
    wordSpacing: number
    hScale: number
    leading: number
    rise: number
    textMatrix: Matrix
    x: number
    y: number
    lineX: number
    lineY: number
}

// What pdf.js exports of a font with fontExtraProperties (FontFaceObject): only what is used here.
interface Font {
    name?: string
    loadedName: string
    composite?: boolean
    bold?: boolean
    isType3Font?: boolean
    vertical?: boolean
    fontMatrix?: Matrix
    defaultEncoding?: string[]
    differences?: string[] | Record<number, string>
}

// A glyph of a showText operation, as structured-cloned out of the worker.
interface OpGlyph {
    originalCharCode?: number
    unicode: string
    width: number
    isSpace: boolean
}

// Reads the glyphs of one page. The document must be opened with fontExtraProperties: true (see
// services/pdf), or glyph codes are missing and nothing can be fixed.
export async function layerOf(page: PDFPageProxy): Promise<Layer> {
    const viewport = page.getViewport({ scale: 1 })
    const operators = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE })
    const glyphs: Glyph[] = []
    const stack: State[] = []
    let state: State = {
        ctm: IDENTITY,
        font: null,
        fontSize: 0,
        fontDirection: 1,
        charSpacing: 0,
        wordSpacing: 0,
        hScale: 1,
        leading: 0,
        rise: 0,
        textMatrix: IDENTITY,
        x: 0,
        y: 0,
        lineX: 0,
        lineY: 0,
    }
    const fonts = new Map<string, Font>()
    const fontOf = (name: string): Font | null => {
        if (!fonts.has(name)) {
            try {
                fonts.set(name, page.commonObjs.get(name) as Font)
            } catch {
                return null // not resolved: a font pdf.js failed to load
            }
        }
        return fonts.get(name) ?? null
    }
    const moveText = (x: number, y: number) => {
        state.x = state.lineX += x
        state.y = state.lineY += y
    }

    for (let at = 0; at < operators.fnArray.length; at++) {
        const fn = operators.fnArray[at]
        const args = operators.argsArray[at] as any[]
        switch (fn) {
            case OPS.save:
                stack.push({ ...state }) // matrices are replaced, never changed in place
                break
            case OPS.restore:
                state = stack.pop() ?? state
                break
            case OPS.transform:
                state.ctm = Util.transform(state.ctm, args) as Matrix
                break
            case OPS.paintFormXObjectBegin:
                stack.push({ ...state })
                if (args[0]) state.ctm = Util.transform(state.ctm, Array.from(args[0] as ArrayLike<number>)) as Matrix
                break
            case OPS.paintFormXObjectEnd:
                state = stack.pop() ?? state
                break
            case OPS.beginText:
                state.textMatrix = IDENTITY
                state.x = state.lineX = state.y = state.lineY = 0
                break
            case OPS.setFont: {
                state.font = fontOf(args[0])
                const size = Number(args[1])
                state.fontSize = Math.abs(size)
                state.fontDirection = size < 0 ? -1 : 1
                break
            }
            case OPS.setCharSpacing:
                state.charSpacing = args[0]
                break
            case OPS.setWordSpacing:
                state.wordSpacing = args[0]
                break
            case OPS.setHScale:
                state.hScale = args[0] / 100
                break
            case OPS.setLeading:
                state.leading = -args[0]
                break
            case OPS.setTextRise:
                state.rise = args[0]
                break
            case OPS.moveText:
                moveText(args[0], args[1])
                break
            case OPS.setLeadingMoveText:
                state.leading = args[1]
                moveText(args[0], args[1])
                break
            case OPS.setTextMatrix:
                state.textMatrix = Array.from(args[0] as ArrayLike<number>)
                state.x = state.lineX = state.y = state.lineY = 0
                break
            case OPS.nextLine:
                moveText(0, state.leading)
                break
            case OPS.showText:
                show(state, args[0] as (OpGlyph | number)[], viewport.transform, viewport.width, viewport.height, glyphs)
                break
        }
    }
    return { glyphs, width: viewport.width, height: viewport.height }
}

// One showText operation: the glyphs' places, as pdf.js's canvas showText advances through them.
function show(state: State, items: (OpGlyph | number)[], viewport: Matrix, width: number, height: number, into: Glyph[]): void {
    const font = state.font
    if (!font || font.isType3Font || font.vertical || state.fontSize === 0) return
    const fontMatrix = font.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0]
    const hScale = state.hScale * state.fontDirection
    const advanceScale = state.fontSize * fontMatrix[0]!
    // Text space to page space (viewport: points, origin top left).
    const matrix = Util.transform(Util.transform(viewport, state.ctm), state.textMatrix) as Matrix
    const point = (x: number, y: number) => [
        x * matrix[0]! + y * matrix[2]! + matrix[4]!,
        x * matrix[1]! + y * matrix[3]! + matrix[5]!,
    ]
    const family = familyOf(font.name ?? font.loadedName)
    const bold = /bold|black|heavy/i.test(font.name ?? "") || !!font.bold

    let x = 0
    for (const item of items) {
        if (typeof item === "number") {
            x -= (item * state.fontSize) / 1000
            continue
        }
        const spacing = (item.isSpace ? state.wordSpacing : 0) + state.charSpacing
        const advance = item.width * advanceScale
        const left = state.x + x * hScale
        const right = state.x + (x + advance) * hScale
        const baseline = state.y + state.rise
        const [ax, ay] = point(left, baseline)
        const [bx, by] = point(right, baseline)
        const [tx, ty] = point(left, baseline + state.fontSize)
        // The baseline's direction is the glyph's up vector turned a quarter clockwise (y points down).
        const quarter = (((Math.round(Math.atan2(tx! - ax!, -(ty! - ay!)) / (Math.PI / 2)) % 4) + 4) % 4) as number
        const [fx, fy] = frame(quarter, ax!, ay!, width, height)
        const code = item.originalCharCode ?? item.unicode.codePointAt(0) ?? 0
        const fixed = fix(font, family, code, item.unicode)
        into.push({
            text: fixed.text,
            raw: item.unicode,
            code,
            family,
            composite: !!font.composite,
            bold,
            quarter,
            x0: fx,
            x1: fx + Math.hypot(bx! - ax!, by! - ay!),
            y: fy,
            size: Math.hypot(tx! - ax!, ty! - ay!),
            confidence: fixed.confidence,
        })
        x += advance + spacing * state.fontDirection
    }
    state.x += x * hScale
}

// A point of the page (points, origin top left) in the frame of text rotated by `quarter` quarter
// turns: the page turned so that such text runs left to right, origin at the turned page's top left.
// Its size is the page's, width and height swapped for odd quarters.
export function frame(quarter: number, x: number, y: number, width: number, height: number): [number, number] {
    switch (quarter) {
        case 1:
            return [y, width - x]
        case 2:
            return [width - x, height - y]
        case 3:
            return [height - y, x]
        default:
            return [x, y]
    }
}

// "EVDSJF+SakkalMajalla" → "SakkalMajalla". pdfminer (and so glyphs.csv) keeps PDF name escapes
// ("Times#20New#20Roman"); pdf.js decodes them: both are decoded before comparing.
export function familyOf(name: string): string {
    return name
        .split("+")
        .at(-1)!
        .replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

// --- Fixes ----------------------------------------------------------------------------------------

// Glyph names of the printable ASCII characters, for simple fonts' encodings.
const ASCII_NAMES: Record<string, string> = (() => {
    const names = [
        "space", "exclam", "quotedbl", "numbersign", "dollar", "percent", "ampersand", "quotesingle",
        "parenleft", "parenright", "asterisk", "plus", "comma", "hyphen", "period", "slash",
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
        "colon", "semicolon", "less", "equal", "greater", "question", "at",
    ]
    const table: Record<string, string> = {}
    names.forEach((name, at) => (table[name] = String.fromCharCode(0x20 + at)))
    for (let at = 0; at < 26; at++) {
        table[String.fromCharCode(0x41 + at)] = String.fromCharCode(0x41 + at)
        table[String.fromCharCode(0x61 + at)] = String.fromCharCode(0x61 + at)
    }
    const rest = ["bracketleft", "backslash", "bracketright", "asciicircum", "underscore", "grave"]
    rest.forEach((name, at) => (table[name] = String.fromCharCode(0x5b + at)))
    Object.assign(table, { braceleft: "{", bar: "|", braceright: "}", asciitilde: "~" })
    return table
})()

interface Correction {
    char: string
    share: number
}

// glyphs.csv (digits.solutions, corpus/glyphs.py): for each (font family, glyph id) of the Type0
// fonts, the character the issues' maps give it most often, its share of the votes and in how many
// issues it was seen. Applied as digits' text.py applies it: entries with a share of at least 0.6,
// seen in at least 3 issues; a glyph the issue maps otherwise gets the table's character, with the
// share as its confidence.
//
// Not ported: text.py's resolution of ambiguous glyphs, letter bodies several letters share, their
// dots being separate glyphs (glyph 1756 of SakkalMajalla serves س ش ص ض). It tries each candidate
// letter in the word against a vocabulary learned from vision-read index titles (vocabulary.json,
// 535 KB) and keeps the commonest spelling; without it, the majority is used, as text.py does for a
// word its vocabulary does not know. 69 entries of the table are such glyphs.
const TABLE: Map<string, Correction> = (() => {
    const table = new Map<string, Correction>()
    const text = readFileSync(new URL("./glyphs.csv", import.meta.url), "utf8")
    const [header, ...rows] = csv(text)
    const [family, cid, char, share, issues] = ["family", "cid", "char", "share", "issues"].map((name) => header!.indexOf(name))
    for (const row of rows) {
        if (row.length < header!.length) continue
        const votes = Number(row[share!])
        if (votes < 0.6 || Number(row[issues!]) < 3) continue
        table.set(`${familyOf(row[family!]!)}\u0000${row[cid!]}`, { char: row[char!]!, share: votes })
    }
    return table
})()

// The rows of a CSV file (RFC 4180: quoted fields, doubled quotes).
function csv(text: string): string[][] {
    const rows: string[][] = []
    let row: string[] = []
    let field = ""
    let quoted = false
    for (let at = 0; at < text.length; at++) {
        const c = text[at]!
        if (quoted) {
            if (c === '"' && text[at + 1] === '"') {
                field += '"'
                at++
            } else if (c === '"') quoted = false
            else field += c
        } else if (c === '"') quoted = true
        else if (c === ",") {
            row.push(field)
            field = ""
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[at + 1] === "\n") at++
            row.push(field)
            rows.push(row)
            row = []
            field = ""
        } else field += c
    }
    if (field !== "" || row.length) rows.push([...row, field])
    return rows
}

function fix(font: Font, family: string, code: number, unicode: string): { text: string; confidence: number } {
    if (!font.composite) {
        // Simple font: the encoding wins for printable ASCII, whatever the map says (SakkalMajalla-Bold
        // maps the code of `6` to `ن`, of `2` to `(`).
        const differences = font.differences as Record<number, string> | undefined
        const name = differences?.[code] || font.defaultEncoding?.[code]
        return { text: (name && ASCII_NAMES[name]) || unicode, confidence: 1 }
    }
    const correction = TABLE.get(`${family}\u0000${code}`)
    if (!correction || correction.char === unicode) return { text: unicode, confidence: 1 }
    return { text: correction.char, confidence: correction.share }
}
