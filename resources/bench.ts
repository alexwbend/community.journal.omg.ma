// The benchmark runs on disk (bench/runs) and is served read-only here for the
// backoffice's bench page. Plain JSON like resources/pipeline.ts: an operators'
// document, not corpus data, so not JSON:API.
// shortcut: reads bench/ from the image's working tree; ship bench/ in the image
// (Dockerfile) or the page is empty in production.
import express from "express"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { tasks } from "../bench/lib"
import { ApiError, handler } from "./jsonapi"

const RUNS = join(import.meta.dirname, "..", "bench", "runs")
const ID = /^[0-9a-f]{12}$/
const router = express.Router()

// Every run, newest first: the summary each run's metrics.json already carries.
router.get(
    "/runs",
    handler(async (_request, response) => {
        const ids = (await readdir(RUNS).catch(() => [] as string[])).filter((id) => ID.test(id)).sort().reverse()
        const runs = await Promise.all(
            ids.map(async (id) => {
                const metrics = JSON.parse(await readFile(join(RUNS, id, "metrics.json"), "utf8")) as {
                    suite: string
                    models: string[]
                    at: string
                    tasks: unknown[]
                }
                return { id, suite: metrics.suite, models: metrics.models, at: metrics.at, tasks: metrics.tasks }
            }),
        )
        response.json({ runs })
    }),
)

// The subbenchmarks the harness registers, for the page's inventory.
router.get(
    "/tasks",
    handler(async (_request, response) => {
        response.json({ tasks: (await tasks()).map((task) => task.manifest) })
    }),
)

// One run: its config, metrics and the markdown report as written.
router.get(
    "/runs/:id",
    handler(async (request, response) => {
        const id = String(request.params.id)
        if (!ID.test(id)) throw new ApiError(400, "Invalid run", "A run id is 12 hex characters.")
        try {
            const directory = join(RUNS, id)
            const [config, metrics, report] = await Promise.all([
                readFile(join(directory, "config.json"), "utf8").then((text) => JSON.parse(text)),
                readFile(join(directory, "metrics.json"), "utf8").then((text) => JSON.parse(text)),
                readFile(join(directory, "report.md"), "utf8"),
            ])
            response.json({ id, config, metrics, report })
        } catch {
            throw new ApiError(404, "Run not found", `No benchmark run "${id}".`)
        }
    }),
)

export default router
