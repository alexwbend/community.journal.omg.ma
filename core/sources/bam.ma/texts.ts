// Reads the text layer of every stored bam.ma document's archived PDF and classifies it
// (shared/regulators texts, services/regulators/classify). Runs after the archive pass in the
// `regulators` DAG. Running it twice is harmless: documents already read are skipped.
//
//   bun run sources/bam.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
