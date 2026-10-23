import { $ } from "bun"

/**
 * @deprecated Use markleft2.ts instead - this file is being refactored
 */

// Visually distinct color palette for signatures
const SIGNATURE_COLORS = [
    "#e6194b", // red
    "#3cb44b", // green
    "#ffe119", // yellow
    "#4363d8", // blue
    "#f58231", // orange
    "#911eb4", // purple
    "#46f0f0", // cyan
    "#f032e6", // magenta
    "#bcf60c", // lime
    "#fabebe", // pink
    "#008080", // teal
    "#e6beff", // lavender
    "#9a6324", // brown
    "#fffac8", // beige
    "#800000", // maroon
    "#aaffc3", // mint
    "#808000", // olive
    "#ffd8b1", // apricot
    "#000075", // navy
    "#808080", // gray
]

// Track assigned colors per signature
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

// Reset color assignments (call between documents if needed)
export function resetSignatureColors() {
    signatureColorMap.clear()
    nextColorIndex = 0
}

interface State {
    font: string // font name like /C2_0
    fontRef: string // font object ref like "207 0 R"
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
    width: number
    height: number
    page: number
    pageHeight: number
    color: string
}

type CMap = Map<number, string> // CID -> Unicode string
type PageFonts = Map<string, string> // /C2_0 -> "207 0 R"
type FontWidthsType = { widths: Map<number, number>; defaultWidth: number }

// Grouping criteria
export type GroupCriteria = "line" | "page" | "column" | "font" | "style"

export interface GroupOptions {
    lineThreshold?: number // Y proximity threshold for line grouping (default: 5)
    columnThreshold?: number // X midpoint for column detection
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

// Generate a document fingerprint based on the unique signatures (font+size combinations) used
export function getDocumentFingerprint(fragments: Fragment[]): string {
    // Collect unique signatures and sort them for consistency
    const signatures = new Set<string>()
    for (const f of fragments) {
        const sig = `${f.baseFont}|${f.state.fontSize}`
        signatures.add(sig)
    }
    
    // Sort signatures alphabetically and join for a single fingerprint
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
            // Group by page + column + Y position (same horizontal line in same column on same page)
            // First, determine column midpoint per page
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
            
            // Group by page + column + Y
            const lines = new Map<string, Fragment[]>()
            for (const f of fragments) {
                const roundedY = Math.round(f.state.y / lineThreshold) * lineThreshold
                const midX = pageMidpoints.get(f.page)!
                const column = f.state.x < midX ? "L" : "R"
                const key = `${f.page}-${column}-${roundedY}`
                if (!lines.has(key)) lines.set(key, [])
                lines.get(key)!.push(f)
            }
            
            // Sort by page, then column (R before L for RTL), then Y descending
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
                    // Right column first (RTL reading order)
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
                    
                    // Line signature: dominant font+size combination
                    const sigCounts = new Map<string, number>()
                    for (const f of sorted) {
                        const sig = `${f.baseFont}@${f.state.fontSize}`
                        sigCounts.set(sig, (sigCounts.get(sig) || 0) + f.text.length)
                    }
                    const signature = [...sigCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ""
                    
                    return {
                        key,
                        x,
                        y,
                        w,
                        h,
                        page,
                        signature,
                        fragments: sorted,
                    } as FragmentGroup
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
            // Group by left/right column based on X position
            const midX =
                columnThreshold ??
                (Math.min(...fragments.map((f) => f.state.x)) +
                    Math.max(...fragments.map((f) => f.state.x))) /
                    2

            const left: Fragment[] = []
            const right: Fragment[] = []
            for (const f of fragments) {
                if (f.state.x < midX) {
                    left.push(f)
                } else {
                    right.push(f)
                }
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
            // Group by base font name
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
            // Group by font + size combination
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

// Group consecutive lines with the same signature into paragraphs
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

        // Start new paragraph if signature changes or page changes
        if (lineSignature !== currentSignature || linePage !== currentPage) {
            // Finish current paragraph
            paragraphs.push(createParagraph(currentLines, currentSignature, currentPage, paragraphs.length))
            currentLines = [line]
            currentSignature = lineSignature
            currentPage = linePage
        } else {
            currentLines.push(line)
        }
    }

    // Don't forget the last paragraph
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

    return {
        key: `p${index}`,
        x,
        y,
        w: maxX - x,
        h: maxY - y,
        page,
        signature,
        color,
        lines,
    }
}

// Chain multiple grouping operations
export function groupBy(fragments: Fragment[]) {
    return new FragmentGrouper(fragments)
}

class FragmentGrouper {
    private groups: FragmentGroup[]

    constructor(fragments: Fragment[]) {
        this.groups = [{ key: "all", fragments }]
    }

    by(criteria: GroupCriteria, options: GroupOptions = {}): this {
        // Apply grouping to each existing group
        const newGroups: FragmentGroup[] = []
        for (const group of this.groups) {
            const subGroups = groupFragments(group.fragments, criteria, options)
            for (const subGroup of subGroups) {
                newGroups.push({
                    key: `${group.key}/${subGroup.key}`,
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

    // Get flattened fragments in grouped order
    flat(): Fragment[] {
        return this.groups.flatMap((g) => g.fragments)
    }
}

// Parse CID font /W array format
function parseCIDWidths(wArray: any[]): Map<number, number> {
    const widths = new Map<number, number>()
    let i = 0
    while (i < wArray.length) {
        const first = wArray[i]
        const second = wArray[i + 1]

        if (Array.isArray(second)) {
            // Format: cid [w1, w2, w3, ...] - consecutive widths starting at cid
            for (let j = 0; j < second.length; j++) {
                widths.set(first + j, second[j])
            }
            i += 2
        } else if (typeof second === "number" && typeof wArray[i + 2] === "number") {
            // Format: cidFirst cidLast width - same width for range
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
        // Each line: <srcCode> <dstString>
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g
        let lineMatch
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const srcCode = parseInt(lineMatch[1], 16)
            const dstHex = lineMatch[2]
            // Convert hex to Unicode string (2 bytes per char)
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
        // Each line: <startCode> <endCode> <dstStart> or <startCode> <endCode> [<dst1> <dst2> ...]
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]+\])/g
        let lineMatch
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const startCode = parseInt(lineMatch[1], 16)
            const endCode = parseInt(lineMatch[2], 16)
            const dst = lineMatch[3]

            if (dst.startsWith("[")) {
                // Array of destinations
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
                // Range with starting destination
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

export default class Markleft {
    private pdfPath: string
    private fontCMaps: Map<string, CMap> = new Map()
    private fontWidthMaps: Map<string, FontWidthsType> = new Map()
    private fontBaseNames: Map<string, string> = new Map() // font object ref -> base font name
    private pageFontMaps: Map<number, PageFonts> = new Map()
    private pageHeights: Map<number, number> = new Map()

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

    fragments: Fragment[] = []

    // Track CIDs for current text operation (for width calculation)
    private currentCIDs: number[] = []

    // Accumulator for multi-line TJ arrays
    private tjAccumulator: string = ""

    constructor(pdfPath: string) {
        this.pdfPath = pdfPath
    }

    async parse(): Promise<Fragment[]> {
        // Get pages info
        const jsonOutput = await $`qpdf --json ${this.pdfPath}`.text()
        const output = JSON.parse(jsonOutput)

        // Get objects info (need json version 1 for objects)
        const objectsJsonOutput = await $`qpdf --json=1 --json-key=objects ${this.pdfPath}`.text()
        const objectsOutput = JSON.parse(objectsJsonOutput)

        // Parse all font objects
        for (const [objRef, obj] of Object.entries(objectsOutput.objects || {}) as [string, any][]) {
            if (obj["/Type"] === "/Font") {
                // Extract base font name (strip subset prefix like "FXYUVE+")
                if (obj["/BaseFont"]) {
                    const baseFont = obj["/BaseFont"].replace(/^\/[A-Z]{6}\+/, "/")
                    this.fontBaseNames.set(objRef, baseFont)
                }

                // Extract ToUnicode CMap
                if (obj["/ToUnicode"]) {
                    const toUnicodeRef = obj["/ToUnicode"].split(" ")[0]
                    const cmapText = await $`qpdf --show-object=${toUnicodeRef} --filtered-stream-data ${this.pdfPath}`.text()
                    const cmap = parseCMap(cmapText)
                    this.fontCMaps.set(objRef, cmap)
                }

                // Extract font widths
                if (obj["/Subtype"] === "/TrueType" || obj["/Subtype"] === "/Type1") {
                    // Simple font with /Widths array
                    const widths = new Map<number, number>()
                    const firstChar = obj["/FirstChar"] || 0
                    const widthsArray = obj["/Widths"] || []
                    for (let i = 0; i < widthsArray.length; i++) {
                        widths.set(firstChar + i, widthsArray[i])
                    }
                    this.fontWidthMaps.set(objRef, { widths, defaultWidth: 500 })
                } else if (obj["/Subtype"] === "/Type0") {
                    // CID font - get widths from DescendantFonts
                    const descendantRef = obj["/DescendantFonts"]
                    if (descendantRef) {
                        const descendantArrayRef = descendantRef.split(" ")[0]
                        const descendantArray = objectsOutput.objects?.[descendantRef]
                        const cidFontRef = Array.isArray(descendantArray) ? descendantArray[0] : descendantRef
                        const cidFont = objectsOutput.objects?.[cidFontRef]

                        if (cidFont) {
                            const widths = parseCIDWidths(cidFont["/W"] || [])
                            const defaultWidth = cidFont["/DW"] || 1000
                            this.fontWidthMaps.set(objRef, { widths, defaultWidth })
                        }
                    }
                }
            }
        }

        // Build page font name -> font object ref mapping
        for (const [pageIndex, page] of output.pages.entries()) {
            const pageObjRef = page.object
            const pageObj = objectsOutput.objects?.[pageObjRef]
            const fonts = pageObj?.["/Resources"]?.["/Font"] || {}

            const fontMap: PageFonts = new Map()
            for (const [fontName, fontRef] of Object.entries(fonts) as [string, string][]) {
                fontMap.set(fontName, fontRef)
            }
            this.pageFontMaps.set(pageIndex + 1, fontMap)

            // Extract page height from MediaBox [x1, y1, x2, y2]
            const mediaBox = pageObj?.["/MediaBox"]
            if (mediaBox && mediaBox.length >= 4) {
                this.pageHeights.set(pageIndex + 1, mediaBox[3]) // y2 is the height
            }
        }

        // Process each page's content
        for (const [pageIndex, page] of output.pages.entries()) {
            this.setPage(pageIndex + 1) // 1-indexed pages
            for (const content of page.contents) {
                const objectNum = content.split(" ")[0]
                const contentText = await $`qpdf --show-object=${objectNum} --filtered-stream-data ${this.pdfPath}`.text()
                contentText.split("\n").forEach((line) => {
                    this.take(line)
                })
            }
        }

        return this.fragments
    }

    setPage(page: number) {
        this.currentPage = page;
    }

    take(line: string) {
        const trimmed = line.trim();
        if (!trimmed) return;

        // Handle multi-line TJ arrays
        if (this.tjAccumulator) {
            this.tjAccumulator += " " + trimmed;
            if (trimmed.endsWith("]TJ") || trimmed.endsWith("] TJ")) {
                const fullLine = this.tjAccumulator;
                this.tjAccumulator = "";
                const text = this.extractTJ(fullLine);
                if (text.length > 0) this.emit(text);
            }
            return;
        }

        // Start of multi-line TJ array (starts with [ but doesn't end with ]TJ)
        if (trimmed.startsWith("[") && !trimmed.endsWith("]TJ") && !trimmed.endsWith("] TJ")) {
            this.tjAccumulator = trimmed;
            return;
        }

        const op = this.operator(trimmed);
        if (!op) return;

        switch (op) {
            case "BT": {
                this.state.x = 0;
                this.state.y = 0;
                this.textMatrixScale = 1;
                break;
            }

            case "Tf": {
                // /C2_0 1 Tf
                const match = trimmed.match(/^(\/\S+)\s+([\d.]+)\s+Tf$/);
                if (match) {
                    this.state.font = match[1];
                    // Look up the font object ref from page resources
                    const pageMap = this.pageFontMaps.get(this.currentPage);
                    if (pageMap) {
                        this.state.fontRef = pageMap.get(match[1]) || "";
                    }
                }
                break;
            }

            case "Tm": {
                // Extract the 6 numbers before Tm (handles prefix operators like Tc, Tw on same line)
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm$/);
                if (match) {
                    const nums = match.slice(1).map(Number);
                    this.textMatrixScale = Math.abs(nums[0]) || Math.abs(nums[3]);
                    // Round up to avoid floating point variations
                    this.state.fontSize = Math.ceil(this.textMatrixScale);
                    this.state.x = nums[4];
                    this.state.y = nums[5];
                }
                break;
            }

            case "Td":
            case "TD": {
                const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]$/);
                if (match) {
                    const tx = parseFloat(match[1]);
                    const ty = parseFloat(match[2]);
                    this.state.x += tx * this.textMatrixScale;
                    this.state.y += ty * this.textMatrixScale;
                    if (op === "TD") {
                        this.leading = -ty * this.textMatrixScale;
                    }
                }
                break;
            }

            case "T*": {
                this.state.y -= this.leading;
                break;
            }

            case "TL": {
                const val = parseFloat(trimmed.replace(" TL", "").split(/\s+/).pop() || "0");
                this.leading = val;
                break;
            }

            case "Tc": {
                const val = parseFloat(trimmed.replace(" Tc", "").split(/\s+/).pop() || "0");
                this.state.charSpacing = val;
                break;
            }

            case "Tw": {
                const val = parseFloat(trimmed.replace(" Tw", "").split(/\s+/).pop() || "0");
                this.state.wordSpacing = val;
                break;
            }

            case "Tj": {
                const text = this.extractTj(trimmed);
                if (text.length > 0) this.emit(text);
                break;
            }

            case "TJ": {
                const text = this.extractTJ(trimmed);
                if (text.length > 0) this.emit(text);
                break;
            }
        }
    }

    private getSignature(): string {
        // Use base font name so TT0 and C2_0 (same underlying font) get the same signature
        const baseFontName = this.fontBaseNames.get(this.state.fontRef) || this.state.font
        return `${baseFontName}|${this.state.fontSize}`
    }

    private getColorForFragment(signature: string): string {
        // Use the global sequential color assignment
        return getColorForSignature(signature);
    }

    // Calculate width using actual font glyph widths from CIDs
    private calculateWidthFromCIDs(cids: number[]): number {
        const fontWidthData = this.fontWidthMaps.get(this.state.fontRef);
        if (!fontWidthData) {
            // Fallback to estimate
            return cids.length * this.state.fontSize * 0.5;
        }
        
        let width = 0;
        for (const cid of cids) {
            // Font widths are in 1/1000 of font size units
            const glyphWidth = fontWidthData.widths.get(cid) ?? fontWidthData.defaultWidth;
            width += (glyphWidth / 1000) * this.state.fontSize;
            width += this.state.charSpacing;
        }
        
        return width;
    }

    // Fallback width estimation for literal strings
    private estimateWidthFromText(text: string): number {
        const fontWidthData = this.fontWidthMaps.get(this.state.fontRef);
        
        let width = 0;
        let spaceCount = 0;
        
        for (const char of text) {
            const charCode = char.charCodeAt(0);
            
            if (fontWidthData) {
                // Try to get width from font data using char code
                const glyphWidth = fontWidthData.widths.get(charCode) ?? fontWidthData.defaultWidth;
                width += (glyphWidth / 1000) * this.state.fontSize;
            } else {
                // Heuristic fallback
                width += this.getCharWidthFactor(char) * this.state.fontSize;
            }
            
            width += this.state.charSpacing;
            if (char === ' ') spaceCount++;
        }
        
        width += spaceCount * this.state.wordSpacing;
        return width;
    }

    // Character width factors (fallback when no font data)
    private getCharWidthFactor(char: string): number {
        const code = char.charCodeAt(0);
        
        if (char === '.' || char === ',' || char === ':' || char === ';' || char === '!' || char === '|' || char === "'" || char === '`') {
            return 0.25;
        }
        if (char === 'i' || char === 'l' || char === 'I' || char === 'j' || char === 't' || char === 'f' || char === 'r') {
            return 0.3;
        }
        if (char === ' ') {
            return 0.25;
        }
        if (char === 'm' || char === 'w' || char === 'M' || char === 'W') {
            return 0.7;
        }
        if (code >= 0x30 && code <= 0x39) {
            return 0.5;
        }
        if (code >= 0x0600 && code <= 0x06FF) {
            return 0.5;
        }
        if (code >= 0x41 && code <= 0x5A) {
            return 0.6;
        }
        if (code >= 0x61 && code <= 0x7A) {
            return 0.45;
        }
        return 0.5;
    }

    private emit(text: string) {
        // Warn if position is invalid but still emit with defaults
        if (!Number.isFinite(this.state.x) || !Number.isFinite(this.state.y)) {
            console.warn(`Invalid position for text "${text}": x=${this.state.x}, y=${this.state.y}, fontSize=${this.state.fontSize}, page=${this.currentPage}`);
            return;
        }

        // Calculate width using CIDs if available (from hex decoding), else estimate from text
        let width: number;
        if (this.currentCIDs.length > 0) {
            width = this.calculateWidthFromCIDs(this.currentCIDs);
            this.currentCIDs = []; // Reset for next operation
        } else {
            width = this.estimateWidthFromText(text);
        }
        
        const height = this.state.fontSize * 1.2; // line height ~1.2x font size

        const signature = this.getSignature();
        const color = this.getColorForFragment(signature);
        const pageHeight = this.pageHeights.get(this.currentPage) || 841.89; // Default to A4

        const baseFont = this.fontBaseNames.get(this.state.fontRef) || this.state.font

        this.fragments.push({
            text,
            state: { ...this.state },
            baseFont,
            width,
            height,
            page: this.currentPage,
            pageHeight,
            color,
        });
    }

    private extractTj(line: string): string {
        // Could be (text)Tj or <hexdata>Tj
        const literalMatch = line.match(/\(([^)]*)\)\s*Tj/);
        if (literalMatch) {
            return this.decode(literalMatch[1]);
        }
        
        const hexMatch = line.match(/<([0-9A-Fa-f]+)>\s*Tj/);
        if (hexMatch) {
            return this.decodeHex(hexMatch[1]);
        }
        
        return "";
    }

    private extractTJ(line: string): string {
        // [(text)kern<hex>kern(text)...]TJ
        const match = line.match(/\[(.*)\]\s*TJ/);
        if (!match) return "";

        const content = match[1];
        
        // First, collect all hex strings and literal strings separately
        // Then decode them together for proper RTL handling
        let hexParts: string[] = [];
        let literalParts: string[] = [];
        let hasHex = false;
        
        // Match both literal strings (...) and hex strings <...>
        const tokenRegex = /\(([^)]*)\)|<([0-9A-Fa-f]+)>/g;
        let tokenMatch;
        while ((tokenMatch = tokenRegex.exec(content)) !== null) {
            if (tokenMatch[1] !== undefined) {
                // Literal string - decode directly
                literalParts.push(this.decode(tokenMatch[1]));
            } else if (tokenMatch[2] !== undefined) {
                // Hex string - collect for combined decoding
                hexParts.push(tokenMatch[2]);
                hasHex = true;
            }
        }
        
        // If we have hex parts, decode them together
        if (hasHex) {
            // Concatenate all hex parts and decode as one unit
            const combinedHex = hexParts.join("");
            return this.decodeHex(combinedHex);
        }
        
        // Otherwise return literal parts
        return literalParts.join("");
    }

    private decodeHex(hex: string): string {
        // Look up CMap for current font
        const cmap = this.fontCMaps.get(this.state.fontRef);
        
        // Collect CIDs for width calculation
        const cids: number[] = [];
        for (let i = 0; i < hex.length; i += 4) {
            cids.push(parseInt(hex.slice(i, i + 4), 16));
        }
        this.currentCIDs = cids;
        
        if (!cmap) {
            // No CMap, treat as raw 2-byte Unicode
            let result = "";
            for (const cid of cids) {
                if (cid > 0) result += String.fromCodePoint(cid);
            }
            return result;
        }
        
        // Decode each 2-byte CID using the CMap, keeping segments separate
        // (some CIDs map to multiple characters like ligatures)
        const segments: string[] = [];
        let hasRTL = false;
        
        for (const cid of cids) {
            const unicode = cmap.get(cid);
            if (unicode) {
                segments.push(unicode);
                if (/[\u0590-\u06FF]/.test(unicode)) hasRTL = true;
            } else {
                // Fallback: try as direct Unicode
                if (cid > 0) {
                    const char = String.fromCodePoint(cid);
                    segments.push(char);
                    if (/[\u0590-\u06FF]/.test(char)) hasRTL = true;
                }
            }
        }
        
        // For RTL text, reverse the order of segments (not characters within segments)
        // This preserves ligatures while fixing the reading order
        if (hasRTL) {
            segments.reverse();
        }
        
        return segments.join("");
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
            );
    }

    private operator(line: string): string | null {
        // Text block
        if (line === "BT") return "BT"
        if (line === "ET") return "ET"

        // Text showing - both literal (text)Tj and hex <hex>Tj
        if (line.endsWith(")Tj") || line.endsWith(">Tj")) return "Tj"
        if (line.endsWith("]TJ") || line.endsWith("] TJ")) return "TJ"

        // Text state
        if (line.endsWith(" Tf")) return "Tf"
        if (line.endsWith(" Tm")) return "Tm"
        if (line.endsWith(" Td")) return "Td"
        if (line.endsWith(" TD")) return "TD"
        if (line.endsWith(" T*") || line === "T*") return "T*"
        if (line.endsWith(" Tc")) return "Tc"
        if (line.endsWith(" Tw")) return "Tw"

        // Graphics state
        if (line === "q") return "q"
        if (line === "Q") return "Q"
        if (line.endsWith(" gs")) return "gs"
        if (line.endsWith(" cm")) return "cm"
        if (line.endsWith(" w")) return "w"
        if (line.endsWith(" M")) return "M"

        // Color
        if (line.endsWith(" k")) return "k"
        if (line.endsWith(" K")) return "K"
        if (line.endsWith(" rg")) return "rg"
        if (line.endsWith(" RG")) return "RG"

        // Path
        if (line.endsWith(" m")) return "m"
        if (line.endsWith(" l")) return "l"
        if (line === "S" || line === "s") return "S"
        if (line === "f" || line === "F") return "f"
        if (line.endsWith(" re")) return "re"

        // Marked content
        if (line.includes("BDC")) return "BDC"
        if (line === "EMC") return "EMC"
        if (line.endsWith(" Do")) return "Do"

        return null
    }

    output() {
        return this.fragments.map((f) => f.text).join("")
    }
}