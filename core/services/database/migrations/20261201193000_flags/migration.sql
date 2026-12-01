-- Flags become a model: every check a stage raised on an entry's or a text's pages becomes a
-- Flag row the backoffice can list, explain (services/flags/rules), dismiss and re-open, and
-- the review enricher hears through the FlagDecision queue. Existing flags live on:
--   - Entry.flags, raised by the index verification (seed) and the location stage
--     (page-unconfirmed) -- 12 codes, 21,533 flags on 18,115 entries;
--   - Text.checks, raised by the texts seed and the location stage -- 18 codes, 377 checks on
--     263 texts.
-- Each split code names its rule (services/flags): `heading-on-page:59` and `offset-neighbour`
-- strip to the code and keep their parameter in detail (`other:` keeps its note whole).
-- Counts carry over unchanged (one row per element; no array held a code twice), the stage and
-- severity come from the rules, raised when the row that carried it was last written, and the
-- arrays are then dropped.

-- CreateTable
CREATE TABLE "Flag" (
    "id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "detail" JSONB,
    "state" TEXT NOT NULL DEFAULT 'open',
    "resolutions" INTEGER NOT NULL DEFAULT 0,
    "detectedAt" TIMESTAMP(3) NOT NULL,
    "raisedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "dismissedBy" TEXT,
    "dismissalNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Flag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlagDecision" (
    "id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlagDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Flag_language_number_idx" ON "Flag"("language", "number");

-- CreateIndex
CREATE INDEX "Flag_subject_state_idx" ON "Flag"("subject", "state");

-- CreateIndex
CREATE INDEX "Flag_code_idx" ON "Flag"("code");

-- CreateIndex
CREATE INDEX "Flag_stage_idx" ON "Flag"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "Flag_language_number_position_subject_code_key" ON "Flag"("language", "number", "position", "subject", "code");

-- CreateIndex
CREATE INDEX "FlagDecision_createdAt_idx" ON "FlagDecision"("createdAt");

-- AddForeignKey
ALTER TABLE "Flag" ADD CONSTRAINT "Flag_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Entry"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlagDecision" ADD CONSTRAINT "FlagDecision_language_number_position_subject_code_fkey" FOREIGN KEY ("language", "number", "position", "subject", "code") REFERENCES "Flag"("language", "number", "position", "subject", "code") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data copy: Entry.flags (the verification's, page-unconfirmed the location stage's).
INSERT INTO "Flag" ("id", "language", "number", "position", "subject", "code", "stage", "severity", "detail", "state", "resolutions", "detectedAt", "raisedAt", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."language", e."number", e."position", 'entry', code,
    CASE WHEN code = 'page-unconfirmed' THEN 'location' ELSE 'index' END,
    CASE code
        WHEN 'type-unknown' THEN 'warning'
        WHEN 'number-missing' THEN 'warning'
        WHEN 'number-shape' THEN 'warning'
        WHEN 'number-year' THEN 'note'
        WHEN 'date-missing' THEN 'warning'
        WHEN 'date-after-issue' THEN 'serious'
        WHEN 'date-too-old' THEN 'note'
        WHEN 'page-outside' THEN 'serious'
        WHEN 'page-backwards' THEN 'warning'
        WHEN 'page-range' THEN 'serious'
        WHEN 'title-missing' THEN 'warning'
        WHEN 'page-unconfirmed' THEN 'warning'
    END,
    NULL,
    'open', 0, e."updatedAt", e."updatedAt", e."updatedAt", e."updatedAt"
FROM "Entry" e
CROSS JOIN LATERAL (SELECT DISTINCT unnest(e."flags") AS code) AS codes
WHERE e."flags" IS NOT NULL;

-- Data copy: Text.checks (the texts seed's, the page rules the location stage's); a split code
-- (`heading-on-page:59`, `offset-...`) becomes its rule with the parameter in detail. Two notes
-- share one rule (`other`): the first raises the flag, the second becomes its detail later on.
INSERT INTO "Flag" ("id", "language", "number", "position", "subject", "code", "stage", "severity", "detail", "state", "resolutions", "detectedAt", "raisedAt", "createdAt", "updatedAt")
SELECT gen_random_uuid(), t."language", t."number", t."position", 'text', codes.rule,
    CASE WHEN codes.rule IN ('page-unknown', 'page-outside-pdf', 'offset', 'start-on-previous-page', 'heading-on-page')
         THEN 'location' ELSE 'texts' END,
    CASE codes.rule
        WHEN 'title-block-missing' THEN 'warning'
        WHEN 'opening-unusual' THEN 'warning'
        WHEN 'closing-missing' THEN 'warning'
        WHEN 'image-pages' THEN 'note'
        WHEN 'pdf-pages-invalid' THEN 'serious'
        WHEN 'printed-pages-differ' THEN 'warning'
        WHEN 'other' THEN 'note'
        WHEN 'page-unknown' THEN 'note'
        WHEN 'page-outside-pdf' THEN 'serious'
        WHEN 'offset' THEN 'note'
        WHEN 'start-on-previous-page' THEN 'warning'
        WHEN 'heading-on-page' THEN 'note'
    END,
    CASE
        WHEN codes.code LIKE 'other:%' THEN jsonb_build_object('note', substring(codes.code from 7))
        WHEN codes.code LIKE 'offset-%' THEN jsonb_build_object('offset', substring(codes.code from 8))
        WHEN codes.code LIKE 'heading-on-page:%' THEN jsonb_build_object('page', substring(codes.code from 17)::integer)
        ELSE NULL
    END,
    'open', 0, t."updatedAt", t."updatedAt", t."updatedAt", t."updatedAt"
FROM "Text" t
CROSS JOIN LATERAL (
    SELECT DISTINCT ON (rule) code, rule
    FROM (
        SELECT checks.code, checks.ord,
            CASE
                WHEN checks.code LIKE 'other:%' THEN 'other'
                WHEN checks.code LIKE 'offset-%' THEN 'offset'
                WHEN checks.code LIKE 'heading-on-page:%' THEN 'heading-on-page'
                ELSE checks.code
            END AS rule
        FROM unnest(t."checks") WITH ORDINALITY AS checks(code, ord)
    ) AS split
    ORDER BY rule, ord
) AS codes;

-- AlterTable
ALTER TABLE "Entry" DROP COLUMN "flags";

-- AlterTable
ALTER TABLE "Text" DROP COLUMN "checks";
