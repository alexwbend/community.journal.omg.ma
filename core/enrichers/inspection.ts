// Inspection enricher: reads each archived issue's PDF in place from R2 (services/pdf) and records
// what the later stages need to know before extracting anything from it:
//
//   - per page (Page): how many words its text layer holds, whether it is printed as an image
//     (fewer than 20 words), and the page number printed in its running header;
//   - per issue (Issue): its page count, its layer (text, scan or mixed) and whether it opens with
//     an index (فهرست / SOMMAIRE).
//
// Issues from about 2020 on carry a text layer; older ones are image scans with no text at all,
// and some text-layer issues still print parts as images (tariff tables, sometimes a whole text).
//
// Picks issues whose inspectionState is pending (or error, with attempts left), newest first.
// An issue whose PDF is not in R2 yet is set to waiting, which takes it out of the queue so a
// drain run ends; the archive pass sets it back to pending once the PDF is stored. Its run
// mode comes from INSPECTION_ONCE (see services/stage). Given issues as arguments, it inspects
// exactly those, whatever their state and INSPECTION_ONCE, one at a time (services/stage/targets):
//
//   bun --env-file=secrets/pipeline.development.env enrichers/inspection.ts ar/6922 ar/7073-bis
import db from "../services/database"
import { readText, type Page as PdfPage } from "../services/pdf"
import { runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import { exists } from "../services/storage"
import { key, languageOf, type Edition, type Language } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.INSPECTION_BATCH ?? 20)
const MAX_ATTEMPTS = Number(process.env.INSPECTION_MAX_ATTEMPTS ?? 3)

// A page with fewer words than this in its text layer is printed as an image.
const IMAGE_WORDS = 20

// Pages searched for the index heading: it starts on the cover and can run over a few pages.
const INDEX_PAGES = 4
const INDEX = /فهرست|SOMMAIRE/i

// Whether a page's text layer reads as its edition's language. Issues of the 2000s carry a text
// layer whose fonts have no usable Unicode mapping: the Arabic edition reads as Latin-1 noise
// (" RC;"C E'±Òº ¹P"), the French one as letters shifted by 29 ("%8//(7,12)),&,(/" for BULLETIN
// OFFICIEL). Such a layer is counted as text, but an index heading in it cannot be found.
const READABLE: Record<Language, RegExp> = {
    ar: /\p{Script=Arabic}/u,
    fr: /(?:^|\s)(?:de|la|le|les|des|du|et)(?=\s|$)/i,
}

// The gazette's title, which every running header carries: "1642 BULLETIN OFFICIEL Nº 7554 bis –
// 10 joumada I 1448 (22-10-2026)", "عدد 7118 مكرر - … الجريدة الرسمية 5346".
const TITLE = String.raw`(?:الجريدة\s*الرسمية|BULLETIN\s+OFFICIEL)`
const RUNNING = new RegExp(TITLE, "i")
const LEADING = new RegExp(String.raw`^(\d{1,5}) ${TITLE}`, "i")
const TRAILING = new RegExp(String.raw`${TITLE} (\d{1,5})$`, "i")

// How far from the top and the bottom of a page a running header or footer can sit, as a
// fraction of the page's height.
const HEADER_BAND = 0.15
const FOOTER_BAND = 0.88

interface Inspection {
    pages: { index: number; words: number; image: boolean; printed: number | null; header: string | null }[]
    layer: "text" | "scan" | "mixed"
    hasIndex: boolean | null
}

function words(text: string): number {
    return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length
}

// For matching: compatibility forms folded (pdf.js returns Arabic presentation forms from some
// fonts), Arabic-Indic digits made ASCII, and the tatweel and the stray marks some fonts put
// between "الجريدة" and "الرسمية" (U+0867 among them) removed.
function normalize(text: string): string {
    return text
        .normalize("NFKC")
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
        .replace(/[ـࡠ-ࣿ]/g, "")
        .replace(/\s+/g, " ")
        .trim()
}

// The running header (or footer) of a page: the first line near its top, else near its bottom,
// that carries the gazette's title. `text` is the line as read, `normalized` as matched.
function runningLine(page: PdfPage): { text: string; normalized: string } | null {
    const near = [
        ...page.lines.filter((line) => line.top <= HEADER_BAND),
        ...page.lines.filter((line) => line.top >= FOOTER_BAND).reverse(),
    ]
    for (const { text } of near) {
        const normalized = normalize(text)
        if (RUNNING.test(normalized)) return { text, normalized }
    }
    return null
}

// The printed page number, from the running line. The heuristic, in two steps:
//
// 1. Candidate: a number of 1 to 5 digits that is the whole first or last token of the line and
//    sits right next to the title ("1642 BULLETIN OFFICIEL …", "… الجريدة الرسمية 5346"). The issue
//    number and the dates sit elsewhere in the line, so they are never taken. Many Arabic issues
//    set the header's digits in a font whose text mapping is broken, which yields fragments such
//    as "441 86", "( 9 ( 3" or "29(": a fragment split from the title by other tokens is refused.
// 2. Confirmation: a candidate is kept only when the page before or after has a candidate that
//    continues it (n - 1 on the page before, n + 1 on the page after). Fragments that pass step 1
//    by chance ("29", "299" on neighbouring pages) do not continue each other.
//
// Pages bound out of order still confirm each other within each run of pages, and the number is
// recorded per page, so no constant offset is assumed. Anything unconfirmed is null.
function printedNumbers(lines: (string | undefined)[]): (number | null)[] {
    const candidates = lines.map((line) => {
        const match = line && (LEADING.exec(line) ?? TRAILING.exec(line))
        return match ? Number(match[1]) : null
    })
    return candidates.map((value, at) => {
        if (value === null || value <= 0) return null
        const before = candidates[at - 1]
        const after = candidates[at + 1]
        return before === value - 1 || after === value + 1 ? value : null
    })
}

export function inspect(read: PdfPage[], edition: Edition): Inspection {
    const lines = read.map(runningLine)
    const printed = printedNumbers(lines.map((line) => line?.normalized))
    const pages = read.map((page, at) => {
        const count = words(page.text)
        return {
            index: page.index,
            words: count,
            image: count < IMAGE_WORDS,
            printed: printed[at] ?? null,
            header: lines[at]?.text.slice(0, 200) ?? null,
        }
    })

    const images = pages.filter((page) => page.image).length
    const layer = images === 0 ? "text" : images === pages.length ? "scan" : "mixed"

    // Found anywhere in the first pages: true. Not found: false, unless the cover (where the
    // index starts) cannot be read, in which case it cannot be told: null.
    const opening = read.slice(0, INDEX_PAGES).map((page) => normalize(page.text))
    const readable = !pages[0]!.image && READABLE[languageOf(edition)].test(opening[0]!)
    const hasIndex = opening.some((text) => INDEX.test(text)) ? true : readable ? false : null

    return { pages, layer, hasIndex }
}

// "+1640 ×3, +1652 ×9": the printed-minus-PDF offsets found, in page order, for the log.
function offsets(pages: Inspection["pages"]): string {
    const runs: { offset: number; count: number }[] = []
    for (const page of pages) {
        if (page.printed === null) continue
        const offset = page.printed - page.index
        const last = runs.at(-1)
        if (last?.offset === offset) last.count++
        else runs.push({ offset, count: 1 })
    }
    return runs.map((run) => `${run.offset >= 0 ? "+" : ""}${run.offset} ×${run.count}`).join(", ") || "none"
}

// Inspects one issue's PDF and records the outcome on the issue (one opening of the PDF).
export async function inspectIssue(language: Edition, number: string): Promise<void> {
    const where = { language_number: { language, number } }
    const target = key(language, number)
    try {
        if (!(await exists(target))) {
            // The archive pass owns the PDF: queue it again (its state said stored, or the
            // object was never there).
            await db.issue.update({ where, data: { inspectionState: "waiting", archiveState: "pending" } })
            console.log(`inspection: ${target}: not in R2, waiting for the archive pass`)
            return
        }

        const started = Date.now()
        const reading = await readText(target)
        const { pages, layer, hasIndex } = inspect(reading.pages, language)
        await db.$transaction(async (tx) => {
            // The issue row first: two inspection processes on one issue (a manual run beside
            // the scheduled one) would otherwise both delete the pages and race on creating them
            // (Page_pkey).
            await tx.$queryRaw`SELECT 1 FROM "Issue" WHERE language = ${language} AND number = ${number} FOR UPDATE`
            await tx.page.deleteMany({ where: { language, number } })
            await tx.page.createMany({ data: pages.map((page) => ({ language, number, ...page })) })
            await tx.issue.update({
                where,
                data: {
                    inspectionState: "ok",
                    inspectionError: null,
                    pages: pages.length,
                    layer,
                    hasIndex,
                    inspectedAt: new Date(),
                    // The pages are new: their text layer is to be read again.
                    readingState: "pending",
                    readingAttempts: 0,
                    readingError: null,
                },
            })
        })

        const printed = pages.filter((page) => page.printed !== null).length
        console.log(
            `inspection: ${target}: ${pages.length} pages, ${layer}, index ${hasIndex ?? "unknown"}, ` +
                `printed numbers on ${printed} (offsets ${offsets(pages)}); ` +
                `${reading.mode} read, ${reading.fetched} of ${reading.size} bytes in ${reading.requests} ` +
                `request(s), ${Date.now() - started} ms`,
        )
    } catch (error) {
        console.error(`inspection: ${target}: ${(error as Error).message}`)
        await db.issue.update({
            where,
            data: {
                inspectionState: "error",
                inspectionAttempts: { increment: 1 },
                inspectionError: String(error).slice(0, 200),
            },
        })
    }
}

async function batch(): Promise<number> {
    const issues = await db.issue.findMany({
        where: {
            OR: [
                { inspectionState: "pending" },
                { inspectionState: "error", inspectionAttempts: { lt: MAX_ATTEMPTS } },
            ],
        },
        orderBy: [{ priority: "desc" }, { date: "desc" }],
        take: BATCH,
        select: { language: true, number: true },
    })

    for (const { language, number } of issues) await inspectIssue(language as Edition, number)
    return issues.length
}

// Run as a stage only when started directly, so `inspect` can be imported to try it on a file.
if (import.meta.main) {
    const named = targets()
    if (named.length) for (const { language, number } of named) await inspectIssue(language, number)
    else await runStage("INSPECTION", batch)
    await db.$disconnect()
}
