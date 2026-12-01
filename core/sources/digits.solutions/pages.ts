// The vision-pages pass of the digits.solutions seed (called by seed.ts, after the texts): imports
// digits.solutions' page transcriptions (its laboratory/corpus/vision-pages/, one file per page it
// paid a model to transcribe: 586 pages of 16 scanned Arabic issues, $23 of paid reading) into
// ModelCall, the cache the page reader (services/pages) reads through. A transcribed page is
// answered from the cache whatever model is configured (models.latest without a model), so those
// pages are never paid for again.
//
//   - A row is the file as it came (ModelCall.response: issue, pdf_page, printed_page, text, model,
//     cost — services/models/imported.ts serves it back as the answer "the printed page number on
//     the first line, then the transcription"). Its identity is the reader's: purpose "page",
//     subject "ar/<issue>#p<pdf page>", filed under the model that read the page (the file's
//     `model` field, not its name), provider "digits.solutions", at the cost digits.solutions paid.
//     `inputHash` is the constant provider name: imported rows are never looked up by a request's
//     hash, only found by purpose and subject.
//   - Running it again changes nothing: rows are inserted where they are not (ON CONFLICT DO
//     NOTHING), and a page's printed number fills Page.printed only where the page row exists and
//     its printed number is still unknown — scanned issues' running headers never read, and
//     inspection's own reading is never overwritten. The pages of issues we have not inspected yet
//     have no row to fill: re-run this seed when inspection reaches their issues.
//   - digits.solutions' issue numbers are ours through map.ts' aliases; an issue we do not have is
//     skipped and counted.
//
// Besides writing, it cross-checks what it reads and reports: pages outside their issue's PDF
// pages, models prices.ts does not know (they can be read from the cache, never re-called), and
// page rows whose own printed number differs from digits.solutions' (ours is kept, with examples).
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import db from "../../services/database"
import { type Prisma } from "../../services/database/client/client"
import { PRICES } from "../../services/models"
import { PROVIDER } from "../../services/models/imported"
import { PURPOSE, subject } from "../../services/pages/vision"
import { issueNumbers } from "./map"

const LANGUAGE = "ar" // digits.solutions transcribed pages of the Arabic edition only
const BATCH = 200

// A vision-pages file, mapped to our issue.
interface Page {
    name: string // the file's name ("2315-10.json"), so a row traces back to it
    number: string // our issue for digits.solutions' (through map.ts' aliases)
    digits: string // digits.solutions' issue number, as written in the file
    index: number // the pdf_page, the page's 1-based position in the issue's PDF
    printed: number | null // printed_page, the number printed on the page as the model read it
    text: string // the transcription
    model: string // the model that read the page
    cost: number // what it cost digits.solutions, USD
}

function show(examples: string[], total: number): string {
    return total === 0 ? "" : `   e.g. ${examples.slice(0, 4).join("; ")}`
}

export async function seedVisionPages(folder: string, dry: boolean): Promise<void> {
    const started = performance.now()
    const seconds = () => `${((performance.now() - started) / 1000).toFixed(1)}s`
    const path = join(folder, "vision-pages")

    const issues = new Map<string, number | null>()
    for (const row of await db.issue.findMany({ where: { language: LANGUAGE }, select: { number: true, pages: true } })) {
        issues.set(row.number, row.pages)
    }
    console.log(`\nvision pages: ${issues.size} ${LANGUAGE} issues in the database (${seconds()})`)

    const pages: Page[] = []
    const unreadable: string[] = []
    const skippedNoIssue = new Set<string>()
    const outside: string[] = []
    const unknownModels = new Map<string, number>()
    for (const name of (await readdir(path)).sort()) {
        if (!name.endsWith(".json")) continue
        let row: Record<string, unknown>
        try {
            row = JSON.parse(await Bun.file(join(path, name)).text()) as Record<string, unknown>
        } catch (error) {
            unreadable.push(`${name}: ${(error as Error).message}`)
            continue
        }
        const issue = `${row.issue ?? ""}`.trim()
        const index = row.pdf_page
        const printed = row.printed_page
        const text = row.text
        const model = `${row.model ?? ""}`.trim()
        const cost = row.cost
        if (
            !issue || typeof index !== "number" || !Number.isInteger(index) || index < 1 || typeof text !== "string" || !text.trim()
            || !model || typeof cost !== "number" || !(cost >= 0 && cost < 1)
            || !(printed === null || (typeof printed === "number" && Number.isInteger(printed) && printed >= -99))
        ) {
            unreadable.push(`${name}: not a vision-pages row`)
            continue
        }
        const number = issueNumbers(issue).find((candidate) => issues.has(candidate))
        if (number === undefined) {
            skippedNoIssue.add(issue)
            continue
        }
        const ourPages = issues.get(number)
        if (ourPages != null && index > ourPages) outside.push(`${LANGUAGE}/${number}#p${index} (the issue has ${ourPages} pages)`)
        if (!PRICES[model]) unknownModels.set(model, (unknownModels.get(model) ?? 0) + 1)
        pages.push({ name, number, digits: issue, index, printed, text, model, cost })
    }
    console.log(`${pages.length} pages read of ${(await readdir(path)).length} files (${seconds()})`)

    // ModelCall: the files as they came, filed under the reader's subjects.
    let inserted = 0
    if (!dry) {
        for (let i = 0; i < pages.length; i += BATCH) {
            inserted += (await db.modelCall.createMany({
                data: pages.slice(i, i + BATCH).map((page) => ({
                    purpose: PURPOSE,
                    subject: subject(LANGUAGE, page.number, page.index),
                    model: page.model,
                    inputHash: PROVIDER,
                    provider: PROVIDER,
                    request: { imported: PROVIDER, file: page.name, issue: page.digits } as Prisma.InputJsonValue,
                    response: {
                        issue: page.digits,
                        pdf_page: page.index,
                        printed_page: page.printed,
                        text: page.text,
                        model: page.model,
                        cost: page.cost,
                    } as Prisma.InputJsonValue,
                    inputTokens: 0, // digits.solutions kept the cost, not the usage
                    outputTokens: 0,
                    costUsd: page.cost,
                    batchId: null,
                })),
                skipDuplicates: true,
            })).count
        }
    }

    // Page.printed: the printed number a transcription read, where our own page row exists and
    // never found one (scanned issues: the running headers do not read). unnest preserves the
    // input's order, so found[i] is withPrinted[i]'s row.
    const withPrinted = pages.filter((page) => page.printed !== null)
    const found = await db.$queryRawUnsafe<{ present: boolean; printed: number | null }[]>(
        `SELECT (p.index IS NOT NULL) AS present, p.printed::int AS printed
        FROM unnest($1::text[], $2::int[]) AS v(number, index)
        LEFT JOIN "Page" p
            ON p.language = '${LANGUAGE}' AND p.number = v.number AND p.index = v.index`,
        withPrinted.map((page) => page.number),
        withPrinted.map((page) => page.index),
    )
    const have = found.filter((row) => row.present).length
    const fill: { number: string; index: number; printed: number }[] = []
    const differ: string[] = []
    for (let i = 0; i < found.length; i++) {
        const page = withPrinted[i]!
        const row = found[i]!
        if (!row.present) continue
        if (row.printed === null) fill.push({ number: page.number, index: page.index, printed: page.printed! })
        else if (row.printed !== page.printed) differ.push(`${LANGUAGE}/${page.number}#p${page.index}: ours ${row.printed}, digits' ${page.printed}`)
    }
    let filled = 0
    if (!dry && fill.length) {
        filled = await db.$executeRawUnsafe(
            `UPDATE "Page" p SET printed = v.printed::int
            FROM unnest($1::text[], $2::int[], $3::int[]) AS v(number, index, printed)
            WHERE p.language = '${LANGUAGE}' AND p.number = v.number AND p.index = v.index
                AND p.printed IS NULL`,
            fill.map((row) => row.number),
            fill.map((row) => row.index),
            fill.map((row) => row.printed),
        )
    }

    // The summary.
    const models = new Map<string, { pages: number; cost: number }>()
    for (const page of pages) {
        const entry = models.get(page.model) ?? { pages: 0, cost: 0 }
        models.set(page.model, { pages: entry.pages + 1, cost: entry.cost + page.cost })
    }
    const issues_ = new Map<string, number>()
    for (const page of pages) issues_.set(page.number, (issues_.get(page.number) ?? 0) + 1)
    console.log(
        `vision pages imported: ${pages.length} over ${issues_.size} issues, $${pages.reduce((total, page) => total + page.cost, 0).toFixed(2)} as digits.solutions paid${dry ? " (dry run: nothing written)" : ""}`,
    )
    console.log(`  inserted ${inserted}, unchanged ${dry ? "?" : pages.length - inserted}`)
    console.log(
        `  by model: ${[...models].sort((a, b) => b[1].pages - a[1].pages).map(([model, { pages: p, cost }]) => `${model} ${p} ($${cost.toFixed(4)})`).join(", ")}`,
    )
    console.log(`  by issue: ${[...issues_].sort((a, b) => b[1] - a[1]).map(([no, n]) => `${LANGUAGE}/${no} ${n}`).join(", ")}`)
    console.log(`  pages skipped, no issue in the database: ${skippedNoIssue.size}${[...skippedNoIssue].length ? `   e.g. ${[...skippedNoIssue].slice(0, 4).join("; ")}` : ""}`)
    console.log(`  files unreadable: ${unreadable.length}${show(unreadable, unreadable.length)}`)
    console.log(`  pages outside their issue's pdf pages: ${outside.length}${show(outside, outside.length)}`)
    console.log(
        `  models prices.ts does not know (readable from the cache, never re-called): ${[...unknownModels].map(([model, n]) => `${model} ${n}`).join(", ") || "none"}`,
    )
    console.log(`Page.printed filled where still unknown: ${filled} of ${withPrinted.length} transcribed pages (${have} have a Page row)`)
    console.log(`  our own printed number differs, ours kept: ${differ.length}${show(differ, differ.length)}`)
    console.log(`  pages with no Page row yet: ${withPrinted.length - have} — re-run this seed once inspection reaches their issues`)
    console.log(`vision pages done in ${seconds()}`)
}
