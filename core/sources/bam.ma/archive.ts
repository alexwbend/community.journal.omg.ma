// Archives the file of every stored bam.ma document that is not in R2 yet: downloads it from
// www.bkam.ma and saves it under `regulators/bam.ma/<slug>-<hash12>.pdf` (portal.ts, shared/
// regulators). Runs after the listing pass, in the `regulators` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/bam.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
