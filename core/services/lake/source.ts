// The lake as a pipeline stage's source: a Bulletin officiel text's stored artifact.
//
// A text is linked to its AknManifestation (Text.Manifestation, written by the lake projection);
// the bytes live in R2 at the manifestation's key. Stages read through this, so no reader
// depends on a legacy conversion row. A text the lake has not linked or stored is skipped
// (logged), never guessed from the source row.
import db from "../database"
import * as storage from "../storage"

// The act's XML, or null when the lake cannot answer for this text.
export async function xmlOfText(language: string, number: string, position: number): Promise<string | null> {
    const row = await db.text.findUnique({
        where: { language_number_position: { language, number, position } },
        select: { Manifestation: { select: { key: true } } },
    })
    const key = row?.Manifestation?.key
    if (!key) return null
    try {
        return new TextDecoder().decode(await storage.read(key))
    } catch (error) {
        console.error(`lake: could not read ${key}: ${(error as Error).message}`)
        return null
    }
}

// How many stored artifacts are read at once: R2 answers in parallel, and a sweep over the
// corpus was serial before (one round trip per act).
const CONCURRENCY = Math.max(1, Number(process.env.LAKE_CONCURRENCY ?? 8))

async function pool<T>(items: T[], size: number, task: (item: T, at: number) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) {
            const at = next++
            await task(items[at]!, at)
        }
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker))
}

// The rows with their Manifestation replaced by the artifact's XML; unreadable ones are dropped.
// Reads run CONCURRENCY at a time, the result keeps the rows' order.
export async function withXml<T extends { Manifestation: { key: string | null } | null }>(rows: T[]): Promise<(Omit<T, "Manifestation"> & { xml: string })[]> {
    const acts = new Array<(Omit<T, "Manifestation"> & { xml: string }) | undefined>(rows.length)
    await pool(rows, CONCURRENCY, async (row, at) => {
        const key = row.Manifestation?.key
        if (!key) return
        try {
            const xml = new TextDecoder().decode(await storage.read(key))
            const { Manifestation: _manifestation, ...rest } = row
            acts[at] = { ...rest, xml }
        } catch (error) {
            console.error(`lake: could not read ${key}: ${(error as Error).message}`)
        }
    })
    return acts.filter((act): act is Omit<T, "Manifestation"> & { xml: string } => act !== undefined)
}
