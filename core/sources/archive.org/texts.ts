// Reads the text layer of every stored archive.org document's archived PDF and classifies it
// (shared/regulators texts, services/regulators/classify). Runs after the archive pass in the
// `archive.org` DAG. Running it twice is harmless: documents already read are skipped.
//
//   bun run sources/archive.org/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
