// The bench of the index enricher's vision path, from the workload's own rule: measure "vision
// lines → our grammar" before any scanned index is drained, because digits.solutions' benchmark
// (100% recall at Sonnet + Opus, 99.7% at Qwen) asked a model for structured entries, not lines —
// and if lines read clearly worse, the reader returns entries directly for index pages instead
// (the fallback decision this bench feeds).
//
//   bun --env-file=secrets/pipeline.development.env run bench/indexes.ts [--dry]
//
// Two halves, both scored against known answers:
//
//   1. digits.solutions' bench: the ten issues it rendered to clean "scans" (its
//      laboratory/corpus/bench/pages/<issue>-p<page>.png, 150 dpi, 16 greys) whose indexes it read
//      from the text layer — the ground truth is absolute. The pages come from its folder, read
//      only; no PDF is opened.
//   2. real scanned issues it indexed (ar/6809, ar/6785, fr/6800: layer scan, its entries in the
//      database): the exact pages the enricher will pay for, rendered by our reader from R2 —
//      ground truth is digits.solutions' structured read, agreement rather than absolute truth
//      (it is the number the fallback decision runs on either way).
//
// Every page is asked in the reader's own words (services/pages/vision: the prompt, the answer's
// PRINTED_PAGE protocol), paid through services/models — BENCH_MODEL (default the reader's
// google/gemini-3.8-flash), BENCH_BUDGET_USD (default 5) caps the run — and filed under a
// `bench/<language>/<issue>#p<page>` subject, so the production cache stays clean. --dry pays for
// nothing: it lists the issues, the pages and what digits' measurement charged per page, and
// checks the ground truth is where it expects it.
//
// The score (digits' bench.py's): entries found (recall) and spurious (precision), matched by
// text number or — for an entry without one — by title; then, of the matched, the exact start
// page, the exact Gregorian date, and the mean title similarity.
import { join } from "node:path"
import db from "../services/database"
import { BudgetReached, type ModelRequest, createModels } from "../services/models"
import { LANES, PRICES, laneModels } from "../services/models"
import { type Language, key as pdfKey } from "../sources/sgg.gov.ma/editions"
import { withDocument } from "../services/pdf"
import { render } from "../services/pages/render"
import { MAX_TOKENS, PARAMETERS, parse, prompt } from "../services/pages/vision"
import { scanIssue, type ParsedEntry, type Reading } from "../services/index/grammar"
import { SOURCE } from "../sources/digits.solutions/map"

const MODEL = process.env.BENCH_MODEL ?? laneModels("vision", PRICES, LANES)[0]!
const BUDGET = Number(process.env.BENCH_BUDGET_USD ?? 5)
const DRY = process.argv.includes("--dry")

// digits.solutions' rendered bench (its pages folder), and the scanned issues for the production
// half. The corpus path: the bench runs from core/, digits.solutions sits beside journal.omg.ma.
const CORPUS = process.env.BENCH_CORPUS ?? join("..", "..", "digits.solutions", "services", "core", "laboratory", "corpus")
const PAGES = join(CORPUS, "bench", "pages")
const BENCH = ["4183", "5000", "5800", "6820", "6850", "7071", "7199", "7300", "7422", "7559"]
const RENDERED = BENCH.map((number) => ({ language: "ar" as Language, number }))
const SCANNED = [
    { language: "ar" as Language, number: "6809" },
    { language: "ar" as Language, number: "6785" },
    { language: "fr" as Language, number: "6800" },
]

// The ground truth digits.solutions left: the entries it seeded, one row per entry.
interface Truth {
    position: number
    type: string
    textNumber: string | null
    title: string | null
    date: Date | null
    page: number
}

// Titles, compared leniently (bench.py's normalise): no harakat or tatweel, one alef, ة as ه, ى as ي.
function plain(text: string): string {
    return text
        .normalize("NFKD")
        .replace(/[\u064B-\u065F\u0640]/g, "")
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/\W+/g, " ")
        .trim()
}

// How alike two titles are, 0 to 1 (a longest-common-subsequence ratio over the plain text).
function alike(one: string, other: string): number {
    const a = [...one]
    const b = [...other]
    if (!a.length || !b.length) return 0
    const row = [...Array(b.length + 1)].map((_, column) => column)
    for (const letter of a) {
        let diagonal = row[0]!
        for (let column = 0; column < b.length; column++) {
            const swap = row[column + 1]!
            row[column + 1] = letter === b[column] ? diagonal + 1 : Math.max(row[column + 1]!, row[column]!)
            diagonal = swap
        }
    }
    return (2 * row[b.length]!) / (a.length + b.length)
}

// One scored issue: ours parsed, against digits.solutions' entries.
function score(number: string, truth: Truth[], ours: ParsedEntry[]): string {
    const spent = new Set<number>()
    const match = (entry: ParsedEntry): Truth | null => {
        const byNumber = entry.textNumber
            ? truth.find((row) => !spent.has(row.position) && row.textNumber === entry.textNumber)
            : undefined
        if (byNumber) return byNumber
        if (!entry.title) return null
        const title = plain(entry.title)
        if (title.length < 10) return null // too short to tell apart
        return (
            truth
                .filter((row) => !spent.has(row.position) && row.title)
                .map((row) => [row, alike(title, plain(row.title!))] as const)
                .filter(([, ratio]) => ratio > 0.8)
                .sort((one, other) => other[1] - one[1])[0]?.[0] ?? null
        )
    }
    let page = 0
    let date = 0
    let titles = 0
    for (const entry of ours) {
        const row = match(entry)
        if (!row) continue
        spent.add(row.position)
        if (entry.printedStart === row.page) page++
        if (row.date && entry.date === row.date.toISOString().slice(0, 10)) date++
        titles += alike(plain(entry.title ?? ""), plain(row.title ?? ""))
    }
    const matched = spent.size
    return (
        `${number}: ${ours.length} parsed of ${truth.length} (${Math.round((100 * matched) / Math.max(1, truth.length))}% found, ` +
        `${ours.length - matched} spurious; page ${Math.round((100 * page) / Math.max(1, matched))}%, ` +
        `date ${Math.round((100 * date) / Math.max(1, matched))}%, title ${(titles / Math.max(1, matched)).toFixed(2)}`
    )
}

async function truth(language: Language, number: string): Promise<Truth[]> {
    return (await db.entry.findMany({
        where: { language, number, source: SOURCE },
        orderBy: { position: "asc" },
        select: { position: true, type: true, textNumber: true, title: true, date: true, printedStart: true },
    })) as Truth[]
}

async function pages(issue: { language: Language; number: string; pages: number }): Promise<{ index: number; png: Uint8Array }[]> {
    if (RENDERED.some((row) => row.number === issue.number)) {
        return Promise.all(
            [...(await Array.fromAsync(new Bun.Glob(`${issue.number}-p*.png`).scan({ cwd: PAGES })))]
                .sort()
                .map(async (file) => ({
                    index: Number(/-p(\d+)\./.exec(file)![1]!),
                    png: new Uint8Array(await Bun.file(join(PAGES, file)).arrayBuffer()),
                })),
        )
    }
    return (
        await withDocument(pdfKey(issue.language, issue.number), async (document) => {
            const out: { index: number; png: Uint8Array }[] = []
            for (let index = 1; index <= Math.min(4, issue.pages); index++) {
                const page = await document.getPage(index)
                out.push({ index, png: (await render(page)).png })
                page.cleanup()
            }
            return out
        })
    ).value
}

const models = createModels({ budgetUsd: BUDGET })

// The bench: one issue's pages asked of the model, parsed by the grammar, scored.
async function run(issue: { language: Language; number: string }): Promise<void> {
    const facts = await db.issue.findUniqueOrThrow({
        where: { language_number: { language: issue.language, number: issue.number } },
        select: { pages: true },
    })
    const images = await pages({ ...issue, pages: facts.pages! })
    const truthRows = await truth(issue.language, issue.number)
    if (!truthRows.length) {
        console.log(`${issue.number}: no ground truth in the database, skipped`)
        return
    }
    if (DRY) {
        const mine = RENDERED.some((row) => row.number === issue.number) ? "rendered pages" : "scan to render from R2"
        console.log(`${issue.number}: ${images.length} ${mine}, ${truthRows.length} entries as answers`)
        return
    }
    const readings: Reading[] = []
    for (const page of images) {
        const request: ModelRequest = {
            purpose: "page",
            subject: `bench/${issue.language}/${issue.number}#p${page.index}`,
            model: MODEL,
            prompt: prompt(issue.language),
            images: [{ mediaType: "image/png", data: page.png }],
            maxTokens: MAX_TOKENS,
            parameters: PARAMETERS,
        }
        const answer = await models.call(request)
        try {
            const parsed = parse(answer.text, MODEL, answer.stopReason !== "max_tokens" && answer.stopReason !== "length")
            readings.push({ from: "vision", model: MODEL, printed: parsed.printed, lines: parsed.lines })
        } catch (error) {
            console.log(`  ${issue.number} p${page.index}: not a transcription (${(error as Error).message})`)
        }
    }
    const scan = scanIssue(issue.language, facts.pages!, readings)
    console.log(
        `${score(issue.number, truthRows, scan.entries)}${scan.reason ? ` [${scan.state}: ${scan.reason}]` : ""}`,
    )
}

const issues = [...RENDERED, ...SCANNED]
console.log(
    `index vision bench: ${RENDERED.length} rendered issues, ${SCANNED.length} scanned ones, MODEL=${MODEL}, budget $${BUDGET}${DRY ? ", dry run" : ""}`,
)
try {
    for (const issue of issues) await run(issue)
} catch (error) {
    if (!(error instanceof BudgetReached)) throw error
    console.log(`budget reached: ${error.message}`)
}
console.log(`paid: $${models.spent.toFixed(4)}`)
await db.$disconnect()
