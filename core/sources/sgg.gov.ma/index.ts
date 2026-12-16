// Source: the Bulletin officiel issues listed by sgg.gov.ma, one edition at a time.
//
// Each pass reads an edition's whole listing and reconciles it with the stored issues:
//
//   new issue          created, with the hash of its listing entry
//   same hash          seen again: seenAt moves to this pass
//   different hash     flagged, never overwritten: `change` holds sgg.gov.ma's entry and `changedAt`
//                      when it was first seen, for the backoffice to review
//   not listed         left as is; its seenAt stays behind the edition's latest pass
//
// Running a pass twice is harmless. The `sgg.gov.ma` DAG runs it daily, then archives the PDFs
// (archive.ts).
//
//   bun run sources/sgg.gov.ma/index.ts [ar|fr|ar-conventions|fr-conventions]   (every edition when omitted)
import { createHash } from "node:crypto"
import db from "../../services/database"
import { EDITIONS, EDITION_KEYS, isEdition, type Edition } from "./editions"

const SITE = "https://www.sgg.gov.ma"

// An entry of sgg.gov.ma's listing.
interface Entry {
    BoId: number
    BoNum: string // "7559", "7554-bis"; some carry stray whitespace ("5766 ")
    BoDate: string // "/Date(1765148400000)/"
    BoUrl: string // absolute, or relative to the site ("/BO/FR/2873/2026/BO_7552_Fr.pdf")
}

// What is kept of an entry.
interface Listed {
    sourceId: number
    number: string
    date: Date
    url: string
}

function parseDate(value: string): Date {
    const match = value.match(/\/Date\((-?\d+)\)\//)
    if (!match) throw new Error(`Invalid date format: ${value}`)
    return new Date(Number(match[1]))
}

function normalize(entry: Entry): Listed {
    return { sourceId: entry.BoId, number: entry.BoNum.trim(), date: parseDate(entry.BoDate), url: entry.BoUrl }
}

function hash(listed: Listed): string {
    const fields = [listed.sourceId, listed.number, listed.date.toISOString(), listed.url]
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

// sgg.gov.ma is slow and sometimes times out: retry a few times before giving up.
async function fetchListing(language: Edition, attempts = 3): Promise<Entry[]> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await requestListing(language)
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`sgg.gov.ma ${language}: listing failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

async function requestListing(language: Edition): Promise<Entry[]> {
    const edition = EDITIONS[language]
    const response = await fetch(`${SITE}${edition.path}/DesktopModules/MVC/TableListBO/BO/AjaxMethod?_=${Date.now()}`, {
        headers: {
            accept: "application/json, text/javascript, */*; q=0.01",
            "accept-language": "en,fr;q=0.9,en-US;q=0.8,la;q=0.7,ar;q=0.6",
            moduleid: edition.moduleid,
            // The site's antiforgery token, as its own page ships it; SGG_REQUEST_TOKEN overrides
            // it when the site rotates the value.
            requestverificationtoken:
                process.env.SGG_REQUEST_TOKEN ?? "XxpWHkypacNqrm9ZeGAHWhyNTJCSZaYr81VcQ0uuU8ThDDtI5d2QYVT0Jqq0MZfOSKh7Qw2",
            tabid: edition.tabid,
            "x-requested-with": "XMLHttpRequest",
            referer: `${SITE}${edition.path}/BulletinOfficiel.aspx`,
        },
        signal: AbortSignal.timeout(5 * 60_000),
    })
    if (!response.ok) throw new Error(`listing ${response.status}`)
    return response.json() as Promise<Entry[]>
}

async function reconcile(language: Edition) {
    const listed = new Map<string, Listed>()
    for (const entry of await fetchListing(language)) {
        const issue = normalize(entry)
        if (listed.has(issue.number)) {
            console.warn(`sgg.gov.ma ${language}: ${issue.number} is listed twice; keeping the first entry`)
            continue
        }
        listed.set(issue.number, issue)
    }

    const stored = await db.issue.findMany({ where: { language }, select: { number: true, hash: true, change: true } })
    const known = new Map(stored.map((issue) => [issue.number, issue]))

    const now = new Date()
    const created: (Listed & { language: Edition; hash: string; seenAt: Date })[] = []
    const seen: string[] = []
    const changed: { number: string; change: { hash: string; sourceId: number; number: string; date: string; url: string } }[] = []

    for (const [number, issue] of listed) {
        const digest = hash(issue)
        const existing = known.get(number)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ language, ...issue, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push(number)
        else changed.push({ number, change: { hash: digest, ...issue, date: issue.date.toISOString() } })
    }

    await db.$transaction([
        db.issue.createMany({ data: created }),
        db.issue.updateMany({ where: { language, number: { in: seen } }, data: { seenAt: now } }),
        ...changed.map(({ number, change }) =>
            db.issue.update({
                where: { language_number: { language, number } },
                data: { seenAt: now, change, changedAt: now },
            }),
        ),
    ])

    const unlisted = stored.filter((issue) => !listed.has(issue.number)).length
    console.log(
        `sgg.gov.ma ${language}: ${listed.size} listed, ${created.length} new, ${seen.length} unchanged, ` +
            `${changed.length} changed, ${unlisted} no longer listed`,
    )
}

const requested = process.argv[2]
if (requested !== undefined && !isEdition(requested)) {
    console.error(`Usage: bun run sources/sgg.gov.ma/index.ts [${EDITION_KEYS.join("|")}]`)
    process.exit(2)
}

let failed = false
for (const language of requested ? [requested] : EDITION_KEYS) {
    try {
        await reconcile(language)
    } catch (error) {
        failed = true
        console.error(`sgg.gov.ma ${language}: ${(error as Error).message}`)
    }
}
await db.$disconnect()
process.exit(failed ? 1 : 0)
