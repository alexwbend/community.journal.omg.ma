// Location: where each text listed in an issue's index starts and ends in the issue's PDF, and
// whether a heading for it really sits at its start page. Pure functions, no database: the
// location enricher (enrichers/location.ts) hands them an issue's entries and pages.
//
// 1. Printed page → PDF page. The index gives printed pages, which run on through the year. Three
//    sources, in order of trust:
//
//      range         Issue.printedFirst/printedLast, when they span exactly the PDF's pages:
//                    pdf = printed − printedFirst + 1;
//      printed       the page whose running header reads that number (Page.printed), taken as it
//                    is: pages can be bound out of order (ar/5487), so no offset is carried over;
//      interpolated  a page between two that read their numbers, when the numbers run on between
//                    them as the pages do;
//      extrapolated  from the nearest page that read its number, across a gap the numbers were not
//                    seen to run through: said so in the text's checks, and corrected by the heading
//                    if one is found elsewhere;
//      heading       none of the above: the page whose heading names the entry's number, searched
//                    through the whole issue; entries without a number found that way take the offset
//                    of their nearest neighbours in the index (`neighbour`).
//
//    Page.printed of the Arabic edition is often misread (a header font that drops digits: 588 for
//    4588), so a printed number is only taken when it is the very one sought, or when two pages
//    around it agree.
//
// 2. Confirmation, on the start page, by its headings (headings.ts: title blocks, heading lines,
//    extracts), for the entries that start there in index order:
//
//      number        a block that names the entry's number (its own number, or a number in a block
//                    with none of its own);
//      title         failing that, the one block whose words cover most of the entry's title
//                    (TITLE_SHARE of its distinctive words, at least two);
//      rank          failing that, the k-th title block left for the k-th entry left, between the
//                    blocks the entries around it took (digits.solutions' rule: when several texts
//                    start on one page, the k-th title block belongs to the k-th of them); when there
//                    are fewer blocks than entries there, none is taken;
//      unconfirmed   none: the page reads as text but shows no heading for it;
//      needs-vision  the start page is an image, its text layer does not read as text, or it holds
//                    less than THIN_CHARS of text (a page printed as an image under a heading): nothing
//                    is guessed.
//
//    A block that names its own number never goes by title or rank to an entry with another number,
//    nor to any entry when that number is another entry's. Only a number cut short is let through
//    ("1.19" in the index, "1.19/A/3" in the title), and one the entry's title cites, where the title
//    font garbled the text's own (ar/6289#1, 2014); never a number a digit off, which in a run of
//    texts is the next text. That is what catches an index that gives a text another text's page:
//    6838-bis#1 first read as 11195 instead of 11086 lands on the page of decrees 2.19.845 and
//    2.19.846, neither of which can be the dahir 1.19.125. Entry titles are taken without what an
//    index line run on into the next one adds (headings.ts: ownTitle).
//
//    An unconfirmed entry is looked for elsewhere in the issue by its own number. The heading found
//    is taken (located number) when the page came from an uncertain source (extrapolated, neighbour:
//    offset heading, check offset-corrected), when the index's page is not in the issue at all
//    (page-outside-pdf), or when it is the last title of the page before (start-on-previous-page:
//    the title at the foot of a page, the body on the next). Otherwise the index is what is in
//    doubt: the page stays, and the check `heading-on-page:N` says where the heading is.
//
//    `indexPage` records whether the page the index gives (through range or printed numbers) showed
//    the entry's heading: false is what the Entry flag page-unconfirmed says, also when the heading
//    was then taken from the page before.
//
// 3. The end: the next entry's start page (inclusive, as digits.solutions does: the next text may
//    start on the page this one ends on), the issue's last page for the last entry. An index out of
//    body order is skipped over: the end is the first later start that is not before this one's.
//
// `startLine` is the index, in the start page's lines, of the line after the title block: where the
// body starts (the page's line count when the body starts on the next page). For an extract (a text
// published in short, headings.ts) it is the opening line itself.
import type { Line } from "../pages/lines"
import {
    blocksOf,
    indexPage,
    nearNumber,
    numberKey,
    numbersOf,
    opensAs,
    ownTitle,
    sameNumber,
    words,
    type Block,
    type Language,
} from "./headings"

export { blocksOf, numberKey, numbersOf, ownTitle, words, type Block } from "./headings"

export type Located = "number" | "title" | "rank" | "unconfirmed" | "needs-vision"
export type Offset = "range" | "printed" | "interpolated" | "extrapolated" | "heading" | "neighbour"

export interface IssueInput {
    language: Language
    pages: number // in the PDF
    printedFirst: number | null
    printedLast: number | null
}

export interface PageInput {
    index: number // 1-based position in the PDF
    printed: number | null
    image: boolean
    readable: boolean | null
    lines: Line[] | null
}

export interface EntryInput {
    position: number
    type: string
    textNumber: string | null
    title: string | null
    printedStart: number
}

export interface Location {
    position: number
    pdfStart: number | null
    pdfEnd: number | null
    located: Located
    offset: Offset | null // how the printed page became a PDF page; null when it could not
    startLine: number | null
    block: { first: number; last: number; text: string } | null // the title block, when confirmed
    elsewhere: number | null // the page whose heading names the entry's number, when not its start page
    // Whether the page the index gives showed a heading for the entry: false when it reads as text and
    // did not (what the Entry flag page-unconfirmed says, even when the heading was then found on the
    // page before), null when that page could not be read or is not in the issue.
    indexPage: boolean | null
    checks: string[]
}

export interface IssueLocation {
    entries: Location[] // in position order
    // Title blocks naming a number no entry has, on the pages after the index: texts the index may
    // have missed (6838-bis: decree 2.19.845, merged into the line of #1).
    orphans: { page: number; number: string; text: string }[]
}

// The share of an entry's distinctive title words a block must hold to be taken by title.
export const TITLE_SHARE = 0.6
// A start page with fewer characters of text than this is printed as an image, whatever inspection
// counted (ar/7088 p39: its section banner and nothing else): confirming on it needs vision.
export const THIN_CHARS = 200
// The first pages, where the index is (as in enrichers/inspection.ts): left out of searches.
const INDEX_PAGES = 4

const UNCERTAIN: Offset[] = ["extrapolated", "neighbour"]
// Offsets that put the entry on the page the index gives.
const INDEXED: Offset[] = ["range", "printed", "interpolated"]

type Claim = { block: Block; how: "number" | "title" | "rank" }

export function locate(issue: IssueInput, pages: PageInput[], given: EntryInput[]): IssueLocation {
    const sorted = [...given]
        .sort((a, b) => a.position - b.position)
        .map((entry) => ({ ...entry, title: ownTitle(entry.title) }))
    const count = issue.pages
    const byIndex = new Map(pages.map((page) => [page.index, page]))
    const readable = (index: number) => {
        const page = byIndex.get(index)
        return !!page && !page.image && page.readable === true && !!page.lines
    }
    const thin = (index: number) => byIndex.get(index)!.lines!.reduce((sum, line) => sum + line.text.length, 0) < THIN_CHARS

    const blockCache = new Map<number, Block[]>()
    const blocks = (index: number): Block[] => {
        let found = blockCache.get(index)
        if (!found) {
            found = readable(index) ? blocksOf(byIndex.get(index)!.lines!, issue.language) : []
            blockCache.set(index, found)
        }
        return found
    }
    // Pages searched for a heading elsewhere: readable, not the index.
    const searchable = pages
        .map((page) => page.index)
        .filter((index) => readable(index) && !(index <= INDEX_PAGES && indexPage(byIndex.get(index)!.lines!)))
        .sort((a, b) => a - b)

    const keys = new Map(sorted.map((entry) => [entry.position, numberKey(entry.textNumber)]))
    // The numbers the index knows: the entries' own, and those their titles cite (a dahir's law).
    // The numbers each entry's title cites: a block naming one of them as its own may be the entry's
    // title with its own number garbled (ar/6289#1: "يغير ويتمم بموجبه المرسوم رقم 2.11.344"). Not the
    // numbers of other entries: an index line run into the next one cites it (6854#29: "… 605 قرار
    // لوزير الفلاحة … رقم 90.20").
    const own = new Set([...keys.values()].filter((key): key is string => key !== null))
    const cites = new Map(
        sorted.map((entry) => [
            entry.position,
            new Set(numbersOf(entry.title ?? "").numbers.filter((number) => ![...own].some((key) => sameNumber(key, number)))),
        ]),
    )
    const known = new Set(own)
    for (const entry of sorted) for (const key of numbersOf(entry.title ?? "").numbers) known.add(key)

    // 1. Printed page → PDF page.
    const place = new Map<number, { page: number; offset: Offset } | null>()
    const range =
        issue.printedFirst !== null && issue.printedLast !== null && issue.printedLast - issue.printedFirst + 1 === count
    const anchors = pages.filter((page) => page.printed !== null).sort((a, b) => a.index - b.index)
    for (const entry of sorted) {
        const start = entry.printedStart
        if (range) {
            place.set(entry.position, { page: start - issue.printedFirst! + 1, offset: "range" })
            continue
        }
        place.set(entry.position, byPrinted(start, anchors))
    }

    // No page numbers at all: find the entries by their headings, then the others by their neighbours.
    if (sorted.length && [...place.values()].every((value) => value === null)) {
        for (const entry of sorted) {
            const key = keys.get(entry.position)
            const found = key ? search(key, null) : null
            if (found !== null) place.set(entry.position, { page: found, offset: "heading" })
        }
        const found = sorted.filter((entry) => place.get(entry.position))
        for (const entry of sorted) {
            if (place.get(entry.position)) continue
            const nearest = found.reduce<EntryInput | null>(
                (best, other) =>
                    best === null || Math.abs(other.position - entry.position) < Math.abs(best.position - entry.position) ? other : best,
                null,
            )
            if (!nearest) continue
            const shift = place.get(nearest.position)!.page - nearest.printedStart
            place.set(entry.position, { page: entry.printedStart + shift, offset: "neighbour" })
        }
    }

    // The search for an entry's own number in the issue's headings: the page nearest `near` (the first
    // in the issue when null) whose block names it as its own.
    function search(key: string, near: number | null): number | null {
        let best: number | null = null
        for (const index of searchable) {
            if (!blocks(index).some((block) => block.kind === "title" && block.own !== null && sameNumber(block.own, key))) continue
            if (near === null) return index
            if (best === null || Math.abs(index - near) < Math.abs(best - near)) best = index
        }
        return best
    }

    // 2. Confirmation, page by page.
    const results = new Map<number, Location>()
    const onPage = new Map<number, EntryInput[]>()
    for (const entry of sorted) {
        const placed = place.get(entry.position)
        const base: Location = {
            position: entry.position,
            pdfStart: null,
            pdfEnd: null,
            located: "unconfirmed",
            offset: placed?.offset ?? null,
            startLine: null,
            block: null,
            elsewhere: null,
            indexPage: null,
            checks: [],
        }
        results.set(entry.position, base)
        if (!placed) {
            // Nowhere to look: nothing tells where it is. A scan cannot be searched; vision would.
            base.located = pages.some((page) => !readable(page.index)) ? "needs-vision" : "unconfirmed"
            base.checks.push("page-unknown")
            continue
        }
        if (placed.page < 1 || placed.page > count) {
            // An index page outside the issue: looked for by its number below.
            base.checks.push("page-outside-pdf")
            continue
        }
        base.pdfStart = placed.page
        if (UNCERTAIN.includes(placed.offset)) base.checks.push(`offset-${placed.offset}`)
        if (!readable(placed.page) || thin(placed.page)) {
            base.located = "needs-vision"
            continue
        }
        const list = onPage.get(placed.page) ?? []
        list.push(entry)
        onPage.set(placed.page, list)
    }

    const claimed = new Map<number, Set<Block>>() // page → blocks taken
    for (const [index, list] of onPage) {
        const page = byIndex.get(index)!
        const claims = assign(blocks(index), list, keys, cites, own)
        claimed.set(index, new Set([...claims.values()].map((claim) => claim.block)))
        for (const entry of list) {
            const result = results.get(entry.position)!
            const claim = claims.get(entry.position)
            // Whether the index's page shows the heading: only when the page came from the page numbers.
            if (result.offset && INDEXED.includes(result.offset)) result.indexPage = !!claim
            if (!claim) continue
            result.located = claim.how
            result.block = { first: claim.block.first, last: claim.block.last, text: claim.block.text }
            result.startLine = claim.block.extract ? claim.block.first : Math.min(claim.block.last + 1, page.lines!.length)
        }
    }

    // Unconfirmed entries: their heading elsewhere. Taken when the page came from an uncertain source,
    // when the index's page is not in the issue at all, or when the heading closes the page before
    // (the title at the foot of a page, the body on the next: ar/7171#4); else only pointed to.
    for (const entry of sorted) {
        const result = results.get(entry.position)!
        const key = keys.get(entry.position)
        const outside = result.checks.includes("page-outside-pdf")
        if (result.located !== "unconfirmed" || (result.pdfStart === null && !outside) || !key) continue
        const found = search(key, result.pdfStart)
        if (found === null || found === result.pdfStart) continue
        const titles = blocks(found).filter((block) => block.kind === "title")
        const block = titles.find((block) => block.own !== null && sameNumber(block.own, key) && !claimed.get(found)?.has(block))
        if (!block) continue
        const uncertain = result.offset !== null && UNCERTAIN.includes(result.offset)
        const previous = result.pdfStart !== null && found === result.pdfStart - 1 && titles.at(-1) === block
        if (uncertain || outside || previous) {
            result.pdfStart = found
            result.located = "number"
            result.block = { first: block.first, last: block.last, text: block.text }
            result.startLine = block.extract ? block.first : Math.min(block.last + 1, byIndex.get(found)!.lines!.length)
            if (uncertain) {
                result.offset = "heading"
                result.checks = result.checks.filter((check) => !check.startsWith("offset-"))
                result.checks.push("offset-corrected")
            } else if (previous) result.checks.push("start-on-previous-page")
            else result.offset = "heading"
            const taken = claimed.get(found) ?? new Set()
            taken.add(block)
            claimed.set(found, taken)
        } else {
            result.elsewhere = found
            result.checks.push(`heading-on-page:${found}`)
        }
    }

    // 3. The ends.
    const located = sorted.map((entry) => results.get(entry.position)!)
    located.forEach((result, at) => {
        if (result.pdfStart === null) return
        const next = located.slice(at + 1).find((other) => other.pdfStart !== null && other.pdfStart >= result.pdfStart!)
        result.pdfEnd = next ? next.pdfStart : count
    })

    // Orphans: title blocks naming a number no entry has, after the index.
    const first = Math.min(...located.map((result) => result.pdfStart ?? Infinity))
    const orphans: IssueLocation["orphans"] = []
    for (const index of searchable) {
        if (index < first) continue
        for (const block of blocks(index)) {
            if (block.kind !== "title" || !block.font || block.own === null || !block.own.includes(".")) continue
            if ([...known].some((key) => sameNumber(block.own!, key))) continue
            if (claimed.get(index)?.has(block)) continue
            orphans.push({ page: index, number: block.own, text: block.text.slice(0, 120) })
        }
    }

    return { entries: located, orphans }
}

// The PDF page of printed page `start` from the pages' own numbers (anchors, in PDF order).
function byPrinted(start: number, anchors: PageInput[]): { page: number; offset: Offset } | null {
    const exact = anchors.filter((page) => page.printed === start)
    if (exact.length === 1) return { page: exact[0]!.index, offset: "printed" }
    if (exact.length > 1) {
        // Read twice (a misread elsewhere): the one whose neighbours run on with it.
        const run = exact.find((page) =>
            anchors.some((other) => Math.abs(other.index - page.index) === 1 && other.printed! - start === other.index - page.index),
        )
        return { page: (run ?? exact[0]!).index, offset: "printed" }
    }
    // Between two pages whose numbers run on as the pages do: the tightest such pair.
    let pair: [PageInput, PageInput] | null = null
    for (let a = 0; a < anchors.length; a++) {
        const low = anchors[a]!
        if (low.printed! >= start) continue
        for (let b = a + 1; b < anchors.length; b++) {
            const high = anchors[b]!
            if (high.printed! <= start) continue
            if (high.printed! - low.printed! !== high.index - low.index) continue
            if (!pair || high.printed! - low.printed! < pair[1].printed! - pair[0].printed!) pair = [low, high]
            break
        }
    }
    if (pair) return { page: pair[0].index + start - pair[0].printed!, offset: "interpolated" }
    // The nearest page by number, its offset carried over.
    const nearest = anchors.reduce<PageInput | null>(
        (best, page) => (best === null || Math.abs(page.printed! - start) < Math.abs(best.printed! - start) ? page : best),
        null,
    )
    return nearest ? { page: nearest.index + start - nearest.printed!, offset: "extrapolated" } : null
}

// Whether `block` may be an entry's heading by title or rank: it names no number of its own, or the
// entry's (or cut short: nearNumber), or one the entry's title cites (its own number lost in a garbled
// title font), or the entry has no number; and in any case not another entry's number (`others`).
function eligible(block: Block, key: string | null, cited: Set<string> | undefined, others: Set<string>): boolean {
    if (block.own === null) return true
    if (key !== null && nearNumber(block.own, key)) return true
    if ([...others].some((other) => sameNumber(block.own!, other))) return false
    return key === null || (!!cited && [...cited].some((number) => sameNumber(block.own!, number)))
}

// The blocks of one page given to the entries that start on it (index order), by number, title, rank.
export function assign(
    blocks: Block[],
    entries: EntryInput[],
    keys: Map<number, string | null>,
    cites: Map<number, Set<string>> = new Map(),
    numbers: Set<string> = new Set([...keys.values()].filter((key): key is string => key !== null)),
): Map<number, Claim> {
    const all = numbers
    const fits = (block: Block, entry: EntryInput) => {
        const key = keys.get(entry.position) ?? null
        const others = new Set([...all].filter((other) => other !== key))
        return eligible(block, key, cites.get(entry.position), others)
    }
    const claims = new Map<number, Claim>()
    const taken = new Set<Block>()
    const usable = blocks.filter((block) => block.kind !== "banner")

    // By number: a block naming it as its own first, then one naming it with no number of its own.
    for (const entry of entries) {
        const key = keys.get(entry.position) ?? null
        if (!key) continue
        const block =
            usable.find((block) => !taken.has(block) && block.own !== null && sameNumber(block.own, key)) ??
            usable.find((block) => !taken.has(block) && block.own === null && block.numbers.some((number) => sameNumber(number, key)))
        if (block) {
            claims.set(entry.position, { block, how: "number" })
            taken.add(block)
        }
    }

    // By title: the one block that holds most of the entry's distinctive words, when that entry is
    // also the one that block suits best.
    const score = (entry: EntryInput, block: Block): number => {
        const wanted = words(entry.title)
        if (!wanted.length) return 0
        const have = new Set(words(block.text))
        const hits = wanted.filter((word) => have.has(word)).length
        if (hits < Math.min(2, wanted.length)) return 0
        if (wanted.length === 1 && !opensAs(block.text, entry.type)) return 0
        return hits / wanted.length
    }
    const open = () => entries.filter((entry) => !claims.has(entry.position))
    for (const entry of open()) {
        const scored = usable
            .filter((block) => !taken.has(block) && fits(block, entry))
            .map((block) => ({ block, score: score(entry, block) }))
            .filter((candidate) => candidate.score >= TITLE_SHARE)
            .sort((a, b) => b.score - a.score)
        const best = scored[0]
        if (!best || (scored[1] && scored[1].score === best.score)) continue
        const rivals = open().filter(
            (other) => other !== entry && fits(best.block, other) && score(other, best.block) >= best.score,
        )
        if (rivals.length) continue
        claims.set(entry.position, { block: best.block, how: "title" })
        taken.add(best.block)
    }

    // By rank: the entries left between two claimed ones take the title blocks left between their
    // blocks, in order; when there are fewer blocks than entries, none is taken.
    // Title blocks and extracts; heading lines found by their words only on a page with neither.
    const titled = usable.filter((block) => block.kind === "title" && (block.font || block.extract))
    const candidates = titled.length ? titled : usable.filter((block) => block.kind === "title")
    let at = 0
    while (at < entries.length) {
        if (claims.has(entries[at]!.position)) {
            at++
            continue
        }
        let end = at
        while (end + 1 < entries.length && !claims.has(entries[end + 1]!.position)) end++
        const before = at > 0 ? claims.get(entries[at - 1]!.position)!.block.first : -1
        const after = end + 1 < entries.length ? claims.get(entries[end + 1]!.position)!.block.first : Infinity
        const between = candidates.filter((block) => !taken.has(block) && block.first > before && block.first < after)
        const run = entries.slice(at, end + 1)
        if (between.length >= run.length) {
            run.forEach((entry, k) => {
                const block = between[k]!
                if (!fits(block, entry)) return
                claims.set(entry.position, { block, how: "rank" })
                taken.add(block)
            })
        }
        at = end + 1
    }
    return claims
}
