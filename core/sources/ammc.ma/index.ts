// Source: the documents www.ammc.ma lists — every circular (both states the site keeps: en
// vigueur, abrogée) and every decision (its seven categories) — reconciled with the stored
// rows (shared/regulators: new ones created, changed entries flagged). Running it twice is
// harmless. The `regulators` DAG (pipeline/dags/regulators.yaml) runs it daily, then archives
// the files (archive.ts).
//
//   bun run sources/ammc.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

// One page of one listing as the site prints it: a Drupal view whose rows are
// `li.actualites-row` — the entry's title in the `views-field-title` field, a date in a
// `time[datetime]` when the view carries one, and the document itself as a
// `type="application/pdf"` link to a file under /sites/default/files/. A pager adds
// `?page=N` links for every page but the first; the last of them is the last page.
function parse(html: string): { rows: Listed[]; lastPage: number } {
    const rows: Listed[] = []
    const segments = html.split(/(?=<li class="actualites-row">)/)
    for (const segment of segments) {
        if (!segment.startsWith('<li class="actualites-row">')) continue
        const row = segment.slice(0, segment.indexOf("</li>") + 5)
        const title = stripLine(row.match(/views-field-title"><span class="field-content">([\s\S]*?)<\/span>/)?.at(1) ?? "")
        const datetime = row.match(/<time datetime="([^"]+)"/)?.at(1)
        const path = row.match(/<a href="(\/sites\/default\/files\/[^"]+)"[\s\S]{0,200}?type="application\/pdf"/)?.at(1)
        if (!title || !path) {
            console.warn(`regulators ${PORTAL}: a row without a document or a name; skipped`)
            continue
        }
        rows.push({ id: decod(path), title, date: datetime ? new Date(datetime) : undefined, url: new URL(path, SITE).toString() })
    }
    const pages = [...html.matchAll(/(?:\?|&(?:amp;)?)page=(\d+)/g)].map((match) => Number(match[1]))
    return { rows, lastPage: pages.length ? Math.max(...pages) : 0 }
}

// The pages of one listing: page 0 first (its pager names the last one), then the rest.
async function walk(listing: Listing): Promise<Listed[]> {
    const url = new URL(listing.path, SITE)
    for (const [name, value] of Object.entries(listing.query ?? {})) url.searchParams.set(name, value)

    const listed: Listed[] = []
    let { rows, lastPage } = parse(await fetchBody(url.toString()))
    for (const row of rows) listed.push({ ...row, section: listing.section })
    for (let page = 1; page <= lastPage; page++) {
        const pageUrl = new URL(url)
        pageUrl.searchParams.set("page", String(page))
        ;({ rows } = parse(await fetchBody(pageUrl.toString())))
        for (const row of rows) listed.push({ ...row, section: listing.section })
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page} read`)
    }
    console.log(`regulators ${PORTAL}: ${listing.section} ${listed.length} documents, ${lastPage + 1} page(s)`)
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    for (const listing of LISTINGS) listed.push(...(await walk(listing)))
    await reconcile(PORTAL, listed)
    return 0
})
