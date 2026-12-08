// A provider that answers without any network, for the tests only (*.test.ts). It plays the
// remote API: its batches live in the object, so two Models instances sharing one fake behave
// like two runs of a stage against the same provider.
import { CreditExhausted, type BatchResult, type ModelRequest, type Provider, type Reply } from "./provider"

interface FakeBatch {
    items: { customId: string; request: ModelRequest }[]
    polls: number
}

export class FakeProvider implements Provider {
    calls = 0
    probes = 0
    batchesCreated = 0
    // While true, calls, submissions and probes are refused for lack of credit.
    out = false
    // Credit comes back on this probe (counted from the first probe).
    backOnProbe = Infinity
    // Batch requests answered with an error.
    failing: (request: ModelRequest) => boolean = () => false
    // Polls a batch needs before it ends.
    pollsToEnd = 1
    // While set, the provider has no key: the reason available() gives.
    keyless: string | null = null

    readonly remote = new Map<string, FakeBatch>()

    constructor(readonly name: string) {}

    available = (): string | null => this.keyless

    reply(request: ModelRequest): Reply {
        return {
            response: { text: `answer to ${request.subject}`, stop: "end_turn" },
            usage: { inputTokens: 1000, outputTokens: 500 },
        }
    }

    async call(request: ModelRequest): Promise<Reply> {
        if (this.out) throw new CreditExhausted(this.name, "credit balance is too low")
        this.calls++
        return this.reply(request)
    }

    text = (response: any) => response?.text ?? ""
    stopReason = (response: any) => response?.stop ?? null

    async probe(): Promise<void> {
        this.probes++
        if (this.probes >= this.backOnProbe) this.out = false
        if (this.out) throw new CreditExhausted(this.name, "credit balance is too low")
    }

    batches = {
        maxItems: 100,
        maxBytes: 10 * 1024 * 1024,
        submit: async (items: { customId: string; request: ModelRequest }[]) => {
            if (this.out) throw new CreditExhausted(this.name, "credit balance is too low")
            this.batchesCreated++
            const id = `${this.name}-batch-${crypto.randomUUID()}`
            this.remote.set(id, { items, polls: 0 })
            return id
        },
        ended: async (id: string) => {
            const batch = this.remote.get(id)!
            return ++batch.polls >= this.pollsToEnd
        },
        results: async function* (this: FakeProvider, id: string): AsyncIterable<BatchResult> {
            for (const item of this.remote.get(id)!.items) {
                if (this.failing(item.request)) yield { customId: item.customId, type: "errored", error: "invalid_request_error: fake failure" }
                else yield { customId: item.customId, type: "succeeded", ...this.reply(item.request) }
            }
        }.bind(this),
    }
}
