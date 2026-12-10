// Reads the text layer of every stored courdescomptes.ma document's archived PDF and
// classifies it (shared/regulators texts, services/regulators/classify). Runs after the
// archive pass in the `courdescomptes.ma` DAG. Running it twice is harmless: documents
// already read are skipped.
//
//   bun run sources/courdescomptes.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { fileKey, PORTAL } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
