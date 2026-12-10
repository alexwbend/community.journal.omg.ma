// Archives the file of every stored courdescomptes.ma document that is not in R2 yet:
// downloads it from www.courdescomptes.ma and saves it under
// `regulators/courdescomptes.ma/<slug>-<hash12>.pdf` (portal.ts, shared/regulators). Runs
// after the listing pass, in the `courdescomptes.ma` DAG. Running it twice is harmless:
// stored files are skipped.
//
//   bun run sources/courdescomptes.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { fileKey, PORTAL } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
