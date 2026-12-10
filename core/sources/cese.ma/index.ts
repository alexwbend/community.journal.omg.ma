// Source: the documents www.cese.ma publishes, as its documentation grids list them
// (portal.ts records the reachability of this vantage, the listing routes and the volumes).
// Each grid page lists the doc pages of one section; each doc page carries the document's PDF
// files. The pass walks every listing's pages once, opens each doc page, reads its PDF links,
// and reconciles the result with the stored rows (shared/regulators: new ones created,
// changed entries flagged). Running it twice is harmless. The `cese.ma` DAG
// (pipeline/dags/cese.ma.yaml) runs it nightly, then archives the PDFs (archive.ts) and reads
// their text (texts.ts).
//
//   bun run sources/cese.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

// One card of a documentation grid: the title anchor of the doc it lists.
//   <div class="uc_post_title"><a class="" href='https://www.cese.ma/docs/<slug>/' …>
const CARD = /<div class="uc_post_title">\s*<a[^>]*href='([^']+)'/g

// The grid's own pager data, which names every page:
//   querydata='{&quot;count_posts&quot;:6,&quot;total_posts&quot;:137,&quot;page&quot;:1,&quot;num_pages&quot;:23}'
function lastPage(html: string): number {
    return Number(html.match(/&quot;num_pages&quot;:(\d+)/)?.[1] ?? 1)
}

// One listing's pages: the doc page URLs its grids list, page 1 first, then every page the
// grid's data names. A grid can repeat the next page's first card at its bottom, so the URLs
// are kept once.
async function walk(listing: Listing): Promise<string[]> {
    const documents: string[] = []
    const seen = new Set<string>()
    for (let page = 1; ; page++) {
        const url = page === 1 ? new URL(listing.path, SITE) : new URL(`${listing.path}${page}/`, SITE)
        const html = await fetchBody(url.toString())
        let cards = 0
        for (const card of html.matchAll(CARD)) {
            const path = card[1]!
            if (seen.has(path)) continue
            seen.add(path)
            documents.push(path)
            cards++
        }
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page} read (${cards} documents)`)
        if (page >= lastPage(html)) break
        if (page === 100) throw new Error(`${listing.section}: more than 100 pages; is the pager stuck?`)
    }
    return documents
}

// The document's name: its page's h1 (the site's own title for it), with the anchor's label
// appended when the site gives one beyond a bare "Télécharger" ("Télécharger l'avis",
// "العربية", "English"…). Most files carry no label.
function titleOf(html: string, path: string): string {
    return stripLine(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "") || decod(new URL(path, SITE).pathname)
}

// Every PDF file of a doc page. A page links each file more than once (its image, then a
// labelled link): one entry per file, the labelled anchor winning.
function parseFiles(html: string, title: string, section: string): Listed[] {
    const anchors = /<a[^>]*href=['"]([^'"]+\.pdf[^'"]*)['"][^>]*>([\s\S]*?)<\/a>/gi
    const files = new Map<string, { url: string; label: string }>()
    for (const anchor of html.matchAll(anchors)) {
        const url = new URL(anchor[1]!, SITE)
        const id = decod(url.pathname)
        const label = stripLine(anchor[2]!)
        const previous = files.get(id)
        if (!previous || (!previous.label && label)) files.set(id, { url: url.toString(), label })
    }
    return [...files].map(([id, file]) => ({
        id,
        title: file.label && file.label !== "Télécharger" ? `${title} (${file.label})` : title,
        section,
        url: file.url,
    }))
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    const opened = new Set<string>()
    for (const listing of LISTINGS) {
        for (const path of await walk(listing)) {
            // A document belongs to several sections: its page is read once, under the first.
            if (opened.has(path)) continue
            opened.add(path)
            const html = await fetchBody(path)
            const files = parseFiles(html, titleOf(html, path), listing.section)
            if (files.length === 0) console.warn(`regulators ${PORTAL}: ${path} lists no PDF; skipped`)
            listed.push(...files)
        }
    }
    console.log(`regulators ${PORTAL}: ${opened.size} document pages, ${listed.length} files`)
    await reconcile(PORTAL, listed)
    return 0
})
