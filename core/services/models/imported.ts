// digits.solutions' paid answers, imported into ModelCall by sources/digits.solutions/pages.ts:
// the provider of those rows. It is an imported cache, not an API — nothing is ever called,
// probed or batched through it — and what it holds is the JSON digits.solutions distilled from
// its models' page transcriptions (corpus/vision-pages/<issue>-<page>.<model suffix>.json): the
// issue, the pdf page, the printed page number as read from the page, the transcription, the
// model that read it, and what it paid. Those rows are why the reader (services/pages) never
// pays for a page digits.solutions already read.
//
// text() serves one in the reader's answer protocol (services/pages/vision.ts): the printed page
// number on the first line, then the transcription. stopReason is null because digits.solutions
// kept no completion state; the transcription is read as if the model had finished.
import type { Provider } from "./provider"

export const PROVIDER = "digits.solutions"

// What sources/digits.solutions/pages.ts writes to ModelCall.response: a vision-pages file.
export interface Imported {
    issue: string // digits.solutions' issue number ("6217-bis")
    pdf_page: number // the page's 1-based position in the issue's PDF
    printed_page: number | null // the page number printed on the page, as the model read it
    text: string // the transcription: one printed line per line, titles "## " marked
    model: string // the model that read the page
    cost: number // what digits.solutions paid for it, USD
}

export function imported(): Provider {
    return {
        name: PROVIDER,
        available: () => "an imported cache, never called",
        call: async () => {
            throw new Error("digits.solutions is an imported cache: it cannot be called")
        },
        probe: async () => {
            throw new Error("digits.solutions is an imported cache: it has no credit to probe")
        },
        text: (response) => {
            const row = response as Imported
            return `PRINTED_PAGE: ${row.printed_page ?? "NONE"}\n${row.text}`
        },
        stopReason: () => null,
    }
}
