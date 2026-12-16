// Concurrency helpers, shared by the page reader: a bounded pool over items, and a slot
// semaphore that holds its cap exactly across concurrent callers.

// Runs `task` over `items`, `size` at a time.
export async function pool<T>(items: T[], size: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker))
}

// Runs `task` under a fixed number of slots, first come first served. A released slot is handed
// straight to the next waiter (it stays counted), so no caller can squeeze in between the release
// and the waiter waking: the cap holds exactly.
export function semaphore(size: number): <T>(task: () => Promise<T>) => Promise<T> {
    let active = 0
    const waiting: (() => void)[] = []
    return async <T>(task: () => Promise<T>): Promise<T> => {
        if (active < size) active++
        else await new Promise<void>((resolve) => waiting.push(resolve))
        try {
            return await task()
        } finally {
            const next = waiting.shift()
            if (next) next()
            else active--
        }
    }
}
