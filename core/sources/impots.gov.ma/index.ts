// Source: the DGI's notes circulaires, listed by https://www.tax.gov.ma on its
// Documentation-fiscale/Notes-circulaires page. The pass reads that page once, parses its
// `div.decrets` rows (listing.ts: title, optional date, file URL, under the heading of the
// row's section) and reconciles the result with the stored RegulatorDocument rows
// (shared/regulators: new ones created, changed entries flagged). Running it twice is
// harmless. The `impots.gov.ma` DAG (pipeline/dags/impots.gov.ma.yaml) runs it nightly, then
// archives the PDFs (archive.ts) and reads their text (texts.ts).
//
// Probe record (GET-only, browser user-agent, 2026-12-10; the 2026-12-08 facts this module was
// parked with are kept where they still hold):
//
//   * impots.gov.ma, the domain the issue names: no A record from this vantage, and none from
//     a public resolver either (dig @1.1.1.1 impots.gov.ma → no answer). Its own zone is
//     delegated to dns1/2/3.impots.gov.ma (81.192.6.231, 102.64.4.250, 102.64.5.250), which do
//     not answer this vantage at all: a DNS geo-fence. No route through it.
//   * www.tax.gov.ma (102.64.4.110, also portail.tax.gov.ma): reachable. robots.txt and
//     sitemap.xml are absent: both answer the portal's 503 "Not Found" page.
//   * the WCM notes-circulaires area,
//     https://www.tax.gov.ma/wps/wcm/connect/dgi-fr/dgi-vfr/documentation%20fiscale2/notes%20circulaires
//     (and its /wps/portal/... redirect form): still the F5 BIG-IP JavaScript challenge, a
//     1,559-byte page whose only content is <script id="f5_cspm">, on both www.tax.gov.ma and
//     portail.tax.gov.ma, fresh sessions, HTTP/2, browser-y headers. Never defeated: no cookie
//     was computed and no script was executed (the issue forbids it).
//   * the portal's own navigation page,
//     https://www.tax.gov.ma/wps/portal/DGI/Documentation-fiscale/Notes-circulaires: 200,
//     124,009 bytes, the full "Notes circulaires et jurisprudence" listing in plain HTML — 70
//     rows, every one a PDF link, no pager (the oldest notes go back to 1996). The f5_cspm
//     script is embedded in the page like it is on the homepage, but the listing is served:
//     this is the honest route, and what this module reads.
//   * the files are not blocked: a listed file URL under /wps/wcm/connect/... downloads
//     cleanly (NC 737 LF 2026: 200 application/pdf, 1,273,627 bytes, %PDF-1.7).
//   * Bulletin officiel (sgg.gov.ma): reachable, but its BO summaries search
//     (/arabe/Legislation/rechercheSommairesBO.aspx) is a POST ASP.NET WebForms form with
//     viewstate and there is no GET search route (/arabe/Search?q=... answers 404). The BO
//     issues themselves are already acquired by sources/sgg.gov.ma; no GET listing of notes
//     circulaires was found there.
//   * service-public.ma: 403 Forbidden on / and /web/guest (robots.txt alone answers 200).
//     No route.
//   * data.gov.ma (the open-data portal): its CKAN API answers; package_search for
//     "circulaire" and "DGI" returns 0 datasets, "impots" returns 7, all HCP
//     national-accounts datasets. No DGI notes circulaires dataset exists there.
//   * finances.gov.ma (the DGI's ministry): the connection times out from this vantage.
//
// What this module takes: every row the Notes-circulaires page lists, under the heading it is
// listed under (the notes on the finance laws, note 717 on the Code général des impôts, the
// other notes, and the jurisprudence newsletters the DGI publishes in the same section) —
// the page is the DGI's own unit for the material, and `section` keeps its own headings.
//
//   bun run sources/impots.gov.ma/index.ts
import { fetchBody, reconcile, done } from "../shared/regulators"
import { challenge, parse } from "./listing"
import { LISTING, PORTAL, SITE } from "./portal"

await done(PORTAL, async () => {
    const html = await fetchBody(new URL(LISTING, SITE).toString())
    if (challenge(html)) {
        console.warn(
            `regulators ${PORTAL}: ${LISTING} served the F5 BIG-IP challenge ` +
                `(${html.length} bytes, f5_cspm script, no listing rows); not defeated`,
        )
        console.log(`regulators ${PORTAL}: challenge, deferred`)
        return 0
    }
    const listed = parse(html)
    if (!listed.length) console.warn(`regulators ${PORTAL}: ${LISTING} served no document row`)
    await reconcile(PORTAL, listed)
    return 0
})
