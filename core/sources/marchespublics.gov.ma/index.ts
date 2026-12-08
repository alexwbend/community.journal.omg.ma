// Source: the quasi-normative procurement documents listed by marchespublics.gov.ma (the Portail
// Marocain des Marchés Publics), one class at a time: the cahiers des charges and the rest of the
// instruments normative for every bidder (source module documents.ts), every language version of
// every entry of the portal's Veille juridique & réglementaire page — the class the Bulletin
// officiel stopped publishing in the law 53-13 era, and which the corpus was left without.
//
// One pass reads the page's whole listing and reconciles it with the stored documents:
//
//   new version        created, with the hash of its listing entry
//   same hash          seen again: seenAt moves to this pass
//   different hash     flagged, never overwritten: `change` holds marchespublics.gov.ma's entry and
//                      `changedAt` when it was first seen, for the backoffice to review
//   not listed         left as is; its seenAt stays behind the page's latest pass
//
// Running a pass twice is harmless. The `marchespublics.gov.ma` DAG runs it daily, then archives
// the PDFs (archive.ts).
//
//   bun run sources/marchespublics.gov.ma/index.ts
import { createHash } from "node:crypto"
import db from "../../services/database"
import { LISTING_URL, type Language } from "./documents"
import { parseListing, type ListedEntry } from "./parse"

// What is kept of one version of one listed entry.
interface Listed {
    name: string // the PDF's own name on the portal, without .pdf
    language: Language
    section: string
    position: number
    title: string
    url: string
}

function id(listed: { name: string; language: string }): string {
    return `${listed.language}/${listed.name}`
}

// The entry's versions expand to a listed document each: they share section, position and title,
// but never name — the version's file is its own.
function versions(listing: ListedEntry): Listed[] {
    return listing.files.map((file) => ({ ...file, section: listing.section, position: listing.position, title: listing.title }))
}

// The listing entry behind a stored version: everything the fields above come from, and (as with
// the Bulletin officiel's issues) never the language, which is the key's other half.
function hash(listed: Listed): string {
    const fields = [listed.name, listed.section, listed.position, listed.title, listed.url]
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

// marchespublics.gov.ma sits behind a security layer that sometimes refuses passages: retry a few
// times before giving up, the daily DAG is the backstop.
async function fetchListing(attempts = 3): Promise<Listed[]> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(LISTING_URL, {
                headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-language": "fr,ar;q=0.9,en;q=0.8" },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (!response.ok) throw new Error(`listing ${response.status}`)
            const documents: Listed[] = []
            const seen = new Set<string>()
            for (const listing of parseListing(await response.text())) {
                for (const version of versions(listing)) {
                    if (seen.has(id(version))) {
                        console.warn(`marchespublics.gov.ma: ${id(version)} is listed twice; keeping the first entry`)
                        continue
                    }
                    seen.add(id(version))
                    documents.push(version)
                }
            }
            return documents
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`marchespublics.gov.ma: listing failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

async function reconcile() {
    const listed = new Map((await fetchListing()).map((document) => [id(document), document]))
    const stored = await db.procurementDocument.findMany({ select: { name: true, language: true, hash: true, change: true } })
    const known = new Map(stored.map((document) => [id(document), document]))

    const now = new Date()
    const created: (Listed & { hash: string; seenAt: Date })[] = []
    const seen: { name: string; language: string }[] = []
    // The new listing entry, for the backoffice to review: the hash it fails with, and the fields
    // as marchespublics.gov.ma now lists them.
    const changed: (Listed & { hash: string })[] = []

    for (const [key, document] of listed) {
        const digest = hash(document)
        const existing = known.get(key)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ ...document, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push({ name: document.name, language: document.language })
        else changed.push({ ...document, hash: digest })
    }

    await db.$transaction([
        db.procurementDocument.createMany({ data: created }),
        db.procurementDocument.updateMany({ where: { OR: seen }, data: { seenAt: now } }),
        ...changed.map((document) =>
            db.procurementDocument.update({
                where: { name_language: { name: document.name, language: document.language } },
                data: {
                    seenAt: now,
                    change: { hash: document.hash, name: document.name, section: document.section, position: document.position, title: document.title, url: document.url },
                    changedAt: now,
                },
            }),
        ),
    ])

    const unlisted = stored.filter((document) => !listed.has(id(document))).length
    console.log(
        `marchespublics.gov.ma: ${listed.size} listed, ${created.length} new, ${seen.length} unchanged, ` +
            `${changed.length} changed, ${unlisted} no longer listed`,
    )
    for (const document of changed) {
        console.warn(`marchespublics.gov.ma: ${id(document)} changed: what was stored is kept, flagged for review`)
    }
}

let failed = false
try {
    await reconcile()
} catch (error) {
    failed = true
    console.error(`marchespublics.gov.ma: ${(error as Error).message}`)
}
await db.$disconnect()
process.exit(failed ? 1 : 0)
