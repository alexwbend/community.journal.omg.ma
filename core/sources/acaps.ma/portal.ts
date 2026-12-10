// acaps.ma (Autorité de Contrôle des Assurances et de la Prévoyance Sociale): where its
// publications live, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.acaps.ma resolves
// to Cloudflare addresses (104.26.6.205, 104.26.7.205, 172.67.70.19) and answers HTTP 200 over
// https from this vantage: no DNS geo-fence, no JS challenge on the pages or files fetched (the
// site's forms carry a Cloudflare Turnstile widget, which does not gate the listings). Its
// robots.txt is the Drupal default: it disallows /admin/, /search/, /user/*, /core/ and
// /profiles/, and allows the listing pages and the files under /sites/default/files/. PDF
// downloads answer application/pdf (a ranged GET of an Arabic-only decision served 206 with a
// %PDF header).
//
// What the corpus takes from it: the regulation texts the site lists under
// /fr/reglementation (and its Arabic counterpart) as files, in the six publication types the
// site's own taxonomy defines. The preview page shows 3 cards per type; each "Voir plus" goes
// to /fr/reglementation/reglementation-de-l-autorite?publication_type_reglementation=<tid>
// (the Arabic equivalent under /ar/…), 12 cards a page, with a Drupal pager written
// `page=,N` (`page=%2C1` in the href). Probed counts on 2026-12-10:
//
//   tid  type                                      FR   AR
//   920  Loi                                       8    8
//   915  Décret                                    8   10
//   926  Arrêté                                   12   14
//   917  Circulaire                                6    5
//   925  Décision / Instruction / Lettre circulaire 46   19
//   924  Autre                                      0    0
//                                                  80   56
//
// The two listings are NOT mirrors: 33 files are in both, 23 only in the Arabic one, 47 only
// in the French one (103 unique PDFs on the probe date). Both are walked, the French first,
// so a file listed twice keeps the French entry (shared/regulators reconcile keeps the first
// and warns). Every entry probed is a PDF.
//
// Out of the corpus: the institutional publications (/fr/publications: annual reports,
// brochures, the strategic plans, the quality policy) are not regulatory documents, like
// bam.ma's annual reports; the actualités are HTML announcements (communiqués, avis au public,
// avis aux intermédiaires) with no attached file; the professional-space pages (assurance,
// mutualité, AMO, retraite, lutte anti-blanchiment) list no documents of their own.
import { key } from "../shared/regulators"

export const PORTAL = "acaps.ma"

export const SITE = "https://www.acaps.ma"

// A listing of the site: the page the module runs over and the section it names in the
// stored rows. The query carries the publication type; the pager pages append `page=,N`.
export interface Listing {
    path: string
    section: string
}

// The Arabic listing's base path (/ar/النصوص-القانونية/النصوص-القانونية-للهيئة), as the site
// links it. The French one is /fr/reglementation/reglementation-de-l-autorite.
const FR = "/fr/reglementation/reglementation-de-l-autorite"
const AR =
    "/ar/%D8%A7%D9%84%D9%86%D8%B5%D9%88%D8%B5-%D8%A7%D9%84%D9%82%D8%A7%D9%86%D9%88%D9%86%D9%8A%D8%A9/" +
    "%D8%A7%D9%84%D9%86%D8%B5%D9%88%D8%B5-%D8%A7%D9%84%D9%82%D8%A7%D9%86%D9%88%D9%86%D9%8A%D8%A9-%D9%84%D9%84%D9%87%D9%8A%D8%A6%D8%A9"

// The six publication types, as the site's taxonomy ids: the section each listing gets in
// the stored rows (the site's own label, French on both listings).
const TYPES = [
    { id: "920", name: "loi" },
    { id: "915", name: "decret" },
    { id: "926", name: "arrete" },
    { id: "917", name: "circulaire" },
    { id: "925", name: "decision-instruction-lettre-circulaire" },
    { id: "924", name: "autre" },
] as const

export const LISTINGS: Listing[] = [
    ...TYPES.map((type) => ({ path: `${FR}?publication_type_reglementation=${type.id}`, section: `reglementation/${type.name}` })),
    ...TYPES.map((type) => ({ path: `${AR}?publication_type_reglementation=${type.id}`, section: `reglementation-ar/${type.name}` })),
]

// R2 key of a document's file: `regulators/acaps.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
