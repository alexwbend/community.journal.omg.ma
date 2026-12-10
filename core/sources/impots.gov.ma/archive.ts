// Archives the file of every stored impots.gov.ma document that is not in R2 yet: downloads it
// from www.tax.gov.ma and saves it under `regulators/impots.gov.ma/<slug>-<hash12>.pdf`
// (portal.ts, shared/regulators). Runs after the listing pass, in the `impots.gov.ma` DAG.
// Running it twice is harmless: stored files are skipped.
//
//   bun run sources/impots.gov.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
