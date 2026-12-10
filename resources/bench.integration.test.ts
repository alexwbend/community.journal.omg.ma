// End to end over HTTP, no database: the bench resource reads bench/runs from disk,
// so this starts the real router and calls it like the backoffice page does.
import assert from "node:assert/strict"
import { mkdir, rm, writeFile } from "node:fs/promises"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { after, before, test } from "node:test"
import express from "express"
import bench from "./bench"

const app = express()
app.use("/bench", bench)
const server = app.listen(0, "127.0.0.1")
let base: string

before(async () => {
    if (!server.listening) await new Promise((resolve) => server.once("listening", resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

after(() => {
    server.closeAllConnections()
    server.close()
})

interface Run {
    id: string
    status: "complete" | "running"
    suite: string
    tasks: unknown[]
}

test("GET /bench/runs lists the runs on disk", async () => {
    const response = await fetch(`${base}/bench/runs`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { runs: Run[] }
    assert.ok(body.runs.length >= 1, "the suite has been run in this working tree")
    assert.match(body.runs[0]!.id, /^[0-9a-f]{12}$/)
    assert.ok(["complete", "running"].includes(body.runs[0]!.status))
})

test("GET /bench/runs/:id returns the report and the item-file progress; an unknown run is a 404", async () => {
    const list = (await (await fetch(`${base}/bench/runs`)).json()) as { runs: Run[] }
    const id = list.runs.find((run) => run.status === "complete")?.id ?? list.runs[0]!.id
    const response = await fetch(`${base}/bench/runs/${id}`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
        report: string
        metrics: { tasks: unknown[] }
        progress: { predicted: number; scored: number; correct: number; failed: number; tasks: unknown[] }
        failures: unknown[]
    }
    assert.match(body.report, /^# Benchmark run/)
    assert.ok(body.metrics.tasks.length >= 1)
    assert.equal(body.progress.predicted, body.progress.scored)
    assert.ok(body.progress.predicted >= 1)
    assert.ok(Array.isArray(body.failures))
    assert.equal((await fetch(`${base}/bench/runs/000000000000`)).status, 404)
})

test("GET /bench/runs/:id/items joins every prediction with its score", async () => {
    const list = (await (await fetch(`${base}/bench/runs`)).json()) as { runs: Run[] }
    const id = list.runs[0]!.id
    const response = await fetch(`${base}/bench/runs/${id}/items`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { items: { key: string; task: string; correct: boolean; error: string | null }[] }
    assert.ok(body.items.length >= 1)
    for (const item of body.items) {
        assert.ok(item.key.startsWith(`${item.task}\t`), "a key is task, model and item joined by tabs")
        assert.equal(typeof item.correct, "boolean")
    }
    assert.equal((await fetch(`${base}/bench/runs/000000000000/items`)).status, 404)
})

test("GET /bench/tasks lists the registered subbenchmarks", async () => {
    const response = await fetch(`${base}/bench/tasks`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { tasks: { id: string; scorer: string }[] }
    assert.ok(body.tasks.some((task) => task.id === "fixture"))
})

test("GET /bench/tasks/:id returns a task's manifest and the breakdown of its items; an unknown task is a 404", async () => {
    const response = await fetch(`${base}/bench/tasks/fixture`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as {
        task: { id: string; paper?: string }
        breakdown: {
            items: number
            slices: { slice: string; values: { value: string; count: number }[] }[]
            options: { min: number; max: number; mean: number } | null
            multiAnswer: number
            missingAnswers: number
        }
        error?: string
    }
    assert.equal(body.task.id, "fixture")
    assert.equal(body.task.paper, undefined)
    assert.equal(body.error, undefined)
    assert.equal(body.breakdown.items, 8)
    assert.ok(body.breakdown.slices.length >= 1)
    for (const slice of body.breakdown.slices) {
        const total = slice.values.reduce((sum, entry) => sum + entry.count, 0)
        // permutation is declared by the manifest but only a permute transform fills it
        assert.equal(total, slice.slice === "permutation" ? 0 : 8, `slice ${slice.slice} counts every item`)
    }
    assert.deepEqual(body.breakdown.options, { min: 2, max: 5, mean: 3.5 })
    assert.equal(body.breakdown.multiAnswer, 2)
    assert.equal(body.breakdown.missingAnswers, 0)
    assert.equal((await fetch(`${base}/bench/tasks/unknown-task`)).status, 404)
})

test("a run's per-item diagnostics are served and summed: tools reached, rules use, tokens, latency", async () => {
    // A synthetic run, so the assertions hold whatever runs exist in this tree: two
    // items, one of which reached the rules engine.
    const directory = join(import.meta.dirname, "..", "bench", "runs", "ffffffffffff")
    const prediction = (item: string, tools: string[], rules: boolean, inputTokens: number, outputTokens: number, ms: number) =>
        JSON.stringify({
            key: `fixture~perm1\tmock\t${item}`,
            task: "fixture~perm1",
            model: "mock",
            item,
            at: "2026-01-01T00:00:00.000Z",
            slices: { category: "procedure" },
            prompt: `Question ${item}`,
            tools,
            meta: { passages: 2, rules },
            raw: '["a"]',
            usage: { inputTokens, outputTokens },
            ms,
            prediction: { selected: ["a"] },
        })
    await mkdir(directory, { recursive: true })
    try {
        await writeFile(join(directory, "config.json"), JSON.stringify({ runId: "ffffffffffff", config: { suite: "test", models: ["mock"], tasks: [] } }))
        await writeFile(
            join(directory, "predictions.jsonl"),
            [
                prediction("one", ["search"], false, 10, 5, 100),
                prediction("two", ["search", "evaluate_case"], true, 20, 10, 300),
                "",
            ].join("\n"),
        )
        await writeFile(
            join(directory, "scores.jsonl"),
            [
                JSON.stringify({ key: "fixture~perm1\tmock\tone", correct: true, error: null }),
                JSON.stringify({ key: "fixture~perm1\tmock\ttwo", correct: false, error: null }),
                "",
            ].join("\n"),
        )

        const run = (await (await fetch(`${base}/bench/runs/ffffffffffff`)).json()) as {
            progress: {
                predicted: number
                tools: { tool: string; count: number }[]
                rules: number
                tokens: { input: number; output: number }
                latency: { mean: number; max: number }
            }
        }
        assert.equal(run.progress.predicted, 2)
        assert.deepEqual(run.progress.tools, [
            { tool: "search", count: 2 },
            { tool: "evaluate_case", count: 1 },
        ])
        assert.equal(run.progress.rules, 1)
        assert.deepEqual(run.progress.tokens, { input: 30, output: 15 })
        assert.deepEqual(run.progress.latency, { mean: 200, max: 300 })

        const items = (await (await fetch(`${base}/bench/runs/ffffffffffff/items`)).json()) as {
            items: { item: string; raw: string | null; tools: string[]; meta: Record<string, unknown> | null; usage: Record<string, number> | null; ms: number | null; prompt: string | null }[]
        }
        const two = items.items.find((entry) => entry.item === "two")!
        assert.equal(two.raw, '["a"]')
        assert.deepEqual(two.tools, ["search", "evaluate_case"])
        assert.deepEqual(two.meta, { passages: 2, rules: true })
        assert.deepEqual(two.usage, { inputTokens: 20, outputTokens: 10 })
        assert.equal(two.ms, 300)
        assert.equal(two.prompt, "Question two")
    } finally {
        await rm(directory, { recursive: true, force: true })
    }
})
