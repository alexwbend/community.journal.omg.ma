// What the seed makes of digits.solutions' rows: an Entry's fields from a row of entries.csv or
// entries-fr.csv, and an Issue's index state and printed pages from a row of issues.csv or
// issues-fr.csv. Pure, so it is tested without a database (map.test.ts).
import { normalizeType } from "../../services/index/types"

export const SOURCE = "digits.solutions"

export type SeedEntry = {
    language: string
    number: string // the issue's
    position: number
    section: string | null
    type: string
    issuer: string | null
    textNumber: string | null
    date: string | null // YYYY-MM-DD
    hijriDate: string | null
    title: string | null
    printedStart: number
    printedEnd: number | null
    pageNote: string | null
    raw: string | null
}

// Postgres text cannot hold NUL; blank fields are null.
function text(value: string | undefined): string | null {
    const trimmed = (value ?? "").replaceAll("\u0000", "").trim()
    return trimmed === "" ? null : trimmed
}

function integer(value: string | undefined, what: string): number | null {
    const trimmed = (value ?? "").trim()
    if (trimmed === "") return null
    if (!/^-?\d+$/.test(trimmed)) throw new Error(`${what}: not an integer: ${JSON.stringify(value)}`)
    return Number(trimmed)
}

// A complete Gregorian date; null for what digits.solutions left empty, partial ("1957",
// "1961-03") or impossible ("1964-07-08, 1964-07-10", month 00).
export function parseDate(value: string | undefined): string | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? "").trim())
    if (!match) return null
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    if (year < 1800) return null
    const date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
    return match[0]
}

export function seedEntry(language: string, row: Record<string, string>): SeedEntry {
    const where = `${language}/${row.issue}#${row.order}`
    return {
        language,
        number: row.issue!.trim(),
        position: integer(row.order, where)!,
        section: text(row.section),
        type: normalizeType(row.type ?? ""),
        issuer: text(row.issuer),
        textNumber: text(row.number),
        date: parseDate(row.date),
        hijriDate: text(row.hijri_date),
        title: text(row.title),
        printedStart: integer(row.page_start, where)!,
        printedEnd: integer(row.page_end, where),
        pageNote: text(row.page_note),
        raw: text(row.text),
    }
}

// The Issue.indexState digits.solutions' status stands for; null leaves the issue as it is
// (pending): its index is not read yet (`needs OCR`) or digits found nothing to read (`no
// entries`), and an index read `ok` with no entry has no table of contents.
export function indexState(status: string, entries: number): string | null {
    switch (status) {
        case "ok":
            return entries > 0 ? "ok" : "none"
        case "check":
            return "review"
        case "no index":
            return "none"
        default:
            return null
    }
}

// The issue's printed pages, or nulls when digits.solutions did not read them. `first_page`
// can be negative (7460-bis: -12), the front matter before page 1.
export function printedRange(row: Record<string, string>): { first: number | null; last: number | null } {
    const first = integer(row.first_page, `${row.issue} first_page`)
    const last = integer(row.last_page, `${row.issue} last_page`)
    return first !== null && last !== null ? { first, last } : { first: null, last: null }
}

// The numbers our Issue table may give an issue digits.solutions calls `number`: sgg.gov.ma
// lists a few supplements as "bis-6168" or "6577bis" where digits.solutions writes "6168-bis".
export function issueNumbers(number: string): string[] {
    const bis = /^(\d+)-bis$/.exec(number)
    return bis ? [number, `bis-${bis[1]}`, `${bis[1]}bis`] : [number]
}
