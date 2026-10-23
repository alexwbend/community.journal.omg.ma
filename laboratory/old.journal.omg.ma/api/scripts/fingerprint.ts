import database from "~/database"
import Markleft from "~/parser/markleft2"

const FORCE = false // Set to true to re-fingerprint all issues, even if they already have one

async function fingerprintIssue(issue: { id: number; number: string; url: string }): Promise<string | null> {
    try {
        const markleft = new Markleft(issue.url)
        await markleft.parse()
        return markleft.fingerprint
    } catch (error) {
        console.error(`[fingerprint] ❌ FAILED: Issue ${issue.number} - ${(error as Error).message}`)
        return null
    }
}

async function processIssue(issue: { id: number; number: string; url: string }, index: number, total: number): Promise<boolean> {
    try {
        const fingerprintValue = await fingerprintIssue(issue)

        if (!fingerprintValue) {
            return false
        }

        // Upsert fingerprint to handle race conditions in parallel processing
        const fingerprint = await database.fingerprint.upsert({
            where: { value: fingerprintValue },
            create: { value: fingerprintValue },
            update: {}
        })

        // Update issue with fingerprint
        await database.issue.update({
            where: { id: issue.id },
            data: { fingerprint: fingerprint.id }
        })

        return true
    } catch (error) {
        console.error(`[fingerprint] ❌ ERROR: Issue ${issue.number} - ${(error as Error).message}`)
        return false
    }
}

async function fingerprintAllIssues() {
    console.log("[fingerprint] Starting fingerprinting of all issues...")
    console.log(`[fingerprint] Force mode: ${FORCE}`)

    const issues = await database.issue.findMany({
        where: FORCE ? undefined : { fingerprint: null },
        orderBy: { number: 'asc' }
    })

    console.log(`[fingerprint] Found ${issues.length} issues to process${FORCE ? '' : ' (without fingerprint)'}`)

    let processed = 0
    let errors = 0

    // Process sequentially to avoid bun shell issues with parallel qpdf
    for (let i = 0; i < issues.length; i++) {
        const issue = issues[i]
        const success = await processIssue(issue, i, issues.length)
        
        if (success) {
            processed++
        } else {
            errors++
        }
        
        // Progress update every 50 issues
        if ((i + 1) % 50 === 0) {
            console.log(`[fingerprint] Progress: ${i + 1}/${issues.length} (${processed} ok, ${errors} errors)`)
        }
    }

    console.log("\n[fingerprint] Fingerprinting complete!")
    console.log(`[fingerprint] Processed: ${processed}`)
    console.log(`[fingerprint] Errors: ${errors}`)

    // Print fingerprint summary
    const fingerprints = await database.fingerprint.findMany({
        include: {
            _count: {
                select: { Issues: true }
            }
        },
        orderBy: { createdAt: 'desc' }
    })

    console.log(`\n[fingerprint] Total unique fingerprints: ${fingerprints.length}`)
    for (const fp of fingerprints) {
        console.log(`  - ${fp.value.substring(0, 60)}... (${fp._count.Issues} issues)`)
    }
}

// Handle unexpected termination
process.on('SIGINT', () => {
    console.log('\n[fingerprint] Interrupted by user (SIGINT)')
    process.exit(130)
})

process.on('SIGTERM', () => {
    console.log('\n[fingerprint] Terminated (SIGTERM)')
    process.exit(143)
})

process.on('uncaughtException', (error) => {
    console.error('\n[fingerprint] Uncaught exception:', error)
    process.exit(1)
})

process.on('unhandledRejection', (reason, promise) => {
    console.error('\n[fingerprint] Unhandled rejection at:', promise, 'reason:', reason)
    process.exit(1)
})

// Run if executed directly
fingerprintAllIssues()
    .then(() => {
        console.log("\n[fingerprint] Done!")
        process.exit(0)
    })
    .catch(error => {
        console.error("[fingerprint] Failed:", error)
        process.exit(1)
    })
