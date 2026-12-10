// Archives the file of every stored oc.gov.ma document that is not in R2 yet: downloads it
// from www.oc.gov.ma and saves it under `regulators/oc.gov.ma/<slug>-<hash12>.pdf` (portal.ts,
// shared/regulators). Runs after the listing pass, in the `oc.gov.ma` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/oc.gov.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
