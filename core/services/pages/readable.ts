// Whether a page's text layer reads as text, and the decoding of the old French layer.
//
// Inspection counts words, but a text layer can be full of words and still read as noise. Issues of
// the 2000s carry text layers whose fonts have no usable Unicode mapping:
//
//   - the Arabic edition (ar/5487, 2006): a legacy Arabic font whose codes come out as Latin-1
//     (" RC;"C E'±Òº ¹P"). Nothing maps them back: such pages are read like image pages;
//   - the French edition: Times New Roman embedded as a CID font whose codes are its glyph ids, shown
//     as characters. Printable ASCII is shifted by 29 (glyph 3 is the space, 36 is A:
//     "%8//(7,12)),&,(/" for BULLETIN OFFICIEL), and the accents follow the Macintosh glyph order
//     (é is glyph 112). That is decoded here, for free, when a page has such a font.
//
// The test (readable()) is on the page's lines once rebuilt. Image pages (fewer than 20 words,
// inspection's threshold) never get here; a text page with fewer words (a section divider) only has
// to pass the language test, as a page with no letter at all fails it. Thresholds, as measured on
// the inspected issues (2026-12-01):
//
//   - Arabic edition: at least ARABIC_SHARE of the page's letters are Arabic. Every page of ar/7559 and
//     ar/6838-bis is 96.5% to 100% Arabic (the rest: French names, units, ISSN); no page of ar/5487's
//     noise is more than 7.3%. 0.5 leaves a wide margin both ways. A page of the Arabic edition
//     printed in French (an annex, a table) is readable too, by the French test;
//   - French edition: at least FRENCH_SHARE of its words are among the commonest French words
//     (articles, prepositions, conjunctions, FRENCH below). Pages of fr/7554-bis and the decoded
//     pages of fr/5570 (2007) score 0.34 to 0.47; fr/5570 before decoding 0.001, the Latin-1 noise of
//     ar/5487 at most 0.095, and 0.128 once wrongly "decoded" (its legacy Arabic font also shows
//     control characters). 0.2 sits between; a French page of tables with few running words may fall
//     under it, and is then read by vision: a cost, not a loss.
import type { Language } from "../../sources/sgg.gov.ma/editions"
import type { Glyph } from "./layer"

export const ARABIC_SHARE = 0.5
export const FRENCH_SHARE = 0.2

// Function words that make up a large part of any French text, and hardly any noise.
const FRENCH = new Set(
    (
        "de la le les des du et en au aux un une par pour sur dans est sont qui que ou à ce cette ces son sa ses " +
        "il ils elle se ne pas plus avec leur leurs être sera ont a été n° article l d"
    ).split(" "),
)

export function arabicShare(text: string): number {
    const letters = text.match(/\p{L}/gu)?.length ?? 0
    const arabic = text.match(/\p{Script=Arabic}/gu)?.length ?? 0
    return letters ? arabic / letters : 0
}

// The share of a text's words that are common French words. Elisions count: "l'accès" is l + accès.
export function frenchShare(text: string): number {
    const tokens = text
        .toLowerCase()
        .split(/[^\p{L}°]+/u)
        .filter((token) => token !== "")
    if (!tokens.length) return 0
    return tokens.filter((token) => FRENCH.has(token)).length / tokens.length
}

export function readable(text: string, language: Language): boolean {
    if (language === "ar" && arabicShare(text) >= ARABIC_SHARE) return true
    return frenchShare(text) >= FRENCH_SHARE
}

// --- The shifted layer ----------------------------------------------------------------------------

// A font of the page shows glyph ids when its own map gives control characters (U+0003 for the space,
// U+0013 to U+001C for the digits) for at least this share of its glyphs. No real map does.
const SHIFTED_SHARE = 0.1

// Glyph ids above the ASCII range: the Macintosh glyph order (pdf.js's MacStandardGlyphOrdering),
// from glyph 98 (Ä). The embedded Times New Roman has no glyph of its own for the no-break space
// (Mac 172), so from 172 on its ids are one less than Mac's: 176 is œ, 177 –, 182 ’, 199 Ê, as read in
// fr/5570. 183 is also an apostrophe there (Mac's order would give ÷).
const MAC =
    "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄¤‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇŁłŠšŽž¦ÐðÝýÞþ−×¹²³½¼¾₣ĞğİŞşĆćČčđ"
const SHIFTED: Record<number, string> = { 183: "\u2019" }

function decodeId(id: number): { text: string; confidence: number } {
    if (id >= 3 && id <= 97) return { text: String.fromCharCode(id + 29), confidence: 1 }
    if (SHIFTED[id]) return { text: SHIFTED[id]!, confidence: 0.8 }
    const mac = id < 172 ? id : id + 1
    const char = [...MAC][mac - 98]
    return char ? { text: char, confidence: 0.8 } : { text: "", confidence: 0 }
}

// The page's glyphs with the shifted fonts decoded, and how many fonts were; null when none was.
export function unshift(glyphs: Glyph[]): { glyphs: Glyph[]; fonts: string[] } | null {
    const byFont = Map.groupBy(
        glyphs.filter((glyph) => glyph.composite),
        (glyph) => glyph.family,
    )
    const shifted = [...byFont]
        .filter(([, list]) => list.length >= 10 && list.filter((glyph) => /^[\u0000-\u001f]$/.test(glyph.raw)).length >= SHIFTED_SHARE * list.length)
        .map(([family]) => family)
    if (!shifted.length) return null
    return {
        glyphs: glyphs.map((glyph) => (glyph.composite && shifted.includes(glyph.family) ? { ...glyph, ...decodeId(glyph.code) } : glyph)),
        fonts: shifted,
    }
}
