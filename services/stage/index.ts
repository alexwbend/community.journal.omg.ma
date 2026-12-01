// Runs a stage's batch function in one of three modes, chosen by <NAME>_ONCE:
//
//   unset   daemon: batch after batch forever, idling <NAME>_POLL_MS when there is no work
//   true    one batch, then exit
//   drain   batches until one finds no work, then exit (how the DAGs run enrichers)
//
// `batch` processes some pending items and returns how many it processed; 0 means
// nothing is pending. SIGINT/SIGTERM let the current batch finish, then stop.
export async function runStage(name: string, batch: () => Promise<number>): Promise<number> {
    const mode = process.env[`${name}_ONCE`]
    const once = mode === "true" || mode === "drain"
    const drain = mode === "drain"
    const pollMs = Number(process.env[`${name}_POLL_MS`] ?? 30_000)

    let running = true
    const stop = () => {
        running = false
    }
    process.on("SIGINT", stop)
    process.on("SIGTERM", stop)

    const label = name.toLowerCase()
    console.log(`${label}: ${drain ? "drain" : once ? "one batch" : "daemon"} mode`)

    let total = 0
    while (running) {
        const processed = await batch()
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
