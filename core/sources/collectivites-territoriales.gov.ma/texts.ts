// Reads the text layer of every stored collectivites-territoriales.gov.ma document's archived
// PDF and classifies it (shared/regulators texts, services/regulators/classify). Runs after the
// archive pass in the `collectivites-territoriales.gov.ma` DAG. Running it twice is harmless:
// documents already read are skipped.
//
//   bun run sources/collectivites-territoriales.gov.ma/texts.ts
import { done, texts } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => texts(PORTAL, fileKey))
