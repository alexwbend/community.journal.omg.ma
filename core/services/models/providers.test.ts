// The Anthropic and OpenRouter providers against a local HTTP server that answers like their
// APIs (the shapes in their docs): request bodies, usage, credit errors, retries. No database,
// no network beyond localhost, nothing paid.
//
//   bun test services/models/providers.test.ts
import { afterAll, beforeEach, expect, test } from "bun:test"
import { anthropic } from "./anthropic"
import { imported } from "./imported"
import { openrouter } from "./openrouter"
import { subquadratic } from "./subquadratic"
import { CreditExhausted, ModelError, type ModelRequest } from "./provider"

type Answer = { status: number; body: unknown; headers?: Record<string, string> }

let answers: Answer[] = []
const received: { path: string; headers: Headers; body: any; at: number }[] = []

const server = Bun.serve({
    port: 0,
    async fetch(request) {
        const url = new URL(request.url)
        const text = await request.text()
        received.push({ path: url.pathname, headers: request.headers, body: text ? JSON.parse(text) : null, at: Date.now() })
        const answer = answers.shift() ?? { status: 500, body: { error: { message: "no answer queued" } } }
        if (typeof answer.body === "string") return new Response(answer.body, { status: answer.status, headers: answer.headers })
        return Response.json(answer.body, { status: answer.status, headers: answer.headers })
    },
})
const base = `http://localhost:${server.port}`

afterAll(() => server.stop(true))
beforeEach(() => {
    answers = []
    received.length = 0
})

const page: ModelRequest = {
    purpose: "transcription",
    subject: "ar/7559#p3",
    model: "claude-sonnet-5-5",
    system: "You transcribe pages of the Bulletin officiel.",
    prompt: "Transcribe this page.",
    images: [{ mediaType: "image/png", data: new Uint8Array([1, 2, 3]) }],
    maxTokens: 4000,
    parameters: { output_config: { effort: "low" } },
}

const message = {
    id: "msg_1",
    type: "message",
    role: "assistant",
    content: [{ type: "text", text: "الجريدة الرسمية" }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1200, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 100 },
}

test("anthropic: the Messages request, the answer and its usage", async () => {
    answers.push({ status: 200, body: message })
    const provider = anthropic({ apiKey: "test", baseUrl: base })
    const reply = await provider.call(page)

    const sent = received[0]!
    expect(sent.path).toBe("/v1/messages")
    expect(sent.headers.get("x-api-key")).toBe("test")
    expect(sent.headers.get("anthropic-version")).toBe("2026-10-21")
    expect(sent.body).toEqual({
        model: "claude-sonnet-5-5",
        max_tokens: 4000,
        system: "You transcribe pages of the Bulletin officiel.",
        messages: [
            {
                role: "user",
                content: [
                    { type: "image", source: { type: "base64", media_type: "image/png", data: "AQID" } },
                    { type: "text", text: "Transcribe this page." },
                ],
            },
        ],
        output_config: { effort: "low" },
    })
    expect(provider.text(reply.response)).toBe("الجريدة الرسمية")
    expect(provider.stopReason(reply.response)).toBe("end_turn")
    expect(reply.usage).toEqual({ inputTokens: 1300, outputTokens: 300, cacheWriteTokens: 0, cacheReadTokens: 100 })
})

test("anthropic: a 429 waits as long as retry-after says, then succeeds", async () => {
    answers.push({ status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "slow down" } }, headers: { "retry-after": "1" } })
    answers.push({ status: 529, body: { type: "error", error: { type: "overloaded_error", message: "busy" } } })
    answers.push({ status: 200, body: message })
    await anthropic({ apiKey: "test", baseUrl: base, baseMs: 10 }).call(page)
    expect(received).toHaveLength(3)
    expect(received[1]!.at - received[0]!.at).toBeGreaterThanOrEqual(950)
})

test("anthropic: credit exhaustion is recognised, an invalid request is not retried", async () => {
    const provider = anthropic({ apiKey: "test", baseUrl: base, baseMs: 10 })
    const credit = {
        type: "error",
        error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." },
    }
    answers.push({ status: 400, body: credit })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)

    answers.push({ status: 402, body: { type: "error", error: { type: "billing_error", message: "payment" } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)

    const cap = { type: "error", error: { type: "rate_limit_error", message: "usage limits", details: { error_code: "enforced_spend_limit_reached" } } }
    answers.push({ status: 429, body: cap })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)

    answers.push({ status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "max_tokens: too large" } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(ModelError)
    expect(received).toHaveLength(4)
})

test("anthropic: a batch is created, polled and read back", async () => {
    const provider = anthropic({ apiKey: "test", baseUrl: base })
    answers.push({ status: 200, body: { id: "msgbatch_1", type: "message_batch", processing_status: "in_progress" } })
    expect(await provider.batches!.submit([{ customId: "a".repeat(64), request: page }])).toBe("msgbatch_1")
    expect(received[0]!.path).toBe("/v1/messages/batches")
    expect(received[0]!.body.requests[0].custom_id).toBe("a".repeat(64))
    expect(received[0]!.body.requests[0].params.model).toBe("claude-sonnet-5-5")

    answers.push({ status: 200, body: { id: "msgbatch_1", processing_status: "in_progress" } })
    expect(await provider.batches!.ended("msgbatch_1")).toBe(false)
    answers.push({ status: 200, body: { id: "msgbatch_1", processing_status: "ended" } })
    expect(await provider.batches!.ended("msgbatch_1")).toBe(true)

    const results = [
        { custom_id: "ok", result: { type: "succeeded", message } },
        { custom_id: "bad", result: { type: "errored", error: { type: "error", error: { type: "invalid_request_error", message: "bad image" } } } },
        { custom_id: "late", result: { type: "expired" } },
    ]
    answers.push({ status: 200, body: results.map((line) => JSON.stringify(line)).join("\n") + "\n" })
    const read = []
    for await (const result of provider.batches!.results("msgbatch_1")) read.push(result)
    expect(received.at(-1)!.path).toBe("/v1/messages/batches/msgbatch_1/results")
    expect(read.map((result) => [result.customId, result.type])).toEqual([
        ["ok", "succeeded"],
        ["bad", "errored"],
        ["late", "skipped"],
    ])
    expect(read[1]).toMatchObject({ error: "invalid_request_error: bad image" })
})

test("imported: digits.solutions' rows are served back as answers, never called", async () => {
    const provider = imported()
    expect(provider.name).toBe("digits.solutions")
    expect(provider.batches).toBeUndefined()
    const row = { issue: "2315", pdf_page: 10, printed_page: 574, text: "## مرسوم رقم 2.57.0151\nفي احداث", model: "claude-opus-5-5", cost: 0.0497 }
    expect(provider.text(row)).toBe("PRINTED_PAGE: 574\n## مرسوم رقم 2.57.0151\nفي احداث")
    expect(provider.stopReason(row)).toBeNull() // it finished, as far as digits.solutions kept
    expect(provider.text({ ...row, printed_page: null })).toBe("PRINTED_PAGE: NONE\n## مرسوم رقم 2.57.0151\nفي احداث")
    await expect(provider.call(page)).rejects.toThrow("imported cache")
    await expect(provider.probe()).rejects.toThrow("imported cache")
})

test("openrouter: images as data URLs, usage.cost kept, 402 is credit", async () => {
    const provider = openrouter({ apiKey: "test", baseUrl: base, baseMs: 10 })
    answers.push({
        status: 200,
        body: {
            choices: [{ message: { role: "assistant", content: "page text" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.000053 },
        },
    })
    const reply = await provider.call({ ...page, model: "qwen/qwen3.7-flash", parameters: undefined })
    expect(received[0]!.path).toBe("/chat/completions")
    expect(received[0]!.headers.get("authorization")).toBe("Bearer test")
    expect(received[0]!.body).toEqual({
        model: "qwen/qwen3.7-flash",
        messages: [
            { role: "system", content: "You transcribe pages of the Bulletin officiel." },
            {
                role: "user",
                content: [
                    { type: "text", text: "Transcribe this page." },
                    { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
                ],
            },
        ],
        max_completion_tokens: 4000,
    })
    expect(provider.text(reply.response)).toBe("page text")
    expect(reply.usage).toMatchObject({ inputTokens: 900, outputTokens: 200, costUsd: 0.000053 })

    answers.push({ status: 402, body: { error: { code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)

    // The in-flight budget is not the balance: it clears, and says when.
    answers.push({
        status: 402,
        body: { error: { code: 402, message: "in-flight budget", metadata: { limit_source: "openrouter_in_flight_budget" } } },
        headers: { "retry-after": "0" },
    })
    answers.push({ status: 200, body: { choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: {} } })
    expect(provider.text((await provider.call(page)).response)).toBe("ok")

    // An error raised during generation comes with a 200, and is retried.
    answers.push({ status: 200, body: { error: { code: 502, message: "provider disconnected" } } })
    answers.push({ status: 200, body: { choices: [{ message: { content: "again" }, finish_reason: "stop" }], usage: {} } })
    expect(provider.text((await provider.call(page)).response)).toBe("again")
})

test("subquadratic: Savant's chat body and usage, a 402 is credit, a 429 is retried", async () => {
    const provider = subquadratic({ apiKey: "test", baseUrl: base, baseMs: 10 })
    answers.push({
        status: 200,
        body: {
            choices: [{ message: { role: "assistant", content: "الجريدة الرسمية" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 900, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 100 } },
        },
    })
    const reply = await provider.call({ ...page, model: "subq-savant-1.4", parameters: undefined })
    expect(received[0]!.path).toBe("/chat/completions")
    expect(received[0]!.headers.get("authorization")).toBe("Bearer test")
    expect(received[0]!.body).toEqual({
        model: "subq-savant-1.4",
        max_tokens: 4000,
        messages: [
            { role: "system", content: "You transcribe pages of the Bulletin officiel." },
            {
                role: "user",
                content: [
                    { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
                    { type: "text", text: "Transcribe this page." },
                ],
            },
        ],
    })
    expect(provider.text(reply.response)).toBe("الجريدة الرسمية")
    expect(provider.stopReason(reply.response)).toBe("stop")
    expect(reply.usage).toEqual({ inputTokens: 900, outputTokens: 200, cacheWriteTokens: 0, cacheReadTokens: 100 })

    answers.push({ status: 402, body: { error: { code: "insufficient_quota", message: "out of credit" } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)
    expect(provider.available!()).toBe("every SubQ key is out of credit")

    // That key is spent for this provider: a new provider (a fresh pool) tests the 429 retry.
    const retrying = subquadratic({ apiKey: "test", baseUrl: base, baseMs: 10 })
    answers.push({ status: 429, body: { error: { message: "slow down" } } })
    answers.push({ status: 200, body: { choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: {} } })
    expect(provider.text((await retrying.call(page)).response)).toBe("ok")
})

test("subquadratic: several keys rotate, one per request", async () => {
    const provider = subquadratic({ apiKeys: ["one", "two"], baseUrl: base })
    answers.push({ status: 200, body: { choices: [{ message: { content: "a" }, finish_reason: "stop" }], usage: {} } })
    answers.push({ status: 200, body: { choices: [{ message: { content: "b" }, finish_reason: "stop" }], usage: {} } })
    await provider.call(page)
    await provider.call(page)
    expect(received.map((request) => request.headers.get("authorization"))).toEqual(["Bearer one", "Bearer two"])
})

test("subquadratic: a key out of credit is skipped, the request retried with the next", async () => {
    const provider = subquadratic({ apiKeys: ["one", "two"], baseUrl: base })
    answers.push({ status: 402, body: { error: { code: "insufficient_quota", message: "out of credit" } } })
    answers.push({ status: 200, body: { choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: {} } })
    const reply = await provider.call(page)
    expect(provider.text(reply.response)).toBe("ok")
    expect(received.map((request) => request.headers.get("authorization"))).toEqual(["Bearer one", "Bearer two"])
    expect(provider.available!()).toBeNull()
})

test("subquadratic: every key out of credit rejects the call as CreditExhausted", async () => {
    const provider = subquadratic({ apiKeys: ["one", "two"], baseUrl: base })
    answers.push({ status: 402, body: { error: { code: "insufficient_quota", message: "out of credit" } } })
    answers.push({ status: 402, body: { error: { code: "insufficient_quota", message: "out of credit" } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)
    expect(received.map((request) => request.headers.get("authorization"))).toEqual(["Bearer one", "Bearer two"])
    expect(provider.available!()).toBe("every SubQ key is out of credit")
})

test("subquadratic: a decision model answers on /v1/systemone, its answers are the text", async () => {
    const provider = subquadratic({ apiKey: "test", baseUrl: base })
    const answersBody = { kind: { type: "choice", choice: "décret", probabilities: { décret: 1 }, confidence: 1 } }
    answers.push({ status: 200, body: { model: "subq-snap-1.3", answers: answersBody, usage: { input_tokens: 477, output_tokens: 0 } } })
    const asked = { kind: { type: "choice", instructions: "Which kind?", criteria: ["décret", "loi"] } }
    const reply = await provider.call({
        purpose: "categorize",
        subject: "abc",
        model: "subq-snap-1.3",
        prompt: JSON.stringify({ state: { title: "مرسوم" }, questions: asked }),
        maxTokens: 1,
    })
    expect(received[0]!.path).toBe("/systemone")
    expect(received[0]!.body).toEqual({ model: "subq-snap-1.3", state: { title: "مرسوم" }, questions: asked })
    expect(provider.text(reply.response)).toBe(JSON.stringify(answersBody))
    expect(provider.stopReason(reply.response)).toBe("stop")
    expect(reply.usage).toEqual({ inputTokens: 477, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 })

    // The decision API's errors are nested under detail, and a 402 is still credit.
    answers.push({ status: 402, body: { detail: { error_type: "insufficient_credits", message: "out of credit" } } })
    await expect(provider.call(page)).rejects.toBeInstanceOf(CreditExhausted)
})
