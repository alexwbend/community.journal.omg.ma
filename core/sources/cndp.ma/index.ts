// Source: the deliberations (decisions and avis) www.cndp.ma's Délibérations tabs list as PDF
// files, reconciled with the stored rows (shared/regulators: new ones created, changed entries
// flagged). Running it twice is harmless. The `cndp.ma` DAG (pipeline/dags/cndp.ma.yaml) runs
// it daily, then archives the PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/cndp.ma/index.ts
import { fold } from "../../services/regulators/fold"
import { decod, done, fetchBody, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

const MONTHS: Record<string, number> = {
    janvier: 1,
    fevrier: 2,
    mars: 3,
    avril: 4,
    mai: 5,
    juin: 6,
    juillet: 7,
    aout: 8,
    septembre: 9,
    octobre: 10,
    novembre: 11,
    decembre: 12,
}

// The date a row's words carry: "17/03/2023", "23/10/26", "29 juillet 2020". A two-digit year is
// read as 20yy below 80 (POSIX's rule). The listing writes the date in its description, not in a
// field of its own: a row whose words carry none stays undated.
function dateOf(text: string): Date | undefined {
    const numeric = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\b/)
    if (numeric) return utc(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]))
    const short = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{2})\b/)
    if (short) {
        const year = Number(short[3])
        return utc(year < 80 ? 2000 + year : 1900 + year, Number(short[2]), Number(short[1]))
    }
    const written = text.match(/(\d{1,2})\s+(\p{L}+)\s+(\d{4})\b/u)
    if (!written) return undefined
    const month = MONTHS[fold(written[2]!)]
    return month ? utc(Number(written[3]), month, Number(written[1])) : undefined
}

function utc(year: number, month: number, day: number): Date {
    return new Date(Date.UTC(year, month - 1, day))
}

// One page of a JetEngine grid: each row is a `jet-listing-grid__item` block whose h2 is the
// deliberation's short title, whose first non-empty field is its description (the date lives
// there), and whose first .pdf link is the document itself. The pager's rel="next" says another
// page follows.
function parse(section: string, html: string): { rows: Listed[]; next: boolean } {
    const rows: Listed[] = []
    const segments = html.split(/(?=<div class="jet-listing-grid__item jet-listing-dynamic-post-)/)
    for (const segment of segments.slice(1)) {
        const title = stripLine(segment.match(/<h2 class="jet-listing-dynamic-field__content"\s*>([\s\S]*?)<\/h2>/)?.[1] ?? "")
        const description = stripLine(
            [...segment.matchAll(/<div class="jet-listing-dynamic-field__content"\s*>([\s\S]*?)<\/div>/g)]
                .map((match) => match[1]!)
                .find((content) => stripLine(content)) ?? "",
        )
        const path = segment.match(/href="([^"]+\.pdf[^"]*)"/)?.[1]
        if (!title || !path) {
            console.warn(`regulators ${PORTAL}: a ${section} row without a document or a name; skipped`)
            continue
        }
        const url = new URL(path, SITE)
        rows.push({ id: decod(url.pathname), title, section, date: dateOf(`${title} ${description}`), url: url.toString() })
    }
    return { rows, next: html.includes('rel="next"') }
}

// One listing's pages: page 1 first, then every page the pager names, with a cap so a pager that
// never stops cannot loop the run.
async function walk(listing: Listing): Promise<Listed[]> {
    const listed: Listed[] = []
    for (let page = 1; ; page++) {
        const url = new URL(listing.path, SITE)
        for (const [name, value] of Object.entries(listing.query ?? {})) url.searchParams.set(name, value)
        if (page > 1) url.searchParams.set("pagenum", String(page))
        const { rows, next } = parse(listing.section, await fetchBody(url.toString()))
        listed.push(...rows)
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page} read (${rows.length} documents)`)
        if (!next) break
        if (page === 100) throw new Error(`${listing.section}: more than 100 pages; is the pager stuck?`)
    }
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    for (const listing of LISTINGS) listed.push(...(await walk(listing)))
    await reconcile(PORTAL, listed)
    return 0
})
