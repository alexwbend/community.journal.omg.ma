// Reading enricher: reads the text layer of every page of each inspected issue, through
// services/pages, and keeps it in Page: the lines in reading order with their confidence, and
// whether the page is readable (its layer reads as the edition's language; image pages and layers
// that read as noise are not). One opening of the PDF per issue.
//
// It never pays for anything: unreadable pages are left for services/pages to read by vision when
// `index` or `texts` ask for them. What it does ahead of time is free, so those stages find every
// text page's lines already there.
//
// Picks issues whose inspection is done (inspectionState ok) and whose readingState is pending (or
// error, with attempts left), newest first. Inspection sets readingState back to pending when it
// inspects an issue again. Its run mode comes from READING_ONCE (see services/stage). Given issues as
// arguments, it reads exactly those, whatever their state and READING_ONCE, one at a time
// (services/stage/targets):
//
//   bun --env-file=secrets/pipeline.development.env enrichers/reading.ts ar/6922 ar/7073-bis
//
// An issue read again goes back to the location enricher's queue (locationState pending): its lines
// are new.
import db from "../services/database"
import pages from "../services/pages"
import { runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Edition } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.READING_BATCH ?? 10)
const MAX_ATTEMPTS = Number(process.env.READING_MAX_ATTEMPTS ?? 3)

// Reads one issue's text layers and records the outcome on the issue.
export async function readIssue(language: Edition, number: string): Promise<void> {
    const where = { language_number: { language, number } }
    const label = `${language}/${number}`
    try {
        const started = Date.now()
        const summary = await pages.readText(language, number)
        await db.issue.update({
            where,
            data: {
                readingState: "ok",
                readingError: null,
                readAt: new Date(),
                // The lines are new: where the texts start is to be found again.
                locationState: "pending",
                locationAttempts: 0,
                locationError: null,
            },
        })
        const unreadable = summary.read - summary.readable
        console.log(
            `reading: ${label}: ${summary.read} text layers read, ${summary.readable} readable` +
                `${summary.shifted ? ` (${summary.shifted} decoded from the shifted French layer)` : ""}, ` +
                `${unreadable} unreadable, ${summary.images} image pages; ${summary.fetched} bytes, ${Date.now() - started} ms`,
        )
    } catch (error) {
        console.error(`reading: ${label}: ${(error as Error).message}`)
        await db.issue.update({
            where,
            data: {
                readingState: "error",
                readingAttempts: { increment: 1 },
                readingError: String(error).slice(0, 200),
            },
        })
    }
}

async function batch(): Promise<number> {
    const issues = await db.issue.findMany({
        where: {
            inspectionState: "ok",
            OR: [{ readingState: "pending" }, { readingState: "error", readingAttempts: { lt: MAX_ATTEMPTS } }],
        },
        orderBy: [{ priority: "desc" }, { date: "desc" }],
        take: BATCH,
        select: { language: true, number: true },
    })

    for (const { language, number } of issues) await readIssue(language as Edition, number)
    return issues.length
}

if (import.meta.main) {
    const named = targets()
    if (named.length) for (const { language, number } of named) await readIssue(language, number)
    else await runStage("READING", batch)
    await db.$disconnect()
}
