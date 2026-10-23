import { $ } from "bun";

const pdfPath = "./source/BO_7462_Ar.pdf";

// Get pages info
const jsonOutput = await $`qpdf --json ${pdfPath}`.text();
const output = JSON.parse(jsonOutput);

// Get objects info (need json version 1 for objects)
const objectsJsonOutput = await $`qpdf --json=1 --json-key=objects ${pdfPath}`.text();
const objectsOutput = JSON.parse(objectsJsonOutput);

// Build ToUnicode lookup tables for each font
type CMap = Map<number, string>; // CID -> Unicode string
const fontCMaps: Map<string, CMap> = new Map(); // font object ref -> CMap

// Build font width tables
// For simple fonts: Map<charCode, width> where width is in 1/1000 of font size
// For CID fonts: same but keyed by CID
type FontWidths = { widths: Map<number, number>; defaultWidth: number };
const fontWidthMaps: Map<string, FontWidths> = new Map(); // font object ref -> widths

// Parse all font objects
for (const [objRef, obj] of Object.entries(objectsOutput.objects || {}) as [string, any][]) {
    if (obj["/Type"] === "/Font") {
        // Extract ToUnicode CMap
        if (obj["/ToUnicode"]) {
            const toUnicodeRef = obj["/ToUnicode"].split(" ")[0];
            const cmapText = await $`qpdf --show-object=${toUnicodeRef} --filtered-stream-data ${pdfPath}`.text();
            const cmap = parseCMap(cmapText);
            fontCMaps.set(objRef, cmap);
        }
        
        // Extract font widths
        if (obj["/Subtype"] === "/TrueType" || obj["/Subtype"] === "/Type1") {
            // Simple font with /Widths array
            const widths = new Map<number, number>();
            const firstChar = obj["/FirstChar"] || 0;
            const widthsArray = obj["/Widths"] || [];
            for (let i = 0; i < widthsArray.length; i++) {
                widths.set(firstChar + i, widthsArray[i]);
            }
            fontWidthMaps.set(objRef, { widths, defaultWidth: 500 });
        } else if (obj["/Subtype"] === "/Type0") {
            // CID font - get widths from DescendantFonts
            const descendantRef = obj["/DescendantFonts"];
            if (descendantRef) {
                const descendantArrayRef = descendantRef.split(" ")[0];
                const descendantArray = objectsOutput.objects?.[descendantRef];
                const cidFontRef = Array.isArray(descendantArray) ? descendantArray[0] : descendantRef;
                const cidFont = objectsOutput.objects?.[cidFontRef];
                
                if (cidFont) {
                    const widths = parseCIDWidths(cidFont["/W"] || []);
                    const defaultWidth = cidFont["/DW"] || 1000;
                    fontWidthMaps.set(objRef, { widths, defaultWidth });
                }
            }
        }
    }
}

// Parse CID font /W array format
function parseCIDWidths(wArray: any[]): Map<number, number> {
    const widths = new Map<number, number>();
    let i = 0;
    while (i < wArray.length) {
        const first = wArray[i];
        const second = wArray[i + 1];
        
        if (Array.isArray(second)) {
            // Format: cid [w1, w2, w3, ...] - consecutive widths starting at cid
            for (let j = 0; j < second.length; j++) {
                widths.set(first + j, second[j]);
            }
            i += 2;
        } else if (typeof second === 'number' && typeof wArray[i + 2] === 'number') {
            // Format: cidFirst cidLast width - same width for range
            const last = second;
            const width = wArray[i + 2];
            for (let cid = first; cid <= last; cid++) {
                widths.set(cid, width);
            }
            i += 3;
        } else {
            i++;
        }
    }
    return widths;
}

// Build page font name -> font object ref mapping
type PageFonts = Map<string, string>; // /C2_0 -> "207 0 R"
const pageFontMaps: Map<number, PageFonts> = new Map();
const pageHeights: Map<number, number> = new Map();

for (const [pageIndex, page] of output.pages.entries()) {
    const pageObjRef = page.object;
    const pageObj = objectsOutput.objects?.[pageObjRef];
    const fonts = pageObj?.["/Resources"]?.["/Font"] || {};
    
    const fontMap: PageFonts = new Map();
    for (const [fontName, fontRef] of Object.entries(fonts) as [string, string][]) {
        fontMap.set(fontName, fontRef);
    }
    pageFontMaps.set(pageIndex + 1, fontMap);
    
    // Extract page height from MediaBox [x1, y1, x2, y2]
    const mediaBox = pageObj?.["/MediaBox"];
    if (mediaBox && mediaBox.length >= 4) {
        pageHeights.set(pageIndex + 1, mediaBox[3]); // y2 is the height
    }
}

function parseCMap(text: string): CMap {
    const cmap: CMap = new Map();
    
    // Parse beginbfchar ... endbfchar blocks
    const bfcharRegex = /beginbfchar\s*([\s\S]*?)\s*endbfchar/g;
    let match;
    while ((match = bfcharRegex.exec(text)) !== null) {
        const block = match[1];
        // Each line: <srcCode> <dstString>
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
        let lineMatch;
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const srcCode = parseInt(lineMatch[1], 16);
            const dstHex = lineMatch[2];
            // Convert hex to Unicode string (2 bytes per char)
            let dstString = "";
            for (let i = 0; i < dstHex.length; i += 4) {
                const codePoint = parseInt(dstHex.slice(i, i + 4), 16);
                dstString += String.fromCodePoint(codePoint);
            }
            cmap.set(srcCode, dstString);
        }
    }
    
    // Parse beginbfrange ... endbfrange blocks
    const bfrangeRegex = /beginbfrange\s*([\s\S]*?)\s*endbfrange/g;
    while ((match = bfrangeRegex.exec(text)) !== null) {
        const block = match[1];
        // Each line: <startCode> <endCode> <dstStart> or <startCode> <endCode> [<dst1> <dst2> ...]
        const lineRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]+\])/g;
        let lineMatch;
        while ((lineMatch = lineRegex.exec(block)) !== null) {
            const startCode = parseInt(lineMatch[1], 16);
            const endCode = parseInt(lineMatch[2], 16);
            const dst = lineMatch[3];
            
            if (dst.startsWith("[")) {
                // Array of destinations
                const dstArray = dst.match(/<([0-9A-Fa-f]+)>/g) || [];
                for (let i = 0; i <= endCode - startCode && i < dstArray.length; i++) {
                    const dstHex = dstArray[i].slice(1, -1);
                    let dstString = "";
                    for (let j = 0; j < dstHex.length; j += 4) {
                        const codePoint = parseInt(dstHex.slice(j, j + 4), 16);
                        dstString += String.fromCodePoint(codePoint);
                    }
                    cmap.set(startCode + i, dstString);
                }
            } else {
                // Range with starting destination
                const dstStartHex = dst.slice(1, -1);
                const dstStart = parseInt(dstStartHex, 16);
                for (let i = 0; i <= endCode - startCode; i++) {
                    cmap.set(startCode + i, String.fromCodePoint(dstStart + i));
                }
            }
        }
    }
    
    return cmap;
}

// Color palette for signatures (must be defined before Markleft is used)
const COLORS = [
    "#ef4444", // red
    "#f97316", // orange
    "#eab308", // yellow
    "#22c55e", // green
    "#14b8a6", // teal
    "#3b82f6", // blue
    "#8b5cf6", // violet
    "#ec4899", // pink
    "#06b6d4", // cyan
    "#84cc16", // lime
];

const markleft = new Markleft(fontCMaps, fontWidthMaps, pageFontMaps, pageHeights);

for (const [pageIndex, page] of output.pages.entries()) {
    markleft.setPage(pageIndex + 1); // 1-indexed pages
    for (const content of page.contents) {
        const objectNum = content.split(" ")[0];
        const contentText = await $`qpdf --show-object=${objectNum} --filtered-stream-data ${pdfPath}`.text();
        contentText.split("\n").forEach((line) => {
            markleft.take(line);
        });
    }
}

interface State {
    font: string;        // font name like /C2_0
    fontRef: string;     // font object ref like "207 0 R"
    fontSize: number;
    x: number;
    y: number;
    charSpacing: number;
    wordSpacing: number;
}

interface Fragment {
    text: string;
    state: State;
    width: number;
    height: number;
    page: number;
    pageHeight: number;
    color: string;
    isRTL: boolean;
}

type CMap = Map<number, string>;
type PageFonts = Map<string, string>;
type FontWidthsType = { widths: Map<number, number>; defaultWidth: number };

class Markleft {
    private fontCMaps: Map<string, CMap>;
    private fontWidthMaps: Map<string, FontWidthsType>;
    private pageFontMaps: Map<number, PageFonts>;
    private pageHeights: Map<number, number>;
    private signatureColors: Map<string, string> = new Map();
    private colorIndex: number = 0;
    
    private state: State = {
        font: "",
        fontRef: "",
        fontSize: 1,
        x: 0,
        y: 0,
        charSpacing: 0,
        wordSpacing: 0,
    };

    private textMatrixScale: number = 1;
    private leading: number = 0;
    private currentPage: number = 1;

    fragments: Fragment[] = [];

    // Track CIDs for current text operation (for width calculation)
    private currentCIDs: number[] = [];

    // Track if current text is RTL
    private currentIsRTL: boolean = false;

    // Accumulator for multi-line TJ arrays
    private tjAccumulator: string = "";

    constructor(
        fontCMaps: Map<string, CMap>, 
        fontWidthMaps: Map<string, FontWidthsType>,
        pageFontMaps: Map<number, PageFonts>, 
        pageHeights: Map<number, number>
    ) {
        this.fontCMaps = fontCMaps;
        this.fontWidthMaps = fontWidthMaps;
        this.pageFontMaps = pageFontMaps;
        this.pageHeights = pageHeights;
    }

    setPage(page: number) {
        this.currentPage = page;
        // Reset text state for new page
        this.state.x = 0;
        this.state.y = 0;
        this.textMatrixScale = 1;
        this.leading = 0;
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
                    this.state.fontSize = this.textMatrixScale;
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
        return `${this.state.font}|${this.state.fontSize}`;
    }

    private getColorForSignature(signature: string): string {
        if (!this.signatureColors.has(signature)) {
            // Generate unique color from signature hash
            const color = this.hashToColor(signature);
            this.signatureColors.set(signature, color);
        }
        return this.signatureColors.get(signature)!;
    }

    // Generate a unique, visually distinct color from a string
    private hashToColor(str: string): string {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = str.charCodeAt(i) + ((hash << 5) - hash);
        }
        // Use HSL for better visual distribution
        const h = Math.abs(hash % 360);
        const s = 65 + (Math.abs(hash >> 8) % 20); // 65-85% saturation
        const l = 45 + (Math.abs(hash >> 16) % 15); // 45-60% lightness
        return this.hslToHex(h, s, l);
    }

    private hslToHex(h: number, s: number, l: number): string {
        s /= 100;
        l /= 100;
        const a = s * Math.min(l, 1 - l);
        const f = (n: number) => {
            const k = (n + h / 30) % 12;
            const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
            return Math.round(255 * color).toString(16).padStart(2, '0');
        };
        return `#${f(0)}${f(8)}${f(4)}`;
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
        const color = this.getColorForSignature(signature);
        const pageHeight = this.pageHeights.get(this.currentPage) || 841.89; // Default to A4

        // Track RTL status but don't adjust x position - in PDF user space,
        // text position is always the left edge regardless of script direction
        const isRTL = this.currentIsRTL;
        this.currentIsRTL = false; // Reset for next operation

        this.fragments.push({
            text,
            state: { ...this.state },
            width,
            height,
            page: this.currentPage,
            pageHeight,
            color,
            isRTL,
        });

        // Advance text position after drawing text.
        // In PDF, Tj/TJ implicitly advance the text position by the glyph widths.
        // The width is already in user space units.
        this.state.x += width;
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
            this.currentIsRTL = true;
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
        if (line === "BT") return "BT";
        if (line === "ET") return "ET";
        
        // Text showing - both literal (text)Tj and hex <hex>Tj
        if (line.endsWith(")Tj") || line.endsWith(">Tj")) return "Tj";
        if (line.endsWith("]TJ") || line.endsWith("] TJ")) return "TJ";
        
        // Text state
        if (line.endsWith(" Tf")) return "Tf";
        if (line.endsWith(" Tm")) return "Tm";
        if (line.endsWith(" Td")) return "Td";
        if (line.endsWith(" TD")) return "TD";
        if (line.endsWith(" T*") || line === "T*") return "T*";
        if (line.endsWith(" Tc")) return "Tc";
        if (line.endsWith(" Tw")) return "Tw";
        
        // Graphics state
        if (line === "q") return "q";
        if (line === "Q") return "Q";
        if (line.endsWith(" gs")) return "gs";
        if (line.endsWith(" cm")) return "cm";
        if (line.endsWith(" w")) return "w";
        if (line.endsWith(" M")) return "M";
        
        // Color
        if (line.endsWith(" k")) return "k";
        if (line.endsWith(" K")) return "K";
        if (line.endsWith(" rg")) return "rg";
        if (line.endsWith(" RG")) return "RG";
        
        // Path
        if (line.endsWith(" m")) return "m";
        if (line.endsWith(" l")) return "l";
        if (line === "S" || line === "s") return "S";
        if (line === "f" || line === "F") return "f";
        if (line.endsWith(" re")) return "re";
        
        // Marked content
        if (line.includes("BDC")) return "BDC";
        if (line === "EMC") return "EMC";
        if (line.endsWith(" Do")) return "Do";

        return null;
    }

    output() {
        return this.fragments.map(f => f.text).join("");
    }
}

// write results to annotations.json
import { writeFileSync } from "fs";
writeFileSync("annotations.json", JSON.stringify(markleft.fragments, null, 2));