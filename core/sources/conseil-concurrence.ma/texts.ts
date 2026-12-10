// Reads the text layer of every stored conseil-concurrence.ma document's archived PDF and
// classifies it (shared/regulators texts, services/regulators/classify). Runs after the
// archive pass in the `conseil-concurrence.ma` DAG. Running it twice is harmless: documents
// already read are skipped.
//
//   bun run sources/conseil-concurrence.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
