// Drains the index queue with several issues in flight, one log line per issue and a heartbeat
// while pages are being read: the throughput view of enrichers/index.ts, for watching a backfill.
//
//   bun --env-file=secrets/pipeline.development.env scripts/drain-index.ts --limit 100 --concurrency 8
//
// INDEX_CONCURRENCY (default 8) issues run at once; their paid page reads share
// PAGES_VISION_CONCURRENCY through services/pages. Each paid page line ("pages: … $0.00x")
// comes from the reader itself, between this script's lines. Ctrl-C stops picking new issues and
// lets the ones in flight finish (a second Ctrl-C kills it immediately).
import db from "../services/database"
import { indexIssue } from "../enrichers/index"
import models from "../services/models"
import type { Edition } from "../sources/sgg.gov.ma/editions"

const args = process.argv.slice(2)
const option = (name: string, fallback: number): number => {
    const at = args.indexOf(`--${name}`)
    return at === -1 ? fallback : Number(args[at + 1])
}
const LIMIT = option("limit", Number.POSITIVE_INFINITY)
const CONCURRENCY = Math.max(1, option("concurrency", Number(process.env.INDEX_CONCURRENCY ?? 8)))
// Seconds between "what is in flight" lines: a vision read is minutes long, silence is not news.
const HEARTBEAT = Math.max(0, option("heartbeat", 30))
// Completions in the rolling rate: the recent speed, not diluted by a slow start.
const WINDOW = 20

let running = true
let signals = 0
for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => {
        signals++
        if (signals > 1) process.exit(130)
        running = false
        console.log(`${signal}: no new issues; letting the ones in flight finish (again to kill)`)
    })

const started = Date.now()
const queued = await db.issue.count({ where: { inspectionState: "ok", indexState: "pending" } })
const retryable = await db.issue.count({ where: { inspectionState: "ok", indexState: "error", indexAttempts: { lt: 3 } } })
const inFlight = new Map<string, number>()
const label = (issue: { language: string; number: string }) => `${issue.language}/${issue.number}`
const clock = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${(ms / 60_000).toFixed(1)}m`)

let done = 0
let failed = 0
let picked = 0 // reserved synchronously in take(), so parallel workers cannot overshoot LIMIT
const durations: number[] = [] // the last WINDOW completions, for the rolling rate
const states: Record<string, number> = {}
const codes: Record<string, number> = {}

const rollingRate = (): number => {
    const total = durations.reduce((sum, ms) => sum + ms, 0)
    return total > 0 ? durations.length / (total / 60_000) : 0
}

function report(): void {
    const minutes = (Date.now() - started) / 60_000
    const rate = (done + failed) / Math.max(minutes, 0.1)
    const left = Math.max(0, queued - done - failed)
    const avg = durations.length ? durations.reduce((sum, ms) => sum + ms, 0) / durations.length : 0
    const spendRate = minutes > 0 ? models.spent / minutes : 0
    console.log(
        `-- ${done + failed}/${queued} in ${minutes.toFixed(1)}m · ${rate.toFixed(1)}/min overall, ${rollingRate().toFixed(1)}/min last ${durations.length} · ` +
            `avg ${clock(avg)}/issue · ${inFlight.size} in flight · $${models.spent.toFixed(2)} ($${spendRate.toFixed(3)}/min) · eta ${rate > 0 ? (left / rate / 60).toFixed(1) : "?"}h`,
    )
}

// The next issue nobody is working on: the queue is newest first, like the enricher's.
async function take(): Promise<{ language: string; number: string } | null> {
    for (;;) {
        if (!running || picked >= LIMIT) return null
        const rows = await db.issue.findMany({
            where: { inspectionState: "ok", indexState: "pending" },
            orderBy: [{ priority: "desc" }, { date: "desc" }],
            take: 100,
            select: { language: true, number: true },
        })
        const free = rows.find((issue) => !inFlight.has(label(issue)))
        if (free) {
            picked++
            inFlight.set(label(free), Date.now())
            return free
        }
        if (!rows.length) return null
        await Bun.sleep(500)
    }
}

async function worker(): Promise<void> {
    for (;;) {
        if (!running) return
        const issue = await take()
        if (!issue) return
        const at = Date.now()
        const before = models.spent
        console.log(`start ${label(issue)} (${done + failed}/${queued}, ${inFlight.size} in flight)`)
        try {
            const outcome = await indexIssue(issue.language as Edition, issue.number)
            done++
            durations.push(Date.now() - at)
            if (durations.length > WINDOW) durations.shift()
            states[outcome.state] = (states[outcome.state] ?? 0) + 1
            for (const [code, count] of Object.entries(outcome.byCode)) codes[code] = (codes[code] ?? 0) + count
            const changed = outcome.changed ? ` +${outcome.changed.inserted} ~${outcome.changed.updated} -${outcome.changed.deleted}` : ""
            const why = outcome.reason ? ` (${outcome.reason})` : ""
            const top = Object.entries(outcome.byCode).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([code, count]) => `${code} ${count}`).join(", ")
            console.log(
                `done  ${label(issue)} ${clock(Date.now() - at)} ${outcome.state}${why} ${outcome.entries} entries${changed} ` +
                    `${outcome.flagged} flagged${top ? ` (${top})` : ""} $${(models.spent - before).toFixed(4)}`,
            )
        } catch (error) {
            failed++
            durations.push(Date.now() - at)
            if (durations.length > WINDOW) durations.shift()
            await db.issue.update({
                where: { language_number: { language: issue.language, number: issue.number } },
                data: { indexState: "error", indexAttempts: { increment: 1 }, indexError: String(error).slice(0, 200), indexedAt: new Date() },
            })
            console.error(`fail  ${label(issue)} ${clock(Date.now() - at)} ${(error as Error).message} $${(models.spent - before).toFixed(4)}`)
        } finally {
            inFlight.delete(label(issue))
            report()
        }
    }
}

const heartbeat =
    HEARTBEAT > 0
        ? setInterval(() => {
              if (!inFlight.size) return
              const entries = [...inFlight].sort((a, b) => a[1] - b[1]).map(([name, at]) => `${name} ${clock(Date.now() - at)}`)
              console.log(`·· ${inFlight.size} in flight (${rollingRate().toFixed(1)}/min): ${entries.join(", ")}`)
          }, HEARTBEAT * 1000)
        : null

console.log(
    `draining ${queued} pending index issue(s) (${retryable} error rows are the pipeline's to retry), ${CONCURRENCY} at a time, ` +
        `vision ${process.env.PAGES_VISION_CONCURRENCY ?? 4} page(s) at a time`,
)
await Promise.all(Array.from({ length: CONCURRENCY }, worker))
if (heartbeat) clearInterval(heartbeat)
const minutes = (Date.now() - started) / 60_000
const avg = durations.length ? durations.reduce((sum, ms) => sum + ms, 0) / durations.length : 0
console.log(
    `stopped: ${done} done, ${failed} failed in ${minutes.toFixed(1)} min (${((done + failed) / Math.max(minutes, 0.1)).toFixed(1)}/min, avg ${clock(avg)}/issue), ` +
        `$${models.spent.toFixed(2)} spent`,
)
console.log(`states: ${Object.entries(states).map(([state, count]) => `${state} ${count}`).join(", ") || "none"}`)
const topCodes = Object.entries(codes).sort((a, b) => b[1] - a[1]).slice(0, 12)
if (topCodes.length) console.log(`flags: ${topCodes.map(([code, count]) => `${code} ${count}`).join(", ")}`)
await db.$disconnect()
