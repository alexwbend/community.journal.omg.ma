// The lake's address book for a Bulletin officiel text: its (language, number, position) is the
// source's key, and the text's provenance link names the AknManifestation its act was serialized
// to (Text.Manifestation, written by the lake projection), whose R2 object holds the bytes.
// Readers resolve through this, never through a legacy conversion row.
//
// Every step can miss: a text the lake has not linked yet, a manifestation without a stored
// object, or an object R2 cannot read. A miss answers null and the caller falls back to the
// database row, so the legacy routes stay byte-identical while the lake fills.
// The api's own clients: the Node Prisma client (services/database) and the Node S3 client
// (services/storage). Core's are Bun's, so a reader in core would drag Bun into the api.
import db from "../database"
import * as storage from "../storage"

export interface Artifact {
    expression: string
    key: string
    hash: string | null
}

// The artifact a Bulletin officiel text was serialized to, from its provenance link.
export async function artifactOfText(language: string, number: string, position: number): Promise<Artifact | null> {
    const row = await db.text.findUnique({
        where: { language_number_position: { language, number, position } },
        select: { Manifestation: { select: { expression: true, key: true, hash: true } } },
    })
    const manifestation = row?.Manifestation
    return manifestation?.key ? { expression: manifestation.expression, key: manifestation.key, hash: manifestation.hash } : null
}

// The artifact of an Expression IRI (the work hub's path: it starts from the IRI, not a text).
export async function artifactOf(expression: string): Promise<Artifact | null> {
    // The artifact's own expression first; then the registry expression it was projected beside
    // (they disagree on a few acts, and a disagreement is kept for review rather than resolved).
    const row =
        (await db.aknManifestation.findUnique({
            where: { expression_format: { expression, format: "akn" } },
            select: { expression: true, key: true, hash: true },
        })) ??
        (await db.aknManifestation.findFirst({
            where: { registryExpression: expression, format: "akn" },
            select: { expression: true, key: true, hash: true },
        }))
    return row?.key ? { expression: row.expression, key: row.key, hash: row.hash } : null
}

// The act's XML as the lake holds it, or null when the lake cannot answer.
export async function xmlOf(language: string, number: string, position: number): Promise<string | null> {
    const artifact = await artifactOfText(language, number, position)
    if (!artifact) return null
    try {
        return new TextDecoder().decode(await storage.read(artifact.key))
    } catch (error) {
        console.error(`lake: could not read ${artifact.key}: ${(error as Error).message}`)
        return null
    }
}
