// The benchmark runs on disk (bench/runs) and is served read-only here for the
// backoffice's bench page. Plain JSON like resources/pipeline.ts: an operators'
// document, not corpus data, so not JSON:API.
// shortcut: reads bench/ from the image's working tree; ship bench/ in the image
// (Dockerfile) or the page is empty in production. Runs are a volume shared with the
// on-demand bench service (docker-compose.yml): the harness writes, the api reads,
// and a redeploy keeps the history.
import express from "express"
import { readdir, readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import { breakdown } from "../bench/breakdown"
import { tasks } from "../bench/lib"
import { ApiError, handler } from "./jsonapi"

const RUNS = join(import.meta.dirname, "..", "bench", "runs")
const ID = /^[0-9a-f]{12}$/
const router = express.Router()

interface Summary {
    task: string
    model: string
    scorer: string
    metrics: Record<string, number>
}

interface Metrics {
    runId: string
    suite: string
    models: string[]
    at: string
    // Every item recorded by the run (a complete run has one per item of its tasks).
    items?: number
    callsThisPass: number
    failedThisPass: number
    tasks: Summary[]
}

interface Config {
    runId: string
    config: { suite: string; models: string[]; tasks: { task: string; scorer: string; model: string; manifest: unknown }[] }
}

// One line of predictions.jsonl / scores.jsonl, by the key they share. The
// diagnostics after `slices` are what the call was made with and what it did:
// older runs wrote only the prediction, so each is optional.
interface Prediction {
    key: string
    task: string
    model: string
    item: string
    at?: string
    slices: Record<string, string>
    prompt?: string
    tools?: string[]
    meta?: Record<string, unknown>
    raw?: string
    usage?: Record<string, number>
    ms?: number
    prediction: { selected: string[] }
    error?: string
}

interface Score {
    key: string
    correct: boolean
    error: string | null
}

// A JSONL file read line by line: a run in progress appends one line at a time, so a
// torn last line is skipped, not made into an error.
async function lines<T>(path: string): Promise<T[]> {
    const text = await readFile(path, "utf8").catch(() => "")
    const parsed: T[] = []
    for (const line of text.split("\n")) {
        if (!line.trim()) continue
        try {
            parsed.push(JSON.parse(line) as T)
        } catch {
            // A torn line: the harness was interrupted while appending it.
        }
    }
    return parsed
}

const json = async <T>(path: string): Promise<T | null> =>
    readFile(path, "utf8")
        .then((text) => JSON.parse(text) as T)
        .catch(() => null)

// A run's artifacts, each read on its own: an in-progress run has config and
// predictions but no metrics or report yet, and must still list and open.
async function artifacts(id: string) {
    const directory = join(RUNS, id)
    const [config, metrics, report, info] = await Promise.all([
        json<Config>(join(directory, "config.json")),
        json<Metrics>(join(directory, "metrics.json")),
        readFile(join(directory, "report.md"), "utf8").catch(() => null),
        stat(directory).catch(() => null),
    ])
    return { directory, config, metrics, report, info }
}

function assertRun(id: string, found: { config: unknown; metrics: unknown; info: unknown }): void {
    if (!ID.test(id)) throw new ApiError(400, "Invalid run", "A run id is 12 hex characters.")
    if (!found.config && !found.metrics && !found.info) throw new ApiError(404, "Run not found", `No benchmark run "${id}".`)
}

// The item files joined by key: what the page shows per item once a run is opened.
function joinItems(predictions: Prediction[], scores: Score[]) {
    const scoreOf = new Map(scores.map((score) => [score.key, score]))
    return predictions.map((prediction) => {
        const score = scoreOf.get(prediction.key)
        return {
            key: prediction.key,
            task: prediction.task,
            model: prediction.model,
            item: prediction.item,
            at: prediction.at ?? null,
            slices: prediction.slices ?? {},
            prompt: prediction.prompt ?? null,
            tools: prediction.tools ?? [],
            meta: prediction.meta ?? null,
            raw: prediction.raw ?? null,
            usage: prediction.usage ?? null,
            ms: prediction.ms ?? null,
            selected: prediction.prediction?.selected ?? [],
            correct: score?.correct ?? false,
            error: prediction.error ?? score?.error ?? null,
        }
    })
}

// Every run, newest first, with the summary its metrics.json carries when a pass has
// finished: a run still being written lists as "running" from its config and stamp.
router.get(
    "/runs",
    handler(async (_request, response) => {
        const ids = (await readdir(RUNS).catch(() => [] as string[])).filter((id) => ID.test(id))
        const runs = await Promise.all(
            ids.map(async (id) => {
                const { config, metrics, info } = await artifacts(id)
                if (!config && !metrics) return null
                return {
                    id,
                    status: metrics ? "complete" : "running",
                    suite: metrics?.suite ?? config?.config.suite ?? "?",
                    models: metrics?.models ?? config?.config.models ?? [],
                    at: metrics?.at ?? info?.mtime.toISOString() ?? null,
                    tasks: metrics?.tasks ?? [],
                }
            }),
        )
        response.json({ runs: runs.filter((run) => run !== null).sort((left, right) => (right.at ?? "").localeCompare(left.at ?? "")) })
    }),
)

// The subbenchmarks the harness registers, for the page's inventory.
router.get(
    "/tasks",
    handler(async (_request, response) => {
        response.json({ tasks: (await tasks()).map((task) => task.manifest) })
    }),
)

// One subbenchmark opened: its manifest and a breakdown of the items it loads. The
// items can be absent (MizanQA before bench:fetch) - then it is still the manifest,
// with the reason in `error`, so the page can say why instead of failing.
router.get(
    "/tasks/:id",
    handler(async (request, response) => {
        const id = String(request.params.id)
        const task = (await tasks()).find((entry) => entry.manifest.id === id)
        if (!task) throw new ApiError(404, "Task not found", `No benchmark task "${id}".`)
        try {
            response.json({ task: task.manifest, breakdown: breakdown(task.manifest, await task.load()) })
        } catch (error) {
            response.json({ task: task.manifest, breakdown: null, error: error instanceof Error ? error.message : String(error) })
        }
    }),
)

// One run: its config, metrics and the markdown report as written, plus what the
// item files say - how far a resumable run got, what failed, and how it scored.
router.get(
    "/runs/:id",
    handler(async (request, response) => {
        const id = String(request.params.id)
        const { directory, config, metrics, report, info } = await artifacts(id)
        assertRun(id, { config, metrics, info })
        const [predictions, scores] = await Promise.all([lines<Prediction>(join(directory, "predictions.jsonl")), lines<Score>(join(directory, "scores.jsonl"))])

        // Progress per task/model group, from the files rather than the last pass:
        // a resumed run is cumulative, metrics.json only knows the pass that wrote it.
        const groups = new Map<string, { task: string; model: string; predicted: number; scored: number; correct: number; failed: number }>()
        const scoreOf = new Map(scores.map((score) => [score.key, score]))
        for (const prediction of predictions) {
            const key = `${prediction.task}\t${prediction.model}`
            const group = groups.get(key) ?? { task: prediction.task, model: prediction.model, predicted: 0, scored: 0, correct: 0, failed: 0 }
            group.predicted++
            if (prediction.error) group.failed++
            const score = scoreOf.get(prediction.key)
            if (score) {
                group.scored++
                if (score.correct) group.correct++
            }
            groups.set(key, group)
        }

        // Failures grouped by message, worst first, keeping a few items to point at.
        const failures = new Map<string, { task: string; model: string; message: string; count: number; items: string[] }>()
        for (const prediction of predictions) {
            if (!prediction.error) continue
            const key = `${prediction.task}\t${prediction.model}\t${prediction.error}`
            const failure = failures.get(key) ?? { task: prediction.task, model: prediction.model, message: prediction.error, count: 0, items: [] }
            failure.count++
            if (failure.items.length < 5) failure.items.push(prediction.item)
            failures.set(key, failure)
        }

        // What the systems under test did, summed over items: which tools they reached
        // (so a rules-engine use is a count, not a guess), what that cost in tokens,
        // and how long the calls took. Absent on runs written before it was recorded.
        const reached = new Map<string, number>()
        let rules = 0
        const tokens = { input: 0, output: 0 }
        const latencies: number[] = []
        for (const prediction of predictions) {
            for (const tool of prediction.tools ?? []) reached.set(tool, (reached.get(tool) ?? 0) + 1)
            if (prediction.meta?.rules === true) rules++
            tokens.input += prediction.usage?.inputTokens ?? 0
            tokens.output += prediction.usage?.outputTokens ?? 0
            if (typeof prediction.ms === "number") latencies.push(prediction.ms)
        }

        response.json({
            id,
            status: metrics ? "complete" : "running",
            config,
            metrics,
            report,
            progress: {
                predicted: predictions.length,
                scored: scores.length,
                correct: scores.filter((score) => score.correct).length,
                failed: predictions.filter((prediction) => prediction.error).length,
                tasks: [...groups.values()],
                tools: [...reached].map(([tool, count]) => ({ tool, count })),
                rules,
                tokens,
                latency: latencies.length
                    ? { mean: latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length, max: Math.max(...latencies) }
                    : null,
            },
            failures: [...failures.values()].sort((left, right) => right.count - left.count),
        })
    }),
)

// Every item of a run, predictions and scores joined by key: the page's per-item
// view (slices, what was selected, whether it was right, the error).
router.get(
    "/runs/:id/items",
    handler(async (request, response) => {
        const id = String(request.params.id)
        const { directory, config, metrics, info } = await artifacts(id)
        assertRun(id, { config, metrics, info })
        const [predictions, scores] = await Promise.all([lines<Prediction>(join(directory, "predictions.jsonl")), lines<Score>(join(directory, "scores.jsonl"))])
        response.json({ items: joinItems(predictions, scores) })
    }),
)

export default router
