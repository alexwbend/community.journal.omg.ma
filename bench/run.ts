// The benchmark pipeline's entry point:
//   tsx bench/run.ts --suite bench/suites/moroccan-legal.yaml [--model mock] [--task fixture] [--dry]
// Expands a suite into (task, model) rows, runs every item through the model adapter and
// writes one immutable run directory (bench/runs/<config hash>/). It never touches the
// corpus database: a run is a record, not corpus state.
import { existsSync } from "node:fs"
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parse as parseYaml } from "yaml"
import { runDir, short, tasks, type Item, type ModelAdapter, type Prediction, type Task } from "./lib"
import { http, mock } from "./models"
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
    slices: Record<string, string>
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

function adapter(id: string): ModelAdapter {
    if (id === "mock") return mock
    if (id === "http") {
        const [baseUrl, apiKey, model] = [process.env.BENCH_BASE_URL, process.env.BENCH_API_KEY, process.env.BENCH_MODEL]
        if (!baseUrl || !apiKey || !model) throw new Error("--model http needs BENCH_BASE_URL, BENCH_API_KEY and BENCH_MODEL")
        return http({ baseUrl, apiKey, model })
    }
    throw new Error(`unknown model "${id}" (mock | http)`)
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
    for (const modelId of modelIds) expanded.push({ task, model: adapter(modelId) })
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
const done = new Set<string>()
if (existsSync(predictionsPath)) {
    for (const line of (await readFile(predictionsPath, "utf8")).split("\n")) {
        if (line.trim()) done.add((JSON.parse(line) as Result).key)
    }
}

const loaded = new Map<string, Map<string, Item>>()
let calls = 0
let failed = 0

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
    for (const item of items) {
        const key = `${id}\t${model.id}\t${item.id}`
        if (done.has(key)) continue
        let prediction: Prediction = { selected: [] }
        let error: string | undefined
        try {
            prediction = task.parse(await model.call(task.render(item), item), item)
            calls++
        } catch (reason) {
            error = (reason as Error).message
            failed++
        }
        const result: Result = { key, task: id, model: model.id, item: item.id, slices: item.slices ?? {}, prediction, error }
        await appendFile(predictionsPath, JSON.stringify(result) + "\n")
        done.add(key)
    }
}

// Metrics over every prediction of the run, this pass and earlier ones.
const all = (await readFile(predictionsPath, "utf8")).split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as Result)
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
    JSON.stringify({ runId, suite: suite.suite, models: modelIds, at: new Date().toISOString(), callsThisPass: calls, failedThisPass: failed, tasks: summaries }, null, 2) + "\n",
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
console.log(`run ${runId}: ${calls} calls this pass, ${failed} failed - ${join(directory, "report.md")}`)
