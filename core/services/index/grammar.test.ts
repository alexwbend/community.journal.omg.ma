// The grammar (services/index/grammar.ts) on lines as the reader returns them: scan.py's traps,
// the layouts of both editions, and the enricher's states. The lines are the real ones the reader
// returned for ar/7559 and fr/7004 (its text layers), and digits.solutions' documented mistakes.
//
//   bun test services/index/grammar.test.ts
import { beforeEach, expect, test } from "bun:test"
import type { Line } from "../pages"
import { parseEntryText, scanIssue, type Reading } from "./grammar"

const line = (text: string, more: Partial<Line> = {}): Line => ({ text, source: "text", confidence: 1, title: false, ...more })
const page = (lines: Line[], more: Partial<Reading> = {}): Reading => ({ from: "text", model: null, printed: null, lines, ...more })
const ARABIC_PAGE = [
    line("فهرست", { title: true }),
    line("صفحة"),
    line("قرار لوزير الاقتصاد والمالية والنجاعة العمومية رقم 2204.26 صادر في"),
    line("14 من جمادى الأولى 1448 (26 أكتوبر 2026) بتفويض المصادقة على"),
    line("الصفقات................................................................................ 8400"),
    line("قرار لوزير الاقتصاد والمالية والنجاعة العمومية رقم 2205.26 صادر في"),
    line("14 من جمادى الأولى 1448 (26 أكتوبر 2026) بتفويض المصادقة على"),
    line("الصفقات............... 8401"),
]

beforeEach(() => {})

test("an entry: its lines up to the dotted leader, and their parse (ar/7559)", () => {
    const scan = scanIssue("ar", 70, [page(ARABIC_PAGE, { printed: 8398 })])
    expect(scan.state).toBe("ok")
    expect(scan.entries.length).toBe(2)
    const entry = scan.entries[0]!
    expect(entry.type).toBe("arrêté")
    expect(entry.issuer).toBe("لوزير الاقتصاد والمالية والنجاعة العمومية")
    expect(entry.textNumber).toBe("2204.26")
    expect(entry.hijriDate).toBe("14 من جمادى الأولى 1448")
    expect(entry.date).toBe("2026-10-26")
    expect(entry.title).toBe("بتفويض المصادقة على الصفقات")
    expect(entry.printedStart).toBe(8400)
    expect(entry.printedEnd).toBe(8401) // the next entry's start, inclusive
    expect(scan.entries[1]!.printedEnd).toBe(scan.printedFirst + 70 - 1) // the last one: the issue's end
})

test("the printed-page offset: the pages' numbers vote, and the entries must fit (scan.py's fit)", () => {
    // Two pages' headers read: 8398 on page 1, 8399 on page 2 — the same offset twice.
    const scan = scanIssue("ar", 70, [page(ARABIC_PAGE, { printed: 8398 }), page([], { printed: 8399 })])
    expect(scan.printedFirst).toBe(8398) // the printed number of the first page
    expect(scan.printedLast).toBe(8467)
    // Without a single readable header, the offset comes from the entries alone: any offset whose
    // first body page follows the index and whose last page can hold them.
    const fromEntries = scanIssue("ar", 70, [page(ARABIC_PAGE)])
    expect(fromEntries.printedFirst).toBeLessThanOrEqual(8400)
    expect(fromEntries.printedLast).toBeGreaterThanOrEqual(8401)
})

test("the traps scan.py learned: two dots, a bare number, a glued page, a run-in heading", () => {
    // Two dots instead of a leader.
    let scan = scanIssue("ar", 70, [page([
        line("فهرست", { title: true }),
        line("قرار رقم 12.21 يحدد سقف نفقة للخاصة"),
        line("الخاص.. 1111"),
    ])])
    expect(scan.entries.map((entry) => [entry.textNumber, entry.printedStart])).toEqual([["12.21", 1111]])

    // A page number on a line of its own, and the next entry's page glued before its type word.
    scan = scanIssue("ar", 70, [page([
        line("فهرست", { title: true }),
        line("مرسوم رقم 2.57.151 صادر في 1 من ربيع الآخر 1377 (2 يوليو 1958) في شأن التحديد"),
        line("1116"),
        line("8401 قرار لوزير العدل رقم 20.21 صادر في 3 محرم 1442 (2 مارس 2021) بتحديد"),
        line("نظام المساعدة.......... 8402"),
    ])])
    expect(scan.entries.map((entry) => [entry.printedStart, entry.textNumber, entry.hijriDate, entry.date, entry.title])).toEqual([
        [1116, "2.57.151", "1 من ربيع الآخر 1377", "1958-07-02", "في شأن التحديد"],
        [8402, "20.21", "3 محرم 1442", "2021-03-02", "بتحديد نظام المساعدة"],
    ])

    // A topic heading in the garbled font runs into the entry: the parse starts at the type.
    const parsed = parseEntryText("ar", "الاش تراك سنويا مرسوم رقم 2.21.481 صادر في 23 من ربيع الأول 1421 (27 يونيو 2000) يحدد")
    expect(parsed.type).toBe("décret")
    expect(parsed.textNumber).toBe("2.21.481")
    expect(parsed.hijriDate).toBe("23 من ربيع الأول 1421")
    expect(parsed.date).toBe("2000-06-27")
})

test("a typo in the index is fixed only when one dropped (or changed) digit fits (11125 for 1125)", () => {
    const scan = scanIssue("ar", 60, [page([
        line("فهرست", { title: true }),
        line("قرار رقم 5.99 يتعلق بالأولى .................. 1119"),
        line("قرار رقم 5.99 يتعلق بالثانية ................. 11125"),
        line("قرار رقم 5.99 يتعلق بالثالثة ................ 1130"),
    ])])
    expect(scan.entries.map((entry) => [entry.printedStart, entry.pageNote])).toEqual([
        [1119, null],
        [1125, "index reads 11125"],
        [1130, null],
    ])
    // All three starts now sit inside the issue's pages: the read is ok, the typo recorded.
    expect(scan.state).toBe("ok")
})

test("section banners: the shape scan.py knew, and the range they cover", () => {
    const scan = scanIssue("fr", 40, [page([
        line("Pages"),
        line("TEXTES GÉNÉRAUX", { title: true }),
        line("Dahir n° 1-21-25 du 12 hija 1442 (16 juillet 2021) portant promulgation de la loi n° 69-18 .... 1102"),
        line("TEXTES PARTICULIERS", { title: true }),
        line("Arrêté du ministre de la santé n° 1408-21 du 12 chaoual 1442"),
        line("(24 mai 2021) complétant l'arrêté n° 2963-97 .... 1125"),
    ])])
    expect(scan.entries.map((entry) => [entry.section, entry.type, entry.textNumber])).toEqual([
        ["general", "dahir", "1-21-25"],
        ["special", "arrêté", "1408-21"],
    ])
    expect(scan.entries[1]!.date).toBe("2021-05-24")
    expect(scan.entries[1]!.hijriDate).toBe("12 chaoual 1442")
    expect(scan.entries[1]!.issuer).toBe("du ministre de la santé")
    expect(scan.entries[0]!.title).toBe("portant promulgation de la loi n° 69-18")
})

test("a vision transcription: no thin heading, and the leader comes back as noise", () => {
    const seen = scanIssue("ar", 62, [page([
        line("صفحة"),
        line("قرار لوزير الاقتصاد رقم 2204.26 صادر في 14 من جمادى الأولى 1448"),
        line("بتفويض المصادقة على الصفقات ·،ـ 8400"),
    ], { from: "vision", model: "google/gemini-3.8-flash", printed: 8399 })])
    expect(seen.model).toBe("google/gemini-3.8-flash")
    expect(seen.entries.length).toBe(1)
    expect(seen.entries[0]!.printedStart).toBe(8400)
    expect(seen.state).toBe("ok")
})

test("the states: no heading is none, a heading without entries is an error to retry", () => {
    const none = scanIssue("ar", 70, [page([
        line("الجريدة الرسمية"),
        line("عدد 7560"),
        line("السنة الخامسة عشرة"),
    ])])
    expect(none.state).toBe("none")
    expect(none.reason).toContain("فهرست")

    const retry = scanIssue("ar", 70, [page([line("فهرست", { title: true }), line("قرار بشأن شي")])])
    expect(retry.state).toBe("error")
    expect(retry.reason).toContain("no entry")
})

test("a page of published texts ends the index (isBody): its numbers are not entries", () => {
    const scan = scanIssue("ar", 70, [
        page(ARABIC_PAGE),
        page([
            line("ظهير شريف رقم 1.58.008 صادر في 24 جمادى الأولى 1377 بتنفيذ القانون رقم 9.88 بشأن", { title: true }),
            line("واهب صندوق التنمية القروية نفقات الدولة لسنة مالية واحدة في حدود كذا مليون درهم", { title: true }),
            line("المادة الأولى"),
            line("8410"),
        ]),
    ])
    expect(scan.entries.length).toBe(2) // page 2's bare number produced nothing
})

test("untyped and outside entries are kept, and flagged by the issue state (scan.py's check)", () => {
    const scan = scanIssue("ar", 40, [page([
        line("فهرست", { title: true }),
        line("بلاغ بشأن ترشيد استهلاك الماء والكهرباء ................. 1105"),
        line("نظام داخلي للمجلس الأعلى للحسابات يحدد كيفيات ........... 12000"),
    ])])
    expect(scan.entries.length).toBe(2)
    expect(scan.state).toBe("review")
    expect(scan.reason).toContain("outside")
    expect(scan.entries[0]!.type).toBe("communiqué") // بلاغ, from types.ts's vocabulary
    expect(scan.entries[1]!.type).toBe("règlement intérieur") // نظام داخلي
    expect(scan.entries[1]!.title).toContain("للمجلس")
    expect(scan.entries[1]!.printedStart).toBe(12000) // kept: no dropped or changed digit fits
    expect(scan.entries[1]!.pageNote).toBeNull()
})
