// Source: decisions of the Cour constitutionnelle — before it the Conseil constitutionnel
// (1994–2017), before that the Chambre constitutionnelle of the Conseil supérieur (1963–1994) —
// as listed by courconstitutionnelle.ma, one pass over the site's whole listing.
//
// The site lists its decisions by institution, and each institution's listing is partitioned by
// speciality (site.ts), so the pass sweeps every institution × speciality through the endpoint
// the site's own tables load (a server-side DataTable), and reconciles the union with the stored
// decisions:
//
//   new decision      created, with the hash of its listing entry
//   same hash         seen again: seenAt moves to this pass
//   different hash    flagged, never overwritten: `change` holds the listing entry and
//                      `changedAt` when it was first seen, for the backoffice to review
//   not listed        left as is; its seenAt stays behind the latest pass
//
// Running a pass twice is harmless. The `courconstitutionnelle.ma` DAG runs it daily, then
// archives the rulings (archive.ts).
//
//   bun run sources/courconstitutionnelle.ma/index.ts
import { createHash } from "node:crypto"
import db from "../../services/database"
import { INSTANCES, LISTING, SPECIALTIES, page, type Institution, type Speciality } from "./site"

// An entry of the site's listing, as its endpoint returns it.
interface Entry {
    iddecision: number
    numerodecision: string // "297/26" (cour), "2017/1043" (conseil), "454/1994" (chambre)
    dossiers: string // HTML: "ملف عدد : <b>1538/16</b>", sometimes empty
    datedecision: string // "2017-03-30T00:00:00"
}

// What is kept of an entry.
interface Listed {
    sourceId: number
    instance: number
    specialty: number
    number: string
    dossiers: string | null
    date: Date
    url: string
}

function strip(html: string): string {
    return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
}

function normalize(entry: Entry, instance: number, specialty: number): Listed {
    return {
        sourceId: entry.iddecision,
        instance,
        specialty,
        number: entry.numerodecision.trim(),
        dossiers: strip(entry.dossiers) || null,
        date: new Date(entry.datedecision),
        url: page(entry.iddecision),
    }
}

function hash(decision: Listed): string {
    const fields = [
        decision.sourceId,
        decision.instance,
        decision.specialty,
        decision.number,
        decision.date.toISOString(),
        decision.dossiers ?? "",
        decision.url,
    ]
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

// One page of one listing, as the site's own table would ask for it. site.ts explains the
// selectors; every filter the site's search forms can send is sent emptied, so a listing whole
// sweeps.
async function requestListing(instance: number, specialty: number, start: number, length = 500) {
    const body = new URLSearchParams({
        draw: "1",
        start: String(start),
        length: String(length),
        Annee: "",
        spec: String(specialty),
        NumDec: "",
        TxtLibre: "",
        Inst: String(instance),
    })
    const response = await fetch(LISTING, {
        method: "POST",
        headers: {
            accept: "application/json, text/javascript, */*; q=0.01",
            "accept-language": "ar,fr;q=0.9,en;q=0.8",
            "x-requested-with": "XMLHttpRequest",
        },
        body,
        signal: AbortSignal.timeout(5 * 60_000),
    })
    if (!response.ok) throw new Error(`listing ${response.status}`)
    return (await response.json()) as { recordsTotal: number; data: Entry[] }
}

// The site is sometimes slow and drops a request: retry a few times before giving up.
async function fetchPage(instance: number, specialty: number, start: number, attempts = 3) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await requestListing(instance, specialty, start)
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`courconstitutionnelle.ma: listing page failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

// One institution's speciality listing, swept whole: the largest listing (824 decisions) fits
// two pages of 500. The site adds decisions at the front of the id ordering, so a listing that
// grows mid-sweep repeats rows there; the map keeps the first and warns about the rest.
async function sweepListing(instance: number, specialty: number): Promise<Map<number, Listed>> {
    const listed = new Map<number, Listed>()
    const first = await fetchPage(instance, specialty, 0)
    const total = first.recordsTotal
    const entries = [...first.data]
    for (let start = first.data.length; start < total; start += 500) {
        entries.push(...(await fetchPage(instance, specialty, start)).data)
    }
    for (const entry of entries) {
        const decision = normalize(entry, instance, specialty)
        if (listed.has(decision.sourceId)) {
            console.warn(`courconstitutionnelle.ma ${instance}/${specialty}: ${decision.sourceId} is listed twice; keeping the first entry`)
            continue
        }
        listed.set(decision.sourceId, decision)
    }
    console.log(`courconstitutionnelle.ma ${instance}/${specialty}: ${total} listed, ${listed.size} distinct`)
    return listed
}

async function reconcile() {
    const listed = new Map<number, Listed>()
    for (const [chamber, instance] of Object.entries(INSTANCES) as [Institution, number][]) {
        for (const [speciality, specialty] of Object.entries(SPECIALTIES) as [Speciality, number][]) {
            for (const [sourceId, decision] of await sweepListing(instance, specialty)) {
                const existing = listed.get(sourceId)
                if (existing && existing.specialty !== specialty) {
                    console.warn(`courconstitutionnelle.ma: ${sourceId} is listed under more than one speciality; keeping the first`)
                    continue
                }
                listed.set(sourceId, decision)
            }
        }
    }

    const stored = await db.decision.findMany({ select: { sourceId: true, hash: true, change: true } })
    const known = new Map(stored.map((decision) => [decision.sourceId, decision]))

    const now = new Date()
    const created: (Listed & { hash: string; seenAt: Date })[] = []
    const seen: number[] = []
    const changed: { sourceId: number; change: { hash: string; instance: number; specialty: number; number: string; dossiers: string | null; date: string; url: string } }[] = []

    for (const [sourceId, decision] of listed) {
        const digest = hash(decision)
        const existing = known.get(sourceId)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ ...decision, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push(sourceId)
        else
            changed.push({
                sourceId,
                change: { hash: digest, instance: decision.instance, specialty: decision.specialty, number: decision.number, dossiers: decision.dossiers, date: decision.date.toISOString(), url: decision.url },
            })
    }

    await db.$transaction([
        db.decision.createMany({ data: created }),
        db.decision.updateMany({ where: { sourceId: { in: seen } }, data: { seenAt: now } }),
        ...changed.map(({ sourceId, change }) =>
            db.decision.update({
                where: { sourceId },
                data: { seenAt: now, change, changedAt: now },
            }),
        ),
    ])

    const unlisted = stored.filter((decision) => !listed.has(decision.sourceId)).length
    console.log(
        `courconstitutionnelle.ma: ${listed.size} listed, ${created.length} new, ${seen.length} unchanged, ` +
            `${changed.length} changed, ${unlisted} no longer listed`,
    )
}

// One pass, and the run ends: the site's listings are small enough to sweep whole every day,
// idempotently, the way the listing of sgg.gov.ma's editions is reconciled.
try {
    await reconcile()
} catch (error) {
    console.error(`courconstitutionnelle.ma: ${(error as Error).message}`)
    process.exit(1)
}
await db.$disconnect()
