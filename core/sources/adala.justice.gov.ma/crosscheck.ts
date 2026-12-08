// The cross-check: our parsed reading of a law against adala.justice.gov.ma's consolidated
// reading of the same law — the parsing QA the acquired adala corpus exists for (issue 8: the
// site's consolidated readings "tell what a correct parse of a law should say").
//
// PLACEMENT (recorded here, per the issue's ask): a pass of this module's own DAG
// (pipeline/dags/adala.justice.gov.ma.yaml) — acquisition and its check stay one seam: the
// corpus and the comparison against it are the adala module's concern, where the sources'
// passes (listing, archive) fill the tables and the R2 keys the comparison reads. The
// pipeline's rule holds either way — it is a stage like any other: reads storage, writes
// flags, never calls another stage — and it runs in drain mode (`CROSSCHECK_ONCE=drain`) in
// the DAG the day's walk leaves it a backlog: after the archive pass, when the newest
// consolidated versions are in. core/enrichers is another issue's ground; the flags it
// raises are the corpus's own review queue (stage `crosscheck`, services/flags/rules.ts).
// Its inputs: our Text rows (bodies cut from the Bulletin officiel) and the adala versions
// (AdalaText rows, their PDFs in R2 under the adala/ prefix); reading the PDF is the same
// free pdf.js read the inspection enricher uses on issues (services/pdf).
//
// WHAT IT COMPARES (free, no model): the pairing is exact — our Entry's textNumber equals a
// consolidated version's lawNumber, same language, both trimmed; the corpus's other number
// spellings (63/ق/2021 ↔ 63.21) do not pair here, and deeper pairing belongs to the later pass.
// Where a law has several versions (the portal publishes a revision as a new file; see
// schema.prisma for how it presents them), the comparison reads the latest one — max
// uploadedAt, then the most recently listed — the current consolidated reading; the CrossCheck
// row keeps that version's path and as-of, so when a law is revised the queue re-checks it.
// The comparison itself: the opening words of our body (first ~300 normalized characters)
// against the normalized whole text of the version's PDF, bigram similarity of the best
// window — the same law printed twice should carry the same words. Below a threshold flags
// `adala-opening-differs` (warning): probably a misparse or a bad cut — what a person reviews
// in the backoffice's flag queue. A version whose PDF is not in storage or has no text layer
// flags `adala-unread` (note) and waits for the archive pass; it is re-attempted once per run.
//
// WHAT IS DEFERRED (deliberately, this is the record of it): everything downstream of the
// opening — section-by-section diff, amendment-aware comparison (a consolidated law is the
// in-force text AFTER its amendments, so bodies diverge legitimately at the articles), and the
// as-of dating itself, for which the version paths and upload instants this pass records are
// the raw material. The rules it lives under: a stage owns its flags whole (services/flags),
// re-runs re-check what changed and resolve what no longer applies.
//
// Its queue is in CrossCheck (services/database/schema.prisma): a text is stale when it has no
// CrossCheck row, when the latest version of its law moved (row.path differs), or when its body
// changed (row.checkedAt below the text's updatedAt). Nothing else re-checks: those are the
// events that make an old answer wrong.
//
//   bun --env-file=secrets/pipeline.development.env sources/adala.justice.gov.ma/crosscheck.ts
//   bun --env-file=secrets/pipeline.development.env sources/adala.justice.gov.ma/crosscheck.ts ar/7122 [fr/7552 …]   (just those issues)
//   --dry: compare, but write nothing
import db from "../../services/database"
import { Prisma } from "../../services/database/client/client"
import { record, type Detection, type Subject } from "../../services/flags"
import { readText } from "../../services/pdf"
import { exists } from "../../services/storage"
import { runStage } from "../../services/stage"
import { targets } from "../../services/stage/targets"
import { key } from "./site"

const BATCH = Number(process.env.CROSSCHECK_BATCH ?? 100)

// A candidate body's best-window similarity under this flags the text: the same words printed
// twice agree well above it, even with a generation of typesetting between them.
const HIGH = 0.6

// A candidate: the text to check and the number its pairing rides on.
interface Candidate {
    language: string
    number: string
    position: number
    textNumber: string
    version: Version // the adala version it pairs with, already resolved
}

// A version of a consolidated law (AdalaText), the parts the comparison uses. `uploadedAt` is
// the version's as-of (schema.prisma): the record of which consolidation was current when the
// check ran — the raw material of the as-of dating this pass defers to later work.
interface Version {
    path: string
    uploadedAt: Date | null
}

// The latest version each law resolves to, memoized across the drain's batches; a version
// re-listed mid-run only matters to the next one.
let versions: Promise<Map<string, Version>> | null = null

function latestVersions(): Promise<Map<string, Version>> {
    versions ??= (async () => {
        const rows = await db.adalaText.findMany({
            where: { lawNumber: { not: null } },
            orderBy: [{ uploadedAt: "desc" }, { seenAt: "desc" }, { path: "desc" }],
            select: { language: true, lawNumber: true, path: true, uploadedAt: true },
        })
        const latest = new Map<string, Version>()
        for (const row of rows) {
            const id = `${row.language}\u0000${row.lawNumber}`
            if (!latest.has(id)) latest.set(id, { path: row.path, uploadedAt: row.uploadedAt })
        }
        return latest
    })()
    return versions
}

// The portal's versions, read once per run: the normalized text of a version's PDF — cached
// by path so the many texts of one law read it once. Code that cannot know whether the file
// is there asks `stored` first (the inspection enricher's guard): a version not in storage is
// the recorded `unread`, not an error, and is what the archive pass it waits for retries.
const inStorage = new Map<string, Promise<boolean>>()

function stored(path: string): Promise<boolean> {
    if (!inStorage.has(path)) inStorage.set(path, exists(key(path)))
    return inStorage.get(path)!
}

const readings = new Map<string, Promise<string>>()

function readVersion(path: string): Promise<string> {
    if (!readings.has(path)) {
        readings.set(path, readText(key(path)).then((reading) => reading.pages.map((page) => page.text).join(" ")))
    }
    return readings.get(path)!
}

// The words both sides are compared in: Arabic-Indic digits fold to Latin, diacritics and
// tatweel drop, punctuation and runs of spacing collapse, case folds. Two readings of one law
// are printed years apart on different presses; what survives is the wording.
function normalize(text: string): string {
    return text
        .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
        .replace(/[\u064b-\u0652\u0640\u0670]/g, "")
        .toLowerCase()
        .replace(/\p{P}+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
}

// Bigram (Dice) similarity of two normalized strings: 1 for the same words, 0 for none shared.
function similarity(a: string, b: string): number {
    const grams = (value: string) => {
        const set = new Map<string, number>()
        for (let at = 0; at < value.length - 1; at++) {
            const gram = value.slice(at, at + 2)
            set.set(gram, (set.get(gram) ?? 0) + 1)
        }
        return set
    }
    const left = grams(a)
    const right = grams(b)
    let shared = 0
    let total = 0
    for (const [gram, count] of left) {
        total += count
        shared += Math.min(count, right.get(gram) ?? 0)
    }
    for (const count of right.values()) total += count
    return total === 0 ? 0 : (2 * shared) / total
}

// The body's opening: the first lines of the extracted body, up to ~300 normalized characters.
function opening(lines: unknown[]): string {
    let body = ""
    for (const line of lines) {
        body += `${(line as { text?: string })?.text ?? ""} `
        if (body.length >= 300) break
    }
    return normalize(body).slice(0, 300)
}

// The best similarity of the opening against any window of the version's whole text — the
// version is usually far longer than the opening (the consolidated law carries the whole act).
function match(opened: string, text: string): number {
    if (!opened || !text) return 0
    let best = 0
    for (let at = 0; ; at += 100) {
        best = Math.max(best, similarity(opened, text.slice(at, at + opened.length + 50)))
        if (best >= 0.9 || at + opened.length + 50 >= text.length) break
    }
    return best
}

// The texts checked in this run, so each is attempted once however many batches a drain needs —
// an unread version would otherwise requeue without end.
const attempted = new Set<string>()

// Tests whether a text's stored answer still holds against this version.
function isStale(path: string, textUpdatedAt: Date, checked: { path: string; checkedAt: Date } | null, outcome: string | null): boolean {
    if (!checked) return true
    return checked.path !== path || checked.checkedAt < textUpdatedAt || outcome === "unread"
}

// The queue, at most BATCH stale texts, newest bodies first: our texts whose entry names a
// number a consolidated version answers to, whose body exists, whose stored answer is wrong
// (missing, version moved, body changed, or never read).
async function queue(latest: Map<string, Version>): Promise<Candidate[]> {
    const stale: Candidate[] = []
    for (const [language, numbers] of byLanguage(latest)) {
        for (const chunk of chunks([...numbers], 500)) {
            const rows = await db.text.findMany({
                where: { language, Entry: { textNumber: { in: chunk } }, lines: { not: Prisma.DbNull } },
                select: {
                    language: true,
                    number: true,
                    position: true,
                    updatedAt: true,
                    Entry: { select: { textNumber: true } },
                    CrossCheck: { select: { path: true, checkedAt: true, outcome: true } },
                },
                orderBy: { updatedAt: "desc" },
            })
            for (const row of rows) {
                const number = row.Entry?.textNumber ?? ""
                const version = latest.get(`${language}\u0000${number}`)
                if (!version) continue // unpaired here: it paired for the query, but not now
                const id = `${language}/${row.number}/${row.position}`
                if (attempted.has(id)) continue
                if (!isStale(version.path, row.updatedAt, row.CrossCheck, row.CrossCheck?.outcome ?? null))
                    continue
                stale.push({ language, number: row.number, position: row.position, textNumber: number, version })
                if (stale.length >= BATCH) return stale
            }
        }
    }
    return stale
}

// Just these issues' pairable texts, whatever their stored answer (a hand push).
async function queueOfIssues(latest: Map<string, Version>, ids: { language: string; number: string }[]): Promise<Candidate[]> {
    const forced: Candidate[] = []
    for (const { language, number } of ids) {
        const rows = await db.text.findMany({
            where: { language, number, Entry: { textNumber: { not: null } }, lines: { not: Prisma.DbNull } },
            select: { language: true, number: true, position: true, Entry: { select: { textNumber: true } } },
        })
        for (const row of rows) {
            const version = latest.get(`${language}\u0000${row.Entry?.textNumber}`)
            if (!version) continue
            forced.push({ language, number: row.number, position: row.position, textNumber: row.Entry.textNumber!, version })
        }
    }
    return forced
}

function byLanguage(latest: Map<string, Version>): Map<string, string[]> {
    const languages = new Map<string, string[]>()
    for (const id of latest.keys()) {
        const at = id.indexOf("\u0000")
        const language = id.slice(0, at)
        const numbers = languages.get(language) ?? []
        numbers.push(id.slice(at + 1))
        languages.set(language, numbers)
    }
    return languages
}

function chunks<T>(items: T[], size: number): T[][] {
    const out: T[][] = []
    for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size))
    return out
}

// One text's comparison: the opening of its body against the version's PDF. `score` null: the
// version did not read (not in storage, or its PDF carries no text layer).
async function check(text: Candidate): Promise<{ score: number | null }> {
    if (!(await stored(text.version.path))) return { score: null }
    const [body, pdf] = await Promise.all([
        db.text.findUnique({
            where: { language_number_position: { language: text.language, number: text.number, position: text.position } },
            select: { lines: true },
        }),
        readVersion(text.version.path),
    ])
    const lines = body?.lines as unknown[] | null
    if (!lines || !Array.isArray(lines)) throw new Error(`text ${text.language}/${text.number}#${text.position} has no readable body`)
    if (normalize(pdf) === "") return { score: null } // a scanned version: no text layer
    return { score: match(opening(lines), pdf) }
}

const DRY = process.argv.includes("--dry")

// One batch: at most BATCH stale texts, their checks, the CrossCheck rows and the flags written
// whole in one transaction (services/flags record). Returns how many it checked — 0 ends a drain.
async function batch(): Promise<number> {
    const latest = await latestVersions()
    const stale = await queue(latest)
    if (!stale.length) return 0
    return compare(latest, stale)
}

async function compare(latest: Map<string, Version>, stale: Candidate[]): Promise<number> {
    const scores: (number | null)[] = []
    for (const candidate of stale) scores.push((await check(candidate)).score)

    const subjects = stale.map((candidate): Subject => ({ subject: "text", language: candidate.language, number: candidate.number, position: candidate.position }))
    const detections = stale.map((candidate, at): Detection[] => {
        const score = scores[at] ?? null
        if (score === null) return [{ code: "adala-unread", detail: { path: candidate.version.path } }]
        if (score >= HIGH)
            return []
        return [{ code: "adala-opening-differs", detail: { path: candidate.version.path, uploadedAt: candidate.version.uploadedAt?.toISOString() ?? null, similarity: Number(score.toFixed(3)) } }]
    })

    const now = new Date()
    if (!DRY) {
        await db.$transaction(async (tx) => {
            for (const [at, candidate] of stale.entries()) {
                await tx.crossCheck.upsert({
                    where: { language_number_position: { language: candidate.language, number: candidate.number, position: candidate.position } },
                    create: { language: candidate.language, number: candidate.number, position: candidate.position, path: candidate.version.path, uploadedAt: candidate.version.uploadedAt, similarity: scores[at] ?? null, outcome: scores[at] === null ? "unread" : "compared", checkedAt: now },
                    update: { path: candidate.version.path, uploadedAt: candidate.version.uploadedAt, similarity: scores[at] ?? null, outcome: scores[at] === null ? "unread" : "compared", checkedAt: now },
                })
            }
            for (const write of record(tx, "crosscheck", subjects, detections)) await write
        })
    }

    for (const candidate of stale)
        attempted.add(`${candidate.language}/${candidate.number}/${candidate.position}`)
    const flagged = detections.filter((found) => found.length > 0).length
    const unread = scores.filter((score) => score === null).length
    console.log(
        `crosscheck: checked ${stale.length} (${stale.length - unread} compared, ${unread} unread, ${flagged} flagged) ` +
            `${DRY ? "(dry run: nothing written)" : ""}`,
    )
    return stale.length
}

if (import.meta.main) {
    try {
        const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
        if (named.length) {
            for (const { language, number } of named) {
                const stale = await queueOfIssues(await latestVersions(), [{ language, number }])
                if (!stale.length) {
                    console.log(`crosscheck: ${language}/${number}: no pairable texts`)
                    continue
                }
                await compare(await latestVersions(), stale)
            }
        } else {
            await runStage("CROSSCHECK", batch)
        }
    } finally {
        await db.$disconnect()
    }
}
