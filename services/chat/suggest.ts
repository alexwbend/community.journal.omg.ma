// Proposing the professional's next questions: after an answer, one short model call offers up
// to three follow-ups in the question's own language. Suggestions are offers, never claims - a
// click sends the question through the same pipeline as a typed one - and a failure is silent:
// no suggestions, no error, the answer stands.

import { compose } from "./model"

const SUGGEST = `You propose what a professional using a Moroccan legal-information chat might ask next, after one exchange. Answer with ONE JSON array of at most 3 short questions and nothing else - no prose, no code fence: ["...", "...", "..."]

Rules:
- Write in the language of the professional's question.
- Each question stands alone: it names the act or the topic it is about, so it can be sent without the earlier turns.
- Stay inside what the exchange established. Never assert a fact, an amount, an article or a rule that the answer did not state; ask about what it did state, or about what would change it.
- Vary the angle: one about the act's text, one about the case or its missing facts when there is one, one about what to do next.
- Keep each under 15 words. No numbering, no quotes around them beyond the JSON's own.`

// The JSON list the model wrote: the whole answer when it is JSON, else the first array in it.
function list(raw: string): unknown {
    try {
        return JSON.parse(raw.trim())
    } catch {
        // prose around it: find the array
    }
    const json = /\[[\s\S]*\]/.exec(raw)?.[0]
    if (!json) return undefined
    try {
        return JSON.parse(json)
    } catch {
        return undefined
    }
}

// The model's answer as suggestions: the JSON array it wrote, validated to short, distinct,
// one-line questions. Anything else is dropped - a suggestion is never a place to guess.
export function parseSuggestions(raw: string, limit = 3): string[] {
    const value = list(raw)
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    const items: string[] = []
    for (const entry of value) {
        if (typeof entry !== "string") continue
        const text = entry.replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "")
        if (text.length < 8 || text.length > 140) continue
        if (seen.has(text)) continue
        seen.add(text)
        items.push(text)
        if (items.length === limit) break
    }
    return items
}

// Up to three follow-up questions for one exchange; none when the model cannot say.
export async function suggest(input: { question: string; answer: string; act?: string | null; subject: string }): Promise<string[]> {
    const prompt = [
        ...(input.act ? [`The act in play: ${input.act}`, ""] : []),
        "The professional asked:",
        input.question,
        "",
        "The answer was:",
        input.answer.length <= 4000 ? input.answer : `${input.answer.slice(0, 4000)}…`,
    ].join("\n")
    try {
        const answer = await compose({ system: SUGGEST, prompt, subject: input.subject, say: () => {}, timeoutMs: 60_000 })
        return parseSuggestions(answer.text)
    } catch {
        return []
    }
}
