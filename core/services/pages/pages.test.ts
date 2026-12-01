// services/pages against the local database and R2 (read only), with services/models' FakeProvider
// in place of the paid APIs. The test issues (ar/test-<id>-…) read the PDFs of real issues through
// the reader's `key` option; they, their pages and the fake model's answers are deleted at the end.
//
//   bun --env-file=secrets/pipeline.development.env test services/pages
import { Image } from "@napi-rs/canvas"
import { afterAll, beforeAll, expect, test } from "bun:test"
import db from "../database"
import { createModels, type ModelRequest } from "../models"
import { FakeProvider } from "../models/fake"
import { createPages } from "."
import { arabicShare, frenchShare, readable, unshift } from "./readable"
import type { Glyph } from "./layer"
import { greyPng } from "./render"
import { CONFIDENCE, UNSURE, parse, prompt } from "./vision"

const run = crypto.randomUUID().slice(0, 8)
const PROVIDER = `fake-${run}`
const MODEL = `fake-${run}/vision`
const TEXT = `test-${run}-text` // pages 1 and 2 of ar/7559 (text layer)
const SCAN = `test-${run}-scan` // page 2 of ar/3000 (a scan)
const SOURCES: Record<string, string> = { [TEXT]: "ar/7559.pdf", [SCAN]: "ar/3000.pdf" }

const ANSWER = "PRINTED_PAGE: 5\n## ظهير شريف رقم 1.58.008\nبتنفيذ القانون [?]\nالمادة الأولى"

// What the fake model was sent, and how many times each PDF was opened.
const sent: ModelRequest[] = []
const opens: Record<string, number> = {}

function reader() {
    const fake = new FakeProvider(PROVIDER)
    fake.reply = (request) => {
        sent.push(request)
        return { response: { text: ANSWER, stop: "end_turn" }, usage: { inputTokens: 1500, outputTokens: 300 } }
    }
    const models = createModels({
        providers: { [PROVIDER]: fake },
        prices: { [MODEL]: { provider: PROVIDER, input: 1, output: 2 } },
        budgetUsd: null,
        signal: new AbortController().signal,
        log: () => {},
    })
    const pages = createPages({
        models,
        model: MODEL,
        log: () => {},
        key: (_, number) => {
            opens[number] = (opens[number] ?? 0) + 1
            return SOURCES[number]!
        },
    })
    return { pages, fake }
}

beforeAll(async () => {
    const issue = { language: "ar", sourceId: -1, date: new Date("2026-12-01"), url: "", hash: "", seenAt: new Date() }
    await db.issue.createMany({ data: [{ ...issue, number: TEXT }, { ...issue, number: SCAN }] })
    await db.page.createMany({
        data: [
            { language: "ar", number: TEXT, index: 1, words: 400, image: false, printed: null },
            { language: "ar", number: TEXT, index: 2, words: 800, image: false, printed: 8394 },
            { language: "ar", number: SCAN, index: 2, words: 0, image: true, printed: null },
        ],
    })
})

afterAll(async () => {
    await db.modelCall.deleteMany({ where: { model: MODEL } })
    await db.issue.deleteMany({ where: { language: "ar", number: { in: [TEXT, SCAN] } } }) // and their pages
    await db.$disconnect()
})

test("a text page is read from its text layer once, in reading order, and kept", async () => {
    const { pages, fake } = reader()
    const [first, second] = await pages.readRange("ar", TEXT, 1, 2)
    expect(first!.source).toBe("text")
    expect(first!.readable).toBe(true)
    const lines = first!.lines.map((line) => line.text)
    // The index of ar/7559: ligatures in logical order (not «االقتصاد»), digits and dates as printed.
    expect(lines).toContain("فهرست")
    expect(lines).toContain("قرار لوزير الاقتصاد والمالية والنجاعة العمومية رقم 2193.26 صادر في")
    expect(lines).toContain("14 من جمادى الأولى 1448 (26 أكتوبر 2026) بتفويض الإمضاء....... 8395")
    expect(first!.lines.every((line) => line.source === "text" && line.confidence > 0 && line.confidence <= 1)).toBe(true)
    expect(second!.printed).toBe(8394)
    expect(opens[TEXT]).toBe(1) // both pages in one opening

    const stored = await db.page.findMany({ where: { language: "ar", number: TEXT }, orderBy: { index: "asc" } })
    expect(stored.map((page) => [page.readable, page.linesSource, page.readAt !== null])).toEqual([
        [true, "text", true],
        [true, "text", true],
    ])

    // Read again: from Page, without opening the PDF.
    const again = await pages.read("ar", TEXT, 1)
    expect(again.lines).toEqual(first!.lines)
    expect(opens[TEXT]).toBe(1)
    expect(fake.calls).toBe(0)
}, 60_000)

test("a scanned page is rendered and read by the vision model once; vision: false refuses to pay", async () => {
    const { pages, fake } = reader()

    const refused = await pages.read("ar", SCAN, 2, { vision: false })
    expect(refused.source).toBe("none")
    expect(refused.lines).toEqual([])
    expect(refused.reason).toContain("refused (vision: false)")
    expect(fake.calls).toBe(0)
    expect(opens[SCAN]).toBeUndefined()
    // The page was marked unreadable without opening the PDF (an image page).
    expect((await db.page.findFirst({ where: { language: "ar", number: SCAN } }))!.readable).toBe(false)

    const page = await pages.read("ar", SCAN, 2)
    expect(fake.calls).toBe(1)
    expect(opens[SCAN]).toBe(1)
    expect(page.source).toBe("vision")
    expect(page.model).toBe(MODEL)
    expect(page.printed).toBe(5)
    expect(page.lines).toEqual([
        { text: "ظهير شريف رقم 1.58.008", source: MODEL, confidence: CONFIDENCE, title: true },
        { text: "بتنفيذ القانون", source: MODEL, confidence: UNSURE, title: false },
        { text: "المادة الأولى", source: MODEL, confidence: CONFIDENCE, title: false },
    ])

    // What was sent: the page's prompt and the page rendered at 150 dpi, 16 greys, as a PNG.
    const request = sent.at(-1)!
    expect(request.purpose).toBe("page")
    expect(request.subject).toBe(`ar/${SCAN}#p2`)
    expect(request.prompt).toBe(prompt("ar"))
    const png = request.images![0]!
    expect(png.mediaType).toBe("image/png")
    const image = new Image()
    image.src = Buffer.from(png.data)
    expect(image.width).toBeGreaterThan(1200) // an A4-ish page at 150 dpi: about 1240 × 1754
    expect(image.height).toBeGreaterThan(1600)
    expect(png.data.length).toBeGreaterThan(20_000) // not a blank page

    // Again, by a new reader (another run): from the cache, without rendering or paying.
    const { pages: other, fake: otherFake } = reader()
    const cached = await other.read("ar", SCAN, 2)
    expect(cached.lines).toEqual(page.lines)
    expect(otherFake.calls).toBe(0)
    expect(opens[SCAN]).toBe(1)
    // A cached reading is returned even when paying is refused.
    expect((await other.read("ar", SCAN, 2, { vision: false })).source).toBe("vision")
}, 60_000) // the scan is fetched from R2 and rendered

test("vision answers are parsed into lines, and refused when they are not transcriptions", () => {
    const answer = parse("```text\nPRINTED_PAGE: NONE\n\n## TEXTES GÉNÉRAUX\nArticle premier\n```", "m", false)
    expect(answer.printed).toBeNull()
    expect(answer.lines.map((line) => [line.text, line.title, line.confidence])).toEqual([
        ["TEXTES GÉNÉRAUX", true, UNSURE], // cut short: every line unsure
        ["Article premier", false, UNSURE],
    ])
    expect(() => parse("I cannot read this page.", "m")).toThrow("no PRINTED_PAGE line")
})

test("readable: Arabic share, common French words; noise is not", () => {
    const arabic = "قرار لوزير الاقتصاد والمالية والنجاعة العمومية رقم 2193.26 صادر في 14 من جمادى الأولى 1448 ".repeat(3)
    expect(arabicShare(arabic)).toBe(1)
    expect(readable(arabic, "ar")).toBe(true)
    const french = "Décision conjointe du ministre de l’éducation nationale, de l’enseignement supérieur, de la formation des cadres et de la recherche scientifique"
    expect(frenchShare(french)).toBeGreaterThan(0.3)
    expect(readable(french, "fr")).toBe(true)
    expect(readable(french, "ar")).toBe(true) // a French page of the Arabic edition
    const noise = ` RC;"C E'±Òº ¹P E=:R±³PR&± ÐbCE-C-ĖûR/-±R=-<3-CE-P*±Ð±R-A\`b-M±E4-CÊ2 `.repeat(4)
    expect(readable(noise, "ar")).toBe(false)
    expect(readable(noise, "fr")).toBe(false)
    expect(readable("الملحقات الإحصائية", "ar")).toBe(true) // a divider page: few words, but Arabic
    expect(readable("272 1.4 %", "ar")).toBe(false) // no letter at all
})

test("the shifted French layer is decoded from glyph ids", () => {
    // "%8//(7,12)),&,(/" as glyph ids (U+0025, U+0038…) with spaces as U+0003, in a Times New Roman CID font.
    const shown = "%8//(7,1\u00032)),&,(/\u0003\u0010\u0003)qV"
    const glyphs: Glyph[] = [...shown].map((char, at) => ({
        text: char,
        raw: char,
        code: char.charCodeAt(0),
        family: "TimesNewRomanPSMT",
        composite: true,
        bold: false,
        quarter: 0,
        x0: at * 5,
        x1: at * 5 + 4,
        y: 100,
        size: 10,
        confidence: 1,
    }))
    const decoded = unshift(glyphs)!
    expect(decoded.fonts).toEqual(["TimesNewRomanPSMT"])
    expect(decoded.glyphs.map((glyph) => glyph.text).join("")).toBe("BULLETIN OFFICIEL - Fès")
    expect(unshift(glyphs.map((glyph) => ({ ...glyph, raw: "a" })))).toBeNull()
})

test("greyPng writes a 4-bit greyscale PNG", () => {
    const rgba = new Uint8Array(3 * 2 * 4).fill(255)
    rgba.set([0, 0, 0, 255], 0) // one black pixel
    const png = greyPng(rgba, 3, 2)
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect([png[24], png[25]]).toEqual([4, 0]) // bit depth 4, greyscale
    const image = new Image()
    image.src = Buffer.from(png)
    expect([image.width, image.height]).toEqual([3, 2])
})
