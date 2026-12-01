// Imports the index results of digits.solutions' corpus preparation (its laboratory/corpus
// folder, read-only) into Entry and the index columns of Issue, so the index enricher only has
// to read the issues digits.solutions did not: its text-layer and vision reads of 5,379 Arabic
// and 843 French issues, 203,871 entries. Then it imports the texts digits.solutions extracted
// into Text (texts.ts: texts.csv and texts/, one per entry), and the pages it paid a vision model
// to transcribe into ModelCall (pages.ts: vision-pages/, the cache the page reader reads through
// and never pays for again).
//
//   bun --env-file=secrets/pipeline.development.env sources/digits.solutions/seed.ts <corpus folder> [--dry-run]
//
// Reads issues.csv, entries.csv (Arabic) and issues-fr.csv, entries-fr.csv. digits.solutions'
// issue ids are our issue numbers ("7559", "1987-bis"), and an issue we do not have is skipped
// with its entries. The rules:
//
//   - An Entry whose source is not "digits.solutions" (our own reading) is never overwritten,
//     and an Issue whose indexSource is something else is never touched.
//   - digits.solutions' status gives the issue's indexState (map.ts): ok, review, none; an issue
//     it could not read (needs OCR, no entries) stays pending. Its printed page range, when it
//     read one, goes to printedFirst/printedLast.
//   - Every entry is verified (services/index/verify.ts) against our issue's date and printed
//     pages as it is written, and its failures are stored as Flag rows (services/flags), stage
//     `index`: the location stage's flags (page-unconfirmed) are another stage's, so a re-run
//     of the seed never touches them; what the seed no longer raises it resolves.
//   - An issue whose entries or printed pages change goes back to the location enricher's queue
//     (locationState pending): where its texts start has to be found again.
//   - Running it again changes nothing: a row is written only when a field differs, so
//     updatedAt, seededAt and indexedAt stay where they were.
import { join } from "node:path"
import db from "../../services/database"
import { detections, record, type Subject } from "../../services/flags"
import { verifyEntries, type EntryFacts, type Flag } from "../../services/index/verify"
import { readCsv } from "./csv"
import { seedAknDocuments } from "./akn"
import { indexState, issueNumbers, printedRange, seedEntry, SOURCE, type SeedEntry } from "./map"
import { seedVisionPages } from "./pages"
import { seedTexts } from "./texts"

const BATCH = 5_000
const EDITIONS = [
    { language: "ar", issues: "issues.csv", entries: "entries.csv" },
    { language: "fr", issues: "issues-fr.csv", entries: "entries-fr.csv" },
]

type IssueRow = { language: string; number: string; date: Date; indexSource: string | null }

// Our issue for a number of digits.solutions'.
function find(language: string, number: string): IssueRow | undefined {
    for (const candidate of issueNumbers(number)) {
        const issue = issues.get(`${language}/${candidate}`)
        if (issue) return issue
    }
}

const folder = process.argv[2]
const dry = process.argv.includes("--dry-run")
if (!folder || folder.startsWith("--")) {
    console.error("usage: seed.ts <digits.solutions corpus folder> [--dry-run]")
    process.exit(1)
}

const started = performance.now()
const seconds = () => `${((performance.now() - started) / 1000).toFixed(1)}s`

const issues = new Map<string, IssueRow>()
for (const row of await db.issue.findMany({ select: { language: true, number: true, date: true, indexSource: true } })) {
    issues.set(`${row.language}/${row.number}`, row)
}
console.log(`${issues.size} issues in the database`)

// What the seed writes for an issue: its state (null: leave it) and printed pages.
type IssueSeed = { language: string; number: string; state: string | null; first: number | null; last: number | null; entries: number }
const issueSeeds: IssueSeed[] = []
const skippedIssues = { ar: [] as string[], fr: [] as string[] }
for (const { language, issues: file, entries: entriesFile } of EDITIONS) {
    const rows = readCsv(await Bun.file(join(folder, file)).text())
    const counts = new Map<string, number>()
    for (const row of readCsv(await Bun.file(join(folder, entriesFile)).text())) {
        counts.set(row.issue!, (counts.get(row.issue!) ?? 0) + 1)
    }
    for (const row of rows) {
        const number = row.issue!.trim()
        const known = find(language, number)
        if (!known) {
            skippedIssues[language as "ar" | "fr"].push(number)
            continue
        }
        if (known.indexSource !== null && known.indexSource !== SOURCE) continue
        const { first, last } = printedRange(row)
        issueSeeds.push({ language, number: known.number, state: indexState(row.status!, counts.get(number) ?? 0), first, last, entries: counts.get(number) ?? 0 })
    }
}
console.log(`${issueSeeds.length} issues of digits.solutions are ours to seed (${seconds()})`)

// Issues: written only where the state, the source or the pages differ. A state of null (not
// read by digits.solutions) only records the printed pages.
let issuesChanged = 0
if (!dry) {
    for (let i = 0; i < issueSeeds.length; i += BATCH) {
        const part = issueSeeds.slice(i, i + BATCH)
        issuesChanged += await db.$executeRawUnsafe(
            `UPDATE "Issue" i SET
                "indexState" = COALESCE(v.state, i."indexState"),
                "indexSource" = CASE WHEN v.state IS NULL THEN i."indexSource" ELSE '${SOURCE}' END,
                "indexedAt" = CASE WHEN v.state IS NULL THEN i."indexedAt" ELSE now() END,
                "printedFirst" = v.first::int, "printedLast" = v.last::int,
                "locationState" = 'pending', "locationAttempts" = 0, "locationError" = NULL,
                "updatedAt" = now()
            FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS v(language, number, state, first, last)
            WHERE i.language = v.language AND i.number = v.number
                AND (i."indexSource" IS NULL OR i."indexSource" = '${SOURCE}')
                AND (v.state IS NOT NULL AND (i."indexState" IS DISTINCT FROM v.state OR i."indexSource" IS DISTINCT FROM '${SOURCE}')
                    OR (i."printedFirst", i."printedLast") IS DISTINCT FROM (v.first::int, v.last::int))`,
            part.map((s) => s.language),
            part.map((s) => s.number),
            part.map((s) => s.state),
            part.map((s) => s.first?.toString() ?? null),
            part.map((s) => s.last?.toString() ?? null),
        )
    }
}
console.log(`${issuesChanged} issues updated (${seconds()})`)

// Entries the seed leaves alone: our own readings.
const own = new Set<string>()
for (const row of await db.$queryRawUnsafe<{ language: string; number: string; position: number }[]>(
    `SELECT language, number, position FROM "Entry" WHERE source <> '${SOURCE}'`,
)) {
    own.add(`${row.language}/${row.number}#${row.position}`)
}

type Written = SeedEntry & { flags: Flag[] }
const stats = {
    seeded: { ar: 0, fr: 0 },
    inserted: 0,
    updated: 0,
    kept: 0, // our own readings, not overwritten
    deleted: 0,
    skippedEntries: { ar: 0, fr: 0 },
    skippedIssues: new Map<string, number>(), // issue → entries, for the issues we do not have
    notSeededIssues: new Map<string, number>(), // owned by another source
}
const flagCounts = new Map<string, number>()
const flagExamples = new Map<string, string[]>()
let flagged = 0

async function write(batch: Written[]): Promise<void> {
    if (dry || batch.length === 0) return
    const text = (pick: (e: Written) => string | number | null) => batch.map((e) => {
        const value = pick(e)
        return value === null ? null : String(value)
    })
    const rows = await db.$queryRawUnsafe<{ inserted: boolean; language: string; number: string }[]>(
        `INSERT INTO "Entry" (language, number, position, section, type, issuer, "textNumber", date, "hijriDate",
                title, "printedStart", "printedEnd", "pageNote", raw, source, "seededAt", "updatedAt")
        SELECT v.language, v.number, v.position::int, v.section, v.type, v.issuer, v.textnumber, v.date::date, v.hijri,
                v.title, v.start::int, v.stop::int, v.note, v.raw, '${SOURCE}', now(), now()
        FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[])
            AS v(language, number, position, section, type, issuer, textnumber, date, hijri, title, start, stop, note, raw)
        ON CONFLICT (language, number, position) DO UPDATE SET
            section = EXCLUDED.section, type = EXCLUDED.type, issuer = EXCLUDED.issuer, "textNumber" = EXCLUDED."textNumber",
            date = EXCLUDED.date, "hijriDate" = EXCLUDED."hijriDate", title = EXCLUDED.title,
            "printedStart" = EXCLUDED."printedStart", "printedEnd" = EXCLUDED."printedEnd", "pageNote" = EXCLUDED."pageNote",
            raw = EXCLUDED.raw, "seededAt" = EXCLUDED."seededAt", "updatedAt" = EXCLUDED."updatedAt"
        WHERE "Entry".source = '${SOURCE}' AND (
            "Entry".section, "Entry".type, "Entry".issuer, "Entry"."textNumber", "Entry".date, "Entry"."hijriDate", "Entry".title,
            "Entry"."printedStart", "Entry"."printedEnd", "Entry"."pageNote", "Entry".raw
        ) IS DISTINCT FROM (
            EXCLUDED.section, EXCLUDED.type, EXCLUDED.issuer, EXCLUDED."textNumber", EXCLUDED.date, EXCLUDED."hijriDate", EXCLUDED.title,
            EXCLUDED."printedStart", EXCLUDED."printedEnd", EXCLUDED."pageNote", EXCLUDED.raw
        )
        RETURNING (xmax = 0) AS inserted, language, number`,
        text((e) => e.language), text((e) => e.number), text((e) => e.position), text((e) => e.section),
        text((e) => e.type), text((e) => e.issuer), text((e) => e.textNumber), text((e) => e.date),
        text((e) => e.hijriDate), text((e) => e.title), text((e) => e.printedStart), text((e) => e.printedEnd),
        text((e) => e.pageNote), text((e) => e.raw),
    )
    for (const row of rows) row.inserted ? stats.inserted++ : stats.updated++
    // The flags of the batch's entries, stage index: upserted, and what the pass did not raise
    // is resolved (services/flags record). The location stage's flags — page-unconfirmed — are
    // not this stage's, so they are left as they are.
    const subjects = batch.map<Subject>((e) => ({ subject: "entry", language: e.language, number: e.number, position: e.position }))
    for (const write of record(db, "index", subjects, batch.map((e) => detections(e.flags)))) await write
    // Where the texts of these issues start has to be found again.
    const changed = [...new Set(rows.map((row) => `${row.language}/${row.number}`))]
    if (changed.length) {
        await db.$executeRawUnsafe(
            `UPDATE "Issue" SET "locationState" = 'pending', "locationAttempts" = 0, "locationError" = NULL
            WHERE language || '/' || number = ANY($1::text[]) AND "locationState" <> 'pending'`,
            changed,
        )
    }
}

const seedable = new Map(issueSeeds.map((s) => [`${s.language}/${s.number}`, s]))
for (const { language, entries: file } of EDITIONS) {
    const byIssue = new Map<string, Record<string, string>[]>()
    for (const row of readCsv(await Bun.file(join(folder, file)).text())) {
        const list = byIssue.get(row.issue!.trim())
        if (list) list.push(row)
        else byIssue.set(row.issue!.trim(), [row])
    }

    let batch: Written[] = []
    const maxima: { language: string; number: string; max: number }[] = []
    for (const [digitsNumber, rows] of byIssue) {
        const issue = find(language, digitsNumber)
        const number = issue?.number ?? digitsNumber
        const seed = seedable.get(`${language}/${number}`)
        if (!issue) {
            stats.skippedEntries[language as "ar" | "fr"] += rows.length
            stats.skippedIssues.set(`${language}/${digitsNumber}`, rows.length)
            continue
        }
        if (!seed) {
            stats.notSeededIssues.set(`${language}/${number}`, rows.length)
            continue
        }
        const entries = rows.map((row) => ({ ...seedEntry(language, row), number }))
        const facts: EntryFacts[] = entries.map((e) => ({ ...e, date: e.date ? new Date(`${e.date}T00:00:00Z`) : null }))
        const flags = verifyEntries(facts, { date: issue.date, printedFirst: seed.first, printedLast: seed.last })
        maxima.push({ language, number, max: Math.max(...entries.map((e) => e.position)) })
        for (const entry of entries) {
            if (own.has(`${language}/${number}#${entry.position}`)) {
                stats.kept++
                continue
            }
            const entryFlags = flags.get(entry.position) ?? []
            stats.seeded[language as "ar" | "fr"]++
            if (entryFlags.length > 0) flagged++
            for (const flag of entryFlags) {
                flagCounts.set(flag, (flagCounts.get(flag) ?? 0) + 1)
                const examples = flagExamples.get(flag) ?? []
                if (examples.length < 3) examples.push(`${language}/${number}#${entry.position}`)
                flagExamples.set(flag, examples)
            }
            batch.push({ ...entry, flags: entryFlags })
            if (batch.length >= BATCH) {
                await write(batch)
                batch = []
            }
        }
    }
    await write(batch)

    // Entries of digits.solutions' that its newer files no longer list.
    if (!dry) {
        stats.deleted += await db.$executeRawUnsafe(
            `DELETE FROM "Entry" e USING unnest($1::text[], $2::text[], $3::text[]) AS v(language, number, max)
            WHERE e.language = v.language AND e.number = v.number AND e.source = '${SOURCE}' AND e.position > v.max::int`,
            maxima.map((m) => m.language), maxima.map((m) => m.number), maxima.map((m) => String(m.max)),
        )
    }
    console.log(`${language}: ${stats.seeded[language as "ar" | "fr"]} entries (${seconds()})`)
}

// The summary.
const unchanged = stats.seeded.ar + stats.seeded.fr - stats.inserted - stats.updated
console.log(`\nentries seeded: ar ${stats.seeded.ar}, fr ${stats.seeded.fr}${dry ? " (dry run: nothing written)" : ""}`)
console.log(`  inserted ${stats.inserted}, updated ${stats.updated}, unchanged ${dry ? "?" : unchanged}, own readings kept ${stats.kept}, stale deleted ${stats.deleted}`)
console.log(`entries skipped, no issue in the database: ar ${stats.skippedEntries.ar}, fr ${stats.skippedEntries.fr} (${stats.skippedIssues.size} issues, e.g. ${[...stats.skippedIssues].slice(0, 8).map(([k, n]) => `${k} (${n})`).join(", ")})`)
console.log(`entries of issues owned by another source, skipped: ${[...stats.notSeededIssues.values()].reduce((a, b) => a + b, 0)}`)
console.log(`issues in digits.solutions' files that we lack: ar ${skippedIssues.ar.length}, fr ${skippedIssues.fr.length}${skippedIssues.ar.length + skippedIssues.fr.length ? ` e.g. ${[...skippedIssues.ar.slice(0, 5).map((n) => `ar/${n}`), ...skippedIssues.fr.slice(0, 5).map((n) => `fr/${n}`)].join(", ")}` : ""}`)

console.log("\nissues per indexState:")
for (const row of await db.$queryRawUnsafe<{ language: string; state: string; source: string | null; n: number }[]>(
    `SELECT language, "indexState" AS state, "indexSource" AS source, count(*)::int AS n FROM "Issue" GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
)) {
    console.log(`  ${row.language}  ${row.state.padEnd(8)} ${String(row.source ?? "-").padEnd(16)} ${row.n}`)
}

console.log(`\nentries with at least one flag: ${flagged} of ${stats.seeded.ar + stats.seeded.fr}`)
for (const [flag, count] of [...flagCounts].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${flag.padEnd(17)} ${String(count).padStart(7)}   e.g. ${flagExamples.get(flag)!.join(", ")}`)
}
await seedTexts(folder, dry)
await seedVisionPages(folder, dry)
await seedAknDocuments(folder, dry)

console.log(`\ndone in ${seconds()}`)
process.exit(0)
