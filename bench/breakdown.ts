// What a task contains, summarized from its manifest and loaded items: item count,
// slice distributions, option counts and answer shape. Pure and deterministic, so the
// API can compute it on demand and the tests can pin it.
import type { Item, TaskManifest } from "./lib"

export interface SliceValue {
    value: string
    count: number
}

export interface SliceCount {
    slice: string
    values: SliceValue[]
}

export interface OptionStats {
    min: number
    max: number
    mean: number
}

export interface Breakdown {
    items: number
    slices: SliceCount[]
    options: OptionStats | null
    multiAnswer: number
    missingAnswers: number
}

// Plain code-unit order, not localeCompare: the output must not depend on the machine's locale.
const order = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

export function breakdown(manifest: TaskManifest, items: Item[]): Breakdown {
    // Manifest-declared slices first, then any slice an item carries that the manifest forgot.
    const names = [...new Set(manifest.slices)]
    for (const item of items) for (const name of Object.keys(item.slices ?? {})) if (!names.includes(name)) names.push(name)

    const slices: SliceCount[] = names.map((slice) => {
        const counts = new Map<string, number>()
        for (const item of items) {
            const value = item.slices?.[slice]
            if (value === undefined) continue
            counts.set(value, (counts.get(value) ?? 0) + 1)
        }
        return {
            slice,
            values: [...counts.entries()]
                .map(([value, count]) => ({ value, count }))
                .sort((left, right) => right.count - left.count || order(left.value, right.value)),
        }
    })

    const optionCounts = items.flatMap((item) => (item.options ? [item.options.length] : []))
    const options = optionCounts.length
        ? {
              min: Math.min(...optionCounts),
              max: Math.max(...optionCounts),
              mean: optionCounts.reduce((sum, count) => sum + count, 0) / optionCounts.length,
          }
        : null

    return {
        items: items.length,
        slices,
        options,
        multiAnswer: items.filter((item) => (item.answers?.length ?? 0) > 1).length,
        missingAnswers: items.filter((item) => !item.answers?.length).length,
    }
}
