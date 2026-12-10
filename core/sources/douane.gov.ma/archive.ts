// Archives the file of every stored douane.gov.ma document that is not in R2 yet: downloads it
// from www.douane.gov.ma and saves it under `regulators/douane.gov.ma/<slug>-<hash12>.pdf`
// (portal.ts, shared/regulators). Runs after the listing pass, in the `douane.gov.ma` DAG.
// Running it twice is harmless: stored files are skipped. While the site refuses this vantage
// (portal.ts) the listing stores no rows, so the pass has nothing to do.
//
//   bun run sources/douane.gov.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
