// PARKED — no pass is shipped for the DGI's notes circulaires, and this file states why.
// It is deliberately nothing but the record; un-commenting lines of code below this header
// would ship a pass nobody can run honestly.
//
// The blocker (probes of the 2026-12-08 coverage run, GET-only, never defeated):
//
//   * impots.gov.ma — the domain the issue names — has its own DNS zone under
//     dns1/2/3.impots.gov.ma (81.192.6.231, 102.64.4.250, 102.64.5.250) which do not answer
//     this vantage at all: no resolution, authoritatively-confirmed. A DNS geo-fence, the
//     same shape bam.ma's zone has.
//   * The DGI's own public site, https://www.tax.gov.ma (WPS/IBM portal, WCM content), is
//     reachable — but its notes-circulaires content area (the WCM path
//     `documentation fiscale2/notes circulaires`, reached from the homepage through
//     `?1dmy&urile=wcm:path:/DGI-Fr/DGI-vfr/Documentation+fiscale2/Notes+circulaires/`)
//     serves an F5 BIG-IP `f5_cspm` JavaScript challenge — `<script id="f5_cspm">` — to every
//     non-JS client, on every route they serve it (www.tax.gov.ma and portail.tax.gov.ma;
//     curl and Bun fetch alike, fresh sessions, browser-y headers, HTTP/2). The challenge's
//     script computes a latency cookie a real browser sets; implementing it would be defeating
//     the site's automation defense, which the issue forbids. Other WCM areas of the same
//     site serve normally, so the rule is on this area, not the vantage.
//   * No alternative listing route exists: sitemap.xml and robots.txt are absent (503 site
//     page), the DGI's other public frontends are logged-in e-services (tl.tax.gov.ma = SIMPL)
//     or the same portal.
//   * Files are NOT blocked: any WCM file URL under /wps/wcm/connect/... downloads cleanly
//     (verified live, a 12.6 MB convention PDF). The archive half of a module would work
//     as soon as a listing exists to feed it.
//
// What a pass here would be, when the blocker lifts (an egress the site serves without
// the challenge, or the F5 rule going away): the same shape as sources/bam.ma — a listing
// pass walking the WCM notes-circulaires area following the portal's own redirect
// (?1dmy&urile=wcm:path:...) — the page's portable-URL form — extracting the PDF links of
// each note circulaire (their titles sit next to them on the page), and an archive pass
// storing them under regulators/impots.gov.ma/. The model and the shared plumbing
// (sources/shared/regulators.ts) already fit unchanged.
//
// Until then this module stays out of pipeline/dags/regulators.yaml: the daily schedule
// runs nothing for it.
