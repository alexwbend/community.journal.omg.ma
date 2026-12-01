// Reads the text layer of PDFs kept in R2, with pdf.js (pdfjs-dist, legacy build: the one meant
// for server runtimes; it runs its worker in-process under Bun).
//
// The PDFs are read in place: pdf.js is handed a range transport, asks for the byte ranges it
// needs, and each request becomes one ranged GET on R2. Many of the Bulletin officiel's PDFs are
// linearised (not all: ar/7559, ar/3000 are not), so the cross-reference table and the objects
// of each page can be found without reading the whole file; pdf.js reads the trailer of the
// others first. With auto-fetch off, pdf.js only asks for what the pages read need.
// When range loading fails, the file is read whole once and parsed from memory instead.
//
// What a page needs is more than its text, though: pdf.js loads a stream object whole when it
// parses it, and extracting a page's text parses every XObject the page draws to tell forms
// (which may hold text) from images. So reading all pages fetches the images too, and a full
// read of an issue fetches nearly all of its bytes; the ranges pay off when only some pages are
// read (opening the linearised 335 MB ar/7118-bis and reading its first page takes 11 MB in
// 1 MiB chunks, 3 MB in 256 KiB ones).
//
// readText renders nothing: each page comes back as its lines of text, top to bottom. withDocument
// opens a document for other reads (services/pages: glyphs from operator lists, rendering).
import { getDocument, PDFDataRangeTransport, Util } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { PDFDocumentProxy, TextItem } from "pdfjs-dist/types/src/display/api"
import { fileURLToPath } from "node:url"
import { range, read, size } from "../storage"

// Standard fonts and CMaps from the package, read from disk by pdf.js in Node mode. Text
// extraction needs them for fonts that are not embedded or that use predefined encodings.
const PACKAGE = fileURLToPath(new URL("./", import.meta.resolve("pdfjs-dist/package.json")))

// Bytes per range request. Reading every page's text ends up touching most of a file (see
// above), so pdf.js's default (64 KiB) only multiplies round trips: 1 MiB keeps a 300 MB issue
// to a few hundred requests, at the cost of over-reading up to 1 MiB around what is needed.
const CHUNK = 1024 * 1024

export interface Line {
    top: number // distance from the top of the page, as a fraction of its height (0 to 1)
    text: string // the line's text runs, left to right, joined by spaces
}

export interface Page {
    index: number // 1-based position in the PDF
    text: string // every text run of the page, joined by spaces
    lines: Line[] // top to bottom
}

export interface Reading {
    pages: Page[]
    size: number // the file's size in bytes
    fetched: number // bytes actually read from R2
    requests: number // GETs made to R2
    mode: "range" | "full" // whether range loading worked or the file was read whole
}

// A pdf.js range transport over one R2 object. pdf.js calls requestDataRange(begin, end)
// (end exclusive) and waits for onDataRange. A request that still fails after retries would
// leave it waiting forever, so the failure rejects `failed` instead, which the reader races.
class R2Transport extends PDFDataRangeTransport {
    fetched = 0
    requests = 0
    failed: Promise<never>
    private fail!: (error: Error) => void

    constructor(
        private key: string,
        length: number,
    ) {
        super(length, null)
        this.failed = new Promise<never>((_, reject) => (this.fail = reject))
        this.failed.catch(() => {}) // only observed while a read is in progress
    }

    override requestDataRange(begin: number, end: number): void {
        this.requests++
        retry(() => range(this.key, begin, end)).then(
            (chunk) => {
                this.fetched += chunk.length
                this.onDataRange(begin, chunk)
            },
            (error) => this.fail(error as Error),
        )
    }
}

async function retry<T>(task: () => Promise<T>, attempts = 3): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await task()
        } catch (error) {
            if (attempt >= attempts) throw error
            await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
        }
    }
}

// Options for opening a document, beyond the ones every read uses (services/pages sets them).
export interface OpenOptions {
    fontExtraProperties?: boolean // glyph codes and font names in operator lists
    maxImageSize?: number // in pixels; larger images are skipped, not decoded (-1: no limit)
}

export interface Opened<T> {
    value: T // what `use` returned
    size: number // the file's size in bytes
    fetched: number // bytes actually read from R2
    requests: number // GETs made to R2
    mode: "range" | "full" // whether range loading worked or the file was read whole
}

// Opens the PDF at `key` in R2 and hands the document to `use`: through range requests, or, when
// that fails (an R2 request failing for good, or pdf.js failing on the ranged file), on the whole
// file read once. `use` then runs a second time, so it should only read the document.
export async function withDocument<T>(
    key: string,
    use: (document: PDFDocumentProxy) => Promise<T>,
    options: OpenOptions = {},
): Promise<Opened<T>> {
    const length = await size(key)
    const transport = new R2Transport(key, length)
    try {
        const value = await opened({ range: transport }, use, options, transport.failed)
        return { value, size: length, fetched: transport.fetched, requests: transport.requests, mode: "range" }
    } catch (error) {
        console.warn(`pdf: ${key}: range loading failed (${(error as Error).message}), reading the whole file`)
    }
    const data = await retry(() => read(key))
    const value = await opened({ data }, use, options)
    return {
        value,
        size: length,
        fetched: transport.fetched + data.length,
        requests: transport.requests + 1,
        mode: "full",
    }
}

// Reads every page's text from the PDF at `key` in R2.
export async function readText(key: string): Promise<Reading> {
    const { value: pages, ...reading } = await withDocument(key, pagesOf)
    return { pages, ...reading }
}

async function opened<T>(
    source: { range: PDFDataRangeTransport } | { data: Uint8Array },
    use: (document: PDFDocumentProxy) => Promise<T>,
    options: OpenOptions,
    failed?: Promise<never>,
): Promise<T> {
    const task = getDocument({
        ...source,
        ...options,
        rangeChunkSize: CHUNK,
        disableAutoFetch: true, // fetch only what the pages read need, not the rest in the background
        disableStream: true,
        standardFontDataUrl: `${PACKAGE}standard_fonts/`,
        cMapUrl: `${PACKAGE}cmaps/`,
        wasmUrl: `${PACKAGE}wasm/`, // image decoders (JBIG2, JPEG 2000), for rendering
        iccUrl: `${PACKAGE}iccs/`,
        verbosity: 0, // errors only: damaged fonts in old scans warn on every page
    })
    const reading = (async () => use(await task.promise))()
    reading.catch(() => {}) // when `failed` wins the race, the abandoned read rejects on destroy
    try {
        return await (failed ? Promise.race([reading, failed]) : reading)
    } finally {
        await task.destroy()
    }
}

async function pagesOf(document: PDFDocumentProxy): Promise<Page[]> {
    const pages: Page[] = []
    for (let index = 1; index <= document.numPages; index++) {
        const page = await document.getPage(index)
        const viewport = page.getViewport({ scale: 1 })
        const content = await page.getTextContent()
        const items = content.items.filter((item): item is TextItem => "str" in item && item.str.trim() !== "")
        pages.push({
            index,
            text: items.map((item) => item.str).join(" "),
            lines: linesOf(items, viewport.transform, viewport.height),
        })
        page.cleanup()
    }
    return pages
}

// Groups text runs into lines: runs whose baselines (in viewport space, origin top-left, so
// page rotation and crop boxes are accounted for) are within a few points of each other.
function linesOf(items: TextItem[], transform: number[], height: number): Line[] {
    const runs = items
        .map((item) => {
            const [, , , , x, y] = Util.transform(transform, item.transform) as number[]
            return { x: x!, y: y!, size: Math.max(item.height, 1), str: item.str.trim() }
        })
        .sort((a, b) => a.y - b.y || a.x - b.x)

    const lines: { y: number; tolerance: number; runs: typeof runs }[] = []
    for (const run of runs) {
        const line = lines.at(-1)
        if (line && run.y - line.y <= line.tolerance) line.runs.push(run)
        else lines.push({ y: run.y, tolerance: Math.max(2, run.size / 2), runs: [run] })
    }
    return lines.map((line) => ({
        top: line.y / height,
        text: line.runs
            .sort((a, b) => a.x - b.x)
            .map((run) => run.str)
            .join(" "),
    }))
}
