// cndp.ma (Commission nationale de contrôle de la protection des données à caractère
// personnel, the data-protection authority): where its publications live, and the reachability
// of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.cndp.ma answers
// from this vantage (HTTP 200, a WordPress site in French, Arabic and English). robots.txt
// allows every route but /secure-console/ (the admin) and declares the sitemaps; the
// conditions d'utilisation reserve the site's content to the CNDP and forbid commercial use,
// which this corpus is not. Nothing blocks a pass: no challenge, no login, no geo-fence.
//
// What the corpus takes from it: the deliberations the Délibérations tabs list as PDF files
// (the authority's decisions and avis). The press releases (Communiqués de presse) are
// announcements and the Publications page carries leaflets, activity reports and the like:
// neither is a regulatory document, so both stay out.
//
// The listing routes (probed 2026-12-10): /deliberation/ (the historical listing, 7 pages of 6
// at probe time), /nouvelles-deliberations-1/ (the new ones, one page of 6) and
// /deliberations-en-cours/ (empty at probe time). Each is a JetEngine grid paginated with
// ?jsf=jet-engine&pagenum=N: the pager's rel="next" link says another page follows.
import { key } from "../shared/regulators"

export const PORTAL = "cndp.ma"
export const SITE = "https://www.cndp.ma"

// A listing of the site: the page the module runs over, the query JetEngine's pager uses, and
// the section name its rows carry.
export interface Listing {
    path: string
    query?: Record<string, string>
    section: string
}

export const LISTINGS: Listing[] = [
    { path: "/deliberation/", query: { jsf: "jet-engine" }, section: "deliberations" },
    { path: "/nouvelles-deliberations-1/", query: { jsf: "jet-engine" }, section: "nouvelles-deliberations" },
    { path: "/deliberations-en-cours/", query: { jsf: "jet-engine" }, section: "deliberations-en-cours" },
]

// R2 key of a document's file: `regulators/cndp.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
