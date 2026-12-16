// The benchmark pipeline's entry point:
//   tsx bench/run.ts --suite bench/suites/moroccan-legal.yaml [--model mock] [--task fixture] [--concurrency 8] [--dry]
// Expands a suite into (task, model) rows, runs every item through the model adapter and
// writes one immutable run directory (bench/runs/<config hash>/). It never touches the
// corpus database: a run is a record, not corpus state.
import { existsSync } from "node:fs"
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parse as parseYaml } from "yaml"
import { runDir, short, tasks, type Item, type ModelAdapter, type Prediction, type Task } from "./lib"
import { http, mock, subq } from "./models"
import { pipeline } from "./pipeline"
import { scorers, type Row } from "./scorers"
import { permute, type Transform } from "./transforms"

interface Suite {
    suite: string
    models?: string[]
    tasks: { id: string; transforms?: string[] }[]
}

interface Result {
    key: string
    task: string
    model: string
    item: string
    at: string
    slices: Record<string, string>
    // Everything the call was made with, kept so a run is self-contained: the task
    // code (which renders the prompt) may change after the run.
    prompt: string
    // The tools the system under test actually reached for this item (the bare model
    // adapters reach none; the pipeline records search / evaluate_case): so whether
    // the rules engine ran is a fact of the record, not an assumption.
    tools: string[]
    // What the pipeline did, when the adapter is more than a model call.
    meta?: Record<string, unknown>
    // The model's reply as it came back, before parse: an evaluation needs it to tell
    // a wrong answer from a failed parse or a refusal. Absent on a call that threw.
    raw?: string
    usage?: Record<string, number>
    // Wall time of the call, for cost and throughput.
    ms?: number
    prediction: Prediction
    error?: string
}

const argv = process.argv.slice(2)
const flag = (name: string) => {
    const index = argv.indexOf(`--${name}`)
    return index === -1 ? undefined : argv[index + 1]
}
const has = (name: string) => argv.includes(`--${name}`)

function transform(spec: string): Transform {
    const match = /^permute\((\d+)\)$/.exec(spec)
    if (!match) throw new Error(`unknown transform "${spec}"`)
    return permute(Number(match[1]))
}

// `task` is the subbenchmark the adapter answers for: the pipeline adapts to it (an
// MCQ is asked for option texts, an open question for prose).
function adapter(id: string, task: Task): ModelAdapter {
    if (id === "mock") return mock
    if (id === "subq") return subq()
    // The product's own legal AI (corpus, rules reader, evaluator): --no-rules skips the
    // case reading and the solver, leaving retrieval and the confined answer. The
    // forks swap who answers: savant (SubQ's chat model) or snap (SubQ's decision
    // model, which scores the options instead of writing an answer).
    const piped = { rules: !has("no-rules"), task }
    if (id === "pipeline") return pipeline(piped)
    if (id === "pipeline+savant") return pipeline({ ...piped, answer: "savant" })
    if (id === "pipeline+snap") return pipeline({ ...piped, answer: "snap" })
    // No model call: retrieval's own ceiling (does the context carry the gold answer).
    if (id === "pipeline+retrieval") return pipeline({ ...piped, answer: "retrieval" })
    if (id === "http") {
        const [baseUrl, apiKey, model] = [process.env.BENCH_BASE_URL, process.env.BENCH_API_KEY, process.env.BENCH_MODEL]
        if (!baseUrl || !apiKey || !model) throw new Error("--model http needs BENCH_BASE_URL, BENCH_API_KEY and BENCH_MODEL")
        return http({ baseUrl, apiKey, model })
    }
    throw new Error(`unknown model "${id}" (mock | subq | http | pipeline | pipeline+savant | pipeline+snap)`)
}

const suitePath = resolve(flag("suite") ?? join(import.meta.dirname, "suites", "moroccan-legal.yaml"))
const suite = parseYaml(await readFile(suitePath, "utf8")) as Suite
const modelIds = flag("model") ? [flag("model")!] : (suite.models ?? ["mock"])
const only = argv.flatMap((value, index) => (value === "--task" && argv[index + 1] ? [argv[index + 1]!] : []))

// The suite expanded: each selected task, with its transform chain, under each model.
const discovered = await tasks()
const expanded: { task: Task; model: ModelAdapter }[] = []
for (const entry of suite.tasks) {
    if (only.length && !only.includes(entry.id)) continue
    const base = discovered.find((task) => task.manifest.id === entry.id)
    if (!base) throw new Error(`suite names "${entry.id}", which no task provides (have: ${discovered.map((task) => task.manifest.id).join(", ")})`)
    const task = (entry.transforms ?? []).reduce((current, spec) => transform(spec)(current), base)
    for (const modelId of modelIds) expanded.push({ task, model: adapter(modelId, base) })
}

// The config is the run identity: same config, same directory, resumed not repeated.
const config = {
    suite: suite.suite,
    models: modelIds,
    tasks: expanded.map(({ task, model }) => ({ task: task.manifest.id, scorer: task.manifest.scorer, model: model.id, manifest: task.manifest })),
}
const runId = short(JSON.stringify(config))
const directory = runDir(runId)

if (has("dry")) {
    for (const { task, model } of expanded) {
        const items = await task.load().catch(() => [])
        console.log(`${task.manifest.id} [${model.id}]: ${items.length} items, scorer ${task.manifest.scorer}`)
    }
    console.log(`dry: the run would be ${runId}`)
    process.exit(0)
}

await mkdir(directory, { recursive: true })
await writeFile(join(directory, "config.json"), JSON.stringify({ runId, config }, null, 2) + "\n")

const predictionsPath = join(directory, "predictions.jsonl")
const scoresPath = join(directory, "scores.jsonl")

// A killed run can leave a torn last line: it is an interrupted write, not a
// finished item. Drop it (rewriting the file) so the next append starts a clean
// line, and return the keys already done.
async function resume(path: string): Promise<string[]> {
    if (!existsSync(path)) return []
    const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim())
    const keys: string[] = []
    const kept: string[] = []
    for (const line of lines) {
        try {
            keys.push((JSON.parse(line) as { key: string }).key)
            kept.push(line)
        } catch {
            // torn write: dropped below
        }
    }
    if (kept.length !== lines.length) await writeFile(path, kept.map((line) => line + "\n").join(""))
    return keys
}
const done = new Set(await resume(predictionsPath))
await resume(scoresPath)

// How many model calls overlap: the pool shares one counter, so a slow answer
// never blocks the others. A dial, not part of the run's identity (the config
// hash): turning it up resumes the same run.
const requested = Number(flag("concurrency") ?? process.env.BENCH_CONCURRENCY ?? 8)
const concurrency = Number.isFinite(requested) && requested >= 1 ? Math.floor(requested) : 8

// Load every task first, then queue its items: a task that cannot load is
// skipped (and said so) exactly as before.
const loaded = new Map<string, Map<string, Item>>()
const jobs: { task: Task; model: ModelAdapter; item: Item }[] = []
for (const { task, model } of expanded) {
    const id = task.manifest.id
    let items: Item[]
    try {
        items = await task.load()
    } catch (error) {
        console.log(`${id}: skipped - ${(error as Error).message}`)
        loaded.set(id, new Map())
        continue
    }
    loaded.set(id, new Map(items.map((item) => [item.id, item])))
    for (const item of items) jobs.push({ task, model, item })
}

// Predictions and their scores stream to disk one line at a time, in completion
// order: the backoffice reads the same files while the run is going. Writes are
// chained, so two workers never interleave halves of a line.
let writes: Promise<void> = Promise.resolve()
const append = (path: string, line: string) => {
    writes = writes.then(() => appendFile(path, line))
    return writes
}

const keyOf = (job: { task: Task; model: ModelAdapter; item: Item }) => `${job.task.manifest.id}\t${job.model.id}\t${job.item.id}`

let calls = 0
let finished = 0

// A failed item is not a result: the answer at temperature 1 samples differently,
// so the items that errored are retried (their error lines dropped first) before
// anything is declared complete. The last pass's failures stay recorded instead.
const PASSES = 3
let pending = jobs.filter((job) => !done.has(keyOf(job)))
for (let pass = 1; pass <= PASSES && pending.length; pass++) {
    if (pass > 1) console.log(`retry pass ${pass}: ${pending.length} items with errors`)
    const failedKeys = new Set<string>()
    let next = 0
    const worker = async (): Promise<void> => {
        for (;;) {
            const job = pending[next++]
            if (!job) return
            const { task, model, item } = job
            const id = task.manifest.id
            const key = keyOf(job)
            const prompt = task.render(item)
            const started = Date.now()
            let prediction: Prediction = { selected: [] }
            let raw: string | undefined
            let usage: Record<string, number> | undefined
            let tools: string[] = []
            let meta: Record<string, unknown> | undefined
            let error: string | undefined
            try {
                const reply = await model.call(prompt, item)
                raw = reply.text
                usage = reply.usage
                tools = reply.tools ?? []
                meta = reply.meta
                prediction = task.parse(raw, item)
                calls++
            } catch (reason) {
                error = (reason as Error).message
                failedKeys.add(key)
            }
            const ms = Date.now() - started
            done.add(key)
            const result: Result = {
                key,
                task: id,
                model: model.id,
                item: item.id,
                at: new Date(started).toISOString(),
                slices: item.slices ?? {},
                prompt,
                tools,
                meta,
                raw,
                usage,
                ms,
                prediction,
                error,
            }
            // The item's score beside its prediction, so the page can say right/wrong
            // before the pass ends (the final rewrite below settles the file).
            const gold = new Set(item.answers ?? [])
            const selected = new Set(prediction.selected)
            const correct = !error && gold.size === selected.size && [...selected].every((option) => gold.has(option))
            await append(predictionsPath, JSON.stringify(result) + "\n")
            await append(scoresPath, JSON.stringify({ key, correct, error: error ?? null }) + "\n")
            finished++
            if (finished % 100 === 0) console.log(`${finished} predictions written - ${calls} calls, ${failedKeys.size} failed this pass`)
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker))
    if (!failedKeys.size || pass === PASSES) break
    for (const path of [predictionsPath, scoresPath]) {
        const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim())
        await writeFile(path, lines.filter((line) => !failedKeys.has((JSON.parse(line) as { key: string }).key)).map((line) => line + "\n").join(""))
    }
    for (const key of failedKeys) done.delete(key)
    pending = pending.filter((job) => failedKeys.has(keyOf(job)))
}

// Metrics over every prediction of the run, this pass and earlier ones.
const all = (await readFile(predictionsPath, "utf8")).split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as Result)

// Every item must have a record. A gap means the run is not a result: fail loudly
// and write no metrics, so the backoffice cannot show it as complete.
if (all.length < jobs.length) {
    console.error(`${jobs.length - all.length} of ${jobs.length} items have no prediction - incomplete run, no metrics written`)
    process.exit(1)
}
const errors = all.filter((result) => result.error).length
if (errors) console.error(`${errors} items still failed after ${PASSES} passes - their error and raw reply are in predictions.jsonl`)
const groups = new Map<string, Result[]>()
for (const result of all) {
    const group = `${result.task}\t${result.model}`
    groups.set(group, [...(groups.get(group) ?? []), result])
}

const summaries: { task: string; model: string; scorer: string; metrics: Record<string, number> }[] = []
const scoreLines: string[] = []
for (const [group, results] of groups) {
    const [taskId, modelId] = group.split("\t") as [string, string]
    const task = expanded.find((entry) => entry.task.manifest.id === taskId)?.task
    if (!task) continue
    const rows: Row[] = results
        .filter((result) => loaded.get(taskId)?.has(result.item))
        .map((result) => ({ item: loaded.get(taskId)!.get(result.item)!, prediction: result.prediction }))
    const scorer = scorers[task.manifest.scorer]!
    summaries.push({ task: taskId, model: modelId, scorer: scorer.id, metrics: scorer.score(rows) })
    for (const result of results) {
        const gold = new Set(loaded.get(taskId)?.get(result.item)?.answers ?? [])
        const selected = new Set(result.prediction.selected)
        const correct = gold.size === selected.size && [...selected].every((option) => gold.has(option))
        scoreLines.push(JSON.stringify({ key: result.key, correct, error: result.error ?? null }))
    }
}
await writeFile(join(directory, "scores.jsonl"), scoreLines.join("\n") + "\n")

await writeFile(
    join(directory, "metrics.json"),
    JSON.stringify({ runId, suite: suite.suite, models: modelIds, at: new Date().toISOString(), items: all.length, callsThisPass: calls, failedThisPass: errors, tasks: summaries }, null, 2) + "\n",
)

const report = [
    `# Benchmark run ${runId}`,
    "",
    `Suite: ${suite.suite} - models: ${modelIds.join(", ")}`,
    "",
    "| task | model | metric | value |",
    "| --- | --- | --- | --- |",
    ...summaries.flatMap(({ task, model, metrics }) =>
        Object.entries(metrics).map(([name, value]) => `| ${task} | ${model} | ${name} | ${Number.isInteger(value) ? value : value.toFixed(4)} |`),
    ),
]
await writeFile(join(directory, "report.md"), report.join("\n") + "\n")

for (const { task, model, metrics } of summaries) {
    console.log(`${task} [${model}]: ${Object.entries(metrics).map(([name, value]) => `${name}=${Number.isInteger(value) ? value : value.toFixed(3)}`).join(" ")}`)
}
console.log(`run ${runId}: ${all.length} items, ${calls} calls, ${errors} failed - ${join(directory, "report.md")}`)
