// Archives the file of every stored acaps.ma document that is not in R2 yet: downloads it from
// www.acaps.ma and saves it under `regulators/acaps.ma/<slug>-<hash12>.pdf` (portal.ts,
// shared/regulators). Runs after the listing pass, in the `acaps.ma` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/acaps.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
