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

// The rows with their Manifestation replaced by the artifact's XML; unreadable ones are dropped.
export async function withXml<T extends { Manifestation: { key: string | null } | null }>(rows: T[]): Promise<(Omit<T, "Manifestation"> & { xml: string })[]> {
    const acts: (Omit<T, "Manifestation"> & { xml: string })[] = []
    for (const row of rows) {
        const key = row.Manifestation?.key
        if (!key) continue
        try {
            const xml = new TextDecoder().decode(await storage.read(key))
            const { Manifestation: _manifestation, ...rest } = row
            acts.push({ ...rest, xml })
        } catch (error) {
            console.error(`lake: could not read ${key}: ${(error as Error).message}`)
        }
    }
    return acts
}
