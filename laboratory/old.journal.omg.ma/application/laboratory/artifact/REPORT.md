# PDF Text Extraction Report

## Project Overview

This project extracts text fragments with positioning information from PDF files for annotation overlay purposes. The primary use case is extracting Arabic text from official Moroccan government documents (Bulletin Officiel).

## Architecture

### Components

1. **markleft.ts** - PDF content stream parser using qpdf CLI
2. **annotator.tsx** - React application rendering PDF with annotation overlays
3. **annotator.html** - HTML shell with Tailwind CSS
4. **annotations.json** - Generated annotation data

### Technology Stack

- **Bun** - Runtime and bundler (`bun --hot --serve annotator.html`)
- **React 18** - UI rendering with `createRoot` API
- **PDF.js 4.10.38** - PDF rendering in browser
- **qpdf** - CLI tool for PDF structure extraction
- **Tailwind CSS v4** - Styling (browser version)

---

## PDF Content Stream Parsing

### How PDFs Store Text

PDF files store text using **content streams** containing PostScript-like operators. Text is rendered using:

1. **Text state operators** - Set font, size, spacing
2. **Text positioning operators** - Set position matrix
3. **Text showing operators** - Output actual glyphs

### Key Operators Handled

| Operator | Description | Example |
|----------|-------------|---------|
| `BT` | Begin text block | `BT` |
| `ET` | End text block | `ET` |
| `Tf` | Set font and size | `/C2_0 1 Tf` |
| `Tm` | Set text matrix (position + scale) | `12 0 0 12 100 700 Tm` |
| `Td` | Move text position relative | `10 -15 Td` |
| `TD` | Move + set leading | `0 -12 TD` |
| `T*` | Move to next line using leading | `T*` |
| `TL` | Set text leading | `12 TL` |
| `Tc` | Set character spacing | `0.5 Tc` |
| `Tw` | Set word spacing | `1 Tw` |
| `Tj` | Show text string | `(Hello)Tj` |
| `TJ` | Show text with kerning | `[(He)-10(llo)]TJ` |

### Text Matrix (Tm)

The text matrix `a b c d e f Tm` defines:
- **a, d** - Scale factors (font size multiplier)
- **e, f** - Translation (x, y position)
- **b, c** - Rotation/skew (usually 0)

```
| a  b  0 |
| c  d  0 |
| e  f  1 |
```

---

## CID Fonts and ToUnicode Mapping

### The Problem

Arabic text in this PDF uses **CID fonts** (Character ID fonts). Instead of storing Unicode characters directly, the PDF stores numeric glyph IDs:

```
[<0013001B001800140BD600100BD60014>55.2 <0014001C0018>]TJ
```

Here `<0013>` is CID 0x0013, not Unicode. Without decoding, we get meaningless output.

### ToUnicode CMap

Each CID font includes a **ToUnicode** stream that maps CIDs to Unicode:

```
beginbfchar
<0013> <0030>    ; CID 0x0013 → Unicode "0"
<0014> <0031>    ; CID 0x0014 → Unicode "1"
<0200> <0626>    ; CID 0x0200 → Arabic "ئ"
<05B7> <06440627> ; CID 0x05B7 → Arabic "لا" (ligature, 2 chars!)
endbfchar
```

### Extraction Process

1. Parse PDF with `qpdf --json=1 --json-key=objects` to get all objects
2. Find font objects with `/ToUnicode` references
3. Extract ToUnicode streams with `qpdf --show-object=N --filtered-stream-data`
4. Parse CMap format (`beginbfchar`/`endbfchar`, `beginbfrange`/`endbfrange`)
5. Build lookup table: `Map<CID, UnicodeString>`

### Font Resolution Chain

```
Content Stream → Page Resources → Font Object → ToUnicode Stream
     /C2_0    →   "207 0 R"   →   Font dict  →   "286 0 R"
```

Each page has its own font name mapping in `/Resources/Font`:
```javascript
{
  "/C2_0": "207 0 R",
  "/C2_1": "40 0 R",
  "/TT0": "208 0 R"
}
```

---

## Right-to-Left (RTL) Text Handling

### The Challenge

Arabic text is **right-to-left**, but PDFs store glyphs in **visual order** (left-to-right as they appear on screen). When we decode CIDs to Unicode, the text comes out reversed.

**Raw decoded:** `ربمسيد` (visual order)  
**Correct:** `ديسمبر` (December in Arabic)

### The Solution

Reverse the decoded segments for text containing RTL characters (Arabic U+0600-U+06FF, Hebrew U+0590-U+05FF).

### Critical: Ligature Preservation

Arabic uses many **ligatures** - single glyphs representing multiple characters. The ToUnicode CMap maps these:

```
<05B7> <06440627>  ; Single CID → "لا" (lam-alef ligature)
<05D3> <0627064406440647>  ; Single CID → "الله" (Allah)
```

**Wrong approach:** Reverse at character level
```javascript
// Breaks ligatures!
[...result].reverse().join("")
// "لا" becomes "ال" (wrong!)
```

**Correct approach:** Reverse at CID/segment level
```javascript
// Preserves ligatures
segments.reverse()
// Each segment (including multi-char ligatures) stays intact
```

### Implementation

```typescript
const segments: string[] = [];
for (let i = 0; i < hex.length; i += 4) {
    const cid = parseInt(hex.slice(i, i + 4), 16);
    const unicode = cmap.get(cid);
    if (unicode) segments.push(unicode); // Keep as one segment!
}
if (hasRTL) segments.reverse(); // Reverse segment order, not characters
return segments.join("");
```

---

## TJ Array Handling

### Structure

TJ arrays contain multiple text segments with kerning adjustments:

```
[<0013001B0018>55.2 <0014001C>-10.5 <0018>]TJ
```

- `<hex>` - Text data (CID encoded)
- `55.2` - Kerning adjustment (positive = move left)
- `(text)` - Literal ASCII string

### Processing Strategy

For RTL text, we must **combine all hex segments first**, then reverse:

```typescript
// Collect all hex parts
const hexParts = ["0013001B0018", "0014001C", "0018"];
const combinedHex = hexParts.join(""); // "0013001B00180014001C0018"
return decodeHex(combinedHex); // Decode and reverse as one unit
```

If we reversed each segment separately, word boundaries would be wrong.

---

## Position Tracking

### Coordinate System

PDF uses bottom-left origin, Y increases upward:
- `(0, 0)` = bottom-left corner
- `(595, 842)` ≈ top-right corner (A4 page)

### State Management

The parser tracks:
```typescript
interface State {
    font: string;      // Current font name (/C2_0)
    fontRef: string;   // Font object reference ("207 0 R")
    fontSize: number;  // From Tm matrix scale
    x: number;         // Current X position
    y: number;         // Current Y position
    charSpacing: number;
    wordSpacing: number;
}
```

### Position Updates

| Operator | Effect |
|----------|--------|
| `Tm` | Absolute position from matrix e,f components |
| `Td` | Relative: `x += tx`, `y += ty` |
| `TD` | Same as Td, also sets leading = -ty |
| `T*` | `y -= leading` (next line) |
| `BT` | Reset position to (0,0) |

### Gotcha: Multi-operator Lines

Some PDF lines contain multiple operators:
```
(text)Tj 10 -12 Td
```

Regex must extract position from end of line:
```typescript
const match = trimmed.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]$/);
```

---

## Width/Height Calculation

### Accurate Width Using Font Glyph Data

We now use **100% source-of-truth** width calculation by extracting actual glyph widths from the PDF:

#### Simple Fonts (TrueType, Type1)

Simple fonts store widths in a `/Widths` array:
```javascript
{
  "/Subtype": "/TrueType",
  "/FirstChar": 32,
  "/Widths": [250, 333, 408, 500, ...] // Width for each charCode starting at FirstChar
}
```

Width lookup: `widths[charCode - firstChar]`

#### CID Fonts (Type0)

CID fonts use the `/W` array in DescendantFonts with a complex format:
```javascript
// Format 1: [cid [w1, w2, w3, ...]] - consecutive widths
[123 [500, 600, 700]]  // CID 123=500, 124=600, 125=700

// Format 2: [cidFirst cidLast width] - same width for range
[200 250 1000]  // CIDs 200-250 all have width 1000
```

#### Default Width

For glyphs not in the width arrays, use `/DW` (default width):
```javascript
const defaultWidth = cidFont["/DW"] || 1000; // Per PDF spec
```

#### Width Calculation Formula

```typescript
let width = 0;
for (const cid of cids) {
    const glyphWidth = fontWidthData.widths.get(cid) ?? fontWidthData.defaultWidth;
    width += (glyphWidth / 1000) * fontSize;  // Widths are in 1/1000 units
    width += charSpacing;
}
```

This gives **exact widths** matching the PDF renderer.

---

## Text Operator Coverage

### All Text Sources

The parser handles all PDF text-showing operators:

| Operator | Format | Example |
|----------|--------|---------|
| `Tj` (literal) | `(text)Tj` | `(Hello)Tj` |
| `Tj` (hex) | `<hex>Tj` | `<0013001B>Tj` |
| `TJ` (array) | `[...]TJ` | `[(He)-10(llo)]TJ` |

### Multi-line TJ Arrays

Some TJ arrays span multiple lines when hex strings are long:
```
[<0003022e022f024f000300100003021301fe020605dd02040003022f0250020a00030212>110.2 <0233023c024f>
0302130273023802660204>]TJ
```

The parser accumulates lines until `]TJ` is found:
```typescript
if (this.tjAccumulator) {
    this.tjAccumulator += " " + trimmed;
    if (trimmed.endsWith("]TJ")) {
        const fullLine = this.tjAccumulator;
        this.tjAccumulator = "";
        const text = this.extractTJ(fullLine);
        if (text.length > 0) this.emit(text);
    }
    return;
}
```

### TJ with Prefix Operators

Some lines combine spacing operators with TJ on the same line:
```
0.001 Tw [(Masen )-1.2 (Capital)]TJ
-0.037 Tc 0.037 Tw [<027c>-0.6 <0003>]TJ
```

The regex `\[(.*)\]\s*TJ` correctly extracts the array content regardless of prefix.

### Statistics (output.pdf)

- Total text operations: **5,167**
- Tj operators: 3,584 (2,070 literal, 1,514 hex)
- TJ operators: 1,583 (1,571 single-line, 12 multi-line)
- Fragments extracted: **4,992** (remaining are whitespace-only or null CIDs)

---

## Color Mapping by Font Signature

### Consistent Colors

Each font+size combination gets a consistent color for visual debugging:

```typescript
private getSignature(): string {
    return `${this.state.font}|${this.state.fontSize}`;
}

private getColorForSignature(): string {
    const signature = this.getSignature();
    if (!this.signatureColors.has(signature)) {
        const color = colors[this.colorIndex % colors.length];
        this.signatureColors.set(signature, color);
        this.colorIndex++;
    }
    return this.signatureColors.get(signature)!;
}
```

The fontSize is used as-is (no rounding needed since Tm matrix values are consistent).

---

## Page Height for Coordinate Transform

### The Problem

PDF coordinates use bottom-left origin, but the annotator needs top-left origin. Each page can have different dimensions.

### Solution

Extract page height from MediaBox:
```typescript
const pageHeights: number[] = output.pages.map((page: any) => {
    const mediaBox = page.mediabox || [0, 0, 612, 792];
    return mediaBox[3] - mediaBox[1]; // height = top - bottom
});
```

Include in fragment output:
```json
{
  "text": "...",
  "pageHeight": 841.89,
  ...
}
```

Annotator transforms Y coordinate:
```typescript
const pdfY = fragment.state.y;
const viewerY = fragment.pageHeight - pdfY - fragment.height;
```

---

## Output Format

```json
{
  "text": "السلامة الصحية للمنتجات الغذائية",
  "state": {
    "font": "/C2_1",
    "fontRef": "40 0 R",
    "fontSize": 12,
    "x": 100.5,
    "y": 700.2,
    "charSpacing": 0,
    "wordSpacing": 0
  },
  "width": 180,
  "height": 14.4,
  "page": 1
}
```

---

## Tools Used

### qpdf Commands

```bash
# Get PDF structure as JSON
qpdf --json=1 --json-key=objects input.pdf

# Get page list
qpdf --json input.pdf

# Extract content stream (decompressed)
qpdf --show-object=206 --filtered-stream-data input.pdf

# Extract ToUnicode CMap
qpdf --show-object=76 --filtered-stream-data input.pdf
```

### Development Server

```bash
bun --hot --serve annotator.html
```

---

## Known Limitations

1. **Vertical text** - Not handled (rare in Arabic documents)
2. **Rotated text** - Tm matrix rotation not fully parsed
3. **Form XObjects** - Nested content streams not recursively parsed
4. **Type 3 fonts** - Custom glyph definitions not supported
5. **Encoding variations** - Only Identity-H CID fonts tested

---

## Resolved Issues

1. ~~**Width estimation** - Uses heuristic, not actual glyph metrics~~ ✅ Now uses actual font /Widths and /W arrays
2. ~~**Hex Tj missing** - Only detected `(text)Tj`, missed `<hex>Tj`~~ ✅ Fixed operator detection
3. ~~**Multi-line TJ** - Arrays spanning lines were not parsed~~ ✅ Added accumulator for multi-line TJ
4. ~~**Color inconsistency** - Different colors for same font/size~~ ✅ Signature-based color mapping
5. ~~**Coordinate mismatch** - Y coordinates wrong in annotator~~ ✅ Added pageHeight for transform

---

## Future Improvements

1. Handle mixed LTR/RTL text (numbers within Arabic)
2. Support bfrange CMap entries for efficiency
3. Add text block grouping (paragraphs)
4. Extract styled text (bold, italic) from font names
5. Parse Form XObjects for nested content streams

---

## References

- [PDF Reference 1.7](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf) - Adobe PDF specification
- [qpdf Documentation](https://qpdf.readthedocs.io/) - PDF manipulation tool
- [ToUnicode CMap](https://adobe-type-tools.github.io/font-tech-notes/pdfs/5014.CIDFont_Spec.pdf) - CID font specification
- [PDF.js](https://mozilla.github.io/pdf.js/) - Mozilla's PDF renderer
