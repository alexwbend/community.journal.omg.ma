// Tenancy against a real database (RFC-0002, Q4): the api's membership decision never lets one
// organization read another's rows, and a foreign organization is indistinguishable from a
// missing one. Runs only when DATABASE_URL names a migrated database:
//
//   DATABASE_URL=postgresql://… npm run test:integration
//
// Skipped otherwise, so `npm test` stays offline. The rows are created and removed here.
import assert from "node:assert/strict";
import { test } from "node:test";

const skip = process.env.DATABASE_URL
    ? false
    : "DATABASE_URL is not set: the tenancy test needs a migrated database.";

test("one organization never reads another's rows", { skip }, async () => {
    // The api module configures its verifier at import (services/identity/verify); no token is
    // verified by the membership decision under test, so placeholders are enough.
    process.env.IDENTITY_URL ??= "http://identity.test";
    process.env.IDENTITY_REALM ??= "test";

    const { membership } = await import("./organizations");
    const database = (await import("../services/database")).default;

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const alice = `alice-${suffix}`;
    const bob = `bob-${suffix}`;
    const slugA = `tenancy-a-${suffix}`;
    const slugB = `tenancy-b-${suffix}`;
    const portal = "tenancy.test";
    const ids = [`a-${suffix}.pdf`, `b-${suffix}.pdf`];

    try {
        const [a, b] = await Promise.all([
            database.organization.create({
                data: { slug: slugA, name: "Tenancy A", Memberships: { create: { subject: alice, role: "owner" } } },
            }),
            database.organization.create({
                data: { slug: slugB, name: "Tenancy B", Memberships: { create: { subject: bob, role: "member" } } },
            }),
        ]);
        const [documentA, documentB] = await Promise.all(
            ids.map((id) =>
                database.regulatorDocument.create({
                    data: { portal, id, title: id, url: `https://example.test/${id}`, hash: id, seenAt: new Date() },
                }),
            ),
        );
        const triageA = await database.regulatorTriage.create({
            data: { organizationId: a.id, portal: documentA!.portal, documentId: documentA!.id, state: "reading", assignee: alice },
        });
        const triageB = await database.regulatorTriage.create({
            data: { organizationId: b.id, portal: documentB!.portal, documentId: documentB!.id, state: "action", assignee: bob },
        });
        await database.regulatorNote.create({ data: { triageId: triageA.id, subject: alice, body: "A only" } });
        await database.regulatorNote.create({ data: { triageId: triageB.id, subject: bob, body: "B only" } });
        await database.watchlist.create({ data: { organizationId: a.id, name: "A watch", portal: null, sections: [], keywords: [] } });

        // The membership decision: a member reads their own, nobody reads a foreign organization,
        // and a foreign one answers exactly like a missing one.
        assert.equal((await membership(alice, slugA))?.role, "owner");
        assert.equal((await membership(bob, slugB))?.role, "member");
        assert.equal(await membership(bob, slugA), null);
        assert.equal(await membership(alice, slugB), null);
        assert.equal(await membership(alice, `missing-${suffix}`), null);

        // The organization-scoped reads the resources make: only the caller's rows.
        assert.deepEqual((await database.regulatorTriage.findMany({ where: { organizationId: a.id } })).map((row) => row.id), [triageA.id]);
        assert.equal(
            await database.regulatorTriage.findUnique({
                where: { organizationId_portal_documentId: { organizationId: a.id, portal: documentB!.portal, documentId: documentB!.id } },
            }),
            null,
        );
        assert.deepEqual((await database.regulatorNote.findMany({ where: { triageId: triageA.id } })).map((row) => row.body), ["A only"]);
        assert.deepEqual((await database.watchlist.findMany({ where: { organizationId: a.id } })).map((row) => row.name), ["A watch"]);
    } finally {
        await database.organization.deleteMany({ where: { slug: { in: [slugA, slugB] } } });
        await database.regulatorDocument.deleteMany({ where: { portal, id: { in: ids } } });
        await database.$disconnect();
    }
});
