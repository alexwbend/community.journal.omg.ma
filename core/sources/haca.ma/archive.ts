// Archives the file of every stored haca.ma document that is not in R2 yet: downloads it from
// www.haca.ma and saves it under `regulators/haca.ma/<slug>-<hash12>.pdf` (portal.ts, shared/
// regulators). Runs after the listing pass, in the `haca.ma` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/haca.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
