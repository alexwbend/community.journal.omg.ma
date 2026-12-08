// Source: the legislative works of مجلس النواب (the lower house) as www.chambredesrepresentants.ma
// lists them, in the pipeline's own shape (services/parliament): the listing pass walks the
// house's listings page by page — the archive search (أرشيف-التشريع, every legislative text of
// every legislature it holds) and the current lists (مشاريع القوانين, مقترحات القوانين and
// their siblings) — reconciling the works they list into the corpus. Every work's own page
// (النصوص-التشريعية/<slug>) carries its documents: the versions of the text as it was tabled,
// referred, amended and adopted, and the committee reports on it — one fetch per work, because
// documents appear on a work's page without its card moving (a committee amended text, an
// updated report). A work whose page fails is skipped with a log (the pass continues; the next
// pass reads it again), a listing page that fails stops the pass, and the cursor (this source's
// Cursor row) remembers the last committed page so a rerun resumes there. The archive pass
// (archive.ts) then keeps every document in R2. Running a pass twice is harmless.
//
//   bun run sources/chambredesrepresentants.ma/index.ts [--page <n>]
//
// --page walks only that page of every listing, whatever the cursor: for a quick look, or to
// retry one page by hand.
import db from "../../services/database"
import {
    absolute,
    cursorOf,
    fetchText,
    isDocumentUrl,
    moveTo,
    parseArabicDate,
    parseIsoDate,
    readingOf,
    reconcile,
    textOf,
    workKindOf,
    workNumberOf,
    type Document,
    type ListedWork,
    type WorkWithDocuments,
} from "../../services/parliament"

const SITE = "https://www.chambredesrepresentants.ma"
const SOURCE = "chambredesrepresentants.ma"
// Documents are fetched as the cards are read, three works at a time: the full archive holds
// over three thousand works, and the house's pages answer in a few hundred milliseconds each.
const CRAWL = Number(process.env.PARLIAMENT_LISTING_CONCURRENCY ?? 3)

// The listings of the walk, in walk order: the archive search first (every text of every
// legislature it holds, with the current legislature's own works), the current lists after —
// anything the archive lags behind shows there.
const LISTS = [
    { id: "archive", path: "ar/التشريع/أرشيف-التشريع" },
    { id: "projects", path: "ar/التشريع/مشاريع-القوانين" },
    { id: "proposals", path: "ar/التشريع/لائحة-مقترحات-القوانين" },
    { id: "organic-proposals", path: "ar/التشريع/لائحة-مقترحات-القوانين-التنظيمية" },
    { id: "organic-projects", path: "ar/التشريع/النصوص-قيد-الدرس-باللجان/مشروع-قانون-تنظيمي" },
    { id: "decree-bills", path: "ar/التشريع/النصوص-قيد-الدرس-باللجان/مشروع-مرسوم-بقانون" },
    { id: "adopted", path: "ar/التشريع/النصوص-التي-صادق-عليها-مجلس-النواب" },
] as const

// The cursor's encoding of where the walk stands: `list × 1000000 + page` is the NEXT page to
// walk after the last committed one; 0 means the last pass completed, and the next starts from
// the top.
const position = (list: number, page: number) => BigInt(list * 1_000_000 + page)

// A card of one listing: the house publishes its legislative texts as cards — a status banner
// (قيد الدرس, صادق عليه), a title, and the link to the work's own page.
interface Card {
    state: string | null
    title: string
    url: string
}

function parseCards(html: string): Card[] {
    const cards: Card[] = []
    for (const chunk of html.split('<div class="f-item">').slice(1)) {
        const anchor = chunk.match(/<a href="([^"]+)"/)
        const state = chunk.match(/<div class="loi-header">(?:\s*<img[^>]*>)?\s*([^<]*)/)
        const title = chunk.match(/<p>([^<]+)<\/p>/)
        if (!anchor || !title) continue
        cards.push({ state: textOf(state?.[1] ?? ""), title: textOf(title[1]!), url: absolute(anchor[1]!, SITE) })
    }
    return cards
}

// The documents of a work, read from its own page: the houses' text pages are readings
// (القراءة الاولى, القراءة الثانية) of blocks — the bureau that tabled the text, the committee
// it was referred to, the plenary that adopted it — and the links of a block are its documents,
// labelled as the page labels them ("النص كما أودع بمكتب المجلس", "تقرير اللجنة"). A block's
// own prose dates its acts; its links carry the first such date, and stay undated when the
// block carries none (the pages date the readings, not the reports).
function parseWorkPage(html: string): Document[] {
    const start = html.indexOf('<h1 class="section-title title-global">')
    if (start < 0) return []
    const body = html.slice(start)
    const documents: Document[] = []
    for (const section of body.split(/(?=<h4 class="section-title">)/)) {
        const reading = section.match(/<h4 class="section-title">(.*?)<\/h4>/)?.[1]
        for (const block of section.split(/(?=<div class="dp-block)/).slice(1)) {
            const date = firstDateOf(block)
            for (const anchor of block.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/gs)) {
                const url = new URL(anchor[1]!, SITE)
                const label = textOf(anchor[2]!)
                if (!label || !isDocumentUrl(url)) continue
                documents.push({ reading: reading ? readingOf(textOf(reading)) : null, label, url: url.toString(), date })
            }
        }
    }
    return documents
}

function firstDateOf(html: string): Date | null {
    return parseIsoDate(textOf(html)) ?? parseArabicDate(textOf(html))
}

// One work of a card, with its own page's documents. The number the title carries when it
// names one ("النصوص التشريعية" carry li n numbers, "مشروع قانون رقم 60.26"), else the work
// page's own path — the house's unique name for the text. A work whose own page failed to load
// keeps its card's entry and no documents, with the failure logged; the next pass retakes it.
async function entryOf(card: Card): Promise<WorkWithDocuments> {
    const slug = decodeURIComponent(new URL(card.url).pathname).split("/").filter(Boolean).pop()!
    const work: ListedWork = {
        number: workNumberOf(card.title) ?? slug,
        kind: workKindOf(card.title) ?? "bill",
        title: card.title,
        url: card.url,
        state: card.state,
        session: null,
        approvedAt: null,
    }
    const html = await fetchText(card.url, 3, SOURCE).catch((error) => {
        console.error(`${SOURCE}: ${card.url}: ${(error as Error).message}`)
        return null
    })
    return { work, documents: html === null ? [] : parseWorkPage(html) }
}

// One page's cards all come home before the pass reconciles the page (pool, below), so the same
// pass always allocates the same document positions.
async function pool<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = []
    let next = 0
    const worker = async () => {
        while (next < items.length) results.push(await task(items[next++]!))
    }
    await Promise.all(Array.from({ length: Math.min(CRAWL, items.length) }, worker))
    return results
}

const requested = process.argv.includes("--page") ? Number(process.argv[process.argv.indexOf("--page") + 1]) : null
let failed = false
const cursor = await cursorOf(SOURCE)
// A rerun resumes where the cursor stands (it names the next page to walk): the listings before
// its listing were committed by the interrupted pass; the next pass that completes starts from
// the top again.
const [resumeList, resumePage] = requested !== null ? [null, null] : [Number(cursor / 1_000_000n), Number(cursor % 1_000_000n)]

for (const [list, listing] of LISTS.entries()) {
    if (resumeList !== null && list < resumeList) continue // committed by the interrupted pass
    for (let page = requested ?? (list === resumeList ? resumePage : 0); ; page++) {
        try {
            const html = await fetchText(`${SITE}/${listing.path}?page=${page}`, 3, SOURCE)
            // The archive lists a text's card twice at times (the same page, the same
            // documents): one work page read once — and reconcile (services/parliament) still
            // merges whatever a listing repeats under different pages.
            const cards = [...new Map(parseCards(html).map((card) => [card.url, card])).values()]
            if (cards.length === 0 && page > 0) break // the listing ended
            const entries = await pool(cards, entryOf)
            const summary = await reconcile(SOURCE, entries)
            console.log(
                `${SOURCE} ${listing.id} page ${page}: ${entries.length} works — ` +
                    `${summary.works.created} new, ${summary.works.updated} changed, ${summary.works.seen} unchanged; ` +
                    `${summary.documents.created} new documents, ${summary.documents.seen} unchanged`,
            )
            if (requested === null) await moveTo(SOURCE, position(list, page + 1))
        } catch (error) {
            failed = true
            console.error(`${SOURCE}: ${listing.id} page ${page}: ${(error as Error).message}`)
            break
        }
        if (requested !== null && page >= requested) break
    }
    if (failed) break
}

// The pass completed every listing: the next pass starts from the top; otherwise the cursor
// keeps the last committed page for the rerun.
if (!failed && requested === null) await moveTo(SOURCE, 0n)
else if (failed) console.error(`${SOURCE}: listing pass failed; resume from the cursor`)
await db.$disconnect()
process.exit(failed ? 1 : 0)
