// Reads the text layer of every stored courdecassation.ma document's archived PDF and
// classifies it (shared/regulators texts, services/regulators/classify). Runs after the archive
// pass in the `courdecassation.ma` DAG. Nothing is listed while the listing pass defers
// (index.ts states the blocker), so this pass finds no row and exits 0; running it twice is
// harmless once documents exist: documents already read are skipped.
//
//   bun run sources/courdecassation.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
