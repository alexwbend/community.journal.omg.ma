// Archives the document of every stored decision that is not in R2 yet: the ruling, its
// dissents and signatures are the document the site stores itself (the hidden input its pages
// are printed from), so the pass downloads the decision's page, keeps that document, saves it
// under `courconstitutionnelle.ma/<sourceId>.html` (site.ts), reads the acts the ruling judges
// out of it (acts.ts) and stores them as the decision's DecisionAct rows — where the citation
// graph's resolution can reach them, once the acts they name are the corpus' own. No PDF is
// served per decision on the site: the page's print button renders this very document; the
// court's document for each decision is HTML.
//
// Running it twice is harmless: archived decisions are skipped. A document that failed to
// download is retried by the next run — one that is genuinely missing on the site is reported
// and retried daily, the way sgg.gov.ma's missing issue PDFs are.
//
//   bun run sources/courconstitutionnelle.ma/archive.ts [--dry] [<sourceId> …]
//
// --dry fetches and reads, prints what it would store, and writes nothing: a run against the
// real R2 bucket or database is never needed to see what the pass does. With ids, only those
// decisions are looked at, whatever their state.
import db from "../../services/database"
import { save } from "../../services/storage"
import { key, page } from "./site"
import { judgedActs } from "./acts"

const CONCURRENCY = Number(process.env.COURT_ARCHIVE_CONCURRENCY ?? 4)

// The document is not on the site: no ruling is served for the id (a 404, or a page without the
// input the ruling lives in). Retried daily, expected and only reported, never fatal.
class Missing extends Error {}

// The site is sometimes slow and drops a request: retry those with a growing pause. A missing
// document is not retried.
async function download(sourceId: number, attempts = 5): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(page(sourceId), {
                headers: { "accept-language": "ar,fr;q=0.9,en;q=0.8" },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (response.status === 404) throw new Missing(`${page(sourceId)}: 404`)
            if (!response.ok) throw new Error(`${page(sourceId)}: ${response.status}`)
            const html = await response.text()
            // The ruling as the site stores it: the input the print button copies the document
            // from, quotes escaped. The page renders the same document; this is its own form.
            const document = html.match(/<input type="hidden" id="decision-content" value="([^"]*)"/)?.[1]
            if (document === undefined) throw new Missing(`${page(sourceId)} carries no decision-content input`)
            return document.replaceAll("&quot;", '"')
        } catch (error) {
            if (error instanceof Missing || attempt >= attempts) throw error
            await Bun.sleep(attempt * 30_000)
        }
    }
}

// Runs `task` over `items`, `concurrency` at a time.
async function pool<T>(items: T[], concurrency: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}

const requested = process.argv.slice(2).filter((argument) => /^\d+$/.test(argument)).map(Number)
const dry = process.argv.includes("--dry")
const arguments_ = process.argv.slice(2).filter((argument) => !/^\d+$/.test(argument) && argument !== "--dry")
if (arguments_.length > 0) {
    console.error("Usage: bun run sources/courconstitutionnelle.ma/archive.ts [--dry] [<sourceId> …]")
    process.exit(2)
}

// Decisions without a stored document yet, or exactly the ones asked for.
const decisions = await db.decision.findMany({
    where: requested.length > 0 ? { sourceId: { in: requested } } : { archivedAt: null },
    select: { sourceId: true, instance: true, number: true },
    orderBy: { date: "desc" },
})

let archived = 0
const missing: number[] = []
const failed: number[] = []
let linked = 0

await pool(decisions, CONCURRENCY, async (decision) => {
    const target = key(decision.sourceId)
    try {
        const document = await download(decision.sourceId)
        const acts = judgedActs(document, decision.instance)
        if (dry) {
            console.log(
                `courconstitutionnelle.ma: ${decision.number} would store ${target} (${Buffer.byteLength(document, "utf8")} bytes, ${acts.length} acts judged: ${acts.map((act) => act.number).join(", ") || "none read"})`,
            )
        } else {
            await save(target, Buffer.from(document, "utf8"), "text/html; charset=utf-8")
            await db.$transaction([
                db.decisionAct.deleteMany({ where: { sourceId: decision.sourceId } }),
                ...(acts.length > 0
                    ? [
                          db.decisionAct.createMany({
                              data: acts.map((act) => ({
                                  sourceId: decision.sourceId,
                                  kind: act.kind,
                                  number: act.number,
                                  mention: act.mention,
                                  targetDoctype: act.targetDoctype,
                                  targetNumber: act.targetNumber,
                              })),
                          }),
                      ]
                    : []),
                db.decision.update({ where: { sourceId: decision.sourceId }, data: { archivedAt: new Date() } }),
            ])
            console.log(`courconstitutionnelle.ma: archived ${target} (${acts.length} acts judged)`)
        }
        archived++
        linked += acts.length
    } catch (error) {
        if (error instanceof Missing) {
            missing.push(decision.sourceId)
            console.warn(`courconstitutionnelle.ma: ${target}: ${(error as Error).message}`)
        } else {
            failed.push(decision.sourceId)
            console.error(`courconstitutionnelle.ma: ${target}: ${(error as Error).message}`)
        }
    }
})

console.log(
    `courconstitutionnelle.ma: ${archived} archived${dry ? " in dry run" : ""}, ${linked} acts judged read, ` +
        `${missing.length} missing on the site, ${failed.length} failed, ${decisions.length} decisions`,
)
if (missing.length) console.log(`courconstitutionnelle.ma: missing ${missing.join(", ")}`)
await db.$disconnect()
process.exit(failed.length ? 1 : 0)
