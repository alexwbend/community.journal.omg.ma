// douane.gov.ma (Administration des douanes et impôts indirects, ADII): where its publications
// live, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only, never defeated):
//
//   * DNS: www.douane.gov.ma resolves (41.137.12.53), douane.gov.ma too (212.217.10.206); the
//     zone has no wildcard. adii.gov.ma, www.adii.gov.ma, adii.ma and www.adii.ma do not
//     resolve at all.
//   * port 80 answers as a BigIP redirector: 302 to https://www.douane.gov.ma/.
//   * port 443 completes the TLS handshake (certificate *.douane.gov.ma, Thawte/DigiCert) and
//     then stops for the pages: a request to /, /circulaires/…, robots.txt or sitemap.xml gets
//     either an F5 BIG-IP "Request Rejected" page (HTTP 200, a support ID, no content) or no
//     HTTP response at all. Both were observed for browser-like and non-browser clients (curl,
//     wget, python-requests, Chrome's user agent, Bun's fetch with or without one). The
//     document files are not blocked the same way: /dms/loadDocument?documentId=…&application=
//     circulaire answers a browser-like client with the real PDF (verified GET-only on three
//     documents of the archived listing: 253-634 KB, application/pdf), the F5 page to others.
//     So the archive half would work as soon as a listing exists; the listing is the blocker.
//   * the Wayback Machine's captures agree: its homepage and robots.txt captures of 2024-2026
//     are that rejection page, while a 2025-12-02 capture of /circulaires/content_entries.jsf
//     is real content (37 KB: the thésaurus tree, "Page 1/43", circular rows). The site
//     serves some clients; this vantage is not one for the listing.
//
// Nothing is worked around: no challenge is solved and no cookie is forged. The module ships
// a deferring pass (index.ts): it probes, records the blocker and exits 0 ("deferred"), and
// reconciles only if a listing ever comes through.
//
// What the corpus takes from it: the circulars the site publishes (circulaires) — the ADII's
// customs doctrine: tariff classifications, procedures, instructions. The listing is the JSF
// application under /circulaires/ (routes below); each row reads
// "Circulaire Numéro : 6691/311  Date : 10/11/2025  Objet : ..." and its document is a
// /dms/loadDocument?documentId=...&application=circulaire link. The thésaurus tree and the
// pager are the page's POST form, so a GET pass reads each listing's first page only.
import { key } from "../shared/regulators"

export const PORTAL = "douane.gov.ma"
export const SITE = "https://www.douane.gov.ma"

// A listing of the site: the page the module reads and the section name its rows carry.
export interface Listing {
    path: string
    query?: Record<string, string>
    section: string
}

export const LISTINGS: Listing[] = [
    // The five latest circulars per theme: one GET, no pager (captured by the Wayback Machine
    // on 2024-03-28).
    {
        path: "/circulaires/dernierContentEntriesParTerme.jsf",
        query: { cc: "1", ami: "1" },
        section: "dernieres-par-theme",
    },
    // The thésaurus browse: page 1 of 43 at the 2025-12-02 capture; the form action the page
    // itself carries (content_entries.jsf?etat=1) is what a GET can read.
    { path: "/circulaires/content_entries.jsf", query: { etat: "1" }, section: "thesaurus" },
]

// R2 key of a document's file: `regulators/douane.gov.ma/<slug>-<hash12>.pdf`
// (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
