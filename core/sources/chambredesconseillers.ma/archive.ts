// Archives every document of chambredesconseillers.ma's works that is not in R2 yet: downloads
// it from the site and saves it under `parliament/chambredesconseillers.ma/<work>/<position>.<ext>`
// (services/parliament). Runs after the listing pass, in the `chambredesconseillers.ma` DAG.
// Running it twice is harmless: stored documents are skipped, and a file the site no longer
// serves is reported as missing and retried the next run.
//
//   bun run sources/chambredesconseillers.ma/archive.ts
import db from "../../services/database"
import { archive } from "../../services/parliament"

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported.
let failed = false
try {
    failed = (await archive("chambredesconseillers.ma")) > 0
} catch (error) {
    failed = true
    console.error(`chambredesconseillers.ma: ${(error as Error).message}`)
}
await db.$disconnect()
process.exit(failed ? 1 : 0)
