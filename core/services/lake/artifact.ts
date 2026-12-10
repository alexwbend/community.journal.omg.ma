// Where an act's bytes live: the lake object at the manifestation's key in R2.
//
// The conversion stores first, then projects: a projection without an object is a row that
// cannot be served, and a stored object without its row is retried by the next run.
import { type ActIdentity } from "."
import * as storage from "../storage"

export async function store(identity: ActIdentity, xml: string): Promise<string> {
    if (!(await storage.exists(identity.key))) {
        await storage.save(identity.key, new TextEncoder().encode(xml), "application/akn+xml")
    }
    return identity.key
}
