// Archives the file of every stored archive.org document that is not in R2 yet: downloads it from
// archive.org and saves it under `regulators/archive.org/<slug>-<hash12>.pdf` (portal.ts,
// shared/regulators). Runs after the listing pass, in the `archive.org` DAG. Running it twice is
// harmless: stored files are skipped.
//
//   bun run sources/archive.org/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
