import { expect, test } from "bun:test"
import { bodyLines, checkCodes, isVision, parseId, pdfRange, seedState, seedText, textFile } from "./texts-map"

test("file names: the # of an id becomes -", () => {
    expect(textFile("6922#6")).toBe("texts/6922-6.txt")
    expect(textFile("7073-bis#1")).toBe("texts/7073-bis-1.txt")
    expect(parseId("7073-bis#1")).toEqual({ issue: "7073-bis", position: 1 })
    expect(() => parseId("7073")).toThrow()
})

test("pdf pages: a range, a single page, none", () => {
    expect(pdfRange("11-12")).toEqual({ start: 11, end: 12, invalid: false })
    expect(pdfRange("7")).toEqual({ start: 7, end: 7, invalid: false })
    expect(pdfRange("")).toEqual({ start: null, end: null, invalid: false })
    // 7088#13: extract.py's wrong offset
    expect(pdfRange("-2757-4")).toEqual({ start: null, end: null, invalid: true })
})

test("checks: extract.py's and vision_text.py's messages as codes", () => {
    expect(checkCodes("")).toEqual([])
    // 7073-bis#1, the court of accounts' report
    expect(checkCodes("title block not found on the start page; no closing formula in the last words"))
        .toEqual(["title-block-missing", "closing-missing"])
    expect(checkCodes("unusual opening")).toEqual(["opening-unusual"])
    // 7025#5: the page list holds commas but no "; "
    expect(checkCodes("1 pages without text (images, need OCR): [7008]")).toEqual(["image-pages"])
    expect(checkCodes("8 pages without text (images, need OCR): [4, 5, 6, 7, 8, 9, 10, 11]; unusual opening"))
        .toEqual(["image-pages", "opening-unusual"])
    expect(checkCodes("title not found in the transcription")).toEqual(["title-block-missing"])
    expect(checkCodes("printed page numbers differ from the index: [117, 118, 119, 120, 121]")).toEqual(["printed-pages-differ"])
})

test("checks: an unmapped message is kept, cut to 80 characters", () => {
    expect(checkCodes("cut by hand: the next section heading was appended")).toEqual(["other:cut by hand: the next section heading was appended"])
    expect(checkCodes("x".repeat(200))[0]).toBe(`other:${"x".repeat(80)}`)
})

test("vision or text layer, from the rows of texts.csv", () => {
    // 4183#2 (law 9-88, scanned issue): transcribed, title found
    expect(isVision({ id: "4183#2", title_block: "vision", checks: "" })).toBe(true)
    // 6291#1: one page printed as an image, transcribed by hand
    expect(isVision({ id: "6291#1", title_block: "vision", checks: "page printed as an image: transcribed by Claude vision from page 6882 (200 dpi), 2026-11-21" })).toBe(true)
    // vision_text.py when the title was not found in its transcription
    expect(isVision({ id: "x#1", title_block: "no", checks: "title not found in the transcription" })).toBe(true)
    // text layer: found by number, by rank, not found
    expect(isVision({ id: "6922#6", title_block: "number", checks: "" })).toBe(false)
    expect(isVision({ id: "x#2", title_block: "rank", checks: "unusual opening" })).toBe(false)
    expect(isVision({ id: "7073-bis#1", title_block: "no", checks: "title block not found on the start page; no closing formula in the last words" })).toBe(false)
    // text layer with image pages: pages missing, not transcribed
    expect(isVision({ id: "7025#5", title_block: "number", checks: "1 pages without text (images, need OCR): [7008]" })).toBe(false)
})

test("state follows the checks", () => {
    expect(seedState([])).toBe("ok")
    expect(seedState(["closing-missing"])).toBe("review")
})

test("a row with a broken page range keeps its checks and gains one", () => {
    expect(seedText("ar", { id: "7088#13", pdf_pages: "-2757-4", title_block: "no", checks: "unusual opening", articles: "0", image_pages: "0", chars: "126", lines: "3" }))
        .toMatchObject({ pdfStart: null, pdfEnd: null, checks: ["opening-unusual", "pdf-pages-invalid"] })
})

test("a row of texts.csv", () => {
    expect(seedText("ar", {
        id: "6922#6", issue: "6922", type: "décret", number: "2.20.622", title: "…", pdf_pages: "11-12", title_block: "number",
        chars: "831", lines: "20", articles: "2", image_pages: "0", opening: "رئيس الحكومة", closing: "الإمضاء", checks: "",
    })).toMatchObject({
        language: "ar", number: "6922", position: 6, csvNumber: "2.20.622", csvType: "décret", pdfStart: 11, pdfEnd: 12,
        located: "number", articles: 2, imagePages: 0, checks: [], vision: false, declaredChars: 831, declaredLines: 20,
    })
})

test("a body: lines without the final break, characters as code points, no NUL", () => {
    expect(bodyLines("a\nbc\n")).toEqual({ lines: [{ text: "a" }, { text: "bc" }], chars: 4, lineCount: 2 })
    expect(bodyLines("\n")).toEqual({ lines: [], chars: 0, lineCount: 0 })
    expect(bodyLines("😀\n[page 12]\nx\u0000y\n")).toEqual({ lines: [{ text: "😀" }, { text: "[page 12]" }, { text: "xy" }], chars: 14, lineCount: 3 })
})
