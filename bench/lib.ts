// The benchmark harness's shared pieces: the task/scorer contracts, the registry
// that discovers task modules, and the run-directory contract (config hash in,
// immutable artifacts out). Deliberately not core's enricher pipeline: bench items
// live in external files, and a run is a record, not corpus state.
import { createHash } from "node:crypto"
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

export type Language = "ar" | "fr" | "darija" | "en"

export interface TaskManifest {
    id: string
    title: string
    version: string
    licence: string
    languages: Language[]
    kind: "mcq" | "retrieval" | "extraction"
    slices: string[]
    scorer: string
    source: { kind: "fixture" | "hf" | "zenodo" | "local"; id: string }
    contamination: "checked" | "unknown" | "exposed"
    // The paper behind the benchmark, when there is one: the backoffice links it.
    paper?: string
}

// Gold answers are option/entry texts, never letters, so permuting options stays valid.
export interface Item {
    id: string
    question: string
    options?: string[]
    answers?: string[]
    context?: string
    slices?: Record<string, string>
}

export interface Prediction {
    selected: string[]
    confidence?: Record<string, number>
}

export interface Task {
    manifest: TaskManifest
    load(): Promise<Item[]>
    render(item: Item): string
    parse(answer: string, item: Item): Prediction
}

// What a model call returns: the reply text, plus what the provider reported about
// it (token usage when the endpoint sends it), and - for a system under test that is
// more than one model call - the tools it reached and what it did, for diagnosis.
export interface Reply {
    text: string
    usage?: Record<string, number>
    tools?: string[]
    meta?: Record<string, unknown>
}

export interface ModelAdapter {
    id: string
    call(prompt: string, item: Item): Promise<Reply>
}

export const sha = (value: string) => createHash("sha256").update(value).digest("hex")
export const short = (value: string) => sha(value).slice(0, 12)

// The run directory is the benchmark's contract: config hash in, artifacts out.
export const RUNS = join(import.meta.dirname, "runs")
export const runDir = (runId: string) => join(RUNS, runId)

// Discovers bench/tasks/*.ts, so adding a subbenchmark is adding one file.
export async function tasks(): Promise<Task[]> {
    const dir = join(import.meta.dirname, "tasks")
    const files = (await readdir(dir)).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    const modules = await Promise.all(files.sort().map((file) => import(pathToFileURL(join(dir, file)).href)))
    return modules.map((module) => module.default as Task)
}

// A model's answer for an MCQ: a JSON array of option texts (the adapter's format).
// Models wrap it in prose or a ```json fence often enough that a bare parse is not
// enough: the first array in the text is read when the whole answer is not one.
export function parseOptions(answer: string): string[] {
    const read = (text: string): unknown => {
        try {
            return JSON.parse(text)
        } catch {
            return undefined
        }
    }
    const whole = read(answer)
    const value = Array.isArray(whole) ? whole : read(/\[[\s\S]*\]/.exec(answer)?.[0] ?? "")
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []
}
