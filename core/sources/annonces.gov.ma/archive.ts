// Archives the file of every stored annonces.gov.ma document that is not in R2 yet: downloads it
// from annonces.gov.ma and saves it under `regulators/annonces.gov.ma/<slug>-<hash12>.pdf`
// (portal.ts, shared/regulators). Runs after the listing pass, in the `annonces.gov.ma` DAG.
// Running it twice is harmless: stored files are skipped.
//
//   bun run sources/annonces.gov.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
