// agadir.ma (the commune of Agadir): where its communal council's acts are published off the
// Bulletin officiel, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only):
//
//   * agadir.ma answers from this vantage: HTTPS 200, a WordPress site in Arabic. No challenge,
//     no login, no geo-fence.
//   * robots.txt allows every route but the admin (Disallow: /wp-admin/, with
//     /wp-admin/admin-ajax.php allowed) and declares the sitemap (https://agadir.ma/sitemap.xml):
//     the content routes and the REST API are open.
//   * The REST listing (/wp-json/wp/v2/) answers without auth (categories, posts).
//   * A sample file (the December 2025 session minutes) answers 200 application/pdf,
//     45,739,958 bytes.
//
// What the corpus takes from it: the acts the communal council publishes as PDF files in its
// "دورات المجلس" (council sessions) category: session minutes and deliberations. The other
// categories stay out: "الوثائق المالية" carries the budgets, "أنشطة المجلس" the council's
// activities, "التقرير السنوي لتنفيذ برنامج عمل جماعة أكادير" the annual report of the action
// programme, and "قرار تفويض الصلاحيات" held only a test post with no file at probe time.
// Budgets, activity news and reports are not acts.
//
// The listing route (probed 2026-12-10): the WordPress REST API, category 31 ("دورات المجلس",
// 41 posts at probe time, of which 39 carried a PDF; one linked Google Drive and one a .zip,
// neither a file of the portal, so both are skipped). per_page=100 covers the whole category.
import { key } from "../shared/regulators"

export const PORTAL = "agadir.ma"
export const SITE = "https://agadir.ma"

// A listing of the site: the REST category the module runs over, and the section name its
// documents carry.
export interface Listing {
    category: number
    section: string
}

export const LISTINGS: Listing[] = [{ category: 31, section: "sessions-du-conseil" }]

// R2 key of a document's file: `regulators/agadir.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
