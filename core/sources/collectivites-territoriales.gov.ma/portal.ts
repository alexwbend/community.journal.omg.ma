// collectivites-territoriales.gov.ma (the Direction générale des collectivités territoriales of
// the Ministry of the Interior): where the Bulletin officiel des collectivités territoriales
// (BOCT) is published, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only):
//
//   * www.collectivites-territoriales.gov.ma answers from this vantage: HTTPS 200, a Drupal site
//     in French and Arabic (the domain resolves to 102.222.177.59). No challenge, no login, no
//     geo-fence on the bulletin pages.
//   * robots.txt allows every route but the site's admin ones (Disallow: /admin/, /user/login,
//     /search/, /core/, /profiles/ …): the bulletin pages are open.
//   * What it publishes: the BOCT, "une revue informative publiée par la Direction générale des
//     Collectivités Territoriales", under decree 2-05-688 of 21 April 2006, as PDF files. Each
//     edition's page lists its issues in one plain-HTML list, with no pager: the French edition
//     (/fr/bulletin-officiel-des-cts) n°30 (9 May 2012) → n°78 (30 Nov 2026), and the Arabic
//     edition (/ar/aljrydt-alrsmyt-lljmaat-altrabyt) the same span with its own files. At probe
//     time: 48 rows / 49 distinct files in French, 48 rows / 47 in Arabic, 90 distinct files
//     together (some editions share a file), with gaps in the numbering.
//   * The files are PDFs under /sites/default/files/inline-files/, served inline (GET 206,
//     application/pdf).
//   * The framework decree (2-05-688) is linked in the pages' introduction: it is not an issue
//     of the bulletin and stays out.
//
// Blocker on part of the archive: the bulletin's former portal, www.pnct.ma, is NXDOMAIN from
// this vantage and from public resolvers (1.1.1.1 and 8.8.8.8 probed): the old issues the pages
// still link there (n°31, 32, 36, 45, 46, 47 in French, n°47 in Arabic at probe time) are
// listed, but their files cannot be downloaded. The archive pass reports them as failed; the
// DAG keeps the texts pass running (continue_on).
import { key } from "../shared/regulators"

export const PORTAL = "collectivites-territoriales.gov.ma"
export const SITE = "https://www.collectivites-territoriales.gov.ma"

// A listing of the site: the page the module runs over, and the section name its rows carry.
export interface Listing {
    path: string
    section: string
}

// The two bulletin pages, one per edition. Their rows are the issues' PDF files.
export const LISTINGS: Listing[] = [
    { path: "/fr/bulletin-officiel-des-cts", section: "fr" },
    { path: "/ar/aljrydt-alrsmyt-lljmaat-altrabyt", section: "ar" },
]

// R2 key of a document's file:
// `regulators/collectivites-territoriales.gov.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
