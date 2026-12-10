// The index-span decision's pure parts (services/index/span.ts). No database, no model.
//
//   bun test services/index/span.test.ts
import { expect, test } from "bun:test"
import type { PageReading } from "../pages"
import { spanOf, spanQuestions, spanState } from "./span"

const reading = (index: number, overrides: Partial<PageReading> = {}): PageReading => ({
    index,
    lines: [],
    source: "none",
    model: null,
    printed: null,
    readable: false,
    reason: null,
    ...overrides,
})

const readings = [
    reading(1, { source: "text", readable: true, lines: [{ text: "فهرست", source: "text", confidence: 1, title: true }] }),
    reading(2),
    reading(3, { source: "text", readable: true, lines: [{ text: "قرار رقم 1 صادر في", source: "text", confidence: 1, title: false }] }),
]

test("spanState: a page's text when it has one, else its image's place", () => {
    const state = spanState(readings, new Map([[2, 1]]))
    expect(state.pages).toEqual([
        { index: 1, printed: null, text: "فهرست", image: null },
        { index: 2, printed: null, text: null, image: "image 1" },
        { index: 3, printed: null, text: "قرار رقم 1 صادر في", image: null },
    ])
})

test("spanQuestions: one noul per page, the image named where there is one", () => {
    const asked = spanQuestions(readings, new Map([[2, 1]]))
    expect(Object.keys(asked)).toEqual(["page_1", "page_2", "page_3"])
    for (const question of Object.values(asked) as any[]) {
        expect(question.type).toBe("noul")
        expect(question.instructions).toContain("index")
    }
    expect((asked.page_2 as any).instructions).toContain("image 1")
    expect((asked.page_1 as any).instructions).not.toContain("image")
})

test("spanOf: the last page above the threshold, contiguous; none above is 0", () => {
    expect(spanOf({ page_1: { noul: 0.99 }, page_2: { noul: 0.9 }, page_3: { noul: 0.4 }, page_4: { noul: 0.1 } })).toBe(2)
    // A hole is kept: the span runs to the last yes.
    expect(spanOf({ page_1: { noul: 0.99 }, page_2: { noul: 0.2 }, page_3: { noul: 0.8 } })).toBe(3)
    expect(spanOf({ page_1: { noul: 0.3 }, page_2: { noul: 0.1 } })).toBe(0)
    expect(spanOf({})).toBe(0)
    // Names that are not pages are ignored.
    expect(spanOf({ page_1: { noul: 0.9 }, other: { noul: 1 } } as any)).toBe(1)
})
