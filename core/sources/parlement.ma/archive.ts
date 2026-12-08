// Archives every debates issue of parlement.ma's series that is not in R2 yet: downloads it
// from the site (the issues live on the two chambers' own file stores, wherever the engine's
// download link points) and saves it under
// `parliament/parlement.ma/<chamber>/<issue>.<ext>` (services/parliament). Runs after the
// listing pass, in the `parlement.ma` DAG. Running it twice is harmless: stored issues are
// skipped, and a file the site no longer serves is reported as missing and retried the next run.
//
//   bun run sources/parlement.ma/archive.ts
import db from "../../services/database"
import { archive } from "../../services/parliament"

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported.
let failed = false
try {
    failed = (await archive("parlement.ma")) > 0
} catch (error) {
    failed = true
    console.error(`parlement.ma: ${(error as Error).message}`)
}
await db.$disconnect()
process.exit(failed ? 1 : 0)
