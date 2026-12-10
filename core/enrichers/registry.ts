// The registry collector: every source table swept, each row recomputed as the registry sees it
// (services/registry: classification, identity, provenance) and compared by hash with what the
// registry holds — new rows created, changed rows rewritten, rows whose source row is gone
// deleted, the rest untouched. The table is this collector's own; a re-run writes nothing, so
// drain ends after one sweep that found nothing to write. Free: no model, no network.
//
// It touches no source module: the sources keep acquiring as they do, and the registry follows
// them on its own schedule (pipeline/dags/registry.yaml).
//
//   bun --env-file=secrets/pipeline.development.env enrichers/registry.ts [kind …] [--dry]
//   REGISTRY_ONCE=drain bun --env-file=secrets/pipeline.development.env enrichers/registry.ts
import db from "../services/database"
import { projectIdentities } from "../services/lake/registry"
import { keyOf } from "../services/parliament"
import { KINDS, type Kind, type Registered, ofAdalaRow, ofBillRow, ofDecisionRow, ofEntryRow, ofIssueRow, ofProcurementRow, ofRegulatorRow, ofVersionRow } from "../services/registry"
import { runStage } from "../services/stage"
import { fileKey as ammcKey } from "../sources/ammc.ma/portal"
import { fileKey as bamKey } from "../sources/bam.ma/portal"

const PAGE = Number(process.env.REGISTRY_PAGE ?? 5000)

// The regulator portals whose R2 keys this collector can name (their modules' own fileKey).
const REGULATOR_KEYS: Record<string, (document: { id: string }) => string> = { "bam.ma": bamKey, "ammc.ma": ammcKey }

// Each kind's rows, page by page, in a stable order.
async function* pagesOf(kind: Kind): AsyncGenerator<Registered[]> {
    for (let skip = 0; ; skip += PAGE) {
        let page: Registered[]
        switch (kind) {
            case "issue":
                page = (
                    await db.issue.findMany({
                        select: { language: true, number: true, date: true, url: true, seenAt: true },
                        orderBy: [{ language: "asc" }, { number: "asc" }],
                        skip,
                        take: PAGE,
                    })
                ).map(ofIssueRow)
                break
            case "entry":
                page = (
                    await db.entry.findMany({
                        select: {
                            language: true, number: true, position: true, type: true, textNumber: true, date: true, title: true,
                            Issue: { select: { date: true, url: true, seenAt: true } },
                        },
                        orderBy: [{ language: "asc" }, { number: "asc" }, { position: "asc" }],
                        skip,
                        take: PAGE,
                    })
                ).map(ofEntryRow)
                break
            case "bill":
                page = (
                    await db.bill.findMany({
                        select: { kind: true, path: true, url: true, title: true, governmentCouncilAt: true, ministerialCouncilAt: true, seenAt: true },
                        orderBy: [{ kind: "asc" }, { path: "asc" }],
                        skip,
                        take: PAGE,
                    })
                ).map(ofBillRow)
                break
            case "version": {
                const versions = await db.version.findMany({
                    select: {
                        source: true, number: true, position: true, kind: true, label: true, date: true, url: true, seenAt: true,
                        Work: { select: { kind: true, title: true } },
                    },
                    orderBy: [{ source: "asc" }, { number: "asc" }, { position: "asc" }],
                    skip,
                    take: PAGE,
                })
                const firsts = await firstDates(versions)
                page = versions.map((version) =>
                    ofVersionRow(
                        version,
                        { ...version.Work, firstDate: firsts.get(`${version.source}\u0000${version.number}`) ?? null },
                        keyOf(version.source, version.number, version.position, version.url),
                    ),
                )
                break
            }
            case "decision":
                page = (
                    await db.decision.findMany({
                        select: { sourceId: true, instance: true, specialty: true, number: true, date: true, seenAt: true },
                        orderBy: { sourceId: "asc" },
                        skip,
                        take: PAGE,
                    })
                ).map(ofDecisionRow)
                break
            case "regulator":
                page = (
                    await db.regulatorDocument.findMany({
                        select: { portal: true, id: true, title: true, section: true, date: true, url: true, seenAt: true },
                        orderBy: [{ portal: "asc" }, { id: "asc" }],
                        skip,
                        take: PAGE,
                    })
                ).map((document) => ofRegulatorRow(document, REGULATOR_KEYS[document.portal]?.(document) ?? null))
                break
            case "procurement":
                page = (
                    await db.procurementDocument.findMany({
                        select: { name: true, language: true, section: true, title: true, url: true, seenAt: true },
                        orderBy: [{ name: "asc" }, { language: "asc" }],
                        skip,
                        take: PAGE,
                    })
                ).map(ofProcurementRow)
                break
            case "adala":
                page = (
                    await db.adalaText.findMany({
                        select: { path: true, name: true, language: true, lawNumber: true, lawType: true, date: true, uploadedAt: true, seenAt: true },
                        orderBy: { path: "asc" },
                        skip,
                        take: PAGE,
                    })
                ).map(ofAdalaRow)
                break
        }
        if (page.length === 0) return
        yield page
        if (page.length < PAGE) return
    }
}

// A bill's work is dated by its first dated version (its tabling), across the whole work — not
// only the versions this page holds.
async function firstDates(versions: { source: string; number: string }[]): Promise<Map<string, Date>> {
    const works = [...new Map(versions.map((version) => [`${version.source}\u0000${version.number}`, version])).values()]
    if (works.length === 0) return new Map()
    const grouped = await db.version.groupBy({
        by: ["source", "number"],
        where: { OR: works.map(({ source, number }) => ({ source, number })), date: { not: null } },
        _min: { date: true },
    })
    return new Map(grouped.filter((group) => group._min.date).map((group) => [`${group.source}\u0000${group.number}`, group._min.date!]))
}

interface Outcome {
    rows: number
    created: number
    updated: number
    unchanged: number
    deleted: number
    statuses: Record<string, number>
}

function columns(row: Registered) {
    const { kind: _kind, key: _key, ...rest } = row
    return rest
}

async function reconcile(kind: Kind, write: boolean, identities: Set<string>): Promise<Outcome> {
    const outcome: Outcome = { rows: 0, created: 0, updated: 0, unchanged: 0, deleted: 0, statuses: {} }
    const seen = new Set<string>()
    for await (const page of pagesOf(kind)) {
        const stored = new Map(
            (await db.sourceDocument.findMany({ where: { kind, key: { in: page.map((row) => row.key) } }, select: { key: true, hash: true } })).map(
                (row) => [row.key, row.hash],
            ),
        )
        const created: Registered[] = []
        const updated: Registered[] = []
        for (const row of page) {
            outcome.rows++
            outcome.statuses[row.status] = (outcome.statuses[row.status] ?? 0) + 1
            seen.add(row.key)
            const hash = stored.get(row.key)
            if (hash === undefined) created.push(row)
            else if (hash !== row.hash) updated.push(row)
            else outcome.unchanged++
        }
        outcome.created += created.length
        outcome.updated += updated.length
        // The identities this sweep wrote: the spine's projection follows the registry's own
        // writes, not a second sweep over all of it.
        for (const row of [...created, ...updated]) if (row.work && row.expression) identities.add(`${row.work}\u0000${row.expression}`)
        if (!write) continue
        if (created.length) await db.sourceDocument.createMany({ data: created, skipDuplicates: true })
        for (let at = 0; at < updated.length; at += 500) {
            await db.$transaction(
                updated.slice(at, at + 500).map((row) => db.sourceDocument.update({ where: { kind_key: { kind, key: row.key } }, data: columns(row) })),
            )
        }
    }
    // Rows whose source row is gone: the registry follows its sources, it does not outlive them.
    const stale = (await db.sourceDocument.findMany({ where: { kind }, select: { key: true } })).map((row) => row.key).filter((key) => !seen.has(key))
    outcome.deleted = stale.length
    if (write) for (let at = 0; at < stale.length; at += 1000) await db.sourceDocument.deleteMany({ where: { kind, key: { in: stale.slice(at, at + 1000) } } })
    return outcome
}

async function sweep(kinds: readonly Kind[], write: boolean): Promise<number> {
    let written = 0
    const identities = new Set<string>()
    for (const kind of kinds) {
        const outcome = await reconcile(kind, write, identities)
        written += outcome.created + outcome.updated + outcome.deleted
        const statuses = Object.entries(outcome.statuses).map(([status, count]) => `${status} ${count}`).join(", ")
        console.log(
            `registry: ${kind} — ${outcome.rows} row(s): ${outcome.created} new, ${outcome.updated} changed, ${outcome.deleted} gone, ${outcome.unchanged} unchanged` +
                (statuses ? ` (${statuses})` : "") +
                (write ? "" : " [dry]"),
        )
    }
    if (write && identities.size) {
        const rows = [...identities].map((identity) => {
            const [work, expression] = identity.split("\u0000")
            return { work: work!, expression: expression! }
        })
        const projection = await projectIdentities(rows)
        console.log(
            `registry: spine — ${projection.works} work(s), ${projection.expressions} expression(s) new` +
                (projection.invalid ? `, ${projection.invalid} identity(ies) not under their work` : ""),
        )
    }
    return write ? written : 0
}

if (import.meta.main) {
    const args = process.argv.slice(2)
    const write = !args.includes("--dry")
    const asked = args.filter((arg) => !arg.startsWith("--"))
    const unknown = asked.find((arg) => !(KINDS as readonly string[]).includes(arg))
    if (unknown) {
        console.error(`registry: unknown kind "${unknown}"; expected one of: ${KINDS.join(", ")}`)
        process.exit(2)
    }
    const kinds = asked.length ? (asked as Kind[]) : KINDS
    // One sweep per batch: drain stops at the first sweep that wrote nothing.
    await runStage("REGISTRY", () => sweep(kinds, write))
    await db.$disconnect()
}
