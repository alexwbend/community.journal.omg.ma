// Reads the text layer of every stored douane.gov.ma document's archived PDF and classifies it
// (shared/regulators texts, services/regulators/classify). Runs after the archive pass in the
// `douane.gov.ma` DAG. Running it twice is harmless: documents already read are skipped. While
// the site refuses this vantage (portal.ts) there are no documents to read.
//
//   bun run sources/douane.gov.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
