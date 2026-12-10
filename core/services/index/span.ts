// The index-span decision (enrichers/index.ts): what a decision model (SubQ Snap) is asked
// about an issue's first pages, and how its answers become the last page of the index. Pure: no
// database, no model.
//
// The grammar (grammar.ts) stays the authority on entries: this decision only says which pages
// are worth paying to read, and the caller always pays for the rest when the index was not
// found where the decision said it would be.
import type { PageReading } from "../pages"

// A page is part of the index at this probability or above.
export const THRESHOLD = 0.5

// The state a decision reads: each page's own text when it has one, else the place of its
// image among the attached ones (images are sent in page order).
export function spanState(readings: PageReading[], imageAt: Map<number, number>): Record<string, unknown> {
    return {
        pages: readings.map((reading) => ({
            index: reading.index,
            printed: reading.printed,
            text: reading.lines.length ? reading.lines.map((line) => line.text).join("\n").slice(0, 3000) : null,
            image: imageAt.has(reading.index) ? `image ${imageAt.get(reading.index)}` : null,
        })),
    }
}

// One noul per page: is it part of the issue's index?
export function spanQuestions(readings: PageReading[], imageAt: Map<number, number>): Record<string, unknown> {
    return Object.fromEntries(
        readings.map((reading) => [
            `page_${reading.index}`,
            {
                type: "noul",
                instructions:
                    `Is page ${reading.index} part of the issue's index (its table of contents: a list of the published texts with their page numbers)?` +
                    (imageAt.has(reading.index) ? ` Its image is image ${imageAt.get(reading.index)}.` : "") +
                    " A cover, a blank page, or the start of a text's body is not.",
            },
        ]),
    )
}

// The last page of the index, from the decision's answers ("page_3": { noul: 0.9 }). 0: no page
// looked like the index. The span is kept contiguous from page 1 to the last yes, so no page
// between two index pages is ever dropped.
export function spanOf(answers: Record<string, { noul?: number }>): number {
    let span = 0
    for (const [name, answer] of Object.entries(answers)) {
        const match = /^page_(\d+)$/.exec(name)
        if (match && (answer?.noul ?? 0) >= THRESHOLD) span = Math.max(span, Number(match[1]))
    }
    return span
}
