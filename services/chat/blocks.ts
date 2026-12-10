// The chat's message vocabulary: a message is a list of blocks, and `text` is their English
// flattening (blocksText), always written. Pure and shared: the api builds blocks
// (resources/chat.ts), the window renders them (features/chat), and the contract they keep is
// services/chat/README.md. Labels are the UI's to localize from the machine values here; the
// server sends data, not presentation.

import type { EvaluationView } from "../../core/services/evaluate/chat"

// A cited entry, numbered as the answer cites it (`[n]`): the number is the passage's place in
// what the model was shown, so a link always lands on the passage the sentence meant - even when
// only some of the passages are cited.
export interface Reference {
    n: number
    language: string
    issue: string
    position: number
    title: string | null
    date: string | null
}

// The rule evaluator's answer: the act it decided, by which engine, and every statement
// grouped by what happened to it. `text` is the English rendering (renderEvaluation) - the
// message's canonical fallback. Its shape is core's EvaluationView, so there is one vocabulary.
export interface EvaluationBlock extends EvaluationView {
    kind: "evaluation"
    text: string
}

// Why the question could not be answered as asked, and the ways forward: an option either fills
// the composer (the professional completes and corrects it) or sends a question outright.
export type SteerReason = "act" | "facts" | "conflict"

export interface SteerOption {
    label: string
    fill?: string
    send?: string
}

export interface SteerBlock {
    kind: "steer"
    reason: SteerReason
    detail: string[]
    options: SteerOption[]
}

export type Block =
    | { kind: "text"; text: string; markdown?: boolean }
    | EvaluationBlock
    | { kind: "references"; entries: Reference[] }
    | SteerBlock
    | { kind: "suggestions"; items: string[] }
    | { kind: "error"; text: string }

const KINDS = new Set(["text", "evaluation", "references", "steer", "suggestions", "error"])

// Stored blocks come back from our own writer: the guard keeps the known kinds and drops the
// rest, so an old message survives a vocabulary change instead of breaking the window.
export function readBlocks(value: unknown): Block[] {
    if (!Array.isArray(value)) return []
    return value.filter(
        (entry): entry is Block =>
            typeof entry === "object" && entry !== null && !Array.isArray(entry) && KINDS.has((entry as { kind?: string }).kind ?? ""),
    )
}

// The English flattening of a message: what `text` stores and what a reader without blocks sees.
// References and suggestions are attachments, not sentences, and flatten to nothing.
export function blocksText(blocks: readonly Block[]): string {
    const parts: string[] = []
    for (const block of blocks) {
        switch (block.kind) {
            case "text":
                parts.push(block.text)
                break
            case "evaluation":
                parts.push(block.text)
                break
            case "error":
                parts.push(block.text)
                break
            case "steer": {
                const prompt =
                    block.reason === "act"
                        ? "Which act do you mean?"
                        : block.reason === "conflict"
                          ? "Your case says two things that cannot both hold:"
                          : "To decide the rest, tell me:"
                const lines = [prompt, ...block.detail.map((line) => `  ${line}`)]
                if (block.options.length) lines.push(`  (e.g. ${block.options.map((option) => option.label).join("; ")})`)
                parts.push(lines.join("\n"))
                break
            }
            case "references":
            case "suggestions":
                break
        }
    }
    return parts.filter(Boolean).join("\n\n")
}
