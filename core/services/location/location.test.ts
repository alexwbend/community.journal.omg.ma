// The fixtures are pages of real issues as the reading enricher stored them (Page.lines), with the
// issue's entries as seeded from digits.solutions: fixtures/<language>-<number>.json, a few pages each.
// Pages left out of a fixture count as unread.
import { expect, test } from "bun:test"
import type { Line } from "../pages/lines"
import { blocksOf, locate, numberKey, numbersOf, ownTitle, type EntryInput, type PageInput } from "."
import { nearNumber } from "./headings"

type Fixture = {
    issue: string
    count: number
    language: "ar" | "fr"
    printedFirst: number | null
    printedLast: number | null
    entries: EntryInput[]
    pages: PageInput[]
}

async function fixture(name: string): Promise<Fixture> {
    return (await Bun.file(new URL(`./fixtures/${name}.json`, import.meta.url)).json()) as Fixture
}

function run(f: Fixture, entries = f.entries) {
    const issue = { language: f.language, pages: f.count, printedFirst: f.printedFirst, printedLast: f.printedLast }
    return locate(issue, f.pages, entries)
}

// --- Headings ---------------------------------------------------------------------------------

test("numbers as keys: separators, Arabic-Indic digits, letters between groups", () => {
    expect(numberKey("1.19.125")).toBe("1.19.125")
    expect(numberKey("1-19-125")).toBe("1.19.125")
    expect(numberKey("١.١٩.١٢٥")).toBe("1.19.125")
    expect(numberKey("63/ق/2021")).toBe("63.2021")
    expect(numberKey("01.26")).toBe("1.26")
    expect(numberKey(null)).toBeNull()
})

test("a title's own number, after رقم, عدد or n°, past a parenthesis or a code", () => {
    expect(numbersOf("مرسوم رقم (2.23.76 صادر في 15 من محرم 1445 2 أغسطس 2023)").own).toBe("2.23.76")
    expect(numbersOf("قرار لمجلس المنافسة عدد 56 / ق/ 2020 صادر في 11 من محرم 1442").own).toBe("56.2020")
    expect(numbersOf("Décision du Conseil de l’Autorité n° P/EA/4.26 du 29 moharrem").own).toBe("4.26")
    expect(numbersOf("Dahir n° 1-26-91 du 9 joumada I 1448 (21 octobre 2026)").own).toBe("1.26.91")
    // A cited number is a number of the title, not its own; a plain number unnamed is no number.
    expect(numbersOf("بتنفيذ قانون المالية رقم 70.19 للسنة المالية 2020")).toEqual({ numbers: ["70.19"], own: "70.19" })
    expect(numbersOf("ظهير شريف رقم 1.19.125 صادر في 16 من ربيع الآخر 1441 بتنفيذ قانون المالية رقم 70.19").own).toBe("1.19.125")
})

test("near numbers: cut short, never a digit off (texts are numbered in a row)", () => {
    expect(nearNumber("1.19", "1.19.3")).toBe(true)
    expect(nearNumber("56", "56.2020")).toBe(true)
    expect(nearNumber("216.20", "217.20")).toBe(false)
    expect(nearNumber("1.22.17", "1.22.18")).toBe(false)
})

test("an index line run on into the next text's is cut at its page number or its leader", () => {
    expect(ownTitle("بتحديد الشروط الواجب إدراجها. 11893 قرار لوزير الاقتصاد والمالية رقم 4150.19 صادر")).toBe(
        "بتحديد الشروط الواجب إدراجها.",
    )
    expect(ownTitle("بتحديد كيفيات مزاولة مهمة مراقبي حسابات مؤسسات الائتمان......... مرسوم رقم 2.20.379")).toBe(
        "بتحديد كيفيات مزاولة مهمة مراقبي حسابات مؤسسات الائتمان",
    )
    expect(ownTitle("بتنفيذ قانون المالية رقم 70.19 للسنة المالية 2020")).toBe("بتنفيذ قانون المالية رقم 70.19 للسنة المالية 2020")
})

test("6838-bis p2: the section heading stands apart from the dahir's title block", async () => {
    const page = (await fixture("ar-6838-bis")).pages.find((page) => page.index === 2)!
    const [banner, title] = blocksOf(page.lines!, "ar")
    expect(banner).toMatchObject({ first: 0, last: 0, kind: "banner" })
    expect(title).toMatchObject({ first: 1, last: 2, kind: "title", own: "1.19.125" })
})

// --- Location on real pages ---------------------------------------------------------------------

test("6838-bis, as corrected: every entry confirmed by its number, ends at the next start", async () => {
    const f = await fixture("ar-6838-bis")
    const { entries, orphans } = run(f)
    expect(entries.map(({ position, pdfStart, pdfEnd, located, offset }) => ({ position, pdfStart, pdfEnd, located, offset }))).toEqual([
        { position: 1, pdfStart: 2, pdfEnd: 111, located: "number", offset: "range" },
        { position: 2, pdfStart: 111, pdfEnd: 112, located: "number", offset: "range" },
        { position: 3, pdfStart: 112, pdfEnd: 112, located: "number", offset: "range" },
    ])
    expect(entries[0]!.startLine).toBe(3) // after the section heading and the two lines of the title
    expect(entries.every((entry) => entry.indexPage === true)).toBe(true)
    // #2 is the left column's decree 2.19.846: the right column's 2.19.845 is missing from the index
    // (its line ran into #1's) and is reported.
    expect(entries[1]!.block!.text).toStartWith("مرسوم رقم 2.19.846")
    expect(orphans).toEqual([{ page: 111, number: "2.19.845", text: expect.stringContaining("2.19.845") }])
})

test("6838-bis#1 as first read (11195, the decrees' page) is caught: no heading there, its heading on p2", async () => {
    const f = await fixture("ar-6838-bis")
    const wrong = f.entries.map((entry) => (entry.position === 1 ? { ...entry, printedStart: 11195 } : entry))
    const [law, decree] = run(f, wrong).entries
    expect(law).toMatchObject({ pdfStart: 111, located: "unconfirmed", indexPage: false, elsewhere: 2 })
    expect(law!.checks).toContain("heading-on-page:2")
    // Neither decree on p111 is taken by rank or title for the dahir: both name another number.
    expect(decree).toMatchObject({ pdfStart: 111, located: "number" })
})

test("7477 p24: texts published as extracts, between asterisks, body from the opening line", async () => {
    const f = await fixture("ar-7477")
    const byPosition = new Map(run(f).entries.map((entry) => [entry.position, entry]))
    expect(byPosition.get(44)).toMatchObject({ pdfStart: 24, located: "number", startLine: 0 })
    expect(byPosition.get(45)).toMatchObject({ pdfStart: 24, located: "number", startLine: 9 })
    // #43 starts on p23, not read in this fixture: nothing is guessed.
    expect(byPosition.get(43)).toMatchObject({ pdfStart: 23, located: "needs-vision", indexPage: null })
})

test("6854#29: an index line run on, its page the next text's; the heading closes the page before", async () => {
    const f = await fixture("ar-6854")
    const { entries, orphans } = run(f)
    const [first, second] = entries
    expect(first).toMatchObject({ pdfStart: 69, located: "number", indexPage: false })
    expect(first!.checks).toContain("start-on-previous-page")
    expect(second).toMatchObject({ pdfStart: 70, located: "number", indexPage: true })
    // 90.20, which the run-on line held, is on p70 with no entry of its own.
    expect(orphans.map((orphan) => [orphan.page, orphan.number])).toEqual([[70, "90.20"]])
})

test("7088#33: a start page with a section heading and nothing else needs vision", async () => {
    const [summary] = run(await fixture("ar-7088")).entries
    expect(summary).toMatchObject({ pdfStart: 39, located: "needs-vision", indexPage: null })
})

test("fr/7554-bis: no printed range, the pages' own numbers; French titles found by their words", async () => {
    const { entries } = run(await fixture("fr-7554-bis"))
    expect(entries.map(({ pdfStart, pdfEnd, located, offset }) => [pdfStart, pdfEnd, located, offset])).toEqual([
        [2, 4, "number", "printed"],
        [4, 4, "number", "printed"],
        [4, 4, "number", "printed"],
    ])
})

// --- Offsets and rank, on made-up pages --------------------------------------------------------

const BODY = "وزير الاقتصاد والمالية، بناء على الظهير الشريف الصادر في 9 جمادى الأولى بتعيين أعضاء الحكومة ؛ ".repeat(4)

function line(text: string, title = false, top = 0.2): Line {
    return { text, title, top, column: "right", source: "text", confidence: 1 }
}

// A page: its title blocks (each one line in the title font), each followed by body lines.
function page(index: number, printed: number | null, titles: string[]): PageInput {
    const lines: Line[] = []
    titles.forEach((title, at) => {
        const top = 0.1 + at * 0.3
        lines.push(line(title, true, top), line(BODY, false, top + 0.1), line(BODY, false, top + 0.15))
    })
    if (!titles.length) lines.push(line(BODY), line(BODY, false, 0.3))
    return { index, printed, image: false, readable: true, lines }
}

function entry(position: number, printedStart: number, textNumber: string | null, title = "بتفويض الإمضاء"): EntryInput {
    return { position, type: "arrêté", textNumber, title, printedStart }
}

const issue = (pages: number) => ({ language: "ar" as const, pages, printedFirst: null, printedLast: null })

test("printed numbers: a page by its own number, between two that run on, out of binding order", () => {
    const pages = [
        page(1, null, []),
        page(2, 101, ["قرار لوزير المالية رقم 10.26"]),
        page(3, 102, []),
        page(4, null, ["قرار لوزير المالية رقم 11.26"]), // no number read on it: between 102 and 104
        page(5, 104, []),
        page(6, 50, ["قرار لوزير المالية رقم 12.26"]), // bound out of order
        page(7, 51, []),
    ]
    const { entries } = locate(issue(7), pages, [entry(1, 101, "10.26"), entry(2, 103, "11.26"), entry(3, 50, "12.26")])
    expect(entries.map(({ pdfStart, offset, located }) => [pdfStart, offset, located])).toEqual([
        [2, "printed", "number"],
        [4, "interpolated", "number"],
        [6, "printed", "number"],
    ])
})

test("an offset carried across a gap is said so, and corrected by the heading found elsewhere", () => {
    const pages = [page(1, 10, []), page(2, 11, []), page(3, null, []), page(4, null, ["قرار لوزير المالية رقم 20.26"]), page(5, null, [])]
    // 13 from page 2's number would be page 4; the index says 14: page 5, where it is not.
    const [result] = locate(issue(5), pages, [entry(1, 14, "20.26")]).entries
    expect(result).toMatchObject({ pdfStart: 4, located: "number", offset: "heading" })
    expect(result!.checks).toEqual(["offset-corrected"])
})

test("no page numbers at all: entries found by their headings, the others by their neighbours", () => {
    const pages = [page(1, null, []), page(2, null, []), page(3, null, ["مرسوم رقم 2.26.1 صادر في 3 يناير 2026"]), page(4, null, []), page(5, null, ["قرار لوزير الداخلية بتفويض الإمضاء"])]
    const { entries } = locate(issue(5), pages, [entry(1, 500, "2.26.1"), entry(2, 502, null)])
    expect(entries.map(({ pdfStart, offset, located }) => [pdfStart, offset, located])).toEqual([
        [3, "heading", "number"],
        [5, "neighbour", "title"],
    ])
})

test("rank: the k-th title block for the k-th entry; fewer blocks than entries, none", () => {
    const titles = ["قرار لوزير الداخلية صادر في 3 يناير 2026", "قرار لوزير العدل صادر في 3 يناير 2026"]
    const entries = [entry(1, 1, null, "أ"), entry(2, 1, null, "ب")]
    const two = locate(issue(1), [page(1, null, titles)], entries.map((e) => ({ ...e, printedStart: 1 }))).entries
    // No printed numbers: no offset, nothing found by a number either.
    expect(two.map((e) => e.located)).toEqual(["unconfirmed", "unconfirmed"])

    const ranged = { language: "ar" as const, pages: 1, printedFirst: 1, printedLast: 1 }
    expect(locate(ranged, [page(1, null, titles)], entries).entries.map((e) => [e.located, e.block?.first])).toEqual([
        ["rank", 0],
        ["rank", 3],
    ])
    expect(locate(ranged, [page(1, null, titles.slice(0, 1))], entries).entries.map((e) => e.located)).toEqual([
        "unconfirmed",
        "unconfirmed",
    ])
})

test("an image start page: needs vision, and the page is not held against the index", () => {
    const pages = [{ index: 1, printed: null, image: true, readable: false, lines: null }]
    const [result] = locate({ language: "ar", pages: 1, printedFirst: 7, printedLast: 7 }, pages, [entry(1, 7, "1.26")]).entries
    expect(result).toMatchObject({ pdfStart: 1, pdfEnd: 1, located: "needs-vision", indexPage: null })
})
