// The headings of a page: where the texts printed on it start. Pure functions over a page's lines
// (services/pages: Line, with `title` set on lines in the bold title font).
//
// A text of the Bulletin officiel opens with its title: "قرار لوزير الاقتصاد والمالية رقم 2193.26 /
// صادر في 14 من جمادى الأولى 1448 (26 أكتوبر 2026) / بتفويض الإمضاء.", "Dahir n° 1-26-91 du 9 joumada I
// 1448 (21 octobre 2026) portant nomination des membres du gouvernement.". Two ways to find one:
//
//   - a title block: consecutive lines in the title font, in one column (digits.solutions'
//     extract.py: consecutive bold lines of 13 pt or more). The Arabic edition sets its titles so;
//   - a heading line: a line that opens with a type word and names a number ("Dahir n° …",
//     "مرسوم رقم …"), with the lines after it up to the one that ends the sentence. The French
//     edition sets its titles in a bold font the reader does not count as the title font, so this
//     is how French titles are found; in Arabic it finds titles whose font was not recognised;
//   - an extract: texts published in short, one paragraph each between asterisks, open with the
//     act and its number ("بموجب مقرر للأمين العام للحكومة رقم 2868.25 صادر في …", "Par arrêté du
//     ministre … n° …"). The paragraph is the text: its body starts at that line (`extract`).
//
// A block is a `banner` (a section of the gazette: "نصوص خاصة", "DAHIRS"), a `title` (it opens with
// a type word, or names its own number, or reads like a title: several lines with "صادر"/"du"),
// or a `heading` (anything else in the title font: an annex, a part of a text, a table's header).
// Its `own` number is the first one named after "رقم"/"n°": the text's own, where any later number
// is one its title cites ("بتنفيذ قانون المالية رقم 70.19").
import type { Line } from "../pages/lines"

export type Language = "ar" | "fr"

export interface Block {
    first: number // index of its first line in the page's lines
    last: number // index of its last line
    text: string
    kind: "banner" | "title" | "heading"
    font: boolean // a title block (title font); false for a heading line found by its words
    extract: boolean // an extract's opening line: the body starts with it, not after it
    numbers: string[] // keys (numberKey) of the numbers it names
    own: string | null // the key of its own number
}

// --- Normalisation ----------------------------------------------------------------------------

// Arabic-Indic and Persian digits as ASCII.
export function asciiDigits(text: string): string {
    return text
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
}

// For comparing words: compatibility forms folded, accents and Arabic marks dropped (hamza
// carriers become their letter: أ إ آ → ا, ؤ → و, ئ → ي), ة → ه, ى → ي, tatweel removed, ASCII digits,
// lower case.
export function fold(text: string): string {
    return asciiDigits(text.normalize("NFKC").normalize("NFD"))
        .replace(/[̀-ًͯ-ٰٟـ]/g, "")
        .replace(/ٱ/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .toLowerCase()
}

// A text's number as compared: its groups of digits, without leading zeros, joined by dots.
// "1.19.125", "1-19-125" and "١.١٩.١٢٥" are "1.19.125"; "63/ق/2021" is "63.2021". Null without digits.
export function numberKey(number: string | null | undefined): string | null {
    const groups = asciiDigits(number ?? "").match(/\d+/g)
    return groups ? groups.map((group) => String(Number(group))).join(".") : null
}

// A number in running text: groups of digits joined by ".", "-", "/" or "–" (spaces around them
// allowed), with up to three letters between two separators ("63/ق/2021").
const NUMBER = /\d+(?:\s?[.\-/–]\s?(?:[^\d\s.\-/–]{1,3}\s?[.\-/–]\s?)?\d+)*/g
// What names a text's own number in its title.
// (Bold title lines map some spaces to parentheses: "مرسوم رقم (2.23.76 صادر".)
// "عدد" in some titles ("قرار لمجلس المنافسة عدد 56/ق/2020"); a code may sit between "n°" and the
// number ("n° P/EA/4.26").
const NAMED = /(?:رقم|عدد|(?:^|[\s(/])(?:n\s?°|n[o°º]\.?))[\s:(]*(?:[A-Za-z]{1,4}\/)*$/i

// The numbers a text names, as keys, and its own (the first named after رقم / n°). A plain number
// (one group) is kept only when named: alone it is a day, a page or an amount.
export function numbersOf(text: string): { numbers: string[]; own: string | null } {
    const plain = asciiDigits(text)
    const numbers: string[] = []
    let own: string | null = null
    for (const match of plain.matchAll(NUMBER)) {
        const key = numberKey(match[0])!
        const named = NAMED.test(plain.slice(Math.max(0, match.index! - 16), match.index!))
        if (!key.includes(".") && !named) continue
        numbers.push(key)
        if (named && own === null) own = key
    }
    return { numbers, own }
}

// Whether `key` is `number` or its groups in reverse order: a right-to-left line can put the groups of
// a number back the wrong way round.
export function sameNumber(key: string, number: string): boolean {
    return key === number || (key.includes(".") && key.split(".").reverse().join(".") === number)
}

// Whether two keys are the same number, or one is the other cut short ("1.19" in the index for
// "1.19/A/3" in the title, "56" for "56/ق/2020"). Not a digit off: texts published together are
// numbered in a row (216.20 and 217.20 are two texts), so a near miss is another text.
export function nearNumber(key: string, number: string): boolean {
    if (sameNumber(key, number)) return true
    const [short, long] = key.length <= number.length ? [key, number] : [number, key]
    return long.startsWith(`${short}.`)
}

// --- Words ------------------------------------------------------------------------------------

function folded(list: string): Set<string> {
    return new Set(list.split(/\s+/).filter(Boolean).map(fold))
}

// The words a title opens with: the types of services/index/types.ts as the gazette writes them in
// either edition.
const TYPE_WORDS = folded(`
    ظهير مرسوم قانون قرار مقرر منشور دورية أمر رسالة إعلان بلاغ اتفاقية اتفاق بروتوكول نظام استدراك
    دستور رأي لائحة محضر تقرير مذكرة
    dahir décret loi arrêté décision circulaire ordre lettre erratum rectificatif communiqué avis
    règlement convention accord protocole résumé extrait liste registre procès rapport ordonnance
`)

// The words that name each type of the vocabulary in a title, for matching a title by its type.
const TYPE_NAMES: Record<string, Set<string>> = Object.fromEntries(
    Object.entries({
        "dahir": "ظهير dahir",
        "dahir-loi": "ظهير dahir",
        "loi": "قانون loi",
        "loi organique": "قانون loi",
        "loi-cadre": "قانون loi",
        "décret": "مرسوم décret",
        "décret-loi": "مرسوم décret",
        "arrêté": "قرار arrêté",
        "arrêté conjoint": "قرار arrêté",
        "décision": "مقرر قرار décision",
        "décision conjointe": "مقرر قرار décision",
        "circulaire": "منشور دورية circulaire",
        "ordre": "أمر ordre",
        "lettre": "رسالة lettre",
        "erratum": "استدراك erratum rectificatif",
        "communiqué": "بلاغ communiqué",
        "avis": "إعلان بلاغ رأي avis",
    }).map(([type, names]) => [type, folded(names)]),
)

// Whether a text opens with a word naming `type` (false for a type with no such word).
export function opensAs(text: string, type: string): boolean {
    return TYPE_NAMES[type]?.has(firstWord(text)) ?? false
}

// Words too common in titles to tell one from another.
const STOP = folded(`
    في من على إلى عن مع أو ما لا التي الذي الذين المتعلق المتعلقة يتعلق بشأن بتاريخ صادر الصادر رقم بين
    وزير لوزير الوزير ظهير شريف مرسوم قانون قرار مقرر
    les des du de la le aux sur pour par une un portant relatif relative relatifs relatives fixant modifiant
    complétant dahir décret loi arrêté décision ministre
`)

// The Arabic article and the particles written onto it: "السنوي", "بالمصادقة", "للتنمية" → "سنوي",
// "مصادقه", "تنميه".
const ARTICLE = /^(?:وال|بال|فال|كال|لل|ال)(?=\p{L}{3})/u

// A text's distinctive words, folded, without the Arabic article: three letters or more, none of the
// commonest.
export function words(text: string | null | undefined): string[] {
    const out = new Set<string>()
    for (const raw of fold(text ?? "").split(/[^\p{L}\p{N}]+/u)) {
        if (STOP.has(raw)) continue
        const word = raw.replace(ARTICLE, "")
        if (word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word)) out.add(word)
    }
    return [...out]
}

// An entry's title as the index gives it for that entry alone. An index line can run on into the next
// text's, when that text is missing from the index: its dotted leader, its page number, then the next
// title ("… الوقائع الكارثية. 11893 قرار لوزير … رقم 4150.19 …", 6843#6; "… مؤسسات الائتمان.……… مرسوم رقم
// 2.20.379 …", 6901#3). The title is cut at the leader, or at a page number followed by a type word.
export function ownTitle(title: string | null | undefined): string {
    let text = title ?? ""
    const leader = /\.{4,}|…{2,}/.exec(text)
    if (leader && leader.index > 0) text = text.slice(0, leader.index)
    for (const match of text.matchAll(/(?:^|\s)\d{1,5}\.?\s+(\p{L}+)/gu)) {
        if (match.index! > 0 && TYPE_WORDS.has(fold(match[1]!))) return text.slice(0, match.index).trim()
    }
    return text.trim()
}

function firstWord(text: string): string {
    return fold(text).split(/[^\p{L}]+/u).find((word) => word !== "") ?? ""
}

// --- Blocks -----------------------------------------------------------------------------------

// Lines of a title block are at most this far apart (fractions of the page's height; title lines
// are about 0.02 apart).
const BLOCK_GAP = 0.06
// A heading line's block runs over at most this many lines, to the one that ends the sentence.
const HEADING_LINES = 8
const ANNEX = /^(?:ملحق|ملاحق|جدول|annexe|tableau)/
const BANNER_WORDS = 4

function kindOf(lines: Line[], text: string, own: string | null): Block["kind"] {
    const folded = fold(text)
    if (lines.length === 1 && section(text)) return "banner"
    if (ANNEX.test(folded)) return "heading"
    if (lines.length === 1 && !/\d/.test(text) && text.trim().split(/\s+/).length <= BANNER_WORDS && !TYPE_WORDS.has(firstWord(text)))
        return "banner"
    if (TYPE_WORDS.has(firstWord(text)) || own !== null) return "title"
    if (lines.length > 1 && /صادر|بتاريخ|\bdu\b/.test(folded) && /\d/.test(text)) return "title"
    return "heading"
}

function joins(previous: Line, line: Line): boolean {
    if ((previous.column ?? "full") !== (line.column ?? "full")) return false
    if (previous.top === undefined || line.top === undefined) return true
    const gap = line.top - previous.top
    return gap >= 0 && gap <= BLOCK_GAP
}

const EXTRACT = folded("بموجب par")

// Whether a line opens a heading by its words: a type word first ("title"), or "بموجب"/"Par" and a
// type word ("extract", "بموجب الظهير الشريف" too); then a number named in it or in the lines after it
// (`next`: the next line in Arabic; in French the rest of the sentence, as a French title names its
// issuer first and its number after: "Arrêté conjoint du ministre de l'industrie … / … n° 834-26 du …"). An extract that names no number ("بموجب قرار لرئيس مجلس النواب، تم
// تعيين …") counts when it opens a paragraph after a separator or a heading (`opens`). The line has to
// start with its word: a list item ("- قرار وزير المالية رقم …") is not a heading.
function opener(text: string, next: string, opens: boolean, language: Language): "title" | "extract" | null {
    const trimmed = text.trim()
    if (!/^\p{L}/u.test(trimmed)) return null
    // French titles are capitalised; a line of running text that happens to start with the word is not.
    if (language === "fr" && !/^\p{Lu}/u.test(trimmed)) return null
    const [first, second] = fold(trimmed).split(/[^\p{L}]+/u).filter((word) => word !== "")
    const extract = !!first && !!second && EXTRACT.has(first) && TYPE_WORDS.has(second.replace(/^ال/, ""))
    const kind = first && TYPE_WORDS.has(first) ? "title" : extract ? "extract" : null
    if (!kind) return null
    if (numbersOf(`${text} ${next}`).own !== null) return kind
    // No number: an extract, or a French title ("Avis du Conseil économique, social et
    // environnemental"), where it opens a text.
    return opens && (kind === "extract" || language === "fr") ? kind : null
}

// A separator between extracts: asterisks.
function separator(text: string): boolean {
    return /^[*\s]+$/.test(text) && text.includes("*")
}

// The sections of the gazette, set as headings of their own above the texts.
const SECTIONS = new Set(
    `نصوص عامة|نصوص خاصة|إعلانات وبلاغات|إعلانات|بلاغات|ظهائر|مراسيم|قرارات|مقررات|قوانين|المحتويات|
    textes generaux|textes particuliers|avis et communications|dahirs|decrets|arretes|decisions|lois|sommaire`
        .split("|")
        .map((section) => fold(section.trim())),
)

export function section(text: string): boolean {
    return SECTIONS.has(fold(text).replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim())
}

// Whether a line closes what is before it, so that a French title with no number may open after it:
// a line in capitals (a section, a signature), or the note that ends each translated text ("Le texte
// en langue arabe a été publié dans l'édition générale du « Bulletin officiel » n° … .").
function closes(text: string): boolean {
    const letters = text.match(/\p{L}/gu) ?? []
    const capitals = text.match(/\p{Lu}/gu) ?? []
    return (letters.length >= 4 && capitals.length / letters.length > 0.7) || /Bulletin officiel.*\.\s*$/i.test(text)
}

// A full-width title's short last line, read as in a column: it ends the sentence the line above
// left open, just below it.
function closesFull(previous: Line, line: Line): boolean {
    if (previous.column !== "full" || line.column === "full" || ends(previous.text) || !ends(line.text)) return false
    return joins({ ...previous, column: line.column }, line)
}

function ends(text: string): boolean {
    return /[.:؛]\s*$/.test(text.trim())
}

export function blocksOf(lines: Line[], language: Language): Block[] {
    const blocks: Block[] = []
    const inBlock = new Set<number>()
    const make = (first: number, last: number, font: boolean, extract = false): Block => {
        const span = lines.slice(first, last + 1)
        const text = span.map((line) => line.text).join(" ")
        const { numbers, own } = numbersOf(text)
        for (let at = first; at <= last; at++) inBlock.add(at)
        return { first, last, text, kind: font ? kindOf(span, text, own) : "title", font, extract, numbers, own }
    }

    // Title blocks: consecutive title-font lines in one column (a line of three characters or fewer
    // is a stray mark, as in extract.py, and ends a block).
    let start = -1
    for (let at = 0; at <= lines.length; at++) {
        const line = lines[at]
        const titled = line !== undefined && line.title && line.text.trim().length > 3
        // A section heading stands alone ("نصوص عامة" above a title in the same column).
        if (titled && (section(line.text) || (start >= 0 && section(lines[start]!.text)))) {
            if (start >= 0) blocks.push(make(start, at - 1, true))
            start = at
            continue
        }
        if (titled && start >= 0 && !joins(lines[at - 1]!, line) && !closesFull(lines[at - 1]!, line)) {
            blocks.push(make(start, at - 1, true))
            start = -1
        }
        if (titled && start < 0) start = at
        if (!titled && start >= 0) {
            // The title's last line, set in the body font ("… المتعلق ب / للمراقبة القبلية."): the line
            // that ends the sentence the block left open.
            const last = at - 1
            const end = line && !ends(lines[last]!.text) && ends(line.text) && joins(lines[last]!, line) ? at : last
            blocks.push(make(start, end, true))
            start = -1
            at = end
        }
    }

    // Heading lines and extracts outside title blocks.
    for (let at = 0; at < lines.length; at++) {
        if (inBlock.has(at)) continue
        const line = lines[at]!
        const after: string[] = []
        for (let other = at + 1; other < lines.length && after.length < (language === "fr" ? HEADING_LINES - 1 : 1); other++) {
            if (inBlock.has(other) || !joins(lines[other - 1]!, lines[other]!) || ends(lines[other - 1]!.text)) break
            after.push(lines[other]!.text)
        }
        const next = after.join(" ")
        const before = lines[at - 1]
        const opens = !before || separator(before.text) || before.title || (language === "fr" && closes(before.text))
        const kind = opener(line.text, next, opens, language)
        if (!kind) continue
        if (kind === "extract") {
            // Its opening: the line, and the next when the number is named there.
            const last = numbersOf(line.text).own === null && after.length ? at + 1 : at
            blocks.push(make(at, last, false, true))
            at = last
            continue
        }
        let last = at
        while (
            !ends(lines[last]!.text) &&
            last + 1 < lines.length &&
            last - at + 1 < HEADING_LINES &&
            !inBlock.has(last + 1) &&
            joins(lines[last]!, lines[last + 1]!)
        )
            last++
        blocks.push(make(at, last, false))
        at = last
    }
    return blocks.sort((a, b) => a.first - b.first)
}

// Whether a page holds the issue's index: lines with dotted leaders, as the table of contents
// sets them. Only searched for in the first pages.
export function indexPage(lines: Line[]): boolean {
    return lines.filter((line) => /\.{6,}|…{3,}/.test(line.text)).length >= 2
}
