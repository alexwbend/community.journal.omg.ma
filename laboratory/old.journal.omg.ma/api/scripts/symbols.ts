import database from "~/database"
import Markleft from "~/parser/markleft2"

const FORCE = false // Set to true to re-generate symbols for all fingerprints

async function getSymbolsForIssue(issue: { id: number; number: string; url: string }): Promise<Set<string> | null> {
    try {
        const markleft = new Markleft(issue.url)
        await markleft.parse()
        return markleft.symbols
    } catch (error) {
        console.error(`[symbols] ❌ FAILED: Issue ${issue.number} - ${(error as Error).message}`)
        return null
    }
}

async function processFingerprint(
    fingerprint: { id: number; value: string },
    issues: { id: number; number: string; url: string }[],
    index: number,
    total: number
): Promise<{ success: boolean; skipped: boolean }> {
    try {
        // Use the first issue to get symbols (all issues with same fingerprint should have same symbols)
        const issue = issues[0]
        const symbols = await getSymbolsForIssue(issue)

        // Log progress for every fingerprint
        const pct = Math.round(((index + 1) / total) * 100)
        
        if (!symbols || symbols.size === 0) {
            // Not a failure - just a scanned PDF with no text layer
            console.log(`[symbols] ${index + 1}/${total} (${pct}%) - Fingerprint ${fingerprint.id}: no text (skipped)`)
            return { success: false, skipped: true }
        }

        // Create symbols for this fingerprint
        for (const symbolValue of symbols) {
            await database.symbol.upsert({
                where: {
                    fingerprint_value: {
                        fingerprint: fingerprint.id,
                        value: symbolValue
                    }
                },
                create: {
                    fingerprint: fingerprint.id,
                    value: symbolValue
                },
                update: {}
            })
        }

        console.log(`[symbols] ${index + 1}/${total} (${pct}%) - Fingerprint ${fingerprint.id}: ${symbols.size} symbols`)

        return { success: true, skipped: false }
    } catch (error) {
        console.error(`[symbols] ❌ ERROR: Fingerprint ${fingerprint.id} - ${(error as Error).message}`)
        return { success: false, skipped: false }
    }
}

async function generateAllSymbols() {
    console.log("[symbols] Starting symbol generation for all fingerprints...")
    console.log(`[symbols] Force mode: ${FORCE}`)

    // Get fingerprints that need symbols
    const fingerprints = await database.fingerprint.findMany({
        where: FORCE ? undefined : { Symbols: { none: {} } },
        include: {
            Issues: {
                select: { id: true, number: true, url: true },
                take: 1 // Only need one issue per fingerprint
            }
        }
    })

    console.log(`[symbols] Found ${fingerprints.length} fingerprints to process`)

    if (fingerprints.length === 0) {
        console.log("[symbols] No fingerprints need symbol generation")
        return
    }

    let success = 0
    let skipped = 0
    let failed = 0

    // Process sequentially to avoid overwhelming the server
    for (let i = 0; i < fingerprints.length; i++) {
        const fp = fingerprints[i]
        if (fp.Issues.length === 0) {
            console.log(`[symbols] ⚠️  Fingerprint ${fp.id} has no issues, skipping`)
            skipped++
            continue
        }

        const result = await processFingerprint(fp, fp.Issues, i, fingerprints.length)
        if (result.success) {
            success++
        } else if (result.skipped) {
            skipped++
        } else {
            failed++
        }
    }

    console.log(`[symbols] ✅ Complete: ${success} succeeded, ${skipped} skipped (no text), ${failed} failed`)
}

generateAllSymbols()
    .catch(console.error)
    .finally(() => database.$disconnect())
