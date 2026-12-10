// The index (فهرست / sommaire) of one issue as Entry facts: the reader's pages of lines → one
// entry per published text, its type, issuer, number, dates, title and printed start page.
// Ported from digits.solutions' corpus/scan.py, which read the whole Arabic edition's indexes
// this way (181,549 entries), adapted here:
//
//   - the page reader hides the kind of page (services/pages): a text layer's lines are free, a
//     scanned page comes from a vision model, and the grammar takes lines either way. A vision
//     transcription can lose the dotted leaders and the thin فهرست heading: there a bare 3-to-5
//     digit number ending a line after junk also closes an entry, and the «صفحة» column label or
//     the masthead can open the index (scan.py's `ocr_mode` rules);
//   - a Line here carries what services/pages kept — no font size. Entry lines are every line
//     that is not a title; section banners are their shape (bold, short, the ص of نصوص in the
//     first word — the decorative font misspells it), and a body page, published texts, is one
//     showing several long titles or an article heading;
//   - the running headers never reach the grammar (the reader drops them) and the issue's date is
//     sgg.gov.ma's, so scan.py's masthead reading (its HEADER_DATE, LOOSE_DATE and the issue-date
//     inference) is not carried over; the Arabic Gregorian months are still close-matched, for
//     the same reason as there — the index fonts garble them (أكتو5ر);
//   - the French edition: its translation issues print a sommaire with the same leaders (an
//     entry's page number at the end of its last line) and its own type words, dates and months.
//     digits.solutions read French indexes as structured entries straight from a vision model,
//     never as lines; this grammar is new for them.
//
// The traps scan.py learned, kept as they were:
//
//   - an entry is the lines up to a dotted leader and its start page; two dots do («الخاص.. 1111»),
//     and a bare page number on a line of its own ends the entry when the leader is lost;
//   - a page number can be glued to the next entry's first word, and a topic heading (the garbled
//     font) can run into the entry: the parse starts at the first text-type word;
//   - a typo in the index (11125 for 1125) is fixed only when dropping one digit — or, failing
//     that, changing one — is the only candidate that fits between the neighbouring entries, and
//     the printed page is kept in `pageNote`;
//   - the printed-to-PDF page offset comes from the pages' printed numbers (a vote), or, where
//     they are missing, from the offset that puts the most entries inside the issue;
//   - a text's range ends at the next entry's start page (inclusive), the last entry at the issue's
//     end — as scan.py set it.
//
// Pure: no database, no clock. enrichers/index.ts reads the pages and runs scan().
import type { Language } from "../../sources/sgg.gov.ma/editions"
import type { Line } from "../pages"
import { normalizeType } from "./types"

// A page as the reader returned it. `printed`: the page's printed number, from inspection's
// running headers or the vision answer; null when nobody read it. `from` says how the page was
// read: "text" for a text layer, "vision" for a paid transcription, "none" for a page the reader
// could not read.
export interface Reading {
    from: "text" | "vision" | "none"
    model: string | null // the vision model, when `from` is "vision"
    printed: number | null
    lines: Line[]
}

// One entry, as scan() parsed it. An Entry's fields at their grammar level: dates are ISO
// Gregorian (YYYY-MM-DD) or null, the number as the index wrote it ("1.19.125", "687-21").
export interface ParsedEntry {
    position: number
    section: string | null // "general" | "special": the banner above the entry
    type: string // the vocabulary's spelling (types.ts), "" when the line gave none
    issuer: string | null
    textNumber: string | null
    hijriDate: string | null // as given ("2 رجب 1447", "2 chaabane 1442")
    date: string | null // Gregorian, YYYY-MM-DD
    title: string | null
    printedStart: number
    printedEnd: number | null
    pageNote: string | null // "index reads 11125": the printed page was corrected
    raw: string // the whole entry, as the index printed it
}

export interface Scan {
    state: "ok" | "review" | "none" | "error" // none: the issue has no index; error: to be tried again
    reason: string | null // review's why, or the none/error's
    pages: number // how many of the first pages held the index's entries
    model: string | null // a vision model that read the index, when one did
    printedFirst: number
    printedLast: number
    entries: ParsedEntry[]
}

const MAX_PAGES = 12 // an index never spans more (scan.py read min(count, 12))

// --- Dates --------------------------------------------------------------------------------------

// Morocco's Gregorian months as the Arabic edition prints them, and the French translation
// edition's. The Arabic spelling is close-matched: the garbled index fonts can break one.
const ARABIC_MONTHS: Record<string, number> = {
    يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, ماي: 5, مايو: 5, يونيو: 6,
    يوليو: 7, يوليوز: 7, غشت: 8, أغسطس: 8, شتنبر: 9, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10,
    نونبر: 11, نوفمبر: 11, دجنبر: 12, ديسمبر: 12,
}
const FRENCH_MONTHS: Record<string, number> = {
    janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8,
    septembre: 9, octobre: 10, novembre: 11, decembre: 12,
}

// The words either side of the date: brackets the fonts map to either parenthesis, a day or فاتح
// (the 1st), and the optional second day («(24 و27 أكتوبر 1976)»). French prints "1er octobre".
const MONTH_WORD = "([^\\s()]*[\\u0621-\\u064A][^\\s()]*(?:\\s[^\\s()\\d]{1,2}(?=\\s))?)"
const ARABIC_GREGORIAN = new RegExp(
    String.raw`[()]\s*(\d{1,2}|فاتح)\s+` + MONTH_WORD + String.raw`(?:\s+\d{1,2}(?=\s))?\s*(\d{4})\s*[()]`,
    "g",
)
const FRENCH_GREGORIAN = /\(\s*(\d{1,2})\s*(?:e?r\b)?\s+([A-Za-zÀ-ÿ]{3,12})\s+(\d{4})\s*\)/g

// How alike two words are, 0 to 1 (a longest-common-subsequence ratio).
function alike(word: string, other: string): number {
    const left = [...word]
    const right = [...other]
    const row = [...Array(right.length + 1)].map((_, column) => column)
    for (const letter of left) {
        let diagonal = row[0]!
        for (let column = 0; column < right.length; column++) {
            const swap = row[column + 1]!
            row[column + 1] = letter === right[column] ? diagonal + 1 : Math.max(row[column + 1]!, row[column]!)
            diagonal = swap
        }
    }
    return (2 * row[right.length]!) / (left.length + right.length)
}

function monthOf(language: Language, word: string): number | null {
    if (language === "ar") {
        if (word in ARABIC_MONTHS) return ARABIC_MONTHS[word]!
        let best: { name: string; score: number } | null = null
        for (const [name, month] of Object.entries(ARABIC_MONTHS)) {
            const score = alike(word.replace(/\d/g, "?"), name)
            if (score >= 0.6 && (!best || score > best.score)) best = { name, score }
        }
        return best ? ARABIC_MONTHS[best.name]! : null
    }
    const plain = word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    return FRENCH_MONTHS[plain] ?? null
}

// A Gregorian date in brackets, as the index prints it: «(26 أكتوبر 2026)», «(1er octobre 2026)».
function gregorian(language: Language, text: string): string | null {
    const pattern = language === "ar" ? ARABIC_GREGORIAN : FRENCH_GREGORIAN
    for (const match of text.matchAll(pattern)) {
        const month = monthOf(language, match[2]!)
        const day = match[1] === "فاتح" ? 1 : Number(match[1])
        if (month && 1 <= day && day <= 31) return `${Number(match[3])}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    }
    return null
}

// --- Types, numbers, dates ----------------------------------------------------------------------

// An entry's text-type word and the vocabulary's spelling of it. Longest first on use, so that
// «قانون تنظيمي» wins over «قانون» and "arrêté conjoint" over "arrêté".
const ARABIC_TYPES: [string, string][] = [
    ["ظهير شريف بمثابة قانون", "dahir-loi"], ["ظهير شريف", "dahir"], ["ظهير", "dahir"],
    ["قانون تنظيمي", "loi organique"], ["قانون إطار", "loi-cadre"], ["قانون", "loi"],
    ["مرسوم بقانون", "décret-loi"], ["مرسوم", "décret"],
    ["قرار مشترك", "arrêté conjoint"], ["قرار", "arrêté"],
    ["مقرر مشترك", "décision conjointe"], ["مقرر", "décision"],
    ["منشور", "circulaire"], ["دورية", "circulaire"], ["أمر", "ordre"], ["رسالة", "lettre"],
    ["استدراك خطإ", "erratum"], ["استدراك خطأ", "erratum"], ["استدراك", "erratum"],
    ["بلاغ", "communiqué"], ["إعلان", "avis"], ["رأي", "avis"], ["نظام داخلي", "règlement intérieur"],
    ["موجز", "summary"], ["لائحة", "list"], ["سجل", "register"], ["محضر", "minutes"], ["تقرير", "report"],
    ["اتفاقية", "convention"], ["اتفاق", "accord"], ["بروتوكول", "protocole"], ["معاهدة", "traité"],
]
const FRENCH_TYPES: [string, string][] = [
    ["dahir portant loi", "dahir-loi"], ["règlement intérieur", "règlement intérieur"],
    ["loi organique", "loi organique"], ["loi-cadre", "loi-cadre"], ["loi", "loi"],
    ["décret-loi", "décret-loi"], ["décret", "décret"],
    ["arrêté conjoint", "arrêté conjoint"], ["arrêté", "arrêté"],
    ["décision conjointe", "décision conjointe"], ["décision", "décision"],
    ["circulaire", "circulaire"], ["ordre", "ordre"], ["lettre", "lettre"],
    ["erratum", "erratum"], ["communiqué", "communiqué"], ["avis", "avis"],
    ["convention", "convention"], ["accord", "accord"], ["protocole", "protocole"], ["traité", "traité"],
    ["dahir", "dahir"],
]

// The dotted leader with its start page; some entries have only two dots («الخاص.. 1111»). A
// vision transcription of a scan can render the leader as noise: there, a 3-to-5 digit number
// ending the line after at least two dots or other junk also closes an entry. Two, and not
// scan.py's one or more: our transcriptions are clean — a line ending in a bare number after a
// single space is an ordinary line ("… جمادى الأولى 1448", the hijri year), not OCR junk, and
// the printed page only shows in the row of dots before it. (scan.py ran its rule on tesseract
// output; digits.solutions read scanned indexes from vision models as structured entries.)
const LEADER = /\s*(?:[.…]\s*){2,}[\s.]*(\d{1,5})\s*$/
const VISION_PAGE = /(?:\s|[.…·,،_ـ-]){2,}(?:\S{0,3}\s+)?(\d{3,5})\s*$/
const BARE_NUMBER = /^\s*(\d{1,5})\s*$/

const ARABIC_NUMBER = /(?:ر?رقم|عد ?د)\s*(\d[\d.\-/]*\d(?:\/[\u0621-\u064A]+\/\d+)?|\d)/
const FRENCH_NUMBER = /n[°ºo]\s*((?:[A-Z]{1,4}\/+)*\d[\d.\-–/]*\d|\d)/i
// (the Autorité de contrôle’s decisions number themselves n° P/EA/4.26 — lettered slashes before
// the digits; verification flags the shapes it does not know)

// The date the text was issued: its hijri wording as given, then the Gregorian span in brackets
// («...صادر في 24 جمادى الأولى 1375 (18 مارس 1956)...», «du 2 chaabane 1442 (16 mars 2021)...»).
// The bracket span itself is the second group: the Gregorian parse reads the date back out of it
// (its own pattern wants the brackets).
const ARABIC_ISSUED = /(?:صادر|الصادر)\s+في\s+(.*?)\s*([()][^()]*?\d{4}\s*[()])/
const FRENCH_ISSUED = /\bdu\s+([^(]{1,80}?)\s*(\([^()]*?\d{4}\))/

// Type, issuer, number, dates and title of one entry's whole text (scan.py's parse_entry).
export interface EntryText {
    type: string
    issuer: string | null
    textNumber: string | null
    hijriDate: string | null
    date: string | null
    title: string | null
}

export function parseEntryText(language: Language, whole: string): EntryText {
    let text = whole
    if (language === "ar") text = text.replace(/^\d{1,5}(?=[\u0621-\u064A])/, "") // a page number glued to the next entry
    const words = [...(language === "ar" ? ARABIC_TYPES : FRENCH_TYPES)].sort((a, b) => b[0].length - a[0].length)
    // The French edition prints its types capitalized ("Dahir n°…", "Arrêté du…"); Arabic has no case.
    const startsWith = (word: string): boolean =>
        language === "ar" ? text.startsWith(word) : new RegExp(`^${escape(word)}`, "i").test(text)
    // A topic heading in the garbled font, or the page footer, can run into the entry: the parse
    // starts at the first text-type word followed by a number ("n°") or a date ("صادر", "du").
    if (!words.some(([word]) => startsWith(word))) {
        const start = typeStart(language, text)
        if (start !== null) text = text.slice(start)
    }
    const entry: EntryText = { type: "", issuer: null, textNumber: null, hijriDate: null, date: null, title: text }
    for (const [word, kind] of words) {
        if (startsWith(word)) {
            entry.type = kind
            text = text.slice(word.length).trim()
            break
        }
    }
    if (!entry.type) return entry
    const number = (language === "ar" ? ARABIC_NUMBER : FRENCH_NUMBER).exec(text)
    if (number) {
        entry.issuer = text.slice(0, number.index).trim() || null
        entry.textNumber = number[1]!
        text = text.slice(number.index + number[0].length).trim()
    }
    const issued = (language === "ar" ? ARABIC_ISSUED : FRENCH_ISSUED).exec(text)
    if (issued) {
        entry.hijriDate = issued[1]!.trim() || null
        entry.date = gregorian(language, issued[2]!)
        text = text.slice(issued.index + issued[0].length).trim()
    } else if (entry.textNumber) {
        entry.date = gregorian(language, text)
    }
    entry.title = text.replace(/^[.\s]+/, "").replace(/[.،\s]+$/, "") || null
    return entry
}

// Where a text-type word first shows in an entry whose opening ran into something: scan.py's
// TYPE_START, its group-one start taken.
function typeStart(language: Language, text: string): number | null {
    const types = (language === "ar" ? ARABIC_TYPES : FRENCH_TYPES).map(([word]) => escape(word)).join("|")
    const word = new RegExp(
        `(?:^|\\s)(${types})\\s+(?:\\S+\\s+){0,12}?(?:${language === "ar" ? "ر?رقم|صادر" : "n[°ºo]|portant|du"})`,
        language === "ar" ? "dg" : "dgi",
    )
    const match = word.exec(text.slice(0, 300))
    return match?.indices?.[1]?.[0] ?? null
}

// --- Line shape ---------------------------------------------------------------------------------

// A section banner (نصوص عامة / TEXTES GÉNÉRAUX): the index's own heading fonts, whose garble
// scan.py knew by shape (bold, two words, a ص in the first — «نصو عامه» misspelled in the
// decorative font). The reader marks those lines a title, or keeps a decorative font's line at a
// low confidence; within that, the shape decides.
function sectionOf(language: Language, line: Line): "general" | "special" | null {
    if (line.confidence > 0.35 && !line.title && !line.bold) return null
    const words = line.text.split(/[\s()]+/).filter(Boolean)
    if (words.length < 2 || words.length > 3 || line.text.length > (language === "fr" ? 22 : 14)) return null
    if (language === "ar") {
        if (!words[0]!.includes("ص")) return null
        return words[1]?.includes("خ") ? "special" : "general"
    }
    if (!/^textes$/i.test(words[0]!)) return null
    return /part/i.test(words[1] ?? "") ? "special" : "general"
}

// A page of published texts, not of the index: several long titles, or an article heading (its
// bullet line in the Arabic edition, run into the sentence in the French one).
const isBody = (lines: Line[]): boolean =>
    lines.filter((line) => line.title && line.text.length > 25).length >= 2 ||
    lines.some((line) => /^(المادة الأولى|المادة 1|الفصل الأول|الفصل 1)\s*$/.test(line.text) || /^(ARTICLE PREMIER|Article premier)[.\s–-]/.test(line.text))

// The index opens with its heading: فهرست (فهرس is what scan.py searched for), or SOMMAIRE —
// or, among a page's first lines, the «صفحة» / «Pages» column label above the entries (the
// French translation editions open their index pages with it; and a vision transcription of a
// scan can lose the thin فهرست heading, where digits.solutions accepted the masthead in its place).
const OPENS = {
    ar: /فهرس/,
    fr: /sommaire|table des mati[èe]res/i,
}
const LABEL = {
    ar: /صفحة|الجريدة الرسمية$|بالجريدة الرسمية/,
    fr: /^pages$/i,
}
function opensIndex(language: Language, line: Line, from: "text" | "vision" | "none", at: number): boolean {
    if (OPENS[language].test(line.text)) return true
    if (at > 3) return false
    return from === "vision" ? LABEL[language].test(line.text) : language === "ar" ? line.text === "صفحة" : /^pages$/i.test(line.text)
}

const isEntryLine = (language: Language, line: Line): boolean => {
    if (line.title) return false
    return language === "ar" ? line.text !== "صفحة" : !/^pages$/i.test(line.text)
}

// --- The scan -----------------------------------------------------------------------------------

// The first MAX_PAGES pages of an issue → its index. `count`: the issue's PDF pages.
export function scanIssue(language: Language, count: number, readings: Reading[]): Scan {
    let seen = false
    let section: string | null = null
    let span = 0 // pages that held entries
    let vision: string | null = null // a vision model among the pages read
    const buffer: string[] = []
    const found: { section: string | null; page: number; text: string }[] = []

    for (const [at, page] of readings.slice(0, Math.min(count, MAX_PAGES)).entries()) {
        if (page.from === "vision" && page.model !== null && vision === null) vision = page.model
        if (seen && found.length && isBody(page.lines)) break
        let onPage = 0
        for (const [at, line] of page.lines.entries()) {
            if (!seen) {
                if (opensIndex(language, line, page.from, at)) seen = true
                continue
            }
            const heading = sectionOf(language, line)
            if (heading) {
                section = heading
                buffer.length = 0
                continue
            }
            if (!isEntryLine(language, line)) continue
            const leader = LEADER.exec(line.text) ?? (page.from === "vision" ? VISION_PAGE.exec(line.text) : null)
            const bare = BARE_NUMBER.exec(line.text)
            if (leader || (bare && buffer.length)) {
                const tail = leader ? line.text.slice(0, leader.index) : ""
                const printed = Number((leader ?? bare)![1]!)
                const text = [...buffer, tail].join(" ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "")
                buffer.length = 0
                onPage++
                found.push({ section, page: printed, text })
            } else buffer.push(line.text)
        }
        if (seen) {
            if (onPage) span = at + 1
            else if (found.length) break
        }
    }

    if (!seen)
        return { state: "none", reason: `no ${language === "ar" ? "فهرست" : "sommaire"} heading on the first pages`, pages: 0, model: vision, printedFirst: 0, printedLast: 0, entries: [] }
    if (!found.length)
        return { state: "error", reason: "the index heading was found, but no entry carried a page number", pages: 0, model: vision, printedFirst: 0, printedLast: 0, entries: [] }

    // The printed-to-PDF offset (scan.py's vote and fit): the offset that puts the most entries
    // inside the issue's pages wins; the vote over the pages' printed numbers breaks ties, then
    // the body starting right after the index. Without printed headers the candidates come from
    // the entry starts alone (recent Arabic issues: the header digits garble).
    const votes = new Map<number, number>()
    for (const [at, page] of readings.entries()) {
        if (page.printed !== null) votes.set(page.printed - at, (votes.get(page.printed - at) ?? 0) + 1)
    }
    const starts = [...new Set(found.map((entry) => entry.page))]
    const candidates = new Set(votes.keys())
    for (const start of starts) for (let body = Math.max(0, span - 1); body < count; body++) candidates.add(start - body)
    const fit = (candidate: number): [number, number, number] => {
        const inside = starts.filter((start) => candidate <= start && start <= candidate + count - 1)
        const gap = inside.length ? Math.abs(Math.min(...inside) - candidate - span) : count
        return [inside.length, votes.get(candidate) ?? 0, -gap]
    }
    const better = (a: [number, number, number], b: [number, number, number]): boolean =>
        a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2]
    const offset = [...candidates].sort((a, b) => a - b).reduce((best, candidate) => (better(fit(candidate), fit(best)) ? candidate : best))
    const printedFirst = offset // the printed number of the issue's first page (scan.py's first_page)
    const printedLast = offset + count - 1

    const entries: ParsedEntry[] = []
    for (const { section: banner, page, text } of found) {
        const parsed = parseEntryText(language, text)
        entries.push({
            position: entries.length + 1,
            section: banner,
            type: normalizeType(parsed.type),
            issuer: parsed.issuer,
            textNumber: parsed.textNumber,
            hijriDate: parsed.hijriDate,
            date: parsed.date,
            title: parsed.title,
            printedStart: page,
            printedEnd: null,
            pageNote: null,
            raw: text,
        })
    }

    // Typo fix (scan.py's): a start page outside the issue's pages is corrected when dropping one
    // digit — or, failing that, changing one — is the only candidate that fits between the
    // entries before and after it; the printed page stays in pageNote.
    for (const [at, entry] of entries.entries()) {
        if (printedFirst <= entry.printedStart && entry.printedStart <= printedLast) continue
        const before = entries.slice(0, at).filter((one) => printedFirst <= one.printedStart && one.printedStart <= printedLast)
        const after = entries.slice(at + 1).filter((one) => printedFirst <= one.printedStart && one.printedStart <= printedLast)
        const low = before.length ? Math.max(...before.map((one) => one.printedStart)) : printedFirst
        const high = after.length ? Math.min(...after.map((one) => one.printedStart)) : printedLast
        const digits = String(entry.printedStart)
        const dropped = new Set<number>()
        if (digits.length > 1)
            for (let drop = 0; drop < digits.length; drop++) dropped.add(Number(digits.slice(0, drop) + digits.slice(drop + 1)))
        const changed = new Set<number>()
        for (let at = 0; at < digits.length; at++)
            for (const digit of "0123456789")
                if (digit !== digits[at]) changed.add(Number(digits.slice(0, at) + digit + digits.slice(at + 1)))
        const fitting = (list: Set<number>) => [...list].filter((one) => low <= one && one <= high).sort((a, b) => a - b)
        const candidates = fitting(dropped).length ? fitting(dropped) : fitting(changed)
        if (candidates.length === 1) {
            entry.pageNote = `index reads ${entry.printedStart}`
            entry.printedStart = candidates[0]!
        }
    }

    // A text's range ends at the next entry's start page (inclusive), the last entry at the
    // issue's end — as scan.py set it.
    const ordered = [...new Set(entries.map((entry) => entry.printedStart))].sort((a, b) => a - b)
    for (const entry of entries) entry.printedEnd = ordered.find((start) => start > entry.printedStart) ?? printedLast

    const outside = entries.filter((entry) => entry.printedStart < printedFirst || entry.printedStart > printedLast)
    const untyped = entries.filter((entry) => !entry.type)
    const reasons = [outside.length && `${outside.length} entries start outside the issue's pages`, untyped.length && `${untyped.length} of unknown type`].filter(Boolean)
    return {
        state: reasons.length ? "review" : "ok",
        reason: reasons.join("; ") || null,
        pages: span,
        model: vision,
        printedFirst,
        printedLast,
        entries,
    }
}

function escape(word: string): string {
    return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
