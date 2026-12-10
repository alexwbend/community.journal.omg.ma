// conseil-concurrence.ma (Conseil de la concurrence): where its documents live, and the
// reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): conseil-concurrence.ma
// resolves from anywhere (Cloudflare name servers, 105.73.183.184) and serves this vantage
// without any block: the homepage, robots.txt (a Yoast block that disallows nothing), the
// sitemaps and the WordPress REST API all answer 200 to a browser user-agent, over curl and Bun
// fetch alike. No geo-fence, no JavaScript challenge, no login.
//
// What the corpus takes from it: the Council's acts and publications, i.e. the files the posts
// of its Avis & décisions, Publications and Lignes directrices category trees carry (each
// post's page lists them in doc_list blocks). Communiqués, activities, partnerships and the
// vidéothèque are announcements or institutional pages, not regulatory documents: they stay
// out, as bam.ma's communiqués do.
import { key } from "../shared/regulators"

export const PORTAL = "conseil-concurrence.ma"
export const SITE = "https://conseil-concurrence.ma"

// The roots of the category trees the listing pass walks: the whole subtree of each is taken,
// as the site's own REST taxonomy presents it (the posts filter takes exact category ids, not
// descendants, so the tree is resolved first).
export const ROOTS = ["avis-decisions", "publications", "lignes-directrices"] as const

// R2 key of a document's file: `regulators/conseil-concurrence.ma/<slug>-<hash12>.pdf`
// (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
