// The bills' text layer — the downstream stage this issue runs on bills, decided with the Bill
// model (services/database/schema.prisma). It reads each archived bill's PDF in place from R2
// (services/pdf) and keeps, in one opening of the PDF, what an issue's inspection and reading
// enrichers keep in two passes over their issues:
//
//   - per page (BillPage): how many words its layer holds, whether it is printed as an image
//     (fewer than 20 words), and, for the pages that have one, the layer's lines in reading
//     order — the shared pages pipeline (services/pages: lines rebuilt, the Arabic repairs and
//     the old shifted French decoding applied), with whether it reads as text. An unreadable
//     layer keeps no lines: a later stage may pay for a vision read, as the issues' do; nothing
//     here pays.
//   - per bill (Bill): its page count and its layer (text, scan or mixed).
//
// The pass lives in the source module rather than core/enrichers — that directory belongs to
// the enrichers' own issue — so it shares the pages pipeline instead of the enricher files, and
// the DAG runs it as a drain step of the sgg.gov.ma acquisition (pipeline/dags/sgg.gov.ma.yaml).
//
// Picks bills whose readingState is pending (or error, with attempts left), newest seenAt first.
// A bill whose PDF is not in R2 yet is set to waiting, which takes it out of the queue so a
// drain run ends; the archive pass sets it back to pending once the PDF is stored. Its run mode
// comes from BILLS_READING_ONCE (see services/stage). Given kinds as arguments, it reads exactly
// those kinds, whatever their state and BILLS_READING_ONCE:
//
//   bun --env-file=secrets/pipeline.development.env sources/sgg.gov.ma/bills-reading.ts [parliament|…]
import db from "../../services/database"
import type { Prisma } from "../../services/database/client/client"
import { withDocument } from "../../services/pdf"
import { textOf, type Line } from "../../services/pages"
import { layerOf, type Layer } from "../../services/pages/layer"
import { exists } from "../../services/storage"
import { runStage } from "../../services/stage"
import type { Language } from "./editions"
import { KIND_NAMES, isKind, key, type Kind } from "./legislation"

const BATCH = Number(process.env.BILLS_READING_BATCH ?? 20)
const MAX_ATTEMPTS = Number(process.env.BILLS_READING_MAX_ATTEMPTS ?? 3)

// A page with fewer words than this in its text layer is printed as an image (the inspection
// vocabulary of the issues' pipeline).
const IMAGE_WORDS = 20

// The bills pages are sgg.gov.ma's Arabic pages, so the layers are read as Arabic: the pages
// pipeline treats Arabic lines right to left and leaves any Latin runs (French titles, numbers)
// as they are drawn. A bill printed in another language reads as its own words do, and a page
// that does not read as text keeps no lines for now.
const LANGUAGE: Language = "ar"

interface ReadPage {
    index: number
    words: number
    image: boolean
    readable: boolean
    lines: Line[] | null
    linesSource: string | null
}

// The issue pipeline's word count (enrichers/inspection.ts), on the glyph layer's own text.
function words(layer: Layer): number {
    return layer.glyphs
        .map((glyph) => glyph.text)
        .join("")
        .split(/\s+/)
        .filter((token) => /[\p{L}\p{N}]/u.test(token)).length
}

// Reads one bill's text layer and records the outcome on the bill (one opening of the PDF).
export async function readBill(kind: Kind, path: string): Promise<void> {
    const where = { kind_path: { kind, path } }
    const target = key(kind, path)
    try {
        if (!(await exists(target))) {
            await db.bill.update({ where, data: { readingState: "waiting" } })
            console.log(`bills: ${target}: not in R2, waiting for the archive pass`)
            return
        }

        const started = Date.now()
        const reading = await withDocument(
            target,
            async (document) => {
                const read: ReadPage[] = []
                for (let index = 1; index <= document.numPages; index++) {
                    const page = await document.getPage(index)
                    const layer = await layerOf(page)
                    const count = words(layer)
                    const image = count < IMAGE_WORDS
                    // The readable test needs the rebuilt lines; an image page has none worth reading.
                    const text = image ? null : textOf(layer, LANGUAGE)
                    read.push({
                        index,
                        words: count,
                        image,
                        readable: text?.readable ?? false,
                        lines: text?.readable ? text.lines : null,
                        linesSource: text?.readable ? text.source : null,
                    })
                    page.cleanup()
                }
                return read
            },
            { fontExtraProperties: true, maxImageSize: 1 }, // glyph codes; images are not decoded
        )

        const images = reading.value.filter((page) => page.image).length
        const layerKind = images === 0 ? "text" : images === reading.value.length ? "scan" : "mixed"
        const now = new Date()
        await db.$transaction([
            db.billPage.deleteMany({ where: { kind, path } }),
            db.billPage.createMany({
                data: reading.value.map((page) => ({
                    kind,
                    path,
                    index: page.index,
                    words: page.words,
                    image: page.image,
                    readable: page.readable,
                    lines: page.lines as unknown as Prisma.InputJsonValue,
                    linesSource: page.linesSource,
                    readAt: now,
                })),
            }),
            db.bill.update({
                where,
                data: {
                    readingState: "ok",
                    readingError: null,
                    pages: reading.value.length,
                    layer: layerKind,
                    readAt: now,
                },
            }),
        ])

        const readable = reading.value.filter((page) => page.readable).length
        console.log(
            `bills: ${target}: ${reading.value.length} pages, ${layerKind}, ${readable} readable; ` +
                `${reading.fetched} of ${reading.size} bytes in ${reading.requests} request(s), ` +
                `${reading.mode} read, ${Date.now() - started} ms`,
        )
    } catch (error) {
        console.error(`bills: ${target}: ${(error as Error).message}`)
        await db.bill.update({
            where,
            data: {
                readingState: "error",
                readingAttempts: { increment: 1 },
                readingError: String(error).slice(0, 200),
            },
        })
    }
}

async function batch(): Promise<number> {
    // The queue: pending bills, and erroring ones with attempts left.
    const bills = await db.bill.findMany({
        where: {
            OR: [
                { readingState: "pending" },
                { readingState: "error", readingAttempts: { lt: MAX_ATTEMPTS } },
            ],
        },
        orderBy: { seenAt: "desc" },
        take: BATCH,
        select: { kind: true, path: true },
    })
    for (const { kind, path } of bills) await readBill(kind as Kind, path)
    return bills.length}

const named = process.argv.slice(2)
if (named.some((kind) => !isKind(kind))) {
    console.error(`Usage: bun run sources/sgg.gov.ma/bills-reading.ts [${KIND_NAMES.join("|")}]`)
    process.exit(2)
}

if (named.length) {
    // The named kinds are read whole, whatever their bills' state and BILLS_READING_ONCE, one at
    // a time — the hand-run the enrichers take named issues for.
    const bills = await db.bill.findMany({
        where: { kind: { in: named as Kind[] } },
        orderBy: { seenAt: "desc" },
        select: { kind: true, path: true },
    })
    for (const bill of bills) await readBill(bill.kind as Kind, bill.path)
} else await runStage("BILLS_READING", batch)

await db.$disconnect()
