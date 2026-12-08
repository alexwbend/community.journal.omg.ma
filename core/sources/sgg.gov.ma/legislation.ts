// The bills sgg.gov.ma tracks, and where each document's PDF is kept. Plain TypeScript with no
// Bun API, mirroring editions.ts next to it, but for a corpus that is not the Bulletin officiel:
// bills — and the impact studies that travel with them, and each Conseil de gouvernement's order
// of business — are no issues of the gazette, so they have no (language, number) identity, no
// Edition and no share in Issue. Identity and storage live here instead.
//
// The listings the site serves today (sources/sgg.gov.ma/bills.ts parses them):
//
//   kind        sgg.gov.ma's own heading
//   parliament  مشاريع القوانين المودعة لدى البرلمان — the Legislation page's bills deposited at parliament
//   government  مشاريع نصوص تشريعية وتنظيمية موزعة على أعضاء الحكومة — the drafts distributed to the
//               government's members, each with the Government and Ministerial Council dates
//   impact      مشاريع القوانين الخاضعة لدراسة الأثر — the bills the site publishes an impact study for
//   council     جدول الأعمال — one row per Conseil de gouvernement meeting on the governmental-work page
export const KINDS = {
    parliament: "مشاريع القوانين المودعة لدى البرلمان",
    government: "مشاريع نصوص تشريعية وتنظيمية موزعة على أعضاء الحكومة",
    impact: "مشاريع القوانين الخاضعة لدراسة الأثر",
    council: "جدول أعمال مجلس الحكومة",
} as const

export type Kind = keyof typeof KINDS

export const KIND_NAMES = Object.keys(KINDS) as Kind[]

export function isKind(value: unknown): value is Kind {
    return typeof value === "string" && value in KINDS
}

export const SITE = "https://www.sgg.gov.ma"

// Where a listed document lives. `path` is its identity — the URL's path alone, since the ?ver=
// cache-busters DNN appends change when a file is re-published and the row stays that document —
// except /LinkClick.aspx (DNN's file redirect), where the query is what names the file. `url` is
// where the PDF is downloaded: the listing's link resolved against the site, scheme normalized
// to its https, everything else as listed, cache-buster and all.
export function place(href: string): { path: string; url: string } {
    const url = new URL(href.replace(/^http:\/\//i, "https://"), SITE)
    const path = url.pathname + (/^\/LinkClick\.aspx$/i.test(url.pathname) ? url.search : "")
    return { path, url: url.toString() }
}

// R2 key of a document's PDF: `bills/government/Portals/1/lois/<file>.pdf`. The `bills/` space is
// the bill corpus' own — the editions' key() in editions.ts writes `<language>/<number>.pdf` only,
// and these keys start with `bills/`, so no bill can ever collide with `ar/` or `fr/`. The path is
// percent-encoded (the site's file names carry spaces and accents), and a /LinkClick.aspx path
// encodes its file-naming query, so every identity has its own object.
export function key(kind: Kind, path: string): string {
    return `bills/${kind}${path.split("/").map(encodeURIComponent).join("/")}`
}
