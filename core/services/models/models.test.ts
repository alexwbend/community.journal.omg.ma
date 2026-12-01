// services/models against the local database, with FakeProvider in place of the paid APIs.
// Every row these tests write carries this run's purpose (`test-<id>-…`) or provider
// (`fake-<id>`), and is deleted at the end; nothing else in the database is read or changed.
//
//   bun --env-file=secrets/pipeline.development.env test services/models
import { afterAll, expect, test } from "bun:test"
import db from "../database"
import { Stop, runStage } from "../stage"
import { BudgetReached, createModels, type ModelRequest, type ModelsOptions } from "."
import { FakeProvider } from "./fake"

const run = crypto.randomUUID().slice(0, 8)
const PROVIDER = `fake-${run}`
const MODEL = `fake-${run}/model`

function models(fake: FakeProvider, options: ModelsOptions = {}) {
    const lines: string[] = []
    const instance = createModels({
        providers: { [PROVIDER]: fake },
        // 1000 input and 500 output tokens per answer: $0.002, or $0.001 in a batch.
        prices: { [MODEL]: { provider: PROVIDER, input: 1, output: 2, batch: 0.5 } },
        budgetUsd: null,
        probeMs: 20,
        maxTries: 3,
        signal: new AbortController().signal,
        log: (line) => lines.push(line),
        ...options,
    })
    return { models: instance, lines }
}

function request(purpose: string, subject: string, prompt = "Transcribe the page."): ModelRequest {
    return {
        purpose: `test-${run}-${purpose}`,
        subject,
        model: MODEL,
        prompt,
        images: [{ mediaType: "image/png", data: new TextEncoder().encode(`page ${subject}`) }],
        maxTokens: 1000,
    }
}

async function until(condition: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
    const start = Date.now()
    while (!(await condition())) {
        if (Date.now() - start > timeoutMs) throw new Error("timed out")
        await Bun.sleep(5)
    }
}

afterAll(async () => {
    const purpose = { startsWith: `test-${run}-` }
    await db.modelCall.deleteMany({ where: { purpose } })
    await db.modelBatch.deleteMany({ where: { purpose } }) // and their items
    await db.modelPause.deleteMany({ where: { provider: PROVIDER } })
    await db.$disconnect()
})

test("a cached answer is returned without calling the model again", async () => {
    const fake = new FakeProvider(PROVIDER)
    const { models: instance } = models(fake)

    const first = await instance.call(request("cache", "ar/1#p1"))
    expect(first.cached).toBe(false)
    expect(first.text).toBe("answer to ar/1#p1")
    expect(first.costUsd).toBeCloseTo(0.002, 10)

    const second = await instance.call(request("cache", "ar/1#p1"))
    expect(second.cached).toBe(true)
    expect(second.text).toBe(first.text)
    expect(fake.calls).toBe(1)
    expect(instance.spent).toBeCloseTo(0.002, 10)

    // A restarted process finds it too, and cached() never calls.
    const { models: restarted } = models(fake)
    expect((await restarted.cached(request("cache", "ar/1#p1")))?.cached).toBe(true)
    expect(await restarted.cached(request("cache", "ar/1#p2"))).toBeNull()
    expect(fake.calls).toBe(1)

    // A different request (another prompt) is another answer.
    await instance.call(request("cache", "ar/1#p1", "Transcribe the page, in Arabic."))
    expect(fake.calls).toBe(2)

    const row = await db.modelCall.findFirstOrThrow({ where: { purpose: `test-${run}-cache`, subject: "ar/1#p1" } })
    expect(row.provider).toBe(PROVIDER)
    expect(Number(row.costUsd)).toBeCloseTo(0.002, 10)
    expect(JSON.stringify(row.request)).not.toContain("page ar/1#p1") // image bytes are not kept
})

test("a batch survives a restart: polled, never submitted again", async () => {
    const fake = new FakeProvider(PROVIDER)
    fake.pollsToEnd = 2
    const subjects = ["ar/2#p1", "ar/2#p2", "ar/2#p3"]

    const { models: before } = models(fake)
    const submitted = await before.submit(subjects.map((subject) => request("resume", subject)))
    expect(submitted).toMatchObject({ submitted: 3, cached: 0, inFlight: 0, exhausted: 0 })
    expect(fake.batchesCreated).toBe(1)

    // The process stops; a new one starts from the database alone.
    const { models: after } = models(fake)
    expect(await after.submit(subjects.map((subject) => request("resume", subject)))).toMatchObject({ submitted: 0, inFlight: 3 })
    expect(fake.batchesCreated).toBe(1)

    expect(await after.poll({ purpose: `test-${run}-resume` })).toMatchObject({ pending: 1, ended: 0 })
    expect(await after.poll({ purpose: `test-${run}-resume` })).toMatchObject({ pending: 0, ended: 1, succeeded: 3 })
    expect(await after.poll({ purpose: `test-${run}-resume` })).toMatchObject({ pending: 0, ended: 0 })
    expect(after.spent).toBeCloseTo(0.003, 10) // half price

    const batch = await db.modelBatch.findFirstOrThrow({ where: { purpose: `test-${run}-resume` } })
    expect(batch).toMatchObject({ state: "ended", items: 3, succeeded: 3, errored: 0, skipped: 0 })
    expect(await db.modelCall.count({ where: { purpose: `test-${run}-resume`, batchId: batch.id } })).toBe(3)

    // Answered now: nothing to submit, and calls are cache hits.
    expect(await after.submit(subjects.map((subject) => request("resume", subject)))).toMatchObject({ submitted: 0, cached: 3 })
    expect((await after.call(request("resume", "ar/2#p1"))).cached).toBe(true)
    expect(fake.calls).toBe(0)
    expect(fake.batchesCreated).toBe(1)
})

test("failed batch items are retried in later batches, up to MODEL_MAX_TRIES", async () => {
    const fake = new FakeProvider(PROVIDER)
    fake.failing = (request) => request.subject === "ar/3#bad"
    const { models: instance } = models(fake, { maxTries: 2 })
    const requests = [request("tries", "ar/3#good"), request("tries", "ar/3#bad")]

    expect(await instance.submit(requests)).toMatchObject({ submitted: 2 })
    expect(await instance.poll({ purpose: `test-${run}-tries` })).toMatchObject({ succeeded: 1, errored: 1 })

    expect(await instance.submit(requests)).toMatchObject({ submitted: 1, cached: 1, exhausted: 0 })
    expect(await instance.poll({ purpose: `test-${run}-tries` })).toMatchObject({ succeeded: 0, errored: 1 })

    expect(await instance.submit(requests)).toMatchObject({ submitted: 0, cached: 1, exhausted: 1 })
    expect(fake.batchesCreated).toBe(2)

    const tries = await db.modelBatchItem.findMany({ where: { purpose: `test-${run}-tries`, subject: "ar/3#bad" } })
    expect(tries.map((item) => item.state)).toEqual(["errored", "errored"])
    expect(tries[0]!.error).toContain("fake failure")
})

test("out of credit: calls pause, probe, and resume by themselves", async () => {
    const fake = new FakeProvider(PROVIDER)
    fake.out = true
    fake.backOnProbe = 2
    const { models: instance, lines } = models(fake)

    const answers = Promise.all(["ar/4#p1", "ar/4#p2", "ar/4#p3"].map((subject) => instance.call(request("credit", subject))))
    await until(async () => (await db.modelPause.findUnique({ where: { provider: PROVIDER } })) !== null)
    const pause = await db.modelPause.findUniqueOrThrow({ where: { provider: PROVIDER } })
    expect(pause.reason).toContain("credit balance")

    const results = await answers
    expect(results.map((result) => result.text)).toEqual(["answer to ar/4#p1", "answer to ar/4#p2", "answer to ar/4#p3"])
    expect(fake.probes).toBe(2)
    expect(await db.modelPause.findUnique({ where: { provider: PROVIDER } })).toBeNull()

    // One line when the pause starts, one per probe, whatever the number of waiting calls.
    expect(lines.filter((line) => line.includes("is out of credit"))).toHaveLength(1)
    expect(lines.filter((line) => line.includes("still out of credit (probe 1"))).toHaveLength(1)
    expect(lines.filter((line) => line.includes("credit is back (probe 2"))).toHaveLength(1)
})

test("out of credit when submitting a batch: waits, then submits once", async () => {
    const fake = new FakeProvider(PROVIDER)
    fake.out = true
    fake.backOnProbe = 1
    const { models: instance } = models(fake)

    expect(await instance.submit([request("credit-batch", "ar/5#p1")])).toMatchObject({ submitted: 1 })
    expect(fake.batchesCreated).toBe(1)
    expect(await db.modelBatch.count({ where: { purpose: `test-${run}-credit-batch` } })).toBe(1) // the refused attempt left no row
    expect(await db.modelPause.findUnique({ where: { provider: PROVIDER } })).toBeNull()
})

test("a pause recorded by another process is honoured, and probed", async () => {
    const fake = new FakeProvider(PROVIDER)
    await db.modelPause.create({
        data: { provider: PROVIDER, reason: "another stage ran out", lastProbeAt: new Date(Date.now() - 60_000) },
    })
    const { models: instance, lines } = models(fake)

    expect((await instance.call(request("shared-pause", "ar/6#p1"))).cached).toBe(false)
    expect(fake.probes).toBe(1)
    expect(lines.some((line) => line.includes("credit is back (probe 1"))).toBe(true)
})

test("a stop signal ends the wait for credit", async () => {
    const fake = new FakeProvider(PROVIDER)
    fake.out = true
    const controller = new AbortController()
    const { models: instance } = models(fake, { signal: controller.signal })

    const answer = instance.call(request("stop", "ar/7#p1"))
    await until(async () => fake.probes >= 1)
    controller.abort()
    await expect(answer).rejects.toBeInstanceOf(Stop)
    await db.modelPause.deleteMany({ where: { provider: PROVIDER } })
})

test("the run stops cleanly at MODEL_BUDGET_USD", async () => {
    const fake = new FakeProvider(PROVIDER)
    const { models: instance } = models(fake, { budgetUsd: 0.005 })

    // $0.002 each: the third call takes the run past $0.005, the fourth is refused.
    for (const page of [1, 2, 3]) await instance.call(request("budget", `ar/8#p${page}`))
    await expect(instance.call(request("budget", "ar/8#p4"))).rejects.toBeInstanceOf(BudgetReached)
    expect(fake.calls).toBe(3)
    await expect(instance.submit([request("budget", "ar/8#p5")])).rejects.toBeInstanceOf(BudgetReached)

    // Cached answers stay free past the limit.
    expect((await instance.call(request("budget", "ar/8#p1"))).cached).toBe(true)

    // In a stage, the limit ends the run without failing it.
    const { models: staged } = models(new FakeProvider(PROVIDER), { budgetUsd: 0.005 })
    let page = 0
    process.env.MODELS_TEST_ONCE = "drain"
    const total = await runStage("MODELS_TEST", async () => {
        await staged.call(request("budget-stage", `ar/9#p${++page}`))
        return 1
    })
    delete process.env.MODELS_TEST_ONCE
    expect(total).toBe(3)
})
