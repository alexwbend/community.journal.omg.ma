// Runs a stage's batch function in one of three modes, chosen by <NAME>_ONCE:
//
//   unset   daemon: batch after batch forever, idling <NAME>_POLL_MS when there is no work
//   true    one batch, then exit
//   drain   batches until one finds no work, then exit (how the DAGs run enrichers)
//
// `batch` processes some pending items and returns how many it processed; 0 means
// nothing is pending. SIGINT/SIGTERM let the current batch finish, then stop. A batch that
// throws Stop ends the stage cleanly: its message is logged and the run succeeds.

// An error that ends a stage cleanly rather than failing its run (services/models throws one
// when no model of a lane can be called, or a paused provider waits too long).
export class Stop extends Error {}

// Aborted on SIGINT/SIGTERM, for code that waits a long time inside a batch (services/models,
// while a provider is out of credit) to give up promptly.
const stopping = new AbortController()
export const stopped: AbortSignal = stopping.signal

export async function runStage(name: string, batch: () => Promise<number>): Promise<number> {
    const mode = process.env[`${name}_ONCE`]
    const once = mode === "true" || mode === "drain"
    const drain = mode === "drain"
    const pollMs = Number(process.env[`${name}_POLL_MS`] ?? 30_000)

    let running = true
    const stop = () => {
        running = false
        stopping.abort()
    }
    process.on("SIGINT", stop)
    process.on("SIGTERM", stop)

    const label = name.toLowerCase()
    console.log(`${label}: ${drain ? "drain" : once ? "one batch" : "daemon"} mode`)

    let total = 0
    while (running) {
        let processed: number
        try {
            processed = await batch()
        } catch (error) {
            if (!(error instanceof Stop)) throw error
            console.log(`${label}: ${error.message}`)
            break
        }
        total += processed
        if (once && !(drain && processed > 0)) break
        if (!once && processed === 0) {
            // Idle in short slices so a stop signal is handled promptly.
            for (let waited = 0; waited < pollMs && running; waited += 500) await Bun.sleep(500)
        }
    }

    console.log(`${label}: stopped after ${total} item(s)`)
    return total
}
