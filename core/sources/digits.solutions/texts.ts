// The texts pass of the digits.solutions seed (called by seed.ts, after the entries): imports
// digits.solutions' extracted texts (its laboratory/corpus folder: texts.csv and texts/<id>.txt,
// 472 texts of 292 Arabic issues) into Text, one per Entry. The mapping is in texts-map.ts. The rules:
//
//   - A text is seeded only if its Entry exists (same issue, through map.ts' aliases for the
//     supplements, and same position); otherwise it is skipped and counted.
//   - A Text whose source is not "digits.solutions" (our own reading) is never overwritten.
//   - Running it again changes nothing: a row is written only when a field differs. The lines
//     (jsonb) are compared as they are, with the other fields, in the ON CONFLICT ... WHERE: the
//     whole corpus is 13.5 MB, so a hash column to spare the comparison would save nothing.
//   - `vision` is true when the body came from a paid vision read (texts-map.ts has the rule): on
//     text-layer texts our own later reading replaces digits.solutions', on vision ones it does not.
//   - The state is ok when digits.solutions' checks found nothing, review otherwise.
//
// Besides writing, it cross-checks what it reads and reports: the text's number and type against
// the Entry's, chars and lines against the body file, the pdf pages against the issue's.
import { join } from "node:path"
import db from "../../services/database"
import { record, splitChecks, type Subject } from "../../services/flags"
import { normalizeType } from "../../services/index/types"
import { readCsv } from "./csv"
import { issueNumbers, SOURCE } from "./map"
import { bodyLines, seedState, seedText, textFile, type SeedText } from "./texts-map"

const LANGUAGE = "ar" // digits.solutions extracted Arabic texts only
const BATCH_CHARS = 8_000_000 // of body text in one statement

type Written = SeedText & { lines: string; chars: number; lineCount: number; state: string }

function show(examples: string[], total: number): string {
    return total === 0 ? "" : `   e.g. ${examples.slice(0, 4).join("; ")}`
}

export async function seedTexts(folder: string, dry: boolean): Promise<void> {
    const started = performance.now()
    const seconds = () => `${((performance.now() - started) / 1000).toFixed(1)}s`

    const rows = readCsv(await Bun.file(join(folder, "texts.csv")).text())
    const entries = new Map<string, { textNumber: string | null; type: string; printedStart: number }>()
    for (const row of await db.$queryRawUnsafe<{ number: string; position: number; textNumber: string | null; type: string; printedStart: number }[]>(
        `SELECT number, position, "textNumber", type, "printedStart" FROM "Entry" WHERE language = '${LANGUAGE}'`,
    )) {
        entries.set(`${row.number}#${row.position}`, row)
    }
    const issues = new Map<string, { pages: number | null; printedFirst: number | null }>()
    for (const row of await db.issue.findMany({ where: { language: LANGUAGE }, select: { number: true, pages: true, printedFirst: true } })) {
        issues.set(row.number, row)
    }
    const own = new Set<string>()
    for (const row of await db.$queryRawUnsafe<{ number: string; position: number }[]>(
        `SELECT number, position FROM "Text" WHERE language = '${LANGUAGE}' AND source IS DISTINCT FROM '${SOURCE}'`,
    )) {
        own.add(`${row.number}#${row.position}`)
    }
    console.log(`\ntexts: ${rows.length} rows in texts.csv, ${entries.size} ar entries in the database (${seconds()})`)

    const skipped = { noEntry: [] as string[], noFile: [] as string[] }
    const mismatch = {
        number: [] as string[], type: [] as string[], chars: [] as string[], lines: [] as string[], pages: [] as string[],
    }
    let kept = 0
    let inserted = 0
    let updated = 0
    let seeded = 0
    const byState = new Map<string, number>()
    const byVision = new Map<boolean, number>()
    const checkCounts = new Map<string, number>()
    const checkExamples = new Map<string, string[]>()
    let batch: Written[] = []
    let batchChars = 0

    async function write(): Promise<void> {
        const part = batch
        batch = []
        batchChars = 0
        if (dry || part.length === 0) return
        const text = (pick: (t: Written) => string | number | boolean | null) => part.map((t) => {
            const value = pick(t)
            return value === null ? null : String(value)
        })
        const result = await db.$queryRawUnsafe<{ inserted: boolean }[]>(
            `INSERT INTO "Text" (language, number, position, "pdfStart", "pdfEnd", located, lines, chars, "lineCount", articles,
                    "imagePages", opening, closing, state, source, vision, "seededAt", "updatedAt")
            SELECT v.language, v.number, v.position::int, v.pdfstart::int, v.pdfend::int, v.located, v.lines::jsonb, v.chars::int,
                    v.linecount::int, v.articles::int, v.imagepages::int, v.opening, v.closing, v.state,
                    '${SOURCE}', v.vision::boolean, now(), now()
            FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                    $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::text[])
                AS v(language, number, position, pdfstart, pdfend, located, lines, chars, linecount, articles, imagepages,
                    opening, closing, state, vision)
            ON CONFLICT (language, number, position) DO UPDATE SET
                "pdfStart" = EXCLUDED."pdfStart", "pdfEnd" = EXCLUDED."pdfEnd", located = EXCLUDED.located, lines = EXCLUDED.lines,
                chars = EXCLUDED.chars, "lineCount" = EXCLUDED."lineCount", articles = EXCLUDED.articles,
                "imagePages" = EXCLUDED."imagePages", opening = EXCLUDED.opening, closing = EXCLUDED.closing,
                state = EXCLUDED.state, vision = EXCLUDED.vision,
                "seededAt" = EXCLUDED."seededAt", "updatedAt" = EXCLUDED."updatedAt"
            WHERE "Text".source = '${SOURCE}' AND (
                "Text"."pdfStart", "Text"."pdfEnd", "Text".located, "Text".lines, "Text".chars, "Text"."lineCount", "Text".articles,
                "Text"."imagePages", "Text".opening, "Text".closing, "Text".state, "Text".vision
            ) IS DISTINCT FROM (
                EXCLUDED."pdfStart", EXCLUDED."pdfEnd", EXCLUDED.located, EXCLUDED.lines, EXCLUDED.chars, EXCLUDED."lineCount", EXCLUDED.articles,
                EXCLUDED."imagePages", EXCLUDED.opening, EXCLUDED.closing, EXCLUDED.state, EXCLUDED.vision
            )
            RETURNING (xmax = 0) AS inserted`,
            text((t) => t.language), text((t) => t.number), text((t) => t.position), text((t) => t.pdfStart), text((t) => t.pdfEnd),
            text((t) => t.located), text((t) => t.lines), text((t) => t.chars), text((t) => t.lineCount), text((t) => t.articles),
            text((t) => t.imagePages), text((t) => t.opening), text((t) => t.closing),
            text((t) => t.state), text((t) => t.vision),
        )
        for (const row of result) row.inserted ? inserted++ : updated++
        // digits.solutions' checks, as flags of stage `texts` (services/flags): what the seed
        // now raises is upserted, and the rest of this stage's open flags on these texts is
        // resolved. Our own reading of a text is another row's (the seed skips texts it owns),
        // and the location stage's flags are another stage's, so neither is touched here.
        const subjects = part.map<Subject>((t) => ({ subject: "text", language: t.language, number: t.number, position: t.position }))
        for (const write of record(db, "texts", subjects, part.map((t) => splitChecks(t.checks)))) await write
    }

    for (const row of rows) {
        const parsed = seedText(LANGUAGE, row)
        const id = row.id!.trim()
        // Our issue for digits.solutions' number: the supplements' other spellings.
        const number = issueNumbers(parsed.number).find((candidate) => entries.has(`${candidate}#${parsed.position}`))
        if (number === undefined) {
            skipped.noEntry.push(`${LANGUAGE}/${id}`)
            continue
        }
        const file = Bun.file(join(folder, textFile(id)))
        if (!(await file.exists())) {
            skipped.noFile.push(`${LANGUAGE}/${id}`)
            continue
        }
        if (own.has(`${number}#${parsed.position}`)) {
            kept++
            continue
        }
        const entry = entries.get(`${number}#${parsed.position}`)!
        const issue = issues.get(number)
        const body = bodyLines(await file.text())
        const where = `${LANGUAGE}/${number}#${parsed.position}`

        // Cross-checks.
        if ((parsed.csvNumber ?? null) !== (entry.textNumber ?? null)) {
            mismatch.number.push(`${where}: text ${JSON.stringify(parsed.csvNumber)}, entry ${JSON.stringify(entry.textNumber)}`)
        }
        if (normalizeType(parsed.csvType) !== entry.type) {
            mismatch.type.push(`${where}: text ${JSON.stringify(parsed.csvType)}, entry ${JSON.stringify(entry.type)}`)
        }
        if (parsed.declaredChars !== null && parsed.declaredChars !== body.chars) {
            mismatch.chars.push(`${where}: csv ${parsed.declaredChars}, file ${body.chars}`)
        }
        if (parsed.declaredLines !== null && parsed.declaredLines !== body.lineCount) {
            mismatch.lines.push(`${where}: csv ${parsed.declaredLines}, file ${body.lineCount}`)
        }
        if (issue?.pages != null && parsed.pdfStart !== null && parsed.pdfEnd !== null
            && (parsed.pdfStart < 1 || parsed.pdfEnd > issue.pages || parsed.pdfStart > parsed.pdfEnd)) {
            mismatch.pages.push(`${where}: pdf pages ${parsed.pdfStart}-${parsed.pdfEnd}, issue has ${issue.pages}`)
        }

        const state = seedState(parsed.checks)
        seeded++
        byState.set(state, (byState.get(state) ?? 0) + 1)
        byVision.set(parsed.vision, (byVision.get(parsed.vision) ?? 0) + 1)
        for (const code of parsed.checks) {
            const key = code.startsWith("other:") ? "other" : code
            checkCounts.set(key, (checkCounts.get(key) ?? 0) + 1)
            const examples = checkExamples.get(key) ?? []
            if (examples.length < 3) examples.push(key === "other" ? `${where} ${code}` : where)
            checkExamples.set(key, examples)
        }

        batch.push({ ...parsed, number, lines: JSON.stringify(body.lines), chars: body.chars, lineCount: body.lineCount, state })
        batchChars += body.chars
        if (batchChars >= BATCH_CHARS) await write()
    }
    await write()

    // The summary.
    const unchanged = seeded - inserted - updated
    console.log(`texts seeded: ${seeded}${dry ? " (dry run: nothing written)" : ""}`)
    console.log(`  inserted ${inserted}, updated ${updated}, unchanged ${dry ? "?" : unchanged}, own readings kept ${kept}`)
    console.log(`texts skipped, no entry in the database: ${skipped.noEntry.length}${show(skipped.noEntry, skipped.noEntry.length)}`)
    console.log(`texts skipped, no body file: ${skipped.noFile.length}${show(skipped.noFile, skipped.noFile.length)}`)
    console.log(`  by state: ${[...byState].sort().map(([k, n]) => `${k} ${n}`).join(", ")}`)
    console.log(`  by vision: true ${byVision.get(true) ?? 0}, false ${byVision.get(false) ?? 0}`)
    console.log("  checks:")
    for (const [code, count] of [...checkCounts].sort((a, b) => b[1] - a[1])) {
        console.log(`    ${code.padEnd(22)} ${String(count).padStart(4)}   e.g. ${checkExamples.get(code)!.join(", ")}`)
    }
    console.log("cross-checks (digits.solutions' texts against our entries, issues and the files):")
    console.log(`  number differs from the entry's: ${mismatch.number.length}${show(mismatch.number, mismatch.number.length)}`)
    console.log(`  type differs from the entry's: ${mismatch.type.length}${show(mismatch.type, mismatch.type.length)}`)
    console.log(`  chars differ from the file's: ${mismatch.chars.length}${show(mismatch.chars, mismatch.chars.length)}`)
    console.log(`  lines differ from the file's: ${mismatch.lines.length}${show(mismatch.lines, mismatch.lines.length)}`)
    console.log(`  pdf pages outside the issue's pages: ${mismatch.pages.length}${show(mismatch.pages, mismatch.pages.length)}`)
    console.log(`texts done in ${seconds()}`)
}
