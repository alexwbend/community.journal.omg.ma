// The work hub stage: one legal work, and all its expressions across sources. Reads the registry
// (SourceDocument, which the registry collector alone writes) and the edges other stages already
// read — CrossCheck (adala ↔ gazette), DecisionAct (decision → judged act), Ref (act → cited act) —
// resolves them against the gazette's works by the hub's rules (services/hub: number and type,
// then date; exactly one answer, or the question is recorded with its candidates), and reconciles
// its own two tables by hash: WorkResolution (a repost and the work it attaches to) and
// WorkRelation (typed edges between works). A re-run that finds nothing changed writes nothing,
// so drain ends after one sweep. Free: no model, no network.
//
// It runs after the registry collector (pipeline/dags/registry.yaml, step `hub`).
//
//   bun --env-file=secrets/pipeline.development.env enrichers/hub.ts [--dry]
//   HUB_ONCE=drain bun --env-file=secrets/pipeline.development.env enrichers/hub.ts
import db from "../services/database"
import { Prisma } from "../services/database/client/client"
import {
    type Edge, type Published, type Resolution, attachmentEdge, attachmentOf, citedEdge, enactedEdge, hashOf, judgedEdge, merge, poolOf, resolveRepost,
} from "../services/hub"
import { runStage } from "../services/stage"

const BATCH = 500

// The registry's reposts: national acts other sources copy, waiting on their work.
const REPOSTS = ["adala", "procurement", "regulator"]

interface Computed {
    resolutions: Resolution[]
    relations: Edge[]
}

// Rows read per page: a whole-table sweep folds each page into what it keeps (a map, an edge
// list) and drops the raw rows, instead of holding every table in memory at once.
const PAGE = Number(process.env.HUB_PAGE ?? 5000)

async function eachPage<T>(read: (skip: number, take: number) => Promise<T[]>, each: (rows: T[]) => void): Promise<void> {
    for (let skip = 0; ; skip += PAGE) {
        const rows = await read(skip, PAGE)
        each(rows)
        if (rows.length < PAGE) return
    }
}

async function compute(): Promise<Computed> {
    // The gazette's identified acts: the pool, and the subjects of the citation edges.
    const entries = new Map<string, Published & { kind: string }>()
    await eachPage(
        (skip, take) =>
            db.sourceDocument.findMany({
                where: { kind: "entry", status: "identified", type: "act", work: { not: null } },
                select: { key: true, work: true, name: true, actor: true, number: true, date: true, version: true, title: true },
                orderBy: { key: "asc" },
                skip,
                take,
            }),
        (rows) => {
            for (const row of rows) entries.set(row.key, { ...row, kind: "entry", work: row.work! })
        },
    )
    const acts = [...entries.values()]
    const pool = poolOf(acts)

    // 1. Reposts → their work. Adala's pairing first (CrossCheck: version path → our texts).
    const paired = new Map<string, string[]>()
    await eachPage(
        (skip, take) =>
            db.crossCheck.findMany({
                select: { language: true, number: true, position: true, path: true },
                orderBy: [{ language: "asc" }, { number: "asc" }, { position: "asc" }],
                skip,
                take,
            }),
        (checks) => {
            for (const check of checks) {
                const work = entries.get(`${check.language}/${check.number}/${check.position}`)?.work
                if (work) paired.set(check.path, [...(paired.get(check.path) ?? []), work])
            }
        },
    )
    const published = new Map<string, Date>()
    await eachPage(
        (skip, take) =>
            db.adalaText.findMany({ where: { date: { not: null } }, select: { path: true, date: true }, orderBy: { path: "asc" }, skip, take }),
        (texts) => {
            for (const text of texts) published.set(text.path, text.date!)
        },
    )
    const resolutions: Resolution[] = []
    await eachPage(
        (skip, take) =>
            db.sourceDocument.findMany({
                where: { kind: { in: REPOSTS }, type: "act", actor: null, status: "identity-pending", pending: { contains: "work" } },
                select: { kind: true, key: true, name: true, number: true, language: true, version: true },
                orderBy: [{ kind: "asc" }, { key: "asc" }],
                skip,
                take,
            }),
        (rows) => {
            for (const row of rows)
                resolutions.push(
                    resolveRepost({ ...row, published: row.kind === "adala" ? (published.get(row.key) ?? null) : null }, row.kind === "adala" ? (paired.get(row.key) ?? []) : [], pool),
                )
        },
    )

    // 2. Relations between works.
    const edges: (Edge | null)[] = acts.map(attachmentEdge)

    await eachPage(
        (skip, take) =>
            db.sourceDocument.findMany({
                where: { type: "bill", status: "identified", work: { not: null } },
                select: { kind: true, key: true, work: true, name: true, number: true, date: true },
                orderBy: [{ kind: "asc" }, { key: "asc" }],
                skip,
                take,
            }),
        (bills) => {
            for (const bill of bills) edges.push(enactedEdge({ ...bill, work: bill.work! }, pool))
        },
    )

    const decisions = new Map<string, string>()
    await eachPage(
        (skip, take) =>
            db.sourceDocument.findMany({
                where: { kind: "decision", status: "identified", work: { not: null } },
                select: { key: true, work: true },
                orderBy: { key: "asc" },
                skip,
                take,
            }),
        (rows) => {
            for (const row of rows) decisions.set(row.key, row.work!)
        },
    )
    await eachPage(
        (skip, take) =>
            db.decisionAct.findMany({
                select: { sourceId: true, kind: true, number: true },
                orderBy: [{ sourceId: "asc" }, { number: "asc" }],
                skip,
                take,
            }),
        (rows) => {
            for (const act of rows) {
                const work = decisions.get(String(act.sourceId))
                if (work) edges.push(judgedEdge({ kind: "decision", key: String(act.sourceId), work }, act, pool))
            }
        },
    )

    await eachPage(
        (skip, take) =>
            db.ref.findMany({
                select: { language: true, number: true, position: true, href: true, targetDoctype: true, targetNumber: true, targetDate: true },
                orderBy: { id: "asc" },
                skip,
                take,
            }),
        (refs) => {
            for (const ref of refs) {
                const act = entries.get(`${ref.language}/${ref.number}/${ref.position}`)
                if (act) edges.push(citedEdge({ kind: "entry", key: act.key, work: act.work, attachment: attachmentOf(act)?.work ?? null }, ref, pool))
            }
        },
    )

    return { resolutions, relations: merge(edges) }
}

interface Tally {
    created: number
    updated: number
    deleted: number
    unchanged: number
}

// Rows keyed by id, hashed; the stored ones compared, only differences written.
async function reconcile<Row extends { hash: string }>(
    rows: Map<string, Row>,
    stored: Map<string, string>,
    write: boolean,
    apply: { create: (rows: Row[]) => Promise<unknown>; update: (rows: Row[]) => Promise<unknown>; remove: (ids: string[]) => Promise<unknown> },
): Promise<Tally> {
    const created: Row[] = []
    const updated: Row[] = []
    for (const [id, row] of rows) {
        const hash = stored.get(id)
        if (hash === undefined) created.push(row)
        else if (hash !== row.hash) updated.push(row)
    }
    const gone = [...stored.keys()].filter((id) => !rows.has(id))
    if (write) {
        for (let at = 0; at < created.length; at += BATCH) await apply.create(created.slice(at, at + BATCH))
        for (let at = 0; at < updated.length; at += BATCH) await apply.update(updated.slice(at, at + BATCH))
        for (let at = 0; at < gone.length; at += BATCH) await apply.remove(gone.slice(at, at + BATCH))
    }
    return { created: created.length, updated: updated.length, deleted: gone.length, unchanged: rows.size - created.length - updated.length }
}

const SEP = "\u0000"

async function sweep(write: boolean): Promise<number> {
    const { resolutions, relations } = await compute()

    const resolutionRows = new Map(
        resolutions.map((resolution) => {
            const row = { ...resolution, hash: hashOf(resolution) }
            return [`${resolution.kind}${SEP}${resolution.key}`, row]
        }),
    )
    const storedResolutions = new Map<string, string>()
    await eachPage(
        (skip, take) =>
            db.workResolution.findMany({ select: { kind: true, key: true, hash: true }, orderBy: [{ kind: "asc" }, { key: "asc" }], skip, take }),
        (rows) => {
            for (const row of rows) storedResolutions.set(`${row.kind}${SEP}${row.key}`, row.hash)
        },
    )
    const resolutionTally = await reconcile(resolutionRows, storedResolutions, write, {
        create: (rows) => db.workResolution.createMany({ data: rows, skipDuplicates: true }),
        update: (rows) =>
            db.$transaction(rows.map(({ kind, key, ...data }) => db.workResolution.update({ where: { kind_key: { kind, key } }, data }))),
        remove: (ids) =>
            db.workResolution.deleteMany({
                where: { OR: ids.map((id) => { const [kind, key] = id.split(SEP) as [string, string]; return { kind, key } }) },
            }),
    })

    const relationRows = new Map(
        relations.map((edge) => {
            const row = { ...edge, evidence: edge.evidence as unknown as Prisma.InputJsonValue, hash: hashOf(edge) }
            return [`${edge.subject}${SEP}${edge.relation}${SEP}${edge.target}`, row]
        }),
    )
    const storedRelations = new Map<string, string>()
    await eachPage(
        (skip, take) =>
            db.workRelation.findMany({
                select: { subject: true, relation: true, target: true, hash: true },
                orderBy: [{ subject: "asc" }, { relation: "asc" }, { target: "asc" }],
                skip,
                take,
            }),
        (rows) => {
            for (const row of rows) storedRelations.set(`${row.subject}${SEP}${row.relation}${SEP}${row.target}`, row.hash)
        },
    )
    const relationTally = await reconcile(relationRows, storedRelations, write, {
        create: (rows) => db.workRelation.createMany({ data: rows, skipDuplicates: true }),
        update: (rows) =>
            db.$transaction(
                rows.map(({ subject, relation, target, ...data }) =>
                    db.workRelation.update({ where: { subject_relation_target: { subject, relation, target } }, data }),
                ),
            ),
        remove: (ids) =>
            db.workRelation.deleteMany({
                where: {
                    OR: ids.map((id) => {
                        const [subject, relation, target] = id.split(SEP) as [string, string, string]
                        return { subject, relation, target }
                    }),
                },
            }),
    })

    const count = <T,>(items: T[], by: (item: T) => string) =>
        Object.entries(items.reduce<Record<string, number>>((tally, item) => ({ ...tally, [by(item)]: (tally[by(item)] ?? 0) + 1 }), {}))
            .map(([name, n]) => `${name} ${n}`)
            .join(", ")
    const line = (tally: Tally) => `${tally.created} new, ${tally.updated} changed, ${tally.deleted} gone, ${tally.unchanged} unchanged`
    const dry = write ? "" : " [dry]"
    console.log(`hub: reposts — ${resolutions.length} row(s): ${line(resolutionTally)} (${count(resolutions, (r) => r.outcome) || "none"})${dry}`)
    console.log(`hub: relations — ${relations.length} edge(s): ${line(relationTally)} (${count(relations, (e) => `${e.relation}:${e.outcome}`) || "none"})${dry}`)

    if (!write) return 0
    return [resolutionTally, relationTally].reduce((sum, tally) => sum + tally.created + tally.updated + tally.deleted, 0)
}

if (import.meta.main) {
    const write = !process.argv.slice(2).includes("--dry")
    // One sweep per batch: drain stops at the first sweep that wrote nothing.
    await runStage("HUB", () => sweep(write))
    await db.$disconnect()
}
