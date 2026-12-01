// Vendored from laboratory/old.journal.omg.ma/api/parser/markleft2.ts (see its REPORT.md): extracts
// positioned text fragments from a PDF through qpdf, resolving CID fonts through their ToUnicode CMaps.
// Requires the qpdf binary on the host. Kept verbatim so improvements can be diffed against the original.

import { unlink, writeFile } from "node:fs/promises"
import { spawn } from "node:child_process"

// ============================================================================
// Types
// ============================================================================

interface State {
    font: string       // font name like /C2_0
    fontRef: string    // font object ref like "207 0 R"
    fontSize: number
    x: number
    y: number
    charSpacing: number
    wordSpacing: number
}

export interface Fragment {
    text: string
    state: State
    baseFont: string
    symbol: string
    width: number
    height: number
    page: number
    pageHeight: number
    color: string
}

type CMap = Map<number, string>        // CID -> Unicode string
type PageFonts = Map<string, string>   // /C2_0 -> "207 0 R"
type FontWidthsType = { widths: Map<number, number>; defaultWidth: number }

// ============================================================================
// Grouping Types
// ============================================================================

export type GroupCriteria = "line" | "page" | "column" | "font" | "style"

export interface GroupOptions {
    lineThreshold?: number    // Y proximity threshold for line grouping (default: 5)
    columnThreshold?: number  // X midpoint for column detection
}

export interface FragmentGroup {
    key: string | number
    x: number
    y: number
    w: number
    h: number
    page?: number
    signature?: string
    fragments?: Fragment[]
}

export interface ParagraphGroup {
    key: string
    x: number
    y: number
    w: number
    h: number
    page: number
    signature: string
    color: string
    lines: FragmentGroup[]
}

// ============================================================================
// Graphics / Path Types
// ============================================================================

export type Matrix = [number, number, number, number, number, number]

export interface Rect {
    x: number   // left edge in page space
    y: number   // bottom edge in page space
    w: number
    h: number
    page: number
}

export interface Line {
    x1: number
    y1: number
    x2: number
    y2: number
    page: number
}

export interface TableCell {
    row: number
    col: number
    x: number
    y: number
    w: number
    h: number
    page: number
    fragments: Fragment[]
    text: string
}

export interface TableGroup {
    page: number
    x: number
    y: number
    w: number
    h: number
    rows: number
    cols: number
    cells: TableCell[]
}

// ============================================================================
// Color Utilities
// ============================================================================

const SIGNATURE_COLORS = [
    "#e6194b", "#3cb44b", "#ffe119", "#4363d8", "#f58231",
    "#911eb4", "#46f0f0", "#f032e6", "#bcf60c", "#fabebe",
    "#008080", "#e6beff", "#9a6324", "#fffac8", "#800000",
    "#aaffc3", "#808000", "#ffd8b1", "#000075", "#808080",
]

const signatureColorMap = new Map<string, string>()
let nextColorIndex = 0

function getColorForSignature(signature: string): string {
    if (!signatureColorMap.has(signature)) {
        const color = SIGNATURE_COLORS[nextColorIndex % SIGNATURE_COLORS.length]
        signatureColorMap.set(signature, color)
        nextColorIndex++
    }
    return signatureColorMap.get(signature)!
}

export function resetSignatureColors() {
    signatureColorMap.clear()
    nextColorIndex = 0
}

// ============================================================================
// Matrix / Transform Utilities
// ============================================================================

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0]

function matMul(m1: Matrix, m2: Matrix): Matrix {
    return [
        m1[0] * m2[0] + m1[1] * m2[2],
        m1[0] * m2[1] + m1[1] * m2[3],
        m1[2] * m2[0] + m1[3] * m2[2],
        m1[2] * m2[1] + m1[3] * m2[3],
        m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
        m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
    ]
}

function transformPoint(x: number, y: number, m: Matrix): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function clusterValues(values: number[], threshold: number): number[][] {
    if (values.length === 0) return []
    const sorted = [...new Set(values)].sort((a, b) => a - b)
    const clusters: number[][] = [[sorted[0]]]
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] - sorted[i - 1] <= threshold) {
            clusters[clusters.length - 1].push(sorted[i])
        } else {
            clusters.push([sorted[i]])
        }
    }
    return clusters
}

function clusterCenter(cluster: number[]): number {
    return cluster.reduce((a, b) => a + b, 0) / cluster.length
}

// ============================================================================
// Helper Functions
// ============================================================================

async function runQpdf(args: string[]): Promise<{ stdout: string; exitCode: number }> {
    return new Promise((resolve, reject) => {
        const proc = spawn("qpdf", args)
        
        let stdout = ""
        let stderr = ""
        
        proc.stdout.on("data", (data) => {
            stdout += data.toString()
        })
        
        proc.stderr.on("data", (data) => {
            stderr += data.toString()
        })
        
        proc.on("error", reject)
        
        proc.on("close", (code) => {
            if (code === 0 || code === 3) {
                resolve({ stdout, exitCode: code ?? 0 })
            } else {
                reject(new Error(`qpdf failed with exit code ${code}: ${stderr}`))
            }
        })
    })
}

// Parse CID font /W array format
function parseCIDWidths(wArray: any[]): Map<number, number> {
    const widths = new Map<number, number>()
    let i = 0
    while (i < wArray.length) {
        const first = wArray[i]
        const second = wArray[i + 1]

        if (Array.isArray(second)) {
            for (let j = 0; j < second.length; j++) {
                widths.set(first + j, second[j])
            }
            i += 2
        } else if (typeof second === "number" && typeof wArray[i + 2] === "number") {
            const last = second
            const width = wArray[i + 2]
            for (let cid = first; cid <= last; cid++) {
                widths.set(cid, width)
            }
            i += 3
        } else {
            i++
        }
    }
    return widths
}

function parseCMap(text: string): CMap {
    const cmap: CMap = new Map()

    // Parse beginbfchar ... endbfchar blocks
    const bfcharRegex = /beginbfchar\s*([\s\S]*?)\s*endbfchar/g
    let match
    while ((match = bfcharRegex.exec(text)) !== null) {
        const block = match[1]
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g
        let lineMatch
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const srcCode = parseInt(lineMatch[1], 16)
            const dstHex = lineMatch[2]
            let dstString = ""
            for (let i = 0; i < dstHex.length; i += 4) {
                const codePoint = parseInt(dstHex.slice(i, i + 4), 16)
                dstString += String.fromCodePoint(codePoint)
            }
            cmap.set(srcCode, dstString)
        }
    }

    // Parse beginbfrange ... endbfrange blocks
    const bfrangeRegex = /beginbfrange\s*([\s\S]*?)\s*endbfrange/g
    while ((match = bfrangeRegex.exec(text)) !== null) {
        const block = match[1]
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]+\])/g
        let lineMatch
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const startCode = parseInt(lineMatch[1], 16)
            const endCode = parseInt(lineMatch[2], 16)
            const dst = lineMatch[3]

            if (dst.startsWith("[")) {
                const dstArray = dst.match(/<([0-9A-Fa-f]+)>/g) || []
                for (let i = 0; i <= endCode - startCode && i < dstArray.length; i++) {
                    const dstHex = dstArray[i].slice(1, -1)
                    let dstString = ""
                    for (let j = 0; j < dstHex.length; j += 4) {
                        const codePoint = parseInt(dstHex.slice(j, j + 4), 16)
                        dstString += String.fromCodePoint(codePoint)
                    }
                    cmap.set(startCode + i, dstString)
                }
            } else {
                const dstStartHex = dst.slice(1, -1)
                const dstStart = parseInt(dstStartHex, 16)
                for (let i = 0; i <= endCode - startCode; i++) {
                    cmap.set(startCode + i, String.fromCodePoint(dstStart + i))
                }
            }
        }
    }

    return cmap
}

// ============================================================================
// Grouping Functions
// ============================================================================

export function getDocumentFingerprint(fragments: Fragment[]): string {
    const signatures = new Set<string>()
    for (const f of fragments) {
        const sig = `${f.baseFont}|${f.state.fontSize}`
        signatures.add(sig)
    }
    return [...signatures].sort().join(";")
}

export function groupFragments(
    fragments: Fragment[],
    criteria: GroupCriteria,
    options: GroupOptions = {}
): FragmentGroup[] {
    const { lineThreshold = 5, columnThreshold } = options

    switch (criteria) {
        case "line": {
            const pageFragments = new Map<number, Fragment[]>()
            for (const f of fragments) {
                if (!pageFragments.has(f.page)) pageFragments.set(f.page, [])
                pageFragments.get(f.page)!.push(f)
            }
            
            const pageMidpoints = new Map<number, number>()
            for (const [page, frags] of pageFragments) {
                const minX = Math.min(...frags.map((f) => f.state.x))
                const maxX = Math.max(...frags.map((f) => f.state.x + f.width))
                pageMidpoints.set(page, (minX + maxX) / 2)
            }
            
            const lines = new Map<string, Fragment[]>()
            for (const f of fragments) {
                const roundedY = Math.round(f.state.y / lineThreshold) * lineThreshold
                const midX = pageMidpoints.get(f.page)!
                const column = f.state.x < midX ? "L" : "R"
                const key = `${f.page}-${column}-${roundedY}`
                if (!lines.has(key)) lines.set(key, [])
                lines.get(key)!.push(f)
            }
            
            return [...lines.entries()]
                .sort((a, b) => {
                    const [pageA, colA, yA] = [
                        parseInt(a[0].split("-")[0]),
                        a[0].split("-")[1],
                        parseInt(a[0].split("-")[2])
                    ]
                    const [pageB, colB, yB] = [
                        parseInt(b[0].split("-")[0]),
                        b[0].split("-")[1],
                        parseInt(b[0].split("-")[2])
                    ]
                    if (pageA !== pageB) return pageA - pageB
                    if (colA !== colB) return colA === "R" ? -1 : 1
                    return yB - yA
                })
                .map(([key, frags]) => {
                    const sorted = frags.sort((a, b) => a.state.x - b.state.x)
                    const x = Math.min(...sorted.map((f) => f.state.x))
                    const maxX = Math.max(...sorted.map((f) => f.state.x + f.width))
                    const w = maxX - x
                    const h = Math.max(...sorted.map((f) => f.height))
                    const page = sorted[0].page
                    const y = Math.min(...sorted.map((f) => f.state.y))
                    
                    const sigCounts = new Map<string, number>()
                    for (const f of sorted) {
                        const sig = `${f.baseFont}@${f.state.fontSize}`
                        sigCounts.set(sig, (sigCounts.get(sig) || 0) + f.text.length)
                    }
                    const signature = [...sigCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ""
                    
                    return { key, x, y, w, h, page, signature, fragments: sorted } as FragmentGroup
                })
        }

        case "page": {
            const pages = new Map<number, Fragment[]>()
            for (const f of fragments) {
                if (!pages.has(f.page)) pages.set(f.page, [])
                pages.get(f.page)!.push(f)
            }
            return [...pages.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([page, frags]) => {
                    const x = Math.min(...frags.map((f) => f.state.x))
                    const y = Math.min(...frags.map((f) => f.state.y))
                    const maxX = Math.max(...frags.map((f) => f.state.x + f.width))
                    const maxY = Math.max(...frags.map((f) => f.state.y + f.height))
                    return { key: page, x, y, w: maxX - x, h: maxY - y, fragments: frags }
                })
        }

        case "column": {
            const midX =
                columnThreshold ??
                (Math.min(...fragments.map((f) => f.state.x)) +
                    Math.max(...fragments.map((f) => f.state.x))) / 2

            const left: Fragment[] = []
            const right: Fragment[] = []
            for (const f of fragments) {
                if (f.state.x < midX) left.push(f)
                else right.push(f)
            }
            
            const computeBounds = (frags: Fragment[]) => {
                if (frags.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
                const x = Math.min(...frags.map((f) => f.state.x))
                const y = Math.min(...frags.map((f) => f.state.y))
                const maxX = Math.max(...frags.map((f) => f.state.x + f.width))
                const maxY = Math.max(...frags.map((f) => f.state.y + f.height))
                return { x, y, w: maxX - x, h: maxY - y }
            }
            
            return [
                { key: "left", ...computeBounds(left), fragments: left },
                { key: "right", ...computeBounds(right), fragments: right },
            ]
        }

        case "font": {
            const fonts = new Map<string, Fragment[]>()
            for (const f of fragments) {
                if (!fonts.has(f.baseFont)) fonts.set(f.baseFont, [])
                fonts.get(f.baseFont)!.push(f)
            }
            return [...fonts.entries()].map(([font, frags]) => {
                const x = Math.min(...frags.map((f) => f.state.x))
                const y = Math.min(...frags.map((f) => f.state.y))
                const maxX = Math.max(...frags.map((f) => f.state.x + f.width))
                const maxY = Math.max(...frags.map((f) => f.state.y + f.height))
                return { key: font, x, y, w: maxX - x, h: maxY - y, fragments: frags }
            })
        }

        case "style": {
            const styles = new Map<string, Fragment[]>()
            for (const f of fragments) {
                const key = `${f.baseFont}@${f.state.fontSize}`
                if (!styles.has(key)) styles.set(key, [])
                styles.get(key)!.push(f)
            }
            return [...styles.entries()].map(([style, frags]) => {
                const x = Math.min(...frags.map((f) => f.state.x))
                const y = Math.min(...frags.map((f) => f.state.y))
                const maxX = Math.max(...frags.map((f) => f.state.x + f.width))
                const maxY = Math.max(...frags.map((f) => f.state.y + f.height))
                return { key: style, x, y, w: maxX - x, h: maxY - y, fragments: frags }
            })
        }

        default:
            return [{ key: "all", x: 0, y: 0, w: 0, h: 0, fragments }]
    }
}

export function groupParagraphs(lines: FragmentGroup[]): ParagraphGroup[] {
    if (lines.length === 0) return []

    const paragraphs: ParagraphGroup[] = []
    let currentLines: FragmentGroup[] = [lines[0]]
    let currentSignature = lines[0].signature || ""
    let currentPage = lines[0].page || 1

    for (let i = 1; i < lines.length; i++) {
        const line = lines[i]
        const lineSignature = line.signature || ""
        const linePage = line.page || 1

        if (lineSignature !== currentSignature || linePage !== currentPage) {
            paragraphs.push(createParagraph(currentLines, currentSignature, currentPage, paragraphs.length))
            currentLines = [line]
            currentSignature = lineSignature
            currentPage = linePage
        } else {
            currentLines.push(line)
        }
    }

    if (currentLines.length > 0) {
        paragraphs.push(createParagraph(currentLines, currentSignature, currentPage, paragraphs.length))
    }

    return paragraphs
}

function createParagraph(lines: FragmentGroup[], signature: string, page: number, index: number): ParagraphGroup {
    const x = Math.min(...lines.map((l) => l.x))
    const y = Math.min(...lines.map((l) => l.y))
    const maxX = Math.max(...lines.map((l) => l.x + l.w))
    const maxY = Math.max(...lines.map((l) => l.y + l.h))
    const color = getColorForSignature(signature)

    return { key: `p${index}`, x, y, w: maxX - x, h: maxY - y, page, signature, color, lines }
}

export function groupBy(fragments: Fragment[]) {
    return new FragmentGrouper(fragments)
}

class FragmentGrouper {
    private groups: FragmentGroup[]

    constructor(fragments: Fragment[]) {
        this.groups = [{ key: "all", x: 0, y: 0, w: 0, h: 0, fragments }]
    }

    by(criteria: GroupCriteria, options: GroupOptions = {}): this {
        const newGroups: FragmentGroup[] = []
        for (const group of this.groups) {
            const subGroups = groupFragments(group.fragments!, criteria, options)
            for (const subGroup of subGroups) {
                newGroups.push({
                    key: `${group.key}/${subGroup.key}`,
                    x: subGroup.x,
                    y: subGroup.y,
                    w: subGroup.w,
                    h: subGroup.h,
                    fragments: subGroup.fragments,
                })
            }
        }
        this.groups = newGroups
        return this
    }

    result(): FragmentGroup[] {
        return this.groups
    }

    flat(): Fragment[] {
        return this.groups.flatMap((g) => g.fragments!)
    }
}

// ============================================================================
// Main Parser Class
// ============================================================================

export default class Markleft {
    private url: string
    private pdfPath: string = ""
    private json: any
    private objects: any
    
    // Font parsing data
    private fontCMaps: Map<string, CMap> = new Map()
    private fontWidthMaps: Map<string, FontWidthsType> = new Map()
    private fontBaseNames: Map<string, string> = new Map()
    private pageFontMaps: Map<number, PageFonts> = new Map()
    private pageHeights: Map<number, number> = new Map()

    // Text state
    private state: State = {
        font: "",
        fontRef: "",
        fontSize: 1,
        x: 0,
        y: 0,
        charSpacing: 0,
        wordSpacing: 0,
    }
    private textMatrixScale: number = 1
    private leading: number = 0
    private currentPage: number = 1
    private currentCIDs: number[] = []
    private tjAccumulator: string = ""

    fragments: Fragment[] = []
    rects: Rect[] = []
    lines: Line[] = []

    // Graphics state (CTM)
    private ctm: Matrix = [...IDENTITY_MATRIX] as Matrix
    private ctmStack: Matrix[] = []

    // Current path accumulation
    private pathRects: Array<{ x: number; y: number; w: number; h: number }> = []
    private pathCurX: number = 0
    private pathCurY: number = 0
    private pathSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

    constructor(url: string) {
        this.url = url
    }
    
    async parse(): Promise<Fragment[]> {
        this.pdfPath = `/tmp/${crypto.randomUUID()}.pdf`
        this.rects = []
        this.lines = []
        this.ctm = [...IDENTITY_MATRIX] as Matrix
        this.ctmStack = []
        this.pathRects = []
        this.pathSegments = []

        try {
            // Download PDF
            const response = await fetch(this.url)
            if (!response.ok) {
                throw new Error(`Failed to download PDF: ${response.statusText}`)
            }
            const buffer = Buffer.from(await response.arrayBuffer())
            await writeFile(this.pdfPath, buffer)

            // Get JSON metadata
            const jsonResult = await runQpdf(["--json", this.pdfPath])
            const objectsResult = await runQpdf(["--json=1", "--json-key=objects", this.pdfPath])
            
            this.json = JSON.parse(jsonResult.stdout)
            this.objects = JSON.parse(objectsResult.stdout)

            // Parse all font objects
            await this.parseFonts()

            // Build page font mappings
            this.buildPageFontMaps()

            // Process each page's content
            for (const [pageIndex, page] of this.json.pages.entries()) {
                this.setPage(pageIndex + 1)
                for (const content of page.contents) {
                    const objectNum = content.split(" ")[0]
                    const result = await runQpdf(["--show-object=" + objectNum, "--filtered-stream-data", this.pdfPath])
                    result.stdout.split("\n").forEach((line) => {
                        this.take(line)
                    })
                }
            }

            return this.fragments
        } finally {
            try {
                await unlink(this.pdfPath)
            } catch {
                // Ignore
            }
        }
    }

    private async parseFonts() {
        for (const [objRef, obj] of Object.entries(this.objects.objects || {}) as [string, any][]) {
            if (obj["/Type"] === "/Font") {
                // Extract base font name (strip subset prefix)
                if (obj["/BaseFont"]) {
                    const baseFont = obj["/BaseFont"].replace(/^\/[A-Z]{6}\+/, "/")
                    this.fontBaseNames.set(objRef, baseFont)
                }

                // Extract ToUnicode CMap
                if (obj["/ToUnicode"]) {
                    const toUnicodeRef = obj["/ToUnicode"].split(" ")[0]
                    const cmapResult = await runQpdf(["--show-object=" + toUnicodeRef, "--filtered-stream-data", this.pdfPath])
                    const cmap = parseCMap(cmapResult.stdout)
                    this.fontCMaps.set(objRef, cmap)
                }

                // Extract font widths
                if (obj["/Subtype"] === "/TrueType" || obj["/Subtype"] === "/Type1") {
                    const widths = new Map<number, number>()
                    const firstChar = obj["/FirstChar"] || 0
                    const widthsArray = obj["/Widths"] || []
                    for (let i = 0; i < widthsArray.length; i++) {
                        widths.set(firstChar + i, widthsArray[i])
                    }
                    this.fontWidthMaps.set(objRef, { widths, defaultWidth: 500 })
                } else if (obj["/Subtype"] === "/Type0") {
                    const descendantRef = obj["/DescendantFonts"]
                    if (descendantRef) {
                        const descendantArray = this.objects.objects?.[descendantRef]
                        const cidFontRef = Array.isArray(descendantArray) ? descendantArray[0] : descendantRef
                        const cidFont = this.objects.objects?.[cidFontRef]

                        if (cidFont) {
                            const widths = parseCIDWidths(cidFont["/W"] || [])
                            const defaultWidth = cidFont["/DW"] || 1000
                            this.fontWidthMaps.set(objRef, { widths, defaultWidth })
                        }
                    }
                }
            }
        }
    }

    private buildPageFontMaps() {
        for (const [pageIndex, page] of this.json.pages.entries()) {
            const pageObjRef = page.object
            const pageObj = this.objects.objects?.[pageObjRef]
            const fonts = pageObj?.["/Resources"]?.["/Font"] || {}

            const fontMap: PageFonts = new Map()
            for (const [fontName, fontRef] of Object.entries(fonts) as [string, string][]) {
                fontMap.set(fontName, fontRef)
            }
            this.pageFontMaps.set(pageIndex + 1, fontMap)

            const mediaBox = pageObj?.["/MediaBox"]
            if (mediaBox && mediaBox.length >= 4) {
                this.pageHeights.set(pageIndex + 1, mediaBox[3])
            }
        }
    }

    private setPage(page: number) {
        this.currentPage = page
        // Reset graphics state for the new page content stream
        this.ctm = [...IDENTITY_MATRIX] as Matrix
        this.ctmStack = []
        this.clearPath()
    }

    private take(line: string) {
        const trimmed = line.trim()
        if (!trimmed) return

        // Handle combined "q <matrix> cm" lines: push CTM then apply transform
        if (/^q\s+(-?[\d.]+\s+){5}-?[\d.]+\s+cm$/.test(trimmed)) {
            this.ctmStack.push([...this.ctm] as Matrix)
            const match = trimmed.match(/q\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+cm/)
            if (match) {
                const m2 = match.slice(1).map(Number) as Matrix
                this.ctm = matMul(this.ctm, m2)
            }
            return
        }

        // Handle multi-line TJ arrays
        if (this.tjAccumulator) {
            this.tjAccumulator += " " + trimmed
            if (trimmed.endsWith("]TJ") || trimmed.endsWith("] TJ")) {
                const fullLine = this.tjAccumulator
                this.tjAccumulator = ""
                const text = this.extractTJ(fullLine)
                if (text.length > 0) this.emit(text)
            }
            return
        }

        if (trimmed.startsWith("[") && !trimmed.endsWith("]TJ") && !trimmed.endsWith("] TJ")) {
            this.tjAccumulator = trimmed
            return
        }

        const op = this.operator(trimmed)
        if (!op) return

        switch (op) {
            case "BT": {
                this.state.x = 0
                this.state.y = 0
                this.textMatrixScale = 1
                break
            }

            case "Tf": {
                const match = trimmed.match(/^(\/\S+)\s+([\d.]+)\s+Tf$/)
                if (match) {
                    this.state.font = match[1]
                    const pageMap = this.pageFontMaps.get(this.currentPage)
                    if (pageMap) {
                        this.state.fontRef = pageMap.get(match[1]) || ""
                    }
                }
                break
            }

            case "Tm": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm$/)
                if (match) {
                    const nums = match.slice(1).map(Number)
                    this.textMatrixScale = Math.abs(nums[0]) || Math.abs(nums[3])
                    this.state.fontSize = Math.ceil(this.textMatrixScale)
                    this.state.x = nums[4]
                    this.state.y = nums[5]
                }
                break
            }

            case "Td":
            case "TD": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]$/)
                if (match) {
                    const tx = parseFloat(match[1])
                    const ty = parseFloat(match[2])
                    this.state.x += tx * this.textMatrixScale
                    this.state.y += ty * this.textMatrixScale
                    if (op === "TD") {
                        this.leading = -ty * this.textMatrixScale
                    }
                }
                break
            }

            case "T*": {
                this.state.y -= this.leading
                break
            }

            case "TL": {
                const val = parseFloat(trimmed.replace(" TL", "").split(/\s+/).pop() || "0")
                this.leading = val
                break
            }

            case "Tc": {
                const val = parseFloat(trimmed.replace(" Tc", "").split(/\s+/).pop() || "0")
                this.state.charSpacing = val
                break
            }

            case "Tw": {
                const val = parseFloat(trimmed.replace(" Tw", "").split(/\s+/).pop() || "0")
                this.state.wordSpacing = val
                break
            }

            case "Tj": {
                const text = this.extractTj(trimmed)
                if (text.length > 0) this.emit(text)
                break
            }

            case "TJ": {
                const text = this.extractTJ(trimmed)
                if (text.length > 0) this.emit(text)
                break
            }

            case "q": {
                this.ctmStack.push([...this.ctm] as Matrix)
                break
            }

            case "Q": {
                if (this.ctmStack.length > 0) {
                    this.ctm = this.ctmStack.pop()!
                }
                break
            }

            case "cm": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+cm$/)
                if (match) {
                    const m2 = match.slice(1).map(Number) as Matrix
                    this.ctm = matMul(this.ctm, m2)
                }
                break
            }

            case "re": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+re$/)
                if (match) {
                    const [x, y, w, h] = match.slice(1).map(Number)
                    this.pathRects.push({ x, y, w, h })
                }
                break
            }

            case "m": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+m$/)
                if (match) {
                    this.pathCurX = parseFloat(match[1])
                    this.pathCurY = parseFloat(match[2])
                }
                break
            }

            case "l": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+l$/)
                if (match) {
                    const x2 = parseFloat(match[1])
                    const y2 = parseFloat(match[2])
                    this.pathSegments.push({ x1: this.pathCurX, y1: this.pathCurY, x2, y2 })
                    this.pathCurX = x2
                    this.pathCurY = y2
                }
                break
            }

            case "S":
            case "f":
            case "B": {
                this.commitPath()
                break
            }

            case "n": {
                this.clearPath()
                break
            }
        }
    }

    private operator(line: string): string | null {
        if (line === "BT") return "BT"
        if (line === "ET") return "ET"
        if (line.endsWith(")Tj") || line.endsWith(">Tj")) return "Tj"
        if (line.endsWith("]TJ") || line.endsWith("] TJ")) return "TJ"
        if (line.endsWith(" Tf")) return "Tf"
        if (line.endsWith(" Tm")) return "Tm"
        if (line.endsWith(" Td")) return "Td"
        if (line.endsWith(" TD")) return "TD"
        if (line.endsWith(" T*") || line === "T*") return "T*"
        if (line.endsWith(" Tc")) return "Tc"
        if (line.endsWith(" Tw")) return "Tw"
        if (line.endsWith(" TL")) return "TL"
        if (line === "q") return "q"
        if (line === "Q") return "Q"
        if (/(-?[\d.]+ ){5}-?[\d.]+ cm$/.test(line)) return "cm"
        if (line.endsWith(" re") && /(-?[\d.]+ ){3}-?[\d.]+ re$/.test(line)) return "re"
        if (/^-?[\d.]+ -?[\d.]+ m$/.test(line)) return "m"
        if (/^-?[\d.]+ -?[\d.]+ l$/.test(line)) return "l"
        if (line === "S" || line === "s") return "S"
        if (line === "f" || line === "F") return "f"
        if (line === "B" || line === "b") return "B"
        if (line === "n") return "n"
        return null
    }

    private emit(text: string) {
        if (!Number.isFinite(this.state.x) || !Number.isFinite(this.state.y)) {
            return
        }

        let width: number
        if (this.currentCIDs.length > 0) {
            width = this.calculateWidthFromCIDs(this.currentCIDs)
            this.currentCIDs = []
        } else {
            width = this.estimateWidthFromText(text)
        }
        
        const height = this.state.fontSize * 1.2
        const signature = this.getSignature()
        const color = getColorForSignature(signature)
        const pageHeight = this.pageHeights.get(this.currentPage) || 841.89
        const baseFont = this.fontBaseNames.get(this.state.fontRef) || this.state.font

        this.fragments.push({
            text,
            state: { ...this.state },
            baseFont,
            symbol: signature,
            width,
            height,
            page: this.currentPage,
            pageHeight,
            color,
        })
    }

    private commitPath() {
        for (const r of this.pathRects) {
            const [x1, y1] = transformPoint(r.x, r.y, this.ctm)
            const [x2, y2] = transformPoint(r.x + r.w, r.y + r.h, this.ctm)
            this.rects.push({
                x: Math.min(x1, x2),
                y: Math.min(y1, y2),
                w: Math.abs(x2 - x1),
                h: Math.abs(y2 - y1),
                page: this.currentPage,
            })
        }
        for (const seg of this.pathSegments) {
            const [x1, y1] = transformPoint(seg.x1, seg.y1, this.ctm)
            const [x2, y2] = transformPoint(seg.x2, seg.y2, this.ctm)
            this.lines.push({ x1, y1, x2, y2, page: this.currentPage })
        }
        this.clearPath()
    }

    private clearPath() {
        this.pathRects = []
        this.pathSegments = []
        this.pathCurX = 0
        this.pathCurY = 0
    }

    private getSignature(): string {
        const baseFontName = this.fontBaseNames.get(this.state.fontRef) || this.state.font
        return `${baseFontName}|${this.state.fontSize}`
    }

    private extractTj(line: string): string {
        const literalMatch = line.match(/\(([^)]*)\)\s*Tj/)
        if (literalMatch) {
            return this.decode(literalMatch[1])
        }
        
        const hexMatch = line.match(/<([0-9A-Fa-f]+)>\s*Tj/)
        if (hexMatch) {
            return this.decodeHex(hexMatch[1])
        }
        
        return ""
    }

    private extractTJ(line: string): string {
        const match = line.match(/\[(.*)\]\s*TJ/)
        if (!match) return ""

        const content = match[1]
        let hexParts: string[] = []
        let literalParts: string[] = []
        let hasHex = false
        
        const tokenRegex = /\(([^)]*)\)|<([0-9A-Fa-f]+)>/g
        let tokenMatch
        while ((tokenMatch = tokenRegex.exec(content)) !== null) {
            if (tokenMatch[1] !== undefined) {
                literalParts.push(this.decode(tokenMatch[1]))
            } else if (tokenMatch[2] !== undefined) {
                hexParts.push(tokenMatch[2])
                hasHex = true
            }
        }
        
        if (hasHex) {
            const combinedHex = hexParts.join("")
            return this.decodeHex(combinedHex)
        }
        
        return literalParts.join("")
    }

    private decodeHex(hex: string): string {
        const cmap = this.fontCMaps.get(this.state.fontRef)
        
        const cids: number[] = []
        for (let i = 0; i < hex.length; i += 4) {
            cids.push(parseInt(hex.slice(i, i + 4), 16))
        }
        this.currentCIDs = cids
        
        if (!cmap) {
            let result = ""
            for (const cid of cids) {
                if (cid > 0) result += String.fromCodePoint(cid)
            }
            return result
        }
        
        const segments: string[] = []
        let hasRTL = false
        
        for (const cid of cids) {
            const unicode = cmap.get(cid)
            if (unicode) {
                segments.push(unicode)
                if (/[\u0590-\u06FF]/.test(unicode)) hasRTL = true
            } else {
                if (cid > 0) {
                    const char = String.fromCodePoint(cid)
                    segments.push(char)
                    if (/[\u0590-\u06FF]/.test(char)) hasRTL = true
                }
            }
        }
        
        if (hasRTL) {
            segments.reverse()
        }
        
        return segments.join("")
    }

    private decode(s: string): string {
        return s
            .replace(/\\n/g, "\n")
            .replace(/\\r/g, "\r")
            .replace(/\\t/g, "\t")
            .replace(/\\\(/g, "(")
            .replace(/\\\)/g, ")")
            .replace(/\\\\/g, "\\")
            .replace(/\\([0-7]{1,3})/g, (_, oct) =>
                String.fromCharCode(parseInt(oct, 8))
            )
    }

    private calculateWidthFromCIDs(cids: number[]): number {
        const fontWidthData = this.fontWidthMaps.get(this.state.fontRef)
        if (!fontWidthData) {
            return cids.length * this.state.fontSize * 0.5
        }
        
        let width = 0
        for (const cid of cids) {
            const glyphWidth = fontWidthData.widths.get(cid) ?? fontWidthData.defaultWidth
            width += (glyphWidth / 1000) * this.state.fontSize
            width += this.state.charSpacing
        }
        
        return width
    }

    private estimateWidthFromText(text: string): number {
        const fontWidthData = this.fontWidthMaps.get(this.state.fontRef)
        
        let width = 0
        let spaceCount = 0
        
        for (const char of text) {
            const charCode = char.charCodeAt(0)
            
            if (fontWidthData) {
                const glyphWidth = fontWidthData.widths.get(charCode) ?? fontWidthData.defaultWidth
                width += (glyphWidth / 1000) * this.state.fontSize
            } else {
                width += this.getCharWidthFactor(char) * this.state.fontSize
            }
            
            width += this.state.charSpacing
            if (char === ' ') spaceCount++
        }
        
        width += spaceCount * this.state.wordSpacing
        return width
    }

    private getCharWidthFactor(char: string): number {
        const code = char.charCodeAt(0)
        
        if ('.,:;!|\'\`'.includes(char)) return 0.25
        if ('ilIjtfr'.includes(char)) return 0.3
        if (char === ' ') return 0.25
        if ('mwMW'.includes(char)) return 0.7
        if (code >= 0x30 && code <= 0x39) return 0.5
        if (code >= 0x0600 && code <= 0x06FF) return 0.5
        if (code >= 0x41 && code <= 0x5A) return 0.6
        if (code >= 0x61 && code <= 0x7A) return 0.45
        return 0.5
    }

    get fingerprint(): string {
        const signatures = new Set<string>()

        if (!this.objects?.objects) {
            return ""
        }

        for (const [_, obj] of Object.entries(this.objects.objects) as [string, any][]) {
            if (obj && obj["/Type"] === "/Font" && obj["/BaseFont"]) {
                const baseFont = obj["/BaseFont"].replace(/^\/[A-Z]{6}\+/, "/")
                signatures.add(baseFont)
            }
        }

        return Array.from(signatures).sort().join(";")
    }

    output(): string {
        return this.fragments.map((f) => f.text).join("")
    }

    get symbols(): Set<string> {
        const signatures = new Set<string>()
        for (const f of this.fragments) {
            signatures.add(`${f.baseFont}|${f.state.fontSize}`)
        }
        return signatures
    }

    analyze(): { symbol: string; chars: number; percentage: number }[] {
        const symbolCounts = new Map<string, number>()
        let totalChars = 0

        for (const f of this.fragments) {
            const symbol = `${f.baseFont}|${f.state.fontSize}`
            const chars = f.text.length
            symbolCounts.set(symbol, (symbolCounts.get(symbol) || 0) + chars)
            totalChars += chars
        }

        if (totalChars === 0) return []

        return Array.from(symbolCounts.entries())
            .map(([symbol, chars]) => ({
                symbol,
                chars,
                percentage: Math.round((chars / totalChars) * 10000) / 100
            }))
            .sort((a, b) => b.percentage - a.percentage)
    }
}
// ============================================================================
// Table Detection
// ============================================================================

const TABLE_CLUSTER_THRESHOLD = 5
const LINE_CLUSTER_THRESHOLD = 3
// V lines longer than this are page/column dividers, not cell borders
const MAX_CELL_SPAN = 120

/**
 * Synthesise Rect objects from networks of horizontal and vertical line segments.
 *
 * PDF tables drawn with m/l/S operators instead of re/f operators produce only
 * line segments per cell edge.  For each page we:
 *   1. Cluster H-lines by Y position to find row separators.
 *   2. Group V-line segments by X position into column separators,
 *      keeping individual segment extents.
 *   3. For every adjacent (Y_top, Y_bottom) pair, find column X positions
 *      whose V-segments span that row and whose H-lines cover the column width,
 *      then emit a Rect for each valid (colX_left, colX_right) pair.
 */
function inferRectsFromLines(lines: Line[], page: number): Rect[] {
    const pageLines = lines.filter((l) => l.page === page)
    const hLines = pageLines.filter((l) => Math.abs(l.y2 - l.y1) < LINE_CLUSTER_THRESHOLD)
    // Exclude very long V lines (page/column dividers)
    const vLines = pageLines.filter(
        (l) => Math.abs(l.x2 - l.x1) < LINE_CLUSTER_THRESHOLD &&
               Math.abs(l.y2 - l.y1) <= MAX_CELL_SPAN
    )

    if (hLines.length < 2 || vLines.length < 2) return []

    // Step 1: merge H-line segments at the same Y into row-separator extents
    type HCluster = { y: number; xMin: number; xMax: number }
    const hClusters: HCluster[] = []
    for (const l of hLines) {
        const y = (l.y1 + l.y2) / 2
        const xMin = Math.min(l.x1, l.x2)
        const xMax = Math.max(l.x1, l.x2)
        // Merge into existing cluster at same Y whose X range is close/overlapping
        const found = hClusters.find(
            (c) => Math.abs(c.y - y) <= LINE_CLUSTER_THRESHOLD &&
                   !(xMin > c.xMax + 10 || xMax < c.xMin - 10)
        )
        if (found) {
            found.xMin = Math.min(found.xMin, xMin)
            found.xMax = Math.max(found.xMax, xMax)
        } else {
            hClusters.push({ y, xMin, xMax })
        }
    }
    hClusters.sort((a, b) => b.y - a.y) // descending Y (top of page first)

    // Step 2: group V-line segments by X cluster, preserving individual spans
    type VSegment = { yMin: number; yMax: number }
    const vGroups = new Map<number, VSegment[]>() // key = representative X
    for (const l of vLines) {
        const x = (l.x1 + l.x2) / 2
        const yMin = Math.min(l.y1, l.y2)
        const yMax = Math.max(l.y1, l.y2)
        // Find or create group for this X
        let groupKey: number | undefined
        for (const k of vGroups.keys()) {
            if (Math.abs(k - x) <= LINE_CLUSTER_THRESHOLD) { groupKey = k; break }
        }
        if (groupKey === undefined) { groupKey = x; vGroups.set(groupKey, []) }
        vGroups.get(groupKey)!.push({ yMin, yMax })
    }
    const vXs = [...vGroups.keys()].sort((a, b) => a - b)

    const rects: Rect[] = []

    // Step 3: for each adjacent H-cluster pair, find cells
    for (let hi = 0; hi < hClusters.length - 1; hi++) {
        const hTop = hClusters[hi]     // higher Y → visual top of row
        const hBot = hClusters[hi + 1] // lower Y  → visual bottom of row
        const rowH = hTop.y - hBot.y
        if (rowH < 3 || rowH > MAX_CELL_SPAN) continue

        // X range covered by BOTH row separators
        const xMin = Math.max(hTop.xMin, hBot.xMin)
        const xMax = Math.min(hTop.xMax, hBot.xMax)
        if (xMax <= xMin) continue

        // V columns whose representative X falls inside [xMin-pad .. xMax+pad]
        const PAD = LINE_CLUSTER_THRESHOLD * 2
        const rowVs = vXs.filter((x) => x >= xMin - PAD && x <= xMax + PAD)
        if (rowVs.length < 2) continue

        for (let vi = 0; vi < rowVs.length - 1; vi++) {
            const xLeft  = rowVs[vi]
            const xRight = rowVs[vi + 1]
            const cellW  = xRight - xLeft
            if (cellW < 5) continue

            // At least one V segment at xLeft or xRight must overlap [hBot.y..hTop.y]
            const spansTol = LINE_CLUSTER_THRESHOLD * 2
            const leftSegs  = vGroups.get(xLeft)!
            const rightSegs = vGroups.get(xRight)!
            const leftSpans  = leftSegs.some(
                (s) => s.yMin <= hTop.y + spansTol && s.yMax >= hBot.y - spansTol
            )
            const rightSpans = rightSegs.some(
                (s) => s.yMin <= hTop.y + spansTol && s.yMax >= hBot.y - spansTol
            )
            if (!leftSpans && !rightSpans) continue

            // At least one H line must cover [xLeft..xRight]
            const hCovTol = LINE_CLUSTER_THRESHOLD * 2
            const topCovers = hTop.xMin <= xLeft + hCovTol && hTop.xMax >= xRight - hCovTol
            const botCovers = hBot.xMin <= xLeft + hCovTol && hBot.xMax >= xRight - hCovTol
            if (!topCovers && !botCovers) continue

            rects.push({ x: xLeft, y: hBot.y, w: cellW, h: rowH, page })
        }
    }

    return rects
}

export function detectTables(rects: Rect[], lines: Line[], fragments: Fragment[]): TableGroup[] {
    const results: TableGroup[] = []

    // Union of pages that have rects OR lines (line-only tables have no rects yet)
    const allPages = [
        ...new Set([...rects.map((r) => r.page), ...lines.map((l) => l.page)]),
    ].sort((a, b) => a - b)

    for (const page of allPages) {
        // Merge real rects with those synthesised from stroked line segments
        const lineRects = inferRectsFromLines(lines, page)
        const pageRects = [...rects.filter((r) => r.page === page), ...lineRects]
        if (pageRects.length < 2) continue

        // Cluster by left edge (columns) and top edge (rows)
        const xClusters = clusterValues(pageRects.map((r) => r.x), TABLE_CLUSTER_THRESHOLD)
        // top edge in PDF space = y + h (since y is bottom, h is height)
        const yTopValues = pageRects.map((r) => r.y + r.h)
        const yClusters = clusterValues(yTopValues, TABLE_CLUSTER_THRESHOLD)

        // Need at least 2 rows to call it a table
        if (yClusters.length < 2) continue

        // Assign each rect to (colIdx, rowIdx)
        const cellMap = new Map<string, Rect>()
        for (const rect of pageRects) {
            const colIdx = xClusters.findIndex((c) =>
                c.some((v) => Math.abs(v - rect.x) <= TABLE_CLUSTER_THRESHOLD)
            )
            const rowIdx = yClusters.findIndex((c) =>
                c.some((v) => Math.abs(v - (rect.y + rect.h)) <= TABLE_CLUSTER_THRESHOLD)
            )
            if (colIdx >= 0 && rowIdx >= 0) {
                cellMap.set(`${colIdx},${rowIdx}`, rect)
            }
        }

        if (cellMap.size < 2) continue

        const pageFragments = fragments.filter((f) => f.page === page)
        const cells: TableCell[] = []

        for (const [key, rect] of cellMap) {
            const [colIdx, rowIdx] = key.split(",").map(Number)

            // Fragments whose center falls within the cell bounds
            const cellFrags = pageFragments.filter((f) => {
                const cx = f.state.x + f.width / 2
                const cy = f.state.y + f.height / 2
                return (
                    cx >= rect.x &&
                    cx <= rect.x + rect.w &&
                    cy >= rect.y &&
                    cy <= rect.y + rect.h
                )
            })

            // Sort RTL: higher y first, then higher x first within a line
            const sorted = [...cellFrags].sort((a, b) => {
                if (Math.abs(a.state.y - b.state.y) > 2) return b.state.y - a.state.y
                return b.state.x - a.state.x
            })

            cells.push({
                row: rowIdx,
                col: colIdx,
                x: rect.x,
                y: rect.y,
                w: rect.w,
                h: rect.h,
                page,
                fragments: sorted,
                text: sorted.map((f) => f.text).join(""),
            })
        }

        // Sort: row ascending, then col descending (RTL = higher-x col first visually)
        cells.sort((a, b) => (a.row !== b.row ? a.row - b.row : b.x - a.x))

        if (cells.length === 0) continue

        const xs = cells.map((c) => c.x)
        const ys = cells.map((c) => c.y)
        const x2s = cells.map((c) => c.x + c.w)
        const y2s = cells.map((c) => c.y + c.h)

        results.push({
            page,
            x: Math.min(...xs),
            y: Math.min(...ys),
            w: Math.max(...x2s) - Math.min(...xs),
            h: Math.max(...y2s) - Math.min(...ys),
            rows: yClusters.length,
            cols: xClusters.length,
            cells,
        })
    }

    return results
}