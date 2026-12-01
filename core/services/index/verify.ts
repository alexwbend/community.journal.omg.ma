// Verification of an issue's entries: pure functions, no database. Ported from
// digits.solutions' laboratory/corpus/verify.py, which found the index scan's misreads by
// checking each entry against what its type and its issue make plausible. An entry that fails
// is kept, with a short flag code per failure (Entry.flags); an entry that passes has none.
//
//   type-unknown      the type is empty or not in the vocabulary (types.ts)
//   number-missing    a type that is numbered has no number
//   number-shape      the number is not shaped as its type: dahir 1.YY.N, décret 2.YY.N,
//                     loi N.YY, arrêté and décision N.YY, N/ق/YYYY (the Competition Council)
//                     or a plain N; "-" reads as "." (the French edition writes 1-19-125)
//   number-year       YY of the number is more than a year from the year of the text's date
//   date-missing      a type that is numbered has no date
//   date-after-issue  the text is dated after the issue that publishes it
//   date-too-old      ... more than three years before it
//   page-outside      the start page is outside the issue's printed pages (when known)
//   page-backwards    the start page is before the previous entry's: the index is in body order
//   page-range        the end page is before the start page
//   title-missing     the index line has no title
//   page-unconfirmed  the start page reads as text but shows no heading for the entry: no title
//                     block there names its number, matches its title or falls to it by rank
//                     (services/location). Not an index rule: entryFlags and verifyEntries never
//                     produce it; the location enricher (enrichers/location.ts) adds and removes
//                     it, and leaves the other flags as they are. A start page that cannot be read
//                     (an image, a layer that reads as noise) proves nothing and never sets it.
//
// The year and the page of an entry are what a misread digit shows in, which is why they are
// checked against the entry's date and its neighbours. A start page misread into another page of
// the issue passes them all (6838-bis#1, first read as 11195 for 11086): page-unconfirmed is what
// catches it, from the body.
import { isKnownType } from "./types"

export const FLAGS = [
    "type-unknown",
    "number-missing",
    "number-shape",
    "number-year",
    "date-missing",
    "date-after-issue",
    "date-too-old",
    "page-outside",
    "page-backwards",
    "page-range",
    "title-missing",
    "page-unconfirmed",
] as const

export type Flag = (typeof FLAGS)[number]

// The one flag the location enricher owns (see above).
export const LOCATION_FLAG = "page-unconfirmed" satisfies Flag

// What verification reads of an Entry, and of its Issue. Dates are calendar days.
export type EntryFacts = {
    position: number
    type: string
    textNumber: string | null
    date: Date | null
    title: string | null
    printedStart: number
    printedEnd: number | null
}

export type IssueFacts = {
    date: Date
    printedFirst: number | null
    printedLast: number | null
}

const SEP = "[.\\-]"
const ARABIC = "[\\u0621-\\u064A]+"
// An arrêté or a décision numbered by the Competition Council: 63/ق/2021.
const COUNCIL = `\\d+/${ARABIC}/\\d{2}(\\d{2})`

// A number's shape per type; the first capture group that matched is the YY. A shape with an
// empty group `()` accepts a plain number, which has no year.
const SOURCES: Record<string, string> = {
    "dahir": `1${SEP}(\\d{2})${SEP}\\d+`,
    "dahir-loi": `1${SEP}(\\d{2})${SEP}\\d+`,
    "décret": `2${SEP}(\\d{2})${SEP}\\d+`,
    "décret-loi": `2${SEP}(\\d{2})${SEP}\\d+`,
    "loi": `\\d+${SEP}(\\d{2})`,
    "loi organique": `\\d+${SEP}(\\d{2})`,
    "loi-cadre": `\\d+${SEP}(\\d{2})`,
    "arrêté": `\\d+${SEP}(\\d{2})|3${SEP}\\d+${SEP}(\\d{2})|${COUNCIL}|\\d+()`,
    "arrêté conjoint": `\\d+${SEP}(\\d{2})`,
    "décision": `\\d+${SEP}(\\d{2})|${COUNCIL}|\\d+()`,
    "décision conjointe": `\\d+${SEP}(\\d{2})`,
}

const SHAPES = new Map(Object.entries(SOURCES).map(([type, source]) => [type, new RegExp(`^(?:${source})$`)]))

// The types whose number carries the year of the text.
const YEAR_CHECKED = new Set([
    "dahir", "dahir-loi", "décret", "décret-loi",
    "arrêté", "arrêté conjoint", "décision", "décision conjointe",
])

function day(date: Date): string {
    return date.toISOString().slice(0, 10)
}

// The flags of one entry against its issue, not counting its place among the others.
export function entryFlags(entry: EntryFacts, issue: IssueFacts): Flag[] {
    const flags: Flag[] = []
    const { type, textNumber } = entry
    if (!isKnownType(type)) flags.push("type-unknown")

    const shape = SHAPES.get(type)
    const match = shape && textNumber ? shape.exec(textNumber) : null
    if (shape && !textNumber) flags.push("number-missing")
    else if (shape && !match) flags.push("number-shape")

    if (!entry.date) {
        if (shape) flags.push("date-missing")
    } else {
        const year = entry.date.getUTCFullYear()
        const yy = match?.slice(1).find((group) => group)
        // Two digits: the year may be one off (a text numbered at the turn of the year), across
        // the century too (99 against 2000).
        if (yy && YEAR_CHECKED.has(type) && ![0, 1, 99].includes((((Number(yy) - year) % 100) + 100) % 100)) {
            flags.push("number-year")
        }
        if (day(entry.date) > day(issue.date)) flags.push("date-after-issue")
        else if ((issue.date.getTime() - entry.date.getTime()) / 86_400_000 > 3 * 366) flags.push("date-too-old")
    }

    if (issue.printedFirst !== null && issue.printedLast !== null) {
        if (entry.printedStart < issue.printedFirst || entry.printedStart > issue.printedLast) flags.push("page-outside")
    }
    if (entry.printedEnd !== null && entry.printedEnd < entry.printedStart) flags.push("page-range")
    if (!entry.title?.trim()) flags.push("title-missing")
    return flags
}

// The flags of every entry of one issue, in position order: entryFlags plus page-backwards,
// which needs the entry before. `entries` need not be sorted.
export function verifyEntries(entries: EntryFacts[], issue: IssueFacts): Map<number, Flag[]> {
    const sorted = [...entries].sort((a, b) => a.position - b.position)
    const result = new Map<number, Flag[]>()
    sorted.forEach((entry, i) => {
        const flags = entryFlags(entry, issue)
        const previous = sorted[i - 1]
        if (previous && entry.printedStart < previous.printedStart) flags.push("page-backwards")
        result.set(entry.position, flags)
    })
    return result
}
