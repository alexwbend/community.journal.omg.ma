// Source: the legislation and regulatory texts service-public.ma publishes.
//
// DEFERRED: no listing pass can be written from this vantage yet. Not a single page of the
// site could be read, so no listing route, pagination or document shape is guessed here: the
// pass probes the site, states the blocker, and exits 0 ("deferred") until a route answers.
//
// Probe history (2026-12-10, GET-only, never defeated):
//
//   https://www.service-public.ma/                 403, nginx's plain 403 page behind Cloudflare
//   the same over IPv6, HTTP/1.1, Firefox / Googlebot / default user agents, full browser
//   headers                                        403
//   /fr, /ar, /fr/, /fr/textes-de-reference/lois    403
//   /sitemap.xml, /favicon.ico                      403
//   /administration/10, /accessibilite, and a documents file
//   (/documents/11393/0/concours_douane_ar.pdf)    403 (real paths, read from the
//                                                  Wayback Machine's index of the site)
//   https://service-public.ma/ (no www)             403
//   http://www.service-public.ma/                  timeout (nothing answers on port 80)
//   https://www.service-public.ma/robots.txt       200, the only route served: Cloudflare's
//                                                  managed robots.txt, Allow: / with
//                                                  Content-Signal ai-train=no, use=reference;
//                                                  it names AI crawlers to disallow, not a
//                                                  browser agent
//   service-public.gov.ma, servicepublic.ma        no DNS record
//
// The 403 is not a challenge: no script to run, no cookie to earn, nothing to solve. Whatever
// the rule is (network, geo or bot filtering), it is the site's, and this pass leaves it as it
// is. No alternative official route is known: the domain is the portal, and no subdomain or
// sibling domain answers.
//
//   bun run sources/service-public.ma/index.ts
import { PORTAL, SITE } from "./portal"

const UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

// The status one route answers, or why it could not be reached.
async function status(url: string): Promise<string> {
    try {
        const response = await fetch(url, {
            headers: {
                accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "accept-language": "fr,fr-FR;q=0.9,en;q=0.8",
                "user-agent": UA,
            },
            signal: AbortSignal.timeout(60_000),
        })
        return String(response.status)
    } catch (error) {
        return `unreachable (${(error as Error).message})`
    }
}

const home = await status(SITE)
const robots = await status(`${SITE}/robots.txt`)
console.log(`regulators ${PORTAL}: home ${home}, robots.txt ${robots}`)
if (home === "200") {
    console.log(
        `regulators ${PORTAL}: deferred: the site answered 200, but no listing route has ever been readable; ` +
            `map it before walking it (see this file's header)`,
    )
} else {
    console.log(`regulators ${PORTAL}: deferred: the site answers ${home}; the blocker is stated in this file's header`)
}
process.exit(0)
