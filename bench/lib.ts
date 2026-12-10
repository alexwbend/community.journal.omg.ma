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

export interface ModelAdapter {
    id: string
    call(prompt: string, item: Item): Promise<string>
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
export function parseOptions(answer: string): string[] {
    try {
        const value = JSON.parse(answer)
        return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []
    } catch {
        return []
    }
}
