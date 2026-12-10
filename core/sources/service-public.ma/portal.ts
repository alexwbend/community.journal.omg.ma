// service-public.ma (the administration's portal for citizens and businesses, which publishes
// legislation and procedure texts): where it lives, and the reachability of this vantage.
// Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): every route but
// robots.txt answers 403 (nginx's plain page through Cloudflare) from this vantage, IPv4 and
// IPv6 alike, whatever the user agent or headers. robots.txt is the only route served. The
// full probe history sits in index.ts's header; there is no listing route to read and no
// document shape to see yet.
//
// What the corpus would take from it: the legislation and regulatory texts the portal
// publishes (its textes de référence), as files, once a route answers. Until then the module
// probes and defers (index.ts) and lists nothing.

import { key } from "../shared/regulators"

export const PORTAL = "service-public.ma"
export const SITE = "https://www.service-public.ma"

// R2 key of a document's file: `regulators/service-public.ma/<slug>-<hash12>.pdf`
// (shared/regulators). Nothing is stored while the listing defers; kept so the archive and
// text passes are ready the day it lists something.
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
