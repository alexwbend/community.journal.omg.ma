// courconstitutionnelle.ma's own layout: the endpoint its decision tables load their listings
// through, the selectors those listings are narrowed by, and where each decision's document is
// kept. Plain TypeScript with no Bun API: the api (Node) can import it too.

export const SITE = "https://www.courconstitutionnelle.ma"

// The listing the site's decision tables load: a server-side DataTable (POST, JSON back) that
// answers `{ draw, recordsTotal, recordsFiltered, data: Entry[] }` and pages with start/length.
// The filters are the selectors the site's own navigation sends: Inst (the institution whose
// era the decisions belong to), spec (the speciality), Annee/NumDec/TxtLibre (left empty; the
// sweep wants everything).
export const LISTING = `${SITE}/Decision/GetDecisions`

// The institutions the listings are split by, as the site's own Inst selector numbers them. The
// site numbers an era's decisions in its own scheme (chambre and conseil overlap 1994, conseil
// and cour overlap 2017) and everything ties to the site's own iddecision, unique across eras.
export const INSTANCES = {
    // الغرفة الدستورية بالمجلس الأعلى, whose مقررات cover 1963–1994
    chambre: 2,
    // المجلس الدستوري, whose قرارات cover 1994–2017
    conseil: 3,
    // المحكمة الدستورية, whose قرارات cover 2017–
    cour: 4,
} as const

export type Institution = keyof typeof INSTANCES

// The speciality the site files a decision under, as its spec selector numbers it. Each
// institution's listing is partitioned by these three, so the sweep of every listing takes the
// classification with it.
export const SPECIALTIES = {
    review: 100, // المراقبة الدستورية — the acts it judged are read out of the document
    electoral: 200, // المنازعات الانتخابية
    other: 300, // اختصاصات أخرى
} as const

export type Speciality = keyof typeof SPECIALTIES

// The decision's page, the address its document is served at.
export function page(sourceId: number): string {
    return `${SITE}/Decision?id=${sourceId}&Page=Decision`
}

// R2 key of a decision's document: `courconstitutionnelle.ma/2161.html`. Keys of their own, no
// edition of the Bulletin officiel shares the space (sgg.gov.ma's issues live under `ar/` and
// `fr/`, which other projects read the gazette through).
export function key(sourceId: number): string {
    return `courconstitutionnelle.ma/${sourceId}.html`
}
