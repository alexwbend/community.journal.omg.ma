// Leases shared by every stage process through the database: the cross-process budget for model
// calls, and the claim that keeps one request from being paid for twice.
//
// Rows live in ModelLease:
//   slot:<n>          the budget's slots (created on first use, holder null while free)
//   call:<customId>   a request being paid for: a second caller waits for its answer
// A holder renews its lease while it works; a crashed process stops renewing and the lease is
// free again after LEASE_MS. Nothing is held in a transaction, so a slow model call pins none.
//
// The budget is off unless MODEL_CONCURRENCY is set: then no table is read, and the pipeline
// needs the ModelLease migration.
import { Prisma, type PrismaClient } from "../database/client/client"
import { Stop } from "../stage"

const LEASE_MS = Math.max(10_000, Number(process.env.MODEL_LEASE_MS ?? 10 * 60_000))
const POLL_MS = 200

export interface Lease {
    release(): Promise<void>
}

export interface Leases {
    // One of the `limit` slots, waiting for a free one.
    slot(): Promise<Lease>
    // The claim on `name`, waiting for its holder to finish or for its lease to expire.
    claim(name: string): Promise<Lease>
}

function sleep(ms: number, signal: AbortSignal, what: string): Promise<void> {
    return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout>
        const abort = () => {
            clearTimeout(timer)
            reject(new Stop(`stopped while waiting for ${what}`))
        }
        timer = setTimeout(() => {
            signal.removeEventListener("abort", abort)
            resolve()
        }, ms)
        if (signal.aborted) abort()
        else signal.addEventListener("abort", abort, { once: true })
    })
}

export function createLeases(db: PrismaClient, limit: number, signal: AbortSignal, log: (line: string) => void): Leases {
    // Each acquisition has its own holder id: a process whose lease expired (and was taken over)
    // must never release the new holder's row.
    const owner = (): string => `${process.pid}-${crypto.randomUUID()}`
    const slots = Array.from({ length: limit }, (_, slot) => `slot:${slot}`)
    let created: Promise<unknown> | null = null
    const ensureSlots = () =>
        (created ??= (async () => {
            await db.modelLease.createMany({ data: slots.map((name) => ({ name })), skipDuplicates: true })
            // Claims of processes killed long ago: nobody renews them and the same request may
            // never be retried, so they would sit in the table forever. A day past expiry is dead.
            await db.$executeRaw`DELETE FROM "ModelLease" WHERE name LIKE 'call:%' AND "expiresAt" < now() - interval '1 day'`
        })())

    // A held lease: renewed by a heartbeat, released once (in its holder's finally).
    function held(name: string, holder: string, claim: boolean): Lease {
        const renew = setInterval(() => {
            void db
                .$executeRaw`UPDATE "ModelLease" SET "expiresAt" = now() + make_interval(secs => ${LEASE_MS / 1000})
                             WHERE name = ${name} AND holder = ${holder}`
                .catch((error) => log(`models: lease ${name} not renewed: ${(error as Error).message}`))
        }, Math.max(1_000, LEASE_MS / 3))
        ;(renew as { unref?: () => void }).unref?.()

        let released = false
        return {
            async release() {
                if (released) return
                released = true
                clearInterval(renew)
                if (claim) await db.modelLease.deleteMany({ where: { name, holder } })
                else await db.modelLease.updateMany({ where: { name, holder }, data: { holder: null, expiresAt: null } })
            },
        }
    }

    async function acquireSlot(): Promise<Lease | null> {
        await ensureSlots()
        const holder = owner()
        const rows = await db.$queryRaw<{ name: string }[]>`
            UPDATE "ModelLease"
            SET holder = ${holder}, "expiresAt" = now() + make_interval(secs => ${LEASE_MS / 1000})
            WHERE name = (
                SELECT name FROM "ModelLease"
                WHERE name IN (${Prisma.join(slots)}) AND ("expiresAt" IS NULL OR "expiresAt" < now())
                ORDER BY name
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            RETURNING name`
        return rows.length ? held(rows[0]!.name, holder, false) : null
    }

    async function acquireClaim(name: string): Promise<Lease | null> {
        const holder = owner()
        const rows = await db.$queryRaw<{ name: string }[]>`
            INSERT INTO "ModelLease" (name, holder, "expiresAt")
            VALUES (${name}, ${holder}, now() + make_interval(secs => ${LEASE_MS / 1000}))
            ON CONFLICT (name) DO UPDATE
                SET holder = EXCLUDED.holder, "expiresAt" = EXCLUDED."expiresAt"
                WHERE "ModelLease"."expiresAt" IS NULL OR "ModelLease"."expiresAt" < now()
            RETURNING name`
        return rows.length ? held(rows[0]!.name, holder, true) : null
    }

    async function wait(acquire: () => Promise<Lease | null>, what: string): Promise<Lease> {
        for (;;) {
            if (signal.aborted) throw new Stop(`stopped while waiting for ${what}`)
            const lease = await acquire()
            if (lease) return lease
            await sleep(POLL_MS + Math.random() * POLL_MS, signal, what)
        }
    }

    return {
        slot: () => wait(acquireSlot, "a model slot"),
        claim: (name) => wait(() => acquireClaim(name), "another process's answer"),
    }
}
