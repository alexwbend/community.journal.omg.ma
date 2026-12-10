// Relevance: does a regulator document match what an organization watches? Pure functions, no
// database (the api's resources/regulators.ts is their only caller). A watchlist is the saved
// criterion (core's Watchlist model): a portal (null: any), listing sections, and title keywords.
//
//   matches   every set criterion holds: the portal equals, the section is one of `sections`,
//             and at least one keyword appears in the title (a keyword is a word or phrase; any
//             one is enough, because a watchlist is written to be broad and triage narrows it)
//   score     how strongly: one point per matched keyword, one for a section hit, zero otherwise
//   digest    what changed in a window, per portal, over the documents that matched any watchlist
//
// Folding is one rule for both scripts, shared with core (core/services/regulators/fold.ts).

import { fold } from "../../core/services/regulators/fold";

export interface WatchlistFacts {
    portal?: string | null
    sections?: readonly string[]
    keywords?: readonly string[]
}

export interface DocumentFacts {
    portal: string
    title: string
    section?: string | null
    date?: Date | null
    seenAt?: Date | null
    changedAt?: Date | null
}

export { fold };

// The keywords of a watchlist that the title carries, folded, in the watchlist's order.
export function matchedKeywords(watchlist: WatchlistFacts, title: string): string[] {
    const folded = fold(title)
    return (watchlist.keywords ?? []).filter((keyword) => {
        const term = fold(keyword)
        return term.length > 0 && folded.includes(term)
    })
}

export function matches(watchlist: WatchlistFacts, document: DocumentFacts): boolean {
    if (watchlist.portal && watchlist.portal !== document.portal) return false
    const sections = watchlist.sections ?? []
    if (sections.length > 0) {
        const section = fold(document.section ?? "")
        if (!sections.some((wanted) => fold(wanted) === section)) return false
    }
    const keywords = watchlist.keywords ?? []
    if (keywords.length > 0 && matchedKeywords(watchlist, document.title).length === 0) return false
    return true
}

export function score(watchlist: WatchlistFacts, document: DocumentFacts): number {
    if (!matches(watchlist, document)) return 0
    const section = (watchlist.sections ?? []).length > 0 ? 1 : 0
    return matchedKeywords(watchlist, document.title).length + section
}

// The documents of a window: the listing's date, else when the pass last saw it. A document
// with neither is left out (it cannot be placed in time).
export function within(documents: readonly DocumentFacts[], days: number, now = new Date()): DocumentFacts[] {
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
    return documents.filter((document) => {
        const at = document.date ?? document.seenAt
        return at !== undefined && at !== null && at >= since
    })
}

export interface PortalDigest {
    portal: string
    total: number
    changed: number
    latest: Date | null
}

export interface Digest {
    since: Date
    days: number
    portals: PortalDigest[]
}

// What changed in the last `days`, per portal, over the given documents (the caller filters them
// to the organization's watchlists first). `changed` counts the documents a portal re-published
// (a flagged change), which is the event a compliance reader acts on; `latest` is the newest
// document date of the window.
export function digest(documents: readonly DocumentFacts[], days: number, now = new Date()): Digest {
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
    const inWindow = within(documents, days, now)
    const portals = new Map<string, PortalDigest>()
    for (const document of inWindow) {
        const entry = portals.get(document.portal) ?? { portal: document.portal, total: 0, changed: 0, latest: null }
        entry.total += 1
        if (document.changedAt) entry.changed += 1
        const at = document.date ?? document.seenAt ?? null
        if (at && (entry.latest === null || at > entry.latest)) entry.latest = at
        portals.set(document.portal, entry)
    }
    return {
        since,
        days,
        portals: [...portals.values()].sort((left, right) => left.portal.localeCompare(right.portal)),
    }
}
