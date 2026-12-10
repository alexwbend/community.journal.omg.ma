// The chat's message vocabulary: a message is a list of blocks, and `text` is their English
// flattening (blocksText), always written. Pure and shared: the api builds blocks
// (resources/chat.ts), the window renders them (features/chat), and the contract they keep is
// services/chat/README.md. Labels are the UI's to localize from the machine values here; the
// server sends data, not presentation.

import type { ActRef, EvaluationView, ScenarioRequest } from "../../core/services/evaluate/chat"
import { scopeText } from "./scope"
import type { Hints, ScopeMode, Source } from "./scope"

// A cited entry, numbered as the answer cites it (`[n]`): the number is the passage's place in
// what the model was shown, so a link always lands on the passage the sentence meant - even when
// only some of the passages are cited.
// When the passage was one element of an act - an article - the reference carries its eId and
// its number as printed (`label`), and the link lands on the article, not on the text's first line.
export interface Reference {
    n: number
    language: string
    issue: string
    position: number
    title: string | null
    date: string | null
    eId?: string
    label?: string
}

// The scope a question was asked under, and the scope its answer was drawn from: the sources the
// professional referenced, where the answer could look (`mode`), and the hints in force. On the
// question's message it is what they set; on the answer's it is what was applied - the same
// words, said back, so an answer never looks wider than it was.
export interface ScopeBlock {
    kind: "scope"
    mode: ScopeMode
    sources: Source[]
    hints: Hints
}

// The rule evaluator's answer: the act it decided, by which engine, and every statement
// grouped by what happened to it. `text` is the English rendering (renderEvaluation) - the
// message's canonical fallback. Its shape is core's EvaluationView, so there is one vocabulary.
export interface EvaluationBlock extends EvaluationView {
    kind: "evaluation"
    text: string
}

// The case as it was read out of the professional's words, shown before the verdicts it led to:
// the reading is a model's, so it is theirs to check and correct - a verdict is only as good as
// the facts it was decided on. `facts` and `open` are the lines as they read; `request` is the
// same case as the evaluator takes it, kept with the message so the next turn amends this case
// instead of re-reading the whole conversation. The window shows the lines, never the request.
export interface CaseBlock {
    kind: "case"
    act: ActRef
    facts: string[]
    open: string[]
    asOf?: string
    request: ScenarioRequest
}

// Why the question could not be answered as asked, and the ways forward: an option either fills
// the composer (the professional completes and corrects it) or sends a question outright. Only
// reasons a path can actually emit are listed: an unclear act, and facts that would decide the
// rest. A contradiction between statements is the solver's to report, in its verdicts.
export type SteerReason = "act" | "facts"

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
    | CaseBlock
    | EvaluationBlock
    | { kind: "references"; entries: Reference[] }
    | ScopeBlock
    | SteerBlock
    | { kind: "suggestions"; items: string[] }
    | { kind: "error"; text: string }

const KINDS = new Set(["text", "case", "evaluation", "references", "scope", "steer", "suggestions", "error"])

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
            case "case": {
                if (block.facts.length === 0 && block.open.length === 0) break
                const lines = ["Your case, as it was read:", ...block.facts.map((fact) => `  ${fact}`)]
                if (block.open.length) lines.push(`  left open: ${block.open.join(", ")}`)
                if (block.asOf) lines.push(`  as of ${block.asOf}`)
                parts.push(lines.join("\n"))
                break
            }
            case "error":
                parts.push(block.text)
                break
            case "scope":
                parts.push(scopeText(block.mode, block.sources, block.hints))
                break
            case "steer": {
                const prompt = block.reason === "act" ? "Which act do you mean?" : "To decide the rest, tell me:"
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

// The case the conversation last decided on, if any: the newest case block of the stored
// messages, oldest first as history keeps them.
export function lastCase(messages: readonly { blocks: unknown }[]): ScenarioRequest | null {
    for (let index = messages.length - 1; index >= 0; index--) {
        const found = readBlocks(messages[index]!.blocks).find((block): block is CaseBlock => block.kind === "case")
        if (found) return found.request
    }
    return null
}
