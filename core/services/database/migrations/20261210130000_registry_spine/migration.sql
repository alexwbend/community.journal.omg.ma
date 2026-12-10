-- The registry's already-minted identities enter the FRBR spine: every identified source
-- document gets its Work and Expression, without an artifact (a Manifestation comes with
-- conversion). From here on the registry collector projects the rows it creates or changes
-- (enrichers/registry.ts, services/lake/registry.ts); this is the one-time backfill of what
-- the registry held before the spine existed.

-- CreateTable rows: Works
INSERT INTO "AknWork" ("iri", "createdAt", "updatedAt")
SELECT "work", NOW(), NOW()
FROM "SourceDocument"
WHERE "work" IS NOT NULL
GROUP BY "work"
ON CONFLICT ("iri") DO NOTHING;

-- Expressions, only where the expression sits under the work it was minted with.
INSERT INTO "AknExpression" ("iri", "work", "createdAt", "updatedAt")
SELECT "expression", MIN("work"), NOW(), NOW()
FROM "SourceDocument"
WHERE "expression" IS NOT NULL AND "work" IS NOT NULL AND "expression" LIKE "work" || '/%'
GROUP BY "expression"
ON CONFLICT ("iri") DO NOTHING;
