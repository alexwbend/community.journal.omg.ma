// The lake's address book for a Bulletin officiel text: its (language, number, position) is the
// registry's key, the registry mints the Expression IRI, and the Expression's AKN manifestation
// holds the artifact in R2. Readers resolve through this instead of the AknDocument row.
//
// Every step can miss: a text the registry has not identified yet, an expression the lake has
// not stored, or an object R2 cannot read. A miss answers null and the caller falls back to the
// database row, so the legacy routes stay byte-identical while the lake fills.
// The api's own clients: the Node Prisma client (services/database) and the Node S3 client
// (services/storage). Core's are Bun's, so a reader in core would drag Bun into the api.
import db from "../database"
import * as storage from "../storage"

export async function expressionOf(language: string, number: string, position: number): Promise<string | null> {
    const row = await db.sourceDocument.findUnique({
        where: { kind_key: { kind: "entry", key: `${language}/${number}/${position}` } },
        select: { expression: true },
    })
    return row?.expression ?? null
}

export interface Artifact {
    expression: string
    key: string
    hash: string | null
}

export async function artifactOf(expression: string): Promise<Artifact | null> {
    const row = await db.aknManifestation.findUnique({
        where: { expression_format: { expression, format: "akn" } },
        select: { key: true, hash: true },
    })
    return row?.key ? { expression, key: row.key, hash: row.hash } : null
}

// The act's XML as the lake holds it, or null when the lake cannot answer.
export async function xmlOf(language: string, number: string, position: number): Promise<string | null> {
    const expression = await expressionOf(language, number, position)
    if (!expression) return null
    const artifact = await artifactOf(expression)
    if (!artifact) return null
    try {
        return new TextDecoder().decode(await storage.read(artifact.key))
    } catch (error) {
        // R2 unreachable: the database row still has the act, so the fallback serves it.
        console.error(`lake: could not read ${artifact.key}: ${(error as Error).message}`)
        return null
    }
}

// The act's XML through the lake, falling back to the AknDocument row while a text is not
// identified or not stored yet. The fallback goes when the legacy tables do.
export async function actXmlOf(language: string, number: string, position: number): Promise<string | null> {
    const xml = await xmlOf(language, number, position)
    if (xml !== null) return xml
    const row = await db.aknDocument.findUnique({
        where: { language_number_position: { language, number, position } },
        select: { xml: true },
    })
    return row?.xml ?? null
}
