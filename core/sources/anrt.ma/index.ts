// Source: the regulatory documents www.anrt.ma's /reglementation pages list as PDF files
// (portal.ts records the reachability of this vantage and the listings). The pass walks every
// listing once, reads each row's own title and its file, and reconciles the result with the
// stored rows (shared/regulators: new ones created, changed entries flagged). Running it
// twice is harmless. The `anrt.ma` DAG (pipeline/dags/anrt.ma.yaml) runs it nightly, then
// archives the PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/anrt.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

// One page of one listing as the site prints it: a Drupal view (block_documentation) whose
// rows sit under .view-content, each with the document's title in a `views-field-body`
// paragraph and its file as a `type="application/pdf"` anchor to /sites/default/files/. The
// view's introductory paragraph uses the same body field with no file: a segment without a
// file field is not a document row. A pager adds `?page=N` links for every page but the
// first; the last of them is the last page.
function parse(html: string, section: string): { rows: Listed[]; lastPage: number } {
    const rows: Listed[] = []
    const segments = html.split(/(?=<div class="views-field views-field-body">)/)
    for (const segment of segments.slice(1)) {
        const next = segment.indexOf('<div class="views-field views-field-body">', 10)
        const row = next < 0 ? segment : segment.slice(0, next)
        const file = row.indexOf('<div class="views-field views-field-field-fichier-documentation">')
        if (file < 0) continue
        const title = stripLine(row.slice(row.indexOf('views-field-body">') + 'views-field-body">'.length, file))
        const anchors = [...row.slice(file).matchAll(/<a href="(\/sites\/default\/files\/[^"]+?\.pdf[^"]*)"/gi)]
        if (anchors.length === 0) continue
        if (!title) {
            console.warn(`regulators ${PORTAL}: a row without a name on ${section}; skipped`)
            continue
        }
        for (const anchor of anchors) {
            const path = anchor[1]!
            rows.push({ id: decod(path), title, section, url: new URL(path, SITE).toString() })
        }
    }
    const pages = [...html.matchAll(/(?:\?|&(?:amp;)?)page=(\d+)/g)].map((match) => Number(match[1]))
    return { rows, lastPage: pages.length ? Math.max(...pages) : 0 }
}

// The pages of one listing: page 0 first (its pager names the last one), then the rest.
async function walk(listing: Listing): Promise<Listed[]> {
    const url = new URL(listing.path, SITE)
    const listed: Listed[] = []
    let { rows, lastPage } = parse(await fetchBody(url.toString()), listing.section)
    listed.push(...rows)
    for (let page = 1; page <= lastPage; page++) {
        const pageUrl = new URL(url)
        pageUrl.searchParams.set("page", String(page))
        ;({ rows } = parse(await fetchBody(pageUrl.toString()), listing.section))
        listed.push(...rows)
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
