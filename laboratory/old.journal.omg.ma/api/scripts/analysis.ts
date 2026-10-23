import database from "~/database"
import Markleft from "~/parser/markleft2"

const FORCE = false // Set to true to re-analyze all issues

async function analyzeIssue(issue: { id: number; number: string; url: string; fingerprint: number | null }): Promise<{ symbol: string; chars: number; percentage: number }[] | null> {
    try {
        const markleft = new Markleft(issue.url)
        await markleft.parse()
        return markleft.analyze()
    } catch (error) {
        console.error(`[analysis] ❌ FAILED: Issue ${issue.number} - ${(error as Error).message}`)
        return null
    }
}

async function processIssue(
    issue: { id: number; number: string; url: string; fingerprint: number | null },
    index: number,
    total: number
): Promise<{ success: boolean; skipped: boolean }> {
    try {
        const pct = Math.round(((index + 1) / total) * 100)

        if (!issue.fingerprint) {
            console.log(`[analysis] ${index + 1}/${total} (${pct}%) - Issue ${issue.number}: no fingerprint (skipped)`)
            return { success: false, skipped: true }
        }

        const analysis = await analyzeIssue(issue)

        if (!analysis || analysis.length === 0) {
            console.log(`[analysis] ${index + 1}/${total} (${pct}%) - Issue ${issue.number}: no text (skipped)`)
            return { success: false, skipped: true }
        }

        // Get symbols for this fingerprint
        const symbols = await database.symbol.findMany({
            where: { fingerprint: issue.fingerprint }
        })

        const symbolMap = new Map(symbols.map(s => [s.value, s.id]))

        // Create analysis entries
        for (const entry of analysis) {
            const symbolId = symbolMap.get(entry.symbol)
            if (!symbolId) {
                // Symbol not in database, skip
                continue
            }

            await database.issueAnalysis.upsert({
                where: {
                    issue_symbol: {
                        issue: issue.id,
                        symbol: symbolId
                    }
                },
                create: {
                    issue: issue.id,
                    symbol: symbolId,
                    chars: entry.chars,
                    percentage: entry.percentage
                },
                update: {
                    chars: entry.chars,
                    percentage: entry.percentage
                }
            })
        }

        console.log(`[analysis] ${index + 1}/${total} (${pct}%) - Issue ${issue.number}: ${analysis.length} symbols`)

        return { success: true, skipped: false }
    } catch (error) {
        console.error(`[analysis] ❌ ERROR: Issue ${issue.number} - ${(error as Error).message}`)
        return { success: false, skipped: false }
    }
}

async function analyzeAllIssues() {
    console.log("[analysis] Starting analysis of all issues...")
    console.log(`[analysis] Force mode: ${FORCE}`)

    // Get issues that need analysis
    const issues = await database.issue.findMany({
        where: FORCE ? { fingerprint: { not: null } } : {
            fingerprint: { not: null },
            Analysis: { none: {} }
        },
        select: {
            id: true,
            number: true,
            url: true,
            fingerprint: true
        },
        orderBy: { date: 'desc' }
    })

    console.log(`[analysis] Found ${issues.length} issues to process`)

    if (issues.length === 0) {
        console.log("[analysis] No issues need analysis")
        return
    }

    let success = 0
    let skipped = 0
    let failed = 0

    // Process sequentially
    for (let i = 0; i < issues.length; i++) {
        const issue = issues[i]
        const result = await processIssue(issue, i, issues.length)
        
        if (result.success) {
            success++
        } else if (result.skipped) {
            skipped++
        } else {
            failed++
        }
    }

    console.log(`[analysis] ✅ Complete: ${success} succeeded, ${skipped} skipped, ${failed} failed`)
}

analyzeAllIssues()
    .catch(console.error)
    .finally(() => database.$disconnect())
