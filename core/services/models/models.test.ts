// services/models against the local database, with FakeProvider in place of the paid APIs.
// Every row these tests write carries this run's purpose (`test-<id>-…`) or provider
// (`fake-<id>`), and is deleted at the end; nothing else in the database is read or changed.
//
//   bun --env-file=secrets/pipeline.development.env test services/models
import { afterAll, expect, test } from "bun:test"
import db from "../database"
import { Stop } from "../stage"
import { Unavailable, createModels, type ModelRequest, type ModelsOptions } from "."
import { settle } from "./attempts"
import { FakeProvider } from "./fake"

const run = crypto.randomUUID().slice(0, 8)
const PROVIDER = `fake-${run}`
const MODEL = `fake-${run}/model`
// A second provider and its model, for the lanes: the stand-in.
const OTHER = `fake-${run}-other`
const OTHER_MODEL = `fake-${run}-other/model`

function models(fake: FakeProvider, options: ModelsOptions = {}) {
    const lines: string[] = []
    const instance = createModels({
        providers: { [PROVIDER]: fake },
        // 1000 input and 500 output tokens per answer: $0.002, or $0.001 in a batch.
        prices: { [MODEL]: { provider: PROVIDER, input: 1, output: 2, batch: 0.5 } },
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
    await db.modelPause.deleteMany({ where: { provider: { in: [PROVIDER, OTHER] } } })
    await db.$disconnect()
})

// Two providers behind one lane ("work": MODEL first, OTHER_MODEL standing in) and a retry lane
// served by the stand-in only. The stand-in has no Batch API: its requests are called.
function laned(first: FakeProvider, other: FakeProvider) {
    ;(other as { batches?: unknown }).batches = undefined
    const lines: string[] = []
    const instance = createModels({
        providers: { [PROVIDER]: first, [OTHER]: other },
        prices: {
            [MODEL]: { provider: PROVIDER, input: 1, output: 2, batch: 0.5 },
            [OTHER_MODEL]: { provider: OTHER, input: 1, output: 2 },
        },
        lanes: { work: { models: [MODEL, OTHER_MODEL] }, retry: { models: [OTHER_MODEL] } },
        probeMs: 20,
        maxTries: 3,
        signal: new AbortController().signal,
        log: (line) => lines.push(line),
    })
    return { models: instance, lines }
}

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

test("a lane stands its next model in for one without a key, or out of credit", async () => {
    const first = new FakeProvider(PROVIDER)
    const other = new FakeProvider(OTHER)
    const { models: instance, lines } = laned(first, other)

    expect(await instance.resolve("work")).toEqual({ model: MODEL, reason: null, standIn: false })

    first.keyless = "no FIRST_KEY"
    expect(await instance.resolve("work")).toEqual({ model: OTHER_MODEL, reason: null, standIn: true })
    expect(lines.some((line) => line.includes(`lane work uses ${OTHER_MODEL}`) && line.includes("no FIRST_KEY"))).toBe(true)

    // A paused provider is passed over while another can bill.
    first.keyless = null
    await db.modelPause.create({ data: { provider: PROVIDER, reason: "spent", since: new Date(), lastProbeAt: new Date() } })
    expect((await instance.resolve("work")).model).toBe(OTHER_MODEL)
    await db.modelPause.deleteMany({ where: { provider: PROVIDER } })

    // No model callable: no model, and every reason.
    first.keyless = "no FIRST_KEY"
    other.keyless = "no OTHER_KEY"
    const none = await instance.resolve("work")
    expect(none.model).toBeNull()
    expect(none.reason).toContain("no FIRST_KEY")
    expect(none.reason).toContain("no OTHER_KEY")
})

test("a request to a provider without its key is a Stop, never sent", async () => {
    const first = new FakeProvider(PROVIDER)
    first.keyless = "no FIRST_KEY"
    const { models: instance } = laned(first, new FakeProvider(OTHER))
    await expect(instance.call(request("keyless", "ar/10#p1"))).rejects.toBeInstanceOf(Unavailable)
    await expect(instance.submit([request("keyless", "ar/10#p2")])).rejects.toBeInstanceOf(Unavailable)
    expect(first.calls).toBe(0)
    expect(first.batchesCreated).toBe(0)
})

test("attempts settle on the stand-in: passed, rejected after the retry lane, or blocked", async () => {
    const first = new FakeProvider(PROVIDER)
    const other = new FakeProvider(OTHER)
    first.keyless = "no FIRST_KEY"
    const { models: instance } = laned(first, other)
    const purpose = `test-${run}-settle`
    const attempts = {
        lanes: ["work", "retry"],
        build: (subject: string, model: string, findings: string | undefined): ModelRequest => ({
            purpose,
            subject,
            model,
            prompt: `Convert.${findings ? ` Last time: ${findings}` : ""}`,
            maxTokens: 1000,
        }),
        // The fake answers "answer to <subject>": a subject marked good passes the gate.
        judge: (subject: string, answer: { text: string }) =>
            answer.text.includes("good") ? { ok: true as const, value: subject } : { ok: false as const, findings: "not good" },
    }

    const settled = await settle(instance, ["ar/11#good", "ar/12#bad"], attempts, { write: true, concurrency: 2 })
    expect(Object.fromEntries(settled.rows.map((item) => [item.row, item.state]))).toEqual({ "ar/11#good": "passed", "ar/12#bad": "rejected" })
    expect(settled.rows.find((item) => item.state === "passed")).toMatchObject({ model: OTHER_MODEL })
    expect(other.calls).toBe(3) // good once; bad on both attempts
    expect(first.calls).toBe(0)

    // Settled again, everything comes from the cache, whichever model wrote it: nothing is called.
    first.keyless = null
    const again = await settle(instance, ["ar/11#good", "ar/12#bad"], attempts, { write: true, concurrency: 2 })
    expect(again.rows.map((item) => item.state).sort()).toEqual(["passed", "rejected"])
    expect(other.calls + first.calls + first.batchesCreated).toBe(3)

    // No model of the lane callable: blocked, with the reason, and nothing sent.
    first.keyless = "no FIRST_KEY"
    other.keyless = "no OTHER_KEY"
    const blocked = await settle(instance, ["ar/13#good"], attempts, { write: true, concurrency: 2 })
    expect(blocked.rows[0]!.state).toBe("blocked")
    expect(blocked.blocked[0]).toContain("no OTHER_KEY")
})

// A provider that records how many of its calls ran at once, holding each long enough for a
// second caller to overlap it.
class CountingProvider extends FakeProvider {
    active = 0
    most = 0

    override async call(request: ModelRequest) {
        this.active++
        this.most = Math.max(this.most, this.active)
        try {
            await Bun.sleep(25)
            return await super.call(request)
        } finally {
            this.active--
        }
    }
}

test("the model budget caps calls running at once, across callers", async () => {
    const provider = new CountingProvider(PROVIDER)
    const { models: instance } = models(provider, { modelConcurrency: 1 })
    await Promise.all([instance.call(request("budget-a", "ar/1#p1")), instance.call(request("budget-b", "ar/2#p1"))])
    expect(provider.most).toBe(1)
})

test("an identical request in flight is paid for once", async () => {
    const provider = new CountingProvider(PROVIDER)
    const { models: instance } = models(provider, { modelConcurrency: 2 })
    const same = request("dedupe", "ar/3#p1", "The same prompt.")
    const [first, second] = await Promise.all([instance.call(same), instance.call(same)])
    expect(provider.calls).toBe(1)
    expect(first.text).toBe(second.text)
})
