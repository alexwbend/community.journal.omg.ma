// Gated work in attempts, one lane per attempt: the akn and rules enrichers' shared rails. Each
// row's first attempt goes to its lane's model; an answer that fails the stage's gate goes, with
// the gate's findings, to the next attempt's lane; a row whose every attempt answered and failed
// is rejected. Answers are judged out of the cache, whichever lane model wrote them, so a stand-in
// never pays again for what another model of the lane already answered, and a request already in a
// batch is waited for, never sent again under another model.
//
// settle() leaves every row it was given in a state this process is done with: passed, rejected,
// waiting on a batch, or blocked (no model of its lane can be called). Requests to a provider with
// a Batch API are submitted; the others are called, and their rows judged again at once — so the
// caller can move its window past every row that did not pass (no row is looked at twice in a run,
// and nothing ahead of the queue holds the rest back).
import type { ModelResult, Models } from "./index"
import { Unreachable, type ModelRequest } from "./provider"

export type Verdict<V> = { ok: true; value: V } | { ok: false; findings: string }

export interface Attempts<T, V> {
    lanes: string[] // one per attempt, in order
    build(row: T, model: string, findings: string | undefined): ModelRequest
    judge(row: T, answer: ModelResult): Verdict<V>
}

export type Settled<T, V> =
    | { row: T; state: "passed"; value: V; model: string }
    | { row: T; state: "rejected" } // every attempt answered, none passed the gate
    | { row: T; state: "waiting" } // its request is in a batch, this run's or an earlier one's
    | { row: T; state: "blocked"; reason: string } // no model of the attempt's lane can be called
    | { row: T; state: "open" } // a dry run: the next attempt would be sent

export interface Settlement<T, V> {
    rows: Settled<T, V>[]
    submitted: number // sent to a Batch API now
    called: number // answered by a call now
    blocked: string[] // the distinct reasons rows were blocked
}

export async function settle<T, V>(
    models: Models,
    rows: T[],
    attempts: Attempts<T, V>,
    options: { write: boolean; concurrency: number },
): Promise<Settlement<T, V>> {
    const settled: Settled<T, V>[] = []
    let submitted = 0
    let called = 0

    // Each lane resolved once per settlement: one model for the whole window — until its provider
    // stops answering (Unreachable): the model is passed over from then on, the lane resolved
    // again, and the rows it failed go round to the next model (Hetzner down → Claude).
    const unreachable = new Set<string>()
    const choices = new Map<string, ReturnType<Models["resolve"]>>()
    const choose = (lane: string) => {
        if (!choices.has(lane)) choices.set(lane, models.resolve(lane, unreachable))
        return choices.get(lane)!
    }

    let open = rows
    while (open.length) {
        const batched: { row: T; request: ModelRequest }[] = []
        const calls: { row: T; request: ModelRequest }[] = []

        for (const row of open) {
            let findings: string | undefined
            let decided = false
            for (const lane of attempts.lanes) {
                // This attempt's answer, from any model of its lane; else its request in flight.
                let answer: ModelResult | null = null
                let flying = false
                for (const model of models.lane(lane)) {
                    const request = attempts.build(row, model, findings)
                    answer = await models.cached(request)
                    if (answer) break
                    if (await models.inFlight(request)) {
                        flying = true
                        break
                    }
                }
                if (flying) {
                    settled.push({ row, state: "waiting" })
                    decided = true
                    break
                }
                if (!answer) {
                    const choice = await choose(lane)
                    if (!choice.model) settled.push({ row, state: "blocked", reason: choice.reason! })
                    else if (!options.write) settled.push({ row, state: "open" })
                    else {
                        const request = attempts.build(row, choice.model, findings)
                        ;(models.batchable(choice.model) ? batched : calls).push({ row, request })
                    }
                    decided = true
                    break
                }
                const verdict = attempts.judge(row, answer)
                if (verdict.ok) {
                    settled.push({ row, state: "passed", value: verdict.value, model: answer.model })
                    decided = true
                    break
                }
                findings = verdict.findings // the gate's findings, to the next attempt
            }
            if (!decided) settled.push({ row, state: "rejected" })
        }

        if (batched.length) {
            const summary = await models.submit(batched.map((item) => item.request))
            submitted += summary.submitted
            for (const item of batched) settled.push({ row: item.row, state: "waiting" })
        }
        // Called requests are answered now: their rows go round again and are judged at once.
        let cursor = 0
        await Promise.all(
            Array.from({ length: Math.min(options.concurrency, calls.length) }, async () => {
                for (;;) {
                    const at = cursor++
                    if (at >= calls.length) return
                    const { request } = calls[at]!
                    try {
                        await models.call(request)
                        called++
                    } catch (error) {
                        if (!(error instanceof Unreachable)) throw error
                        if (!unreachable.has(request.model)) {
                            unreachable.add(request.model)
                            choices.clear()
                            console.log(`models: ${request.model} unreachable (${error.message}); its lane moves on`)
                        }
                    }
                }
            }),
        )
        open = calls.map((item) => item.row)
    }

    const blocked = [...new Set(settled.flatMap((item) => (item.state === "blocked" ? [item.reason] : [])))]
    return { rows: settled, submitted, called, blocked }
}
