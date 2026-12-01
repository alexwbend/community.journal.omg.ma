// The extractor on small pages: the cut at the next text's block, the page markers, the checks —
// extract.py's rules, exercised the way the corpus shaped them.
//
//   bun test services/texts
import { expect, test } from "bun:test"
import type { Line } from "../pages"
import { extractText, type Page } from "."

const line = (text: string, more: Partial<Line> = {}): Line => ({ text, source: "text", confidence: 1, title: false, ...more })

function page(index: number, lines: [string, boolean][]): Page {
    return { index, lines: lines.map(([text, title]) => line(text, { title })) }
}

// A modest decree: the body follows its title block on page 3 and ends before the next text's
// title, mid-page; page breaks are marked.
test("a text: from after its block to before the next one, pages marked, checks pass", () => {
    const extraction = extractText({
        startLine: 2,
        titleBlock: true,
        next: { pdfStart: 4, startLine: 4, confirmed: true },
        pages: [
            page(3, [
                ["ظﻬير شريف رقم 2.57.181", true],
                ["بتاريخ 14 فبراير 1958", true],
                ["الحمد لله وحده", false],
                ["أن رئيس الوزارة", false],
                ["بناء على الفصل", false],
            ]),
            page(4, [
                ["المادة الأولى تعفى", false],
                ["وحرر بالرباط في 15 مارس 1958", false],
                ["مرسوم رقم 2.57.188", true], // the next text's block: two bold lines
                ["صادر في نفس التاريخ", true],
                ["الحمد لله وحده", false], // startLine 4: its body begins here
            ]),
        ],
    })
    expect(extraction.lines).toEqual([
        "الحمد لله وحده",
        "أن رئيس الوزارة",
        "بناء على الفصل",
        "[page 4]",
        "المادة الأولى تعفى",
        "وحرر بالرباط في 15 مارس 1958",
    ])
    expect(extraction.state).toBe("ok")
    expect(extraction.checks).toEqual([])
    expect(extraction.articles).toBe(1) // «المادة الأولى تعفى»
    // The opening is the body’s first words, markers out of the count.
    expect(extraction.opening).toBe("الحمد لله وحده أن رئيس الوزارة بناء على")
})

// The next block opens the range's last page: the text ends the page before (the decided rule).
test("the next block opening the final page ends the text on the page before", () => {
    const extraction = extractText({
        startLine: 1,
        titleBlock: true,
        next: { pdfStart: 5, startLine: 2, confirmed: true },
        pages: [
            page(3, [["مرسوم رقم 1", true], ["الحمد لله وحده", false], ["المادة الأولى", false], ["وحرر ب", false], ["签署 بالعطف".replace("签署", "ووقع"), false]]),
            page(5, [["مرسوم رقم 2", true], ["وقعه بالعطف", true], ["الحمد لله وحده", false]]),
        ],
    })
    expect(extraction.lines).toEqual(["الحمد لله وحده", "المادة الأولى", "وحرر ب", "ووقع بالعطف"])
})

// The checks: a text whose opening is not one of the formulas and whose end shows no closing
// formula; a missing title block counts too; a trailing marker never survives.
test("the checks: unusual opening, missing closing, missing title block", () => {
    const extraction = extractText({
        startLine: 0,
        titleBlock: false,
        next: null,
        pages: [
            page(2, [
                ["تقرير عن شيء ما وشيء آخر تماما", true],
                ["قرار مجلس القيادة", false],
                ["العهدة الثالثة", false],
                ["بالجريدة الرسمية عدد", false],
                ["[page", false], // a literal marker-looking line: not one, only the extractor's are
            ]),
        ],
    })
    expect(extraction.checks).toEqual(["title-block-missing", "opening-unusual", "closing-missing"])
    expect(extraction.state).toBe("review")
})

// Articles count المادة and الفصل lines; the chars are code points of the whole body.
test("articles and chars, reckoned as the corpus reckons them", () => {
    const extraction = extractText({
        startLine: 1,
        titleBlock: true,
        next: null,
        pages: [
            page(1, [["قانون رقم 9.88", true], ["الحمد لله وحده", false]]),
            page(2, [["المادة الأولى نص", false], ["الفصل الثاني نص", false], ["مواد أخرى", false], ["وحرر ب", false]]),
        ],
    })
    expect(extraction.articles).toBe(2)
    expect(extraction.chars).toBe([...extraction.lines.join("\n")].length)
    expect(extraction.lines).toContain("[page 2]")
    expect(extraction.opening).toBe("الحمد لله وحده المادة الأولى نص الفصل الثاني")
})
