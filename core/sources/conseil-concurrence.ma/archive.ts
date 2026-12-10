// Archives the file of every stored conseil-concurrence.ma document that is not in R2 yet:
// downloads it from the Council's site and saves it under
// `regulators/conseil-concurrence.ma/<slug>-<hash12>.pdf` (portal.ts, shared/regulators).
// Runs after the listing pass, in the `conseil-concurrence.ma` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/conseil-concurrence.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
