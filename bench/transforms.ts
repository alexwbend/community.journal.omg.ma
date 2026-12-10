// Transforms are decorators over any task - the pluggability that matters:
// they change how an item is presented, never the task's own code or gold.
import { sha, type Task } from "./lib"

export type Transform = (task: Task) => Task

// Deterministic Fisher-Yates from a seed: the same seed gives the same order.
function shuffled<T>(values: T[], seed: string): T[] {
    const out = [...values]
    let state = Number.parseInt(sha(seed).slice(0, 8), 16)
    for (let index = out.length - 1; index > 0; index--) {
        state = (state * 1664525 + 1013904223) >>> 0
        const pick = state % (index + 1)
        ;[out[index], out[pick]] = [out[pick]!, out[index]!]
    }
    return out
}

// Option order is a measured variable, not presentation: the gold stays valid because
// answers are option texts, and the slice lets the report compute a flip rate later.
export const permute = (seed: number): Transform => (task) => ({
    ...task,
    manifest: { ...task.manifest, id: `${task.manifest.id}~perm${seed}`, slices: [...new Set([...task.manifest.slices, "permutation"])] },
    async load() {
        const items = await task.load()
        return items.map((item) => ({
            ...item,
            options: item.options ? shuffled(item.options, `${item.id}:${seed}`) : undefined,
            slices: { ...item.slices, permutation: String(seed) },
        }))
    },
})
