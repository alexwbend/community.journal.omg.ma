// Source: the decisions the cours d'appel and tribunaux publish on www.mahakim.ma, the courts'
// portal of the Ministry of Justice (بوابة محاكم).
//
// DEFERRED: every route of the portal answers an F5 BIG-IP JavaScript challenge (TSPD), so no
// listing route, pagination or document shape has been readable: this pass probes the portal,
// detects the challenge, and exits 0 ("deferred"). The challenge is never run: defeating a
// site's automation defense is out of scope.
//
// Probe history (2026-12-10, GET-only, never defeated):
//
//   www.mahakim.ma                                 resolves: 197.230.184.134, TCP 443 answers
//   /?Page=Acceuil                                 200, but the body is the TSPD challenge page
//                                                  (<APM_DO_NOT_TOUCH>, /TSPD/?type=18)
//   /robots.txt                                    the same challenge page
//
// No cookie is earned here and no script is executed. When the portal serves real HTML (an
// egress the F5 rule lets through), the pass reads the home page's PDF anchors; a page that
// lists no file yet is logged, not guessed at.
//
//   bun run sources/mahakim.ma/index.ts
import { decod, done, reconcile, stripLine, type Listed } from "../shared/regulators"
import { PORTAL, SITE } from "./portal"

const UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

// The portal's entry page, as justice.gov.ma links it.
const HOME = `${SITE}/?Page=Acceuil`

interface Page {
    status: number
    body: string
}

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

// The F5 BIG-IP automation defense: a page of TSPD scripts and an APM_DO_NOT_TOUCH block, with
// no listing content. Its latency cookie is never computed here.
function challenge(html: string): boolean {
    return /\/TSPD\//.test(html) && /APM_DO_NOT_TOUCH/i.test(html)
}

// Every anchor of a listing page that points at a PDF: the file's path is the document's id,
// the anchor's text its title. Generic on purpose: nothing behind the challenge has been read,
// so nothing more specific is claimed.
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
        home = await get(HOME)
    } catch (error) {
        console.log(
            `regulators ${PORTAL}: deferred: ${HOME} is unreachable (${(error as Error).message}); ` +
                `the blocker is stated in this file's header`,
        )
        return 0
    }
    if (home.status !== 200) {
        console.log(`regulators ${PORTAL}: deferred: ${HOME} answers ${home.status}; the blocker is stated in this file's header`)
        return 0
    }
    if (challenge(home.body)) {
        console.log(
            `regulators ${PORTAL}: deferred: F5 BIG-IP JavaScript challenge (TSPD) on every route probed, ` +
                `robots.txt included; the pass never runs it`,
        )
        return 0
    }

    const listed = parse("accueil", home.body)
    if (listed.length === 0) {
        console.log(
            `regulators ${PORTAL}: deferred: the portal answers real HTML now, but no listing route has ever ` +
                `been mapped; map it before walking it (see this file's header)`,
        )
        return 0
    }
    await reconcile(PORTAL, listed)
    return 0
})
