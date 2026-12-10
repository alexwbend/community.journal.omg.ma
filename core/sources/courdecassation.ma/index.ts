// Source: the decisions of the Cour de cassation (محكمة النقض), Morocco's supreme court, as
// www.courdecassation.ma publishes them.
//
// DEFERRED: no listing pass can be written from this vantage yet. The host resolves but never
// accepts a connection, so no listing route, pagination or document shape has been seen live:
// this pass probes the site, states the blocker, and exits 0 ("deferred") until a route
// answers. Nothing is guessed from the archive.
//
// Probe history (2026-12-10, GET-only, never defeated):
//
//   www.courdecassation.ma                          resolves: 81.192.4.178 (public) and
//                                                    192.168.2.2 (a private address, published
//                                                    by mistake); TCP 80 and 443 both time out
//   http:// and https://www.courdecassation.ma/     connection timeout, no HTTP answer
//   http://81.192.4.178/ with Host: www.courdecassation.ma   connection timeout
//   courdecassation.ma (apex)                       no address record (mail only)
//   courdecassation.gov.ma                          no DNS record
//   juriscassation.cspj.ma (81.192.6.147), www.cspj.ma (81.192.6.158), cspj.ma (81.192.10.22)
//                                                   resolve, but TCP 80 and 443 time out too
//                                                   (the case-law portal, sources/cspj.ma)
//
// The hosts sit in 81.192/16 like sgg.gov.ma (81.192.52.221), which answers, so the range is
// not blocked as a whole: these hosts either filter this vantage (a geo-fence, as bam.ma's
// zone has) or are offline. From here the two cannot be told apart, and nothing is retried
// with other tricks.
//
// When the site answers, the listing is the archive it exposes: the Wayback Machine's index of
// the site (probed 2026-12-10) shows its ASP.NET pages /ar/Archive.aspx and the decision pages
// /ar/Detail_flash_Ar.aspx?num=N. LISTINGS is re-mapped against the live site first, then
// walked. The document links are read generically (anchors to PDF files), so a decision served
// as an HTML page needs the parser re-shaped against the real markup.
//
//   bun run sources/courdecassation.ma/index.ts
import { decod, done, reconcile, stripLine, type Listed } from "../shared/regulators"
import { PORTAL, SITE } from "./portal"

const UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

// The listing pages to walk once the site answers: the archived site's decision archive, from
// the Wayback Machine's index (see the header). Nothing here has been read live: re-map it
// against the real site before trusting it.
const LISTINGS: { path: string; section: string }[] = [{ path: "/ar/Archive.aspx", section: "archive" }]

interface Page {
    status: number
    body: string
}

// One GET with a browser's headers and a bounded wait: the site is slow when it answers at all.
async function get(url: string): Promise<Page> {
    const response = await fetch(url, {
        headers: {
            accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "accept-language": "ar,fr;q=0.9,en;q=0.8",
            "user-agent": UA,
        },
        signal: AbortSignal.timeout(60_000),
    })
    return { status: response.status, body: await response.text() }
}

// Every anchor of a listing page that points at a PDF: the file's path is the document's id,
// the anchor's text its title. Generic on purpose: no live page has been readable, so nothing
// more specific is claimed than "the decisions are the PDFs the page links".
function parse(section: string, html: string): Listed[] {
    const listed: Listed[] = []
    for (const anchor of html.matchAll(/<a\s[^>]*?href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const path = anchor[1]!
        const title = stripLine(anchor[2]!)
        if (!title) {
            console.warn(`regulators ${PORTAL}: ${path} has no name on ${section}; skipped`)
            continue
        }
        const url = new URL(path.replaceAll("&amp;", "&"), SITE)
        listed.push({ id: decod(url.pathname), title, section, url: url.toString() })
    }
    return listed
}

await done(PORTAL, async () => {
    let home: Page
    try {
        home = await get(SITE)
    } catch (error) {
        console.log(
            `regulators ${PORTAL}: deferred: ${SITE} is unreachable (${(error as Error).message}); ` +
                `the blocker is stated in this file's header`,
        )
        return 0
    }
    if (home.status !== 200) {
        console.log(`regulators ${PORTAL}: deferred: ${SITE} answers ${home.status}; the blocker is stated in this file's header`)
        return 0
    }

    const listed: Listed[] = []
    for (const listing of LISTINGS) {
        const page = await get(new URL(listing.path, SITE).toString())
        if (page.status === 404) {
            console.warn(`regulators ${PORTAL}: ${listing.path} does not answer (404); is the listing still there?`)
            continue
        }
        if (page.status !== 200) throw new Error(`${listing.path}: ${page.status}`)
        listed.push(...parse(listing.section, page.body))
        console.log(`regulators ${PORTAL}: ${listing.section} read`)
    }

    if (listed.length === 0) {
        console.log(
            `regulators ${PORTAL}: deferred: the site answers, but no listing route has ever been readable ` +
                `from this vantage; map it before walking it (see this file's header)`,
        )
        return 0
    }
    await reconcile(PORTAL, listed)
    return 0
})
