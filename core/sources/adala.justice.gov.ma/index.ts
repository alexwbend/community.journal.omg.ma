// Source: the listing pass over adala.justice.gov.ma — both fountains, reconciled the same way:
// the consolidated-texts index (every file the portal serves) into `AdalaText`, one row per
// version, keyed by the file path; and the المستجدات feed (publication rows) into `AdalaRelease`,
// keyed by the row id. The pass is resumable by idempotence, like the sgg.gov.ma listing pass:
// re-reading a page creates what is new, moves `seenAt` of what came back unchanged, and
// flags (`change`, `changedAt`) — never overwrites — an entry whose hash changed (on the feed,
// a swapped file pointer: the release row now carrying a later revision).
//
//   new entry          created, with the hash of its listing entry
//   same hash          seen again: seenAt moves to this pass
//   different hash     flagged, the fields kept as they were
//
// Each run walks both fountains (or one of them: `texts` or `feed`). The texts index is walked
// whole every time — it has no timestamps whose order could mark what changed, and
// reconciliation is what the walk is. The feed is ordered newest first, so its walk stops once
// it has read `ADALA_FEED_STABLE` (3) pages in a row that nothing was created or flagged on; a
// fresh database (no stored rows) walks to the end, which is the cold backfill, and `--full`
// asks for one any time. The stop is not full-history-shortcut-proof: a row backdated deep into
// the feed's past would only be seen on a full walk — re-announcements arrive with fresh sgg
// dates (the feed's own dates move when it re-releases), so none has been observed.
//
//   bun run sources/adala.justice.gov.ma/index.ts [texts|feed] [--full]
import { createHash } from "node:crypto"
import db from "../../services/database"
import { uploadedAt, fetchFeedPage, fetchTextsPage, type FeedRow, type TextItem } from "./site"

const DELAY = Number(process.env.ADALA_PAGE_DELAY_MS ?? 300)
const STABLE = Number(process.env.ADALA_FEED_STABLE ?? 3)

function hash(fields: unknown[]): string {
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

// The fields each fountain hashes over, as strings only: the JSON of them is the entry's shape.
function textHash(item: TextItem): string {
    return hash([
        item.path,
        item.name,
        item.language,
        item.lawNumber,
        item.lawTypeId,
        item.lawType,
        item.themeId,
        item.theme,
        item.folderId,
        item.folder,
        item.object,
        item.keywords,
        item.date?.toISOString() ?? null,
        uploadedAt(item.path)?.toISOString() ?? null,
    ])
}

function feedHash(row: FeedRow): string {
    return hash([
        row.id,
        row.title,
        row.object,
        row.lawNumber,
        row.related,
        row.keywords,
        row.filePath,
        row.fileName,
        row.lawTypeId,
        row.lawType,
        row.themeId,
        row.theme,
        row.mainFolderParentId,
        row.hijriDate,
        row.gregorianDate?.toISOString() ?? null,
        row.sggPublishingDate?.toISOString() ?? null,
        row.publishingDate?.toISOString() ?? null,
    ])
}

// One page's reconcile: what each side of it became. `listed` counts the page's own items.
interface Outcome {
    listed: number
    created: number
    seen: number
    changed: number
}

function add(outcome: Outcome, give: Outcome): Outcome {
    outcome.listed += give.listed
    outcome.created += give.created
    outcome.seen += give.seen
    outcome.changed += give.changed
    return outcome
}

function log(kind: string, page: number, outcome: Outcome): void {
    console.log(`adala.justice.gov.ma ${kind} page ${page}: ${outcome.listed} listed, ${outcome.created} new, ${outcome.seen} unchanged, ${outcome.changed} changed`)
}

// Reconciles one page of the texts index in one transaction — the sgg listing's three-way split.
async function reconcileTexts(items: TextItem[], page: number): Promise<Outcome> {
    const byPath = new Map(items.map((item) => [item.path, item]))
    const stored = await db.adalaText.findMany({
        where: { path: { in: items.map((item) => item.path) } },
        select: { path: true, hash: true, change: true },
    })
    const known = new Map(stored.map((text) => [text.path, text]))

    const now = new Date()
    const created: (TextItem & { hash: string; seenAt: Date; uploadedAt: Date | null })[] = []
    const seen: string[] = []
    const changed: { path: string; change: object }[] = []

    for (const [path, item] of byPath) {
        if (!path) throw new Error(`texts page ${page}: an item without a path`)
        const digest = textHash(item)
        const existing = known.get(path)
        // A flagged change compares against the flagged hash: a listing that keeps reporting the
        // change is a stable seen, not a new change each pass.
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ ...item, hash: digest, seenAt: now, uploadedAt: uploadedAt(path) })
        else if (existing.hash === digest || flagged === digest) seen.push(path)
        else
            changed.push({
                path,
                change: {
                    hash: digest,
                    ...item,
                    date: item.date?.toISOString() ?? null,
                    uploadedAt: uploadedAt(path)?.toISOString() ?? null,
                },
            })
    }

    await db.$transaction([
        db.adalaText.createMany({
            data: created.map((item) => ({
                path: item.path,
                name: item.name,
                language: item.language,
                lawNumber: item.lawNumber,
                lawTypeId: item.lawTypeId,
                lawType: item.lawType,
                themeId: item.themeId,
                theme: item.theme,
                folderId: item.folderId,
                folder: item.folder,
                object: item.object,
                keywords: item.keywords,
                date: item.date,
                uploadedAt: item.uploadedAt,
                hash: item.hash,
                seenAt: item.seenAt,
            })),
        }),
        db.adalaText.updateMany({ where: { path: { in: seen } }, data: { seenAt: now } }),
        ...changed.map(({ path, change }) =>
            db.adalaText.update({ where: { path }, data: { seenAt: now, change, changedAt: now } }),
        ),
    ])

    return { listed: byPath.size, created: created.length, seen: seen.length, changed: changed.length }
}

async function reconcileFeed(rows: FeedRow[], page: number): Promise<Outcome> {
    const byId = new Map(rows.map((row) => [row.id, row]))
    const stored = await db.adalaRelease.findMany({
        where: { id: { in: rows.map((row) => row.id) } },
        select: { id: true, hash: true, change: true },
    })
    const known = new Map(stored.map((release) => [release.id, release]))

    const now = new Date()
    const created: (FeedRow & { hash: string; seenAt: Date })[] = []
    const seen: number[] = []
    const changed: { id: number; change: object }[] = []

    for (const [id, row] of byId) {
        const digest = feedHash(row)
        const existing = known.get(id)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ ...row, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push(id)
        else
            changed.push({
                id,
                change: {
                    hash: digest,
                    ...row,
                    // Json cannot hold a Date: the feed's dates go as ISO strings.
                    hijriDate: row.hijriDate,
                    gregorianDate: row.gregorianDate?.toISOString() ?? null,
                    sggPublishingDate: row.sggPublishingDate?.toISOString() ?? null,
                    publishingDate: row.publishingDate?.toISOString() ?? null,
                },
            })
    }

    await db.$transaction([
        db.adalaRelease.createMany({
            data: created.map((row) => ({
                id: row.id,
                title: row.title,
                object: row.object,
                lawNumber: row.lawNumber,
                related: row.related,
                keywords: row.keywords,
                filePath: row.filePath,
                fileName: row.fileName,
                lawTypeId: row.lawTypeId,
                lawType: row.lawType,
                themeId: row.themeId,
                theme: row.theme,
                mainFolderParentId: row.mainFolderParentId,
                hijriDate: row.hijriDate,
                gregorianDate: row.gregorianDate,
                sggPublishingDate: row.sggPublishingDate,
                publishingDate: row.publishingDate,
                hash: row.hash,
                seenAt: row.seenAt,
            })),
        }),
        db.adalaRelease.updateMany({ where: { id: { in: seen } }, data: { seenAt: now } }),
        ...changed.map(({ id, change }) =>
            db.adalaRelease.update({ where: { id }, data: { seenAt: now, change, changedAt: now } }),
        ),
    ])

    if (rows.some((row) => !row.filePath)) console.warn(`adala.justice.gov.ma: feed page ${page}: a row without a file path`)
    return { listed: byId.size, created: created.length, seen: seen.length, changed: changed.length }
}

// The whole index, every pass: 15 items a page until the portal serves no more.
async function listTexts(): Promise<Outcome> {
    const outcome = { listed: 0, created: 0, seen: 0, changed: 0 }
    for (let page = 1; ; page++) {
        const fetched = await fetchTextsPage(page)
        if (!fetched.items.length) {
            if (page === 1) console.warn("adala.justice.gov.ma texts: the index serves no items")
            break
        }
        const reconciled = await reconcileTexts(fetched.items, page)
        add(outcome, reconciled)
        log("texts", page, reconciled)
        await Bun.sleep(DELAY)
    }
    return outcome
}

// The feed, newest first: walk pages until STABLE pages in a row reconcile without a write,
// unless the database is fresh (cold: there is nothing to stop against yet) or --full.
async function listFeed(cold: boolean, full: boolean): Promise<Outcome> {
    const outcome = { listed: 0, created: 0, seen: 0, changed: 0 }
    for (let stable = 0, page = 1; ; page++) {
        const fetched = await fetchFeedPage(page)
        if (!fetched.items.length) break
        const reconciled = await reconcileFeed(fetched.items, page)
        add(outcome, reconciled)
        log("feed", page, reconciled)
        if (!full && !cold && reconciled.created === 0 && reconciled.changed === 0) {
            if (++stable >= STABLE) {
                console.log(`adala.justice.gov.ma feed: ${STABLE} seen-only pages in a row — stopping at page ${page} (${fetched.total} rows in the feed)`)
                break
            }
        } else stable = 0
        await Bun.sleep(DELAY)
    }
    return outcome
}

function summary(kind: string, outcome: Outcome, ms: number): void {
    console.log(`adala.justice.gov.ma ${kind}: ${outcome.listed} listed, ${outcome.created} new, ${outcome.seen} unchanged, ${outcome.changed} changed; ${ms} ms`)
}

const args = process.argv.slice(2).filter((argument) => argument !== "--full")
const full = process.argv.includes("--full")
const fountain = args[0]
if (args.length > 1 || (fountain !== undefined && fountain !== "texts" && fountain !== "feed")) {
    console.error("Usage: bun run sources/adala.justice.gov.ma/index.ts [texts|feed] [--full]")
    process.exit(2)
}

let failed = false
const started = Date.now()
try {
    if (fountain === undefined || fountain === "texts") {
        const at = Date.now()
        summary("texts", await listTexts(), Date.now() - at)
    }
    if (fountain === undefined || fountain === "feed") {
        const at = Date.now()
        const cold = (await db.adalaRelease.count()) === 0
        summary("feed", await listFeed(cold, full), Date.now() - at)
    }
} catch (error) {
    failed = true
    console.error(`adala.justice.gov.ma: listing failed: ${(error as Error).message}`)
}
if (failed) console.error(`adala.justice.gov.ma: pass ended with a failure (${Date.now() - started} ms)`)
await db.$disconnect()
process.exit(failed ? 1 : 0)
