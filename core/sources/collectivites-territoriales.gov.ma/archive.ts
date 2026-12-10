// Archives the file of every stored collectivites-territoriales.gov.ma document that is not in
// R2 yet: downloads it from the portal (or from the host the listing linked) and saves it under
// `regulators/collectivites-territoriales.gov.ma/<slug>-<hash12>.pdf` (portal.ts, shared/
// regulators). Runs after the listing pass, in the `collectivites-territoriales.gov.ma` DAG.
// Running it twice is harmless: stored files are skipped.
//
//   bun run sources/collectivites-territoriales.gov.ma/archive.ts
import { archive, done } from "../shared/regulators"
import { PORTAL, fileKey } from "./portal"

await done(PORTAL, () => archive(PORTAL, fileKey))
