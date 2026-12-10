// Source: the jurisprudence of the Cour de cassation published by juriscassation.cspj.ma, the
// case-law portal of the Conseil supérieur du pouvoir judiciaire (cspj.ma). The court's
// administrative chamber is part of that case law; the administrative courts' own decisions
// are on the courts' portal (sources/mahakim.ma), since no distinct administrative-judiciary
// decision site exists that this vantage can read (justice.gov.ma serves only institutional
// pages for the tribunaux administratifs and cours administratives d'appel).
//
// DEFERRED: juriscassation.cspj.ma resolves but never accepts a connection, so no route has
// been read live: this pass probes the portal, states the blocker, and exits 0 ("deferred").
//
// Probe history (2026-12-10, GET-only, never defeated):
//
//   juriscassation.cspj.ma                          resolves: 81.192.6.147; TCP 80 and 443 time out
//   https://juriscassation.cspj.ma/                  connection timeout, no HTTP answer
//   www.cspj.ma (81.192.6.158), cspj.ma (81.192.10.22)   the same: TCP 80 and 443 time out
//
// The hosts sit in 81.192/16 like sgg.gov.ma (81.192.52.221), which answers, so the range is
// not blocked as a whole: these hosts either filter this vantage or are offline. From here
// the two cannot be told apart.
//
// The routes the portal serves, from the Wayback Machine's index of it (probed 2026-12-10):
//   /fr/Decisions/RechercheDecisionsFr            decision search
//   /fr/ArretAppels/SearchArretAppel              appeal rulings
//   /fr/ArretElementaires/SearchArretElementaire  elementary rulings
//   /Etudes/SearchEtudeFront                     studies
//   /Commentaires/ArretsWithComments             commented rulings
// (each has /ar and /en variants; the French ones are listed, the others would list the same
// files under other titles). They are re-mapped against the live site when it answers.
//
//   bun run sources/cspj.ma/index.ts
import { decod, done, reconcile, stripLine, type Listed } from "../shared/regulators"
import { PORTAL, SITE } from "./portal"

const UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

// The listing pages to walk once the portal answers: from the Wayback Machine's index (see the
// header). Nothing here has been read live: re-map it against the real portal before trusting it.
const LISTINGS: { path: string; section: string }[] = [
    { path: "/fr/Decisions/RechercheDecisionsFr", section: "decisions" },
    { path: "/fr/ArretAppels/SearchArretAppel", section: "arrets-appel" },
    { path: "/fr/ArretElementaires/SearchArretElementaire", section: "arrets-elementaires" },
    { path: "/Etudes/SearchEtudeFront", section: "etudes" },
    { path: "/Commentaires/ArretsWithComments", section: "commentaires" },
]

interface Page {
    status: number
    body: string
}

async function get(url: string): Promise<Page> {
    const response = await fetch(url, {
        headers: {
            accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "accept-language": "fr,fr-FR;q=0.9,ar;q=0.8,en;q=0.7",
            "user-agent": UA,
        },
        signal: AbortSignal.timeout(60_000),
    })
    return { status: response.status, body: await response.text() }
}

// Every anchor of a listing page that points at a PDF: the file's path is the document's id,
// the anchor's text its title. Generic on purpose: no live page has been readable, so nothing
// more specific is claimed than "the documents are the PDFs the page links".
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
            `regulators ${PORTAL}: deferred: the portal answers, but no listing route has ever been readable ` +
                `from this vantage; map it before walking it (see this file's header)`,
        )
        return 0
    }
    await reconcile(PORTAL, listed)
    return 0
})
