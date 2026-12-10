// Archives the file of every stored cspj.ma document that is not in R2 yet: downloads it from
// juriscassation.cspj.ma and saves it under `regulators/cspj.ma/<slug>-<hash12>.pdf` (portal.ts,
// shared/regulators). Runs after the listing pass, in the `cspj.ma` DAG. Nothing is listed
// while that pass defers (index.ts states the blocker), so this pass finds no row and exits 0;
// running it twice is harmless once documents exist: stored files are skipped.
//
//   bun run sources/cspj.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
