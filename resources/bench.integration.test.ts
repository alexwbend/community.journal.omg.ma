// End to end over HTTP, no database: the bench resource reads bench/runs from disk,
// so this starts the real router and calls it like the backoffice page does.
import assert from "node:assert/strict"
import type { AddressInfo } from "node:net"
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
    suite: string
    tasks: unknown[]
}

test("GET /bench/runs lists the runs on disk", async () => {
    const response = await fetch(`${base}/bench/runs`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { runs: Run[] }
    assert.ok(body.runs.length >= 1, "the suite has been run in this working tree")
    assert.match(body.runs[0]!.id, /^[0-9a-f]{12}$/)
})

test("GET /bench/runs/:id returns the report; an unknown run is a 404", async () => {
    const list = (await (await fetch(`${base}/bench/runs`)).json()) as { runs: Run[] }
    const id = list.runs[0]!.id
    const response = await fetch(`${base}/bench/runs/${id}`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { report: string; metrics: { tasks: unknown[] } }
    assert.match(body.report, /^# Benchmark run/)
    assert.ok(body.metrics.tasks.length >= 1)
    assert.equal((await fetch(`${base}/bench/runs/000000000000`)).status, 404)
})

test("GET /bench/tasks lists the registered subbenchmarks", async () => {
    const response = await fetch(`${base}/bench/tasks`)
    assert.equal(response.status, 200)
    const body = (await response.json()) as { tasks: { id: string; scorer: string }[] }
    assert.ok(body.tasks.some((task) => task.id === "fixture"))
})
