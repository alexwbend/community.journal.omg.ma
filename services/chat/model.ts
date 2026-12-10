import { createHash } from "node:crypto";
import database from "../database";
import { Prisma } from "../database/client/client";
// The price table gates what core calls and prices what it spent; the chat is another caller
// over the same rails and the same meter.
import { PRICES, cost } from "../../core/services/models/prices";

// The chat engine's model call: streamed, once, straight at the provider — the retrieval decides
// what the model sees, and the api's ledger (core's ModelCall tables, designed to be written by
// any language's pipeline) records what it cost. Hetzner's inference is the rails core already
// uses (its glm models read Arabic and French well, and the account's bundles carry the cost);
// the same envs drive both: HETZNER_KEY, HETZNER_INFERENCE_URL, and CHAT_MODEL for the pick.

const MODEL = process.env.CHAT_MODEL ?? "z-ai/glm-5.3-flash";
const BASE = process.env.HETZNER_INFERENCE_URL ?? "https://inference.hetzner.com/v1";
const KEY = process.env.HETZNER_KEY;

if (!KEY) {
    // The engine has no rails without a key: a chat that cannot answer is not a chat.
    throw new Error("HETZNER_KEY is required: the chat engine calls a model, and it will not call one without rails.");
}

const PROVIDER = PRICES[MODEL]?.provider ?? "hetzner";

export const model = MODEL;

// What one streamed answer became.
export interface Answer {
    text: string;
    inputTokens: number;
    outputTokens: number;
}

// The request the provider sees, kept for the ledger.
interface Asked {
    model: string;
    messages: { role: "system" | "user"; content: string }[];
    max_tokens: number;
    stream: boolean;
    stream_options: { include_usage: boolean };
}

// Compose the answer as it arrives: every delta of text goes to `say` as it is written — the
// thread the professional reads — and what the whole answer was returns when it is done. Every
// call is bounded (`timeoutMs`, default five minutes): the provider reasons before it answers
// and reasoning shares the token allowance, so an unbounded call can hold a thread hostage
// long past any professional's patience. What an overrun means is the caller's to decide -
// extraction falls back to no reading, suggestions to none, an answer to a failure in words.
export async function compose(request: { system: string; prompt: string; subject: string; say: (delta: string) => void; timeoutMs?: number }): Promise<Answer> {
    const asked: Asked = {
        model: MODEL,
        messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
        ],
        max_tokens: 6144,
        stream: true,
        stream_options: { include_usage: true },
    };

    const signal = AbortSignal.timeout(request.timeoutMs ?? 300_000);
    let response: Response;
    try {
        response = await fetch(`${BASE}/chat/completions`, {
            method: "POST",
            headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
            body: JSON.stringify(asked),
            signal,
        });
    } catch (error) {
        if (signal.aborted) throw new Error("the model took too long to answer");
        throw error;
    }
    if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => "");
        throw new Error(`the model refused (${response.status}): ${detail.slice(0, 300)}`);
    }

    // The stream of the stream parser: SSE events, `data: …` lines, deltas of text; the usage
    // rides the last one when the provider sends it. What the provider does not say is counted
    // plainly — four characters to a token — and priced from the table.
    let text = "";
    let reasoning = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let stopped: string | null = null;

    const reader = response.body.getReader();
    let buffer = "";
    for (;;) {
        let chunkRead: Awaited<ReturnType<typeof reader.read>>;
        try {
            chunkRead = await reader.read();
        } catch (error) {
            if (signal.aborted) throw new Error("the model took too long to answer");
            throw error;
        }
        const { done, value } = chunkRead;
        if (done) break;
        buffer += new TextDecoder().decode(value, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
            const lines = buffer.slice(0, boundary).split("\n");
            buffer = buffer.slice(boundary + 2);
            for (const line of lines) {
                if (!line.startsWith("data:")) continue;
                const data = line.slice(5).trim();
                if (data === "[DONE]") continue;
                const chunk = JSON.parse(data) as {
                    choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
                    usage?: { prompt_tokens?: number; completion_tokens?: number };
                };
                const delta = chunk.choices?.[0]?.delta?.content;
                if (delta) {
                    text += delta;
                    request.say(delta);
                }
                const stop = chunk.choices?.[0]?.finish_reason;
                if (stop) stopped = stop;
                if (chunk.usage) {
                    inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
                    outputTokens = chunk.usage.completion_tokens ?? outputTokens;
                }
            }
        }
    }

    if (!text) {
        throw new Error(`the model answered nothing${stopped ? ` (${stopped})` : ""}`);
    }
    // A provider that stays silent about usage is counted plainly, so the ledger still has a
    // figure to stand behind.
    const counted = {
        inputTokens: inputTokens || Math.ceil(JSON.stringify(asked.messages).length / 4),
        outputTokens: outputTokens || Math.ceil(text.length / 4),
    };

    void ledger(request.subject, asked, text, counted);
    return { text, ...counted };
}

// The call's row in core's ledgers: what was asked, what came back, what it cost — the meter
// the tier bills on, written by the api the same way the stages write it.
async function ledger(subject: string, asked: Asked, answer: string, usage: { inputTokens: number; outputTokens: number }): Promise<void> {
    const price = PRICES[MODEL];
    const spent = price ? cost(price, usage) : 0;
    await database.modelCall.create({
        data: {
            purpose: "chat",
            subject,
            model: MODEL,
            inputHash: createHash("sha256").update(JSON.stringify(asked)).digest("hex"),
            provider: PROVIDER,
            request: asked as unknown as Prisma.InputJsonValue,
            response: { text: answer } as Prisma.InputJsonValue,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            costUsd: spent,
        },
    }).catch(() => {
        // A ledger that fails is a broken meter, not a broken answer; the noise of saying so
        // would stand next to an answer the professional already received.
    });
}
