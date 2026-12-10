// Source: the regulation texts www.acaps.ma lists as files, in the six publication types of
// its French and Arabic regulation listings (portal.ts records the probe counts, and why both
// language listings are walked: they are not mirrors). Each card of a listing is one file: the
// anchor to /sites/default/files/..., its h3 as the document's title, its <time> as the date,
// and the badge type the listing section the card was read under. The pass reads every
// listing's pages (the Drupal pager is `page=,N`), then reconciles the result with the stored
// rows (shared/regulators: new ones created, changed entries flagged). Running it twice is
// harmless. The `acaps.ma` DAG (pipeline/dags/acaps.ma.yaml) runs it daily, then archives the
// PDFs (archive.ts) and reads them (texts.ts).
//
//   bun run sources/acaps.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

// One card of a regulation listing: `<a href="/sites/default/files/…" … class="card">` around
// a body whose h3 is the title and whose <time datetime="…"> is the publication date.
function parse(html: string, section: string): Listed[] {
    const listed: Listed[] = []
    const cards = /<a\s[^>]*?href="(\/sites\/default\/files\/[^"]+)"[^>]*?class="card[^"]*"[^>]*>([\s\S]*?)<\/a>/gi
    for (const card of html.matchAll(cards)) {
        const path = card[1]!
        const body = card[2]!
        const title = stripLine(body.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? "")
        if (!title) {
            console.warn(`regulators ${PORTAL}: ${path} has no name on ${section}; skipped`)
            continue
        }
        const datetime = body.match(/<time datetime="([^"]+)"/)?.[1]
        listed.push({ id: decod(path), title, section, date: datetime ? new Date(datetime) : undefined, url: new URL(path, SITE).toString() })
    }
    return listed
}

// The last page of a listing's pager: Drupal writes it `page=,N` (the comma encoded `%2C`).
function lastPage(html: string): number {
    const pages = [...html.matchAll(/[?&](?:amp;)?page=(?:%2C|,)?(\d+)/g)].map((match) => Number(match[1]))
    return pages.length ? Math.max(...pages) : 0
}

// Every page of one listing: page 0 is the path itself, the rest are the pager's pages.
async function walk(listing: Listing): Promise<Listed[]> {
    const url = new URL(listing.path, SITE)
    const listed: Listed[] = []
    for (let page = 0; ; page++) {
        const html = await fetchBody(url.toString())
        listed.push(...parse(html, listing.section))
        const last = lastPage(html)
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page} read (last ${last})`)
        if (page >= last) break
        url.searchParams.set("page", `,${page + 1}`)
    }
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    for (const listing of LISTINGS) listed.push(...(await walk(listing)))
    await reconcile(PORTAL, listed)
    return 0
})
