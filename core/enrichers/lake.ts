// The lake enricher: every stored Akoma Ntoso act projected into the FRBR spine
// (AknWork → AknExpression → AknManifestation), its XML at the manifestation's path in R2.
//
// The identity is the document's own (services/lake): its FRBRWork/FRBRExpression URIs, checked
// against the vocabulary. The spine is idempotent (services/lake/project): a re-run compares by
// hash and writes nothing; the R2 object is stored once, at its key.
//
// The sweep reads the whole corpus each run, like the refs pass: a few hundred acts is cheap,
// and it keeps the queue honest after restarts. --dry judges and reports, stores nothing.
// --no-store projects the spine but leaves the XML in the database (R2 not configured is the
// same: the spine still lands, and the next configured run stores the missing objects).
//
//   bun --env-file=secrets/pipeline.development.env enrichers/lake.ts [ar/2315 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/lake.ts --dry
import db from "../services/database"
import { type ActIdentity } from "../services/lake"
import { type Act, project } from "../services/lake/project"
import * as storage from "../services/storage"
import { runStage } from "../services/stage"
import { targets } from "../services/stage/targets"

const DRY = process.argv.includes("--dry")
const STORE = !DRY && !process.argv.includes("--no-store") && Boolean(process.env.R2_BUCKET_NAME)

let stored = 0

// The XML at the manifestation's key, once. Returns the key so the spine records where it is.
async function store(identity: ActIdentity, xml: string): Promise<string> {
    if (!(await storage.exists(identity.key))) {
        await storage.save(identity.key, new TextEncoder().encode(xml), "application/akn+xml")
        stored++
    }
    return identity.key
}

function log(label: string, outcome: { acts: number; projected: number; unchanged: number; invalid: number }, storedNow: number, ms: number): void {
    console.log(
        `lake: ${label}: ${outcome.projected} projected, ${outcome.unchanged} unchanged, ${outcome.invalid} invalid` +
            `${STORE ? `, ${storedNow} object(s) stored in R2` : " (no R2 store)"}${DRY ? " (dry run: nothing written)" : ""}; ${ms} ms`,
    )
}

async function sweep(language: string | undefined, number: string | undefined): Promise<number> {
    const started = Date.now()
    const storedBefore = stored
    const rows = await db.aknDocument.findMany({
        where: language && number ? { language, number } : undefined,
        select: {
            language: true,
            number: true,
            position: true,
            xml: true,
            valid: true,
            schemaError: true,
            fidelity: true,
            precision: true,
            source: true,
            seededAt: true,
        },
        // Oldest first: when two source rows carry the same expression, the newest artifact
        // is the one the spine keeps (an expression exists once).
        orderBy: [{ updatedAt: "asc" }, { language: "asc" }, { number: "asc" }, { position: "asc" }],
    })
    const acts: Act[] = rows.map((row) => ({
        ...row,
        fidelity: row.fidelity?.toString() ?? null,
        precision: row.precision?.toString() ?? null,
    }))
    const outcome = await project(acts, { write: !DRY, store: STORE ? store : undefined })
    log(language && number ? `${language}/${number}` : `sweep (${rows.length} act(s))`, outcome, stored - storedBefore, Date.now() - started)
    return outcome.projected
}

async function batch(): Promise<number> {
    return sweep(undefined, undefined)
}

if (import.meta.main) {
    if (!STORE && !DRY) console.log("lake: R2 is not configured (or --no-store); the spine is written without storing the XML")
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry" && argument !== "--no-store"))
    if (named.length) for (const { language, number } of named) await sweep(language, number)
    else await runStage("LAKE", batch)
    await db.$disconnect()
}
