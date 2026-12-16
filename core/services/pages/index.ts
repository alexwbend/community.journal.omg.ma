// The page reader: any page of any issue as its lines in reading order, each with its source (the
// PDF's text layer, or the vision model that read it) and a confidence. The difference between a
// page with a text layer and a scanned page lives here only: `index` (the table of contents) and
// `texts` (each text's body) read pages through read() and readRange() and never need to know
// which kind of page they got.
//
//   import pages from "../services/pages"
//   const page = await pages.read("ar", "7559", 1)                     // { lines, source, printed, … }
//   const range = await pages.readRange("ar", "3000", 2, 5, { vision: false })
//
// For each page, in order:
//
//   1. its text layer, read once and kept in Page (lines, readable, linesSource, readAt): glyphs from
//      pdf.js's operator list with the font maps fixed (layer.ts), lines rebuilt in reading order
//      (lines.ts), the old French layer decoded and the result tested for readability
//      (readable.ts). The reading enricher (enrichers/reading.ts) does this ahead of time for
//      every inspected issue; a page not read yet is read here;
//   2. a readable layer is the answer (source "text");
//   3. an image page, or a layer that reads as noise, is read by a vision model through
//      services/models (purpose "page", subject "ar/3000#p2"): from the cache when it was read
//      before — the same prompt and model first, then any model's answer, digits.solutions' imported
//      transcriptions included, never paid for twice — else rendered (render.ts) and paid for,
//      unless the caller passed { vision: false }, which returns no lines and says why (source
//      "none"). The reading stays in ModelCall, the cache, and is not copied into Page.
//
// Vision is paid on demand only: nothing here reads a whole issue ahead of time. readRange opens the
// PDF once for the text layers it still needs, and once more for the pages it has to render.
//
// The model is the `vision` lane's (services/models/lanes.ts): google/gemini-3.8-flash first (on a
// hand-checked page it misread no word, Qwen 3.7 Flash 1%; about $0.013 a page), a stand-in when its
// key is missing or its account is spent. With no model of the lane callable, a page to pay for
// throws Unavailable — a Stop: the stage ends cleanly and the issue keeps its attempts.
// MODELS_VISION (or the older PAGES_VISION_MODEL) sets the lane, PAGES_VISION_CONCURRENCY how many
// pages are read at once (default 4).
import defaultDb from "../database"
import { Prisma, type PrismaClient } from "../database/client/client"
import defaultModels, { ModelError, Unavailable, type Models } from "../models"
import { withDocument } from "../pdf"
import { key as pdfKey, languageOf, type Edition } from "../../sources/sgg.gov.ma/editions"
import { layerOf, type Layer } from "./layer"
import { linesOf, type Line } from "./lines"
import { readable, unshift } from "./readable"
import { render } from "./render"
import { pool, semaphore } from "./pool"
import { PURPOSE, batchRequest, imported, parse, request, sameQuestion, split, subject } from "./vision"

export type { Line } from "./lines"

export const LANE = "vision"

export interface PageReading {
    index: number // 1-based position in the PDF
    lines: Line[] // in reading order; empty when source is "none"
    source: "text" | "vision" | "none"
    model: string | null // the vision model, when source is "vision"
    printed: number | null // the page number printed on the page (inspection's, else the model's)
    readable: boolean // whether the page's text layer reads as text
    reason: string | null // why there are no lines, when source is "none"
}

export interface ReadOptions {
    vision?: boolean // false: never pay for a vision read (a cached one is still returned)
    batch?: boolean // read all the range's blind pages in one request (index), falling back per page
}

export interface Pages {
    read(language: Edition, number: string, index: number, options?: ReadOptions): Promise<PageReading>
    readRange(language: Edition, number: string, from: number, to: number, options?: ReadOptions): Promise<PageReading[]>
    // Reads and stores the text layer of the issue's pages not read yet (all of them by default),
    // in one opening of the PDF. Never calls a model. What the reading enricher runs.
    readText(language: Edition, number: string, indexes?: number[]): Promise<TextSummary>
    // Renders the given pages to PNG, no model involved: a page is decided about before it is
    // paid for (enrichers/index.ts asks a decision model which pages are the index).
    images(language: Edition, number: string, indexes: number[]): Promise<Map<number, Uint8Array>>
}

export interface TextSummary {
    read: number // pages whose layer was read now (image pages are not opened)
    readable: number // among them, readable
    shifted: number // among them, readable once the shifted French layer was decoded
    images: number // image pages, marked unreadable without opening them
    fetched: number // bytes read from R2
}

export interface PagesOptions {
    db?: PrismaClient
    models?: Models
    model?: string // one model only (the tests); default: the vision lane's
    concurrency?: number // default PAGES_VISION_CONCURRENCY, else 4
    key?: (language: Edition, number: string) => string // the PDF's R2 key (tests use another issue's)
    log?: (line: string) => void
}

type Row = {
    index: number
    image: boolean
    printed: number | null
    readable: boolean | null
    lines: unknown
    linesSource: string | null
    readAt: Date | null
}

const SELECT = { index: true, image: true, printed: true, readable: true, lines: true, linesSource: true, readAt: true } as const

// A text layer read: the lines when readable, and where they come from.
interface Text {
    readable: boolean
    lines: Line[]
    source: "text" | "text:shifted"
}

export function textOf(layer: Layer, edition: Edition): Text {
    const language = languageOf(edition)
    const lines = linesOf(layer, language)
    if (readable(join(lines), language)) return { readable: true, lines, source: "text" }
    const shifted = unshift(layer.glyphs)
    if (shifted) {
        const decoded = linesOf({ ...layer, glyphs: shifted.glyphs }, language, "text:shifted")
        if (readable(join(decoded), language)) return { readable: true, lines: decoded, source: "text:shifted" }
    }
    return { readable: false, lines: [], source: "text" }
}

function join(lines: Line[]): string {
    return lines.map((line) => line.text).join("\n")
}

export function createPages(options: PagesOptions = {}): Pages {
    const db = options.db ?? defaultDb
    const models = options.models ?? defaultModels
    // A cached answer is looked up under the lane's first model first; the model that pays for a
    // page is resolved only when one has to be paid for.
    const model = options.model ?? models.lane(LANE)[0]!
    const payer = async (): Promise<string> => {
        if (options.model) return options.model
        const choice = await models.resolve(LANE)
        if (!choice.model) throw new Unavailable(`${choice.reason}; pages to read by vision wait (nothing sent, nothing paid)`)
        return choice.model
    }
    const concurrency = options.concurrency ?? Math.max(1, Number(process.env.PAGES_VISION_CONCURRENCY || 4))
    // One pool of paid reads for the whole instance: issues processed side by side (INDEX_CONCURRENCY)
    // share the provider's concurrency instead of each opening its own. The cache and the key pool
    // already tolerate concurrent callers; this is the one place that bounds them.
    const vision = semaphore(concurrency)
    const keyOf = options.key ?? pdfKey
    const log = options.log ?? ((line: string) => console.log(line))

    async function rowsOf(language: Edition, number: string, from: number, to: number): Promise<Row[]> {
        const rows = await db.page.findMany({
            where: { language, number, index: { gte: from, lte: to } },
            orderBy: { index: "asc" },
            select: SELECT,
        })
        if (rows.length !== to - from + 1)
            throw new Error(`${language}/${number}: pages ${from} to ${to} are not all inspected (${rows.length} found)`)
        return rows
    }

    // Reads the text layers of `rows` (the non-image ones, in one opening of the PDF) and stores them.
    async function store(language: Edition, number: string, rows: Row[]): Promise<TextSummary> {
        const summary: TextSummary = { read: 0, readable: 0, shifted: 0, images: 0, fetched: 0 }
        const texts = new Map<number, Text>()
        const open = rows.filter((row) => !row.image)
        if (open.length) {
            const opened = await withDocument(
                keyOf(language, number),
                async (document) => {
                    const read = new Map<number, Text>()
                    for (const row of open) {
                        const page = await document.getPage(row.index)
                        read.set(row.index, textOf(await layerOf(page), language))
                        page.cleanup()
                    }
                    return read
                },
                { fontExtraProperties: true, maxImageSize: 1 }, // glyph codes; images are not decoded
            )
            for (const [index, text] of opened.value) texts.set(index, text)
            summary.fetched = opened.fetched
        }
        const now = new Date()
        const updates = rows.map((row) => {
            // A Prisma query is lazy: it runs when awaited, below.
            const text = texts.get(row.index) ?? { readable: false, lines: [], source: "text" as const }
            if (row.image) summary.images++
            else {
                summary.read++
                if (text.readable) summary.readable++
                if (text.source === "text:shifted") summary.shifted++
            }
            row.readable = text.readable
            row.lines = text.readable ? text.lines : null
            row.linesSource = text.readable ? text.source : null
            row.readAt = now
            return db.page.update({
                where: { language_number_index: { language, number, index: row.index } },
                data: {
                    readable: text.readable,
                    lines: text.readable ? (text.lines as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
                    linesSource: row.linesSource,
                    readAt: now,
                },
            })
        })
        // One by one, not in a transaction: each row stands alone (readAt marks it read), and a large
        // issue's lines outlast Prisma's 5 s transaction limit. An interrupted run leaves the rest unread.
        for (const update of updates) await update
        return summary
    }

    async function readText(language: Edition, number: string, indexes?: number[]): Promise<TextSummary> {
        const rows = await db.page.findMany({
            where: { language, number, readAt: null, ...(indexes ? { index: { in: indexes } } : {}) },
            orderBy: { index: "asc" },
            select: SELECT,
        })
        if (!rows.length) return { read: 0, readable: 0, shifted: 0, images: 0, fetched: 0 }
        return store(language, number, rows)
    }

    async function readRange(language: Edition, number: string, from: number, to: number, options: ReadOptions = {}) {
        const rows = await rowsOf(language, number, from, to)
        const unread = rows.filter((row) => row.readAt === null)
        if (unread.length) await store(language, number, unread)

        const readings = new Map<number, PageReading>()
        const blind: Row[] = [] // pages a vision model has to read
        for (const row of rows) {
            if (row.readable) {
                readings.set(row.index, {
                    index: row.index,
                    lines: (row.lines as Line[] | null) ?? [],
                    source: "text",
                    model: null,
                    printed: row.printed,
                    readable: true,
                    reason: null,
                })
                continue
            }
            // A cached answer to today's question first: the same model and prompt, as a re-run
            // would find. Then any model's: a page transcribed before — by another model, or by
            // digits.solutions' imported cache — is this page, and reading it again would only
            // pay twice.
            const key = { purpose: PURPOSE, subject: subject(language, number, row.index) }
            const cached =
                (await models.latest({ ...key, model }, (stored) => sameQuestion(stored, languageOf(language)))) ??
                (await models.latest(key, (stored) => sameQuestion(stored, languageOf(language)) || imported(stored)))
            if (cached) readings.set(row.index, visionReading(row, cached.text, cached.stopReason, cached.model))
            else blind.push(row)
        }

        if (blind.length && options.vision === false) {
            for (const row of blind)
                readings.set(row.index, {
                    index: row.index,
                    lines: [],
                    source: "none",
                    model: null,
                    printed: row.printed,
                    readable: false,
                    reason:
                        `${row.image ? "an image page" : "its text layer does not read as text"}: reading it takes a paid ` +
                        `call to ${model}, refused (vision: false)`,
                })
        } else if (blind.length) {
            // Rendered in one opening of the PDF, then read a few at a time.
            const opened = await withDocument(keyOf(language, number), async (document) => {
                const images = new Map<number, Uint8Array>()
                for (const row of blind) {
                    const page = await document.getPage(row.index)
                    images.set(row.index, (await render(page)).png)
                    page.cleanup()
                }
                return images
            })
            const reader = await payer()
            const readOne = (row: Row) =>
                vision(async () => {
                    const answer = await models.call(request(language, number, row.index, reader, opened.value.get(row.index)!))
                    if (!answer.cached)
                        log(`pages: ${subject(language, number, row.index)} read by ${reader}, $${answer.costUsd.toFixed(4)}`)
                    readings.set(row.index, visionReading(row, answer.text, answer.stopReason, answer.model))
                })
            // One request for the whole range when asked (index): one reasoning pass over the
            // pages instead of one per page. A page the answer does not cover is read alone below.
            if (options.batch && blind.length > 1) {
                const pages = blind.map((row) => row.index)
                await vision(async () => {
                    try {
                        const answer = await models.call(batchRequest(language, number, pages, reader, opened.value))
                        if (!answer.cached)
                            log(
                                `pages: ${subject(language, number, pages[0])}-${pages[pages.length - 1]} read together by ${reader}, $${answer.costUsd.toFixed(4)}`,
                            )
                        const sections = split(answer.text, pages)
                        for (const row of blind) {
                            const text = sections.get(row.index)
                            if (text !== undefined) readings.set(row.index, visionReading(row, text, answer.stopReason, answer.model))
                        }
                    } catch (error) {
                        if (!(error instanceof ModelError)) throw error
                        log(`pages: ${subject(language, number, pages[0])}-${pages[pages.length - 1]}: the together read failed (${error.message}); reading them one by one`)
                    }
                })
            }
            await pool(
                blind.filter((row) => !readings.has(row.index)),
                concurrency,
                readOne,
            )
        }
        return rows.map((row) => readings.get(row.index)!)
    }

    function visionReading(row: Row, text: string, stopReason: string | null, model: string): PageReading {
        const base = { index: row.index, readable: false, model }
        try {
            const answer = parse(text, model, stopReason !== "max_tokens" && stopReason !== "length")
            return { ...base, lines: answer.lines, source: "vision", printed: row.printed ?? answer.printed, reason: null }
        } catch (error) {
            // Cached as it came: asking again needs another request (another prompt or model).
            return { ...base, lines: [], source: "none", printed: row.printed, reason: `${model}'s answer is not a transcription (${(error as Error).message})` }
        }
    }

    return {
        readText,
        readRange,
        read: async (language, number, index, options) => (await readRange(language, number, index, index, options))[0]!,
        images: async (language, number, indexes) => {
            if (!indexes.length) return new Map()
            const opened = await withDocument(
                keyOf(language, number),
                async (document) => {
                    const rendered = new Map<number, Uint8Array>()
                    for (const index of indexes) {
                        const page = await document.getPage(index)
                        rendered.set(index, (await render(page)).png)
                        page.cleanup()
                    }
                    return rendered
                },
                { maxImageSize: 1 },
            )
            return opened.value
        },
    }
}

// The instance the stages use, configured from the environment.
const pages = createPages()
export default pages
