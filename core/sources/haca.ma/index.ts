// Source: the documents www.haca.ma publishes as files, reconciled with the stored
// RegulatorDocument rows (shared/regulators: new ones created, changed entries flagged).
// The site is Drupal, like ammc.ma: a listing page's main region carries PDF links, its
// section index links the leaf lists (/fr/node/N) that carry them, and a pager adds
// ?page=N links. The pass walks each PAGES listing (portal.ts) that way. Running it twice is
// harmless. The `haca.ma` DAG (pipeline/dags/haca.ma.yaml) runs it nightly, then archives the
// PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/haca.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { PAGES, PORTAL, SITE, type Listing } from "./portal"

// robots.txt asks Crawl-delay: 10 (portal.ts): one request at a time, a pause between them.
// HACA_PACE_MS overrides it for a local run.
const PACE_MS = Number(process.env.HACA_PACE_MS ?? 10_000)

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, PACE_MS))

// One request, then the pause that keeps the pass polite.
async function get(url: string): Promise<string> {
    const body = await fetchBody(url)
    await pause()
    return body
}

// The page's main region: the theme keeps the content in <main>, the navigation and the
// "latest publications" sidebar (which carries unrelated PDFs on every page) outside it.
function mainOf(html: string): string {
    return html.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? ""
}

interface Parsed {
    listed: Listed[]
    nodes: string[] // the leaf lists the content links (/fr/node/N)
    lastPage: number // the pager's last page, 0 when the page does not page
}

// One page of one listing: every PDF link of its content as a document (the anchor's text is
// its title; the file's name when the anchor has none), the node links to follow, and the
// pager's extent. The same file is often linked twice (an image link and a text link, a raw
// and a percent-encoded path): they decode to one id, and the longer title is kept.
function parse(html: string, section: string): Parsed {
    const main = mainOf(html)
    if (!main) console.warn(`regulators ${PORTAL}: no <main> region; nothing read from the page`)

    const byId = new Map<string, Listed>()
    for (const anchor of main.matchAll(/<a\s[^>]*href="([^"]+?\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const url = address(anchor[1]!)
        const id = decod(url.pathname)
        const title = stripLine(anchor[2]!) || nameOf(id)
        const entry: Listed = { id, title, section, url: url.toString() }
        const previous = byId.get(id)
        if (!previous || entry.title.length > previous.title.length) byId.set(id, entry)
    }

    const nodes = [...new Set([...main.matchAll(/href="(?:https?:\/\/www\.haca\.ma)?(\/fr\/node\/\d+\/?)"/g)].map((match) => match[1]!))]

    const pages = [...main.matchAll(/[?&](?:amp;)?page=(\d+)/g)].map((match) => Number(match[1]))
    return { listed: [...byId.values()], nodes, lastPage: pages.length ? Math.max(...pages) : 0 }
}

function nameOf(id: string): string {
    return id.split("/").at(-1)!.replace(/\.pdf$/i, "")
}

// The file's address, absolute. The site's older listings link the same files as
// http://www.haca.ma/...: port 80 no longer answers (portal.ts), so haca.ma links are read
// over https.
function address(raw: string): URL {
    const url = new URL(raw, SITE)
    if (url.hostname === "haca.ma" || url.hostname.endsWith(".haca.ma")) url.protocol = "https:"
    return url
}

// One listing: its first page, the leaf lists it links (one level down, each once), then the
// rest of its pages. Page 0's pager names the last page.
async function walk(listing: Listing): Promise<Listed[]> {
    const base = new URL(listing.path, SITE)
    const entries = new Map<string, Listed>()
    let duplicates = 0
    const keep = (listed: Listed[]) => {
        for (const entry of listed) {
            if (entries.has(entry.id)) duplicates++
            else entries.set(entry.id, entry)
        }
    }

    const first = parse(await get(base.toString()), listing.section)
    keep(first.listed)
    for (const node of first.nodes) {
        keep(parse(await get(new URL(node, SITE).toString()), listing.section).listed)
        console.log(`regulators ${PORTAL}: ${listing.section} ${node} read`)
    }
    for (let page = 1; page <= first.lastPage; page++) {
        const url = new URL(base)
        url.searchParams.set("page", String(page))
        keep(parse(await get(url.toString()), listing.section).listed)
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page} read`)
    }

    console.log(`regulators ${PORTAL}: ${listing.section} ${entries.size} documents, ${duplicates} duplicate links collapsed`)
    return [...entries.values()]
}

await done(PORTAL, async () => {
    // The same file can be listed under two sections (a normative decision also in the
    // decisions listing, a report on two pages): the first listing keeps it.
    const listed = new Map<string, Listed>()
    let duplicates = 0
    for (const listing of PAGES) {
        for (const entry of await walk(listing)) {
            if (listed.has(entry.id)) duplicates++
            else listed.set(entry.id, entry)
        }
    }
    if (duplicates) console.log(`regulators ${PORTAL}: ${duplicates} documents listed under more than one section; kept once`)
    await reconcile(PORTAL, [...listed.values()])
    return 0
})
