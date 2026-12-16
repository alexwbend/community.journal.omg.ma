// How the pipeline's stages appear to reports: the corpus' own stage table, written with the
// pipeline itself. The application's api renders whatever this hands over (the /pipeline report,
// resources/pipeline.ts there), so a stage added to the pipeline declares itself here once
// (core/README, "Adding a stage" step 5) and the report is whole again without touching the
// application: verdict, flow graph, per-stage cards and failure worklist all follow the table.
// A stage that ships undeclared is invisible to the report — never broken.

// Every declaration's numbers are SQL over core's own tables: the report is a reader, never a
// writer. Identifiers are core's own columns (camelCase, quoted). Each query returns exactly
// one row and is aliased the way the api reads it:
//
//   one integer       … AS value         (headline, total, queue, held, failed, done, awaiting, extras)
//   the last stamp    … AS value         — a max(<stamp>), null until the stage has worked
//   the state words   … AS state … AS count   GROUP BY 1   — the tooltips' detail
//   failure groups    … AS message, … AS count    GROUP BY the message
//   failure examples  … AS message, … AS subject
//
// The report's ledgers carry their own constants, mirroring the defaults the enrichers read:
// 3 is each stage's MAX_ATTEMPTS (INSPECTION_MAX_ATTEMPTS and its siblings), 40000 the AKN_MAX_CHARS
// default — when a stage's environment moves them, its entry here moves with it.
//
// The graph: `depends` names the stages whose output a stage queues behind — its edges — and
// `loop: true` marks a stage fed through the flagged feedback (its edges draw as the dashed loop
// under the graph, and it never marches: an applied decision deletes itself, so the stage leaves
// no throughput behind). `label` names what the number a stage carries is (its i18n key sits
// under backoffice.pipeline.flow.labels.<label> in the application): an enricher says "remaining"
// and its backlog derives from queue + awaiting; a tally stage says what its headline counts.

// One number, read by the api as described above.
export type Integer = string;

// What the stage stamped, read as throughput hour by hour: the column its finished work dates
// (date_trunc over it), with a WHERE tail narrowing it to what the stage itself finished. `table`
// and `column` are read into the SQL as given — quote them as core's own identifiers (`"Issue"`,
// `"createdAt"`), the way `states` and every query above do, or postgres folds the name to lower
// case and the read fails.
export interface Flow {
    table: string;
    column: string;
    tail?: string;
}

// The failure worklist's rows: the failed rows grouped by their message, and example subjects
// ("ar/7554-bis" an issue, "ar/7185#3" a text) for the page to link to.
export interface Failures {
    groups: Integer;
    samples: string;
}

export interface Ledger {
    headline?: Integer; // what the graph's node carries (an enricher's backlog derives instead)
    states?: { table: string; column: string }; // the state words the report's tooltips tell
    total?: Integer; // every row the stage owns; held (parked) derives from it when not declared
    queue?: Integer; // picked up on the next pass: ready, not tried out
    held?: Integer; // parked: an earlier stage has not reached them yet (or a vision read is owed)
    failed?: Integer; // error with the try budget spent — the rows to look at
    done?: Integer; // work that left the stage
    awaiting?: Integer; // of the queue, the requests sitting in a provider's batches
    last?: Integer; // SELECT max(<stamp>) AS value — when the stage last finished a piece of work
    extras?: Record<string, Integer>; // further numbers the stage's card tells (resolved edges, …)
    failures?: Failures;
    flow?: Flow;
}

// "rows" and "uncounted" are the steps the DAGs hold that no entry below declares (resources/pipeline.ts
// draws them from the YAML): a step STEP_LEDGERS counts says "rows", one it does not says "uncounted".
export type Label = "issues" | "awaiting" | "remaining" | "edges" | "decisions" | "rows" | "uncounted";

export interface StageReport {
    id: string; // the DAG step's id (core/pipeline/dags) — the report orders itself by this list
    dag: string; // the DAG the step runs in (core/pipeline/dags/<dag>.yaml): every DAG step no entry claims joins the graph on its own
    name: string; // English; the application's i18n key overrides (backoffice.pipeline.stages.<id>)
    describe?: string; // English, one line of what the stage does; the i18n key overrides likewise
    depends: string[]; // the stages whose output this one queues behind: the graph's edges
    loop?: boolean; // fed through the flagged feedback (review): its edges draw as the dashed loop
    label: Label;
    batchPurpose?: string; // the batch purpose whose failed items belong to this stage's worklist
    ledger: Ledger;
}

// The pipeline as it stands. The order is the corpus' flow order — the report's stages, cards and
// verdicts read top down.
export const REPORTS: readonly StageReport[] = [
    // The source DAG (core/pipeline/dags/sgg.gov.ma.yaml): the listing pass, then the archive
    // pass. The issue the listing pass owns is the corpus itself; the archive pass has no
    // throughput of its own (a PDF stores no state) — its headline is the issues still parked
    // waiting for theirs (the inspection stage set them aside: waiting).
    {
        id: "listing",
        dag: "sgg.gov.ma",
        name: "listing",
        describe: "sgg.gov.ma's listing reconciled with the stored issues: new ones created, changed ones flagged.",
        depends: [],
        label: "issues",
        ledger: {
            headline: `SELECT count(*)::int AS value FROM "Issue"`,
            // Steering: the issues an operator put ahead of the newest-first order.
            extras: { prioritized: `SELECT count(*)::int AS value FROM "Issue" WHERE "priority" > 0` },
            flow: { table: `"Issue"`, column: `"createdAt"` },
        },
    },
    {
        id: "archive",
        dag: "sgg.gov.ma",
        name: "archive",
        describe: "The listed issues' PDFs stored in R2, under <language>/<number>.pdf.",
        depends: ["listing"],
        label: "awaiting",
        ledger: {
            headline: `SELECT count(*)::int AS value FROM "Issue" WHERE "inspectionState" = 'waiting'`,
        },
    },
    // The issue-level enrichers, each on its own Issue columns (the starter's contract:
    // <name>State pending → ok | error, <name>Attempts, <name>Error). The queue is read the way
    // the enricher itself reads it: only issues the earlier stages readied, error rows counting
    // while attempts are left. Inspection needs the PDF archived; reading and the index need the
    // issue inspected; location needs the index stored (ok, or review: where a check against the
    // body helps most) and the pages read.
    {
        id: "inspection",
        dag: "enrichment",
        name: "inspection",
        describe: "Each archived issue's PDF read in place: its pages, its layer, and whether it opens with an index.",
        depends: ["archive"],
        label: "remaining",
        ledger: {
            states: { table: `"Issue"`, column: `"inspectionState"` },
            total: `SELECT count(*)::int AS value FROM "Issue"`,
            queue: `SELECT count(*)::int AS value FROM "Issue"
                    WHERE ("inspectionState" = 'pending' OR ("inspectionState" = 'error' AND "inspectionAttempts" < 3))`,
            failed: `SELECT count(*)::int AS value FROM "Issue"
                     WHERE "inspectionState" = 'error' AND "inspectionAttempts" >= 3`,
            done: `SELECT count(*)::int AS value FROM "Issue" WHERE "inspectionState" = 'ok'`,
            last: `SELECT max("inspectedAt") AS value FROM "Issue"`,
            flow: { table: `"Issue"`, column: `"inspectedAt"` },
            failures: {
                groups: `SELECT "inspectionError" AS message, count(*)::int AS count FROM "Issue"
                         WHERE "inspectionState" = 'error' AND "inspectionAttempts" >= 3 GROUP BY 1`,
                samples: `SELECT "inspectionError" AS message, language || '/' || number AS subject FROM "Issue"
                          WHERE "inspectionState" = 'error' AND "inspectionAttempts" >= 3
                          ORDER BY "inspectionAttempts" DESC LIMIT 96`,
            },
        },
    },
    {
        id: "reading",
        dag: "enrichment",
        name: "reading",
        describe: "The text layer of every inspected page, in reading order — never paid for.",
        depends: ["inspection"],
        label: "remaining",
        ledger: {
            states: { table: `"Issue"`, column: `"readingState"` },
            total: `SELECT count(*)::int AS value FROM "Issue"`,
            queue: `SELECT count(*)::int AS value FROM "Issue"
                    WHERE "inspectionState" = 'ok' AND ("readingState" = 'pending' OR ("readingState" = 'error' AND "readingAttempts" < 3))`,
            failed: `SELECT count(*)::int AS value FROM "Issue"
                     WHERE "readingState" = 'error' AND "readingAttempts" >= 3`,
            done: `SELECT count(*)::int AS value FROM "Issue" WHERE "readingState" = 'ok'`,
            last: `SELECT max("readAt") AS value FROM "Issue"`,
            flow: { table: `"Issue"`, column: `"readAt"` },
            failures: {
                groups: `SELECT "readingError" AS message, count(*)::int AS count FROM "Issue"
                         WHERE "readingState" = 'error' AND "readingAttempts" >= 3 GROUP BY 1`,
                samples: `SELECT "readingError" AS message, language || '/' || number AS subject FROM "Issue"
                          WHERE "readingState" = 'error' AND "readingAttempts" >= 3
                          ORDER BY "readingAttempts" DESC LIMIT 96`,
            },
        },
    },
    {
        id: "index",
        dag: "index",
        name: "index reading",
        describe: "The issue's table of contents, one entry per published text.",
        depends: ["inspection"],
        label: "remaining",
        ledger: {
            states: { table: `"Issue"`, column: `"indexState"` },
            total: `SELECT count(*)::int AS value FROM "Issue"`,
            queue: `SELECT count(*)::int AS value FROM "Issue"
                    WHERE "inspectionState" = 'ok' AND ("indexState" = 'pending' OR ("indexState" = 'error' AND "indexAttempts" < 3))`,
            failed: `SELECT count(*)::int AS value FROM "Issue"
                     WHERE "indexState" = 'error' AND "indexAttempts" >= 3`,
            done: `SELECT count(*)::int AS value FROM "Issue" WHERE "indexState" IN ('ok', 'none', 'review')`,
            // indexedAt is the last attempt: a failure is not a finished piece of work.
            last: `SELECT max("indexedAt") AS value FROM "Issue" WHERE "indexState" IS DISTINCT FROM 'error'`,
            flow: { table: `"Issue"`, column: `"indexedAt"`, tail: `AND "indexState" IS DISTINCT FROM 'error'` },
            failures: {
                groups: `SELECT "indexError" AS message, count(*)::int AS count FROM "Issue"
                         WHERE "indexState" = 'error' AND "indexAttempts" >= 3 GROUP BY 1`,
                samples: `SELECT "indexError" AS message, language || '/' || number AS subject FROM "Issue"
                          WHERE "indexState" = 'error' AND "indexAttempts" >= 3
                          ORDER BY "indexAttempts" DESC LIMIT 96`,
            },
        },
    },
    {
        id: "location",
        dag: "enrichment",
        name: "location",
        describe: "Each entry's printed pages found in the PDF, and where each text starts.",
        depends: ["reading", "index"],
        label: "remaining",
        ledger: {
            states: { table: `"Issue"`, column: `"locationState"` },
            total: `SELECT count(*)::int AS value FROM "Issue"`,
            queue: `SELECT count(*)::int AS value FROM "Issue"
                    WHERE "indexState" IN ('ok', 'review') AND "readingState" = 'ok'
                      AND ("locationState" = 'pending' OR ("locationState" = 'error' AND "locationAttempts" < 3))`,
            failed: `SELECT count(*)::int AS value FROM "Issue"
                     WHERE "locationState" = 'error' AND "locationAttempts" >= 3`,
            done: `SELECT count(*)::int AS value FROM "Issue" WHERE "locationState" IN ('ok', 'partial')`,
            last: `SELECT max("locatedAt") AS value FROM "Issue"`,
            flow: { table: `"Issue"`, column: `"locatedAt"` },
            failures: {
                groups: `SELECT "locationError" AS message, count(*)::int AS count FROM "Issue"
                         WHERE "locationState" = 'error' AND "locationAttempts" >= 3 GROUP BY 1`,
                samples: `SELECT "locationError" AS message, language || '/' || number AS subject FROM "Issue"
                          WHERE "locationState" = 'error' AND "locationAttempts" >= 3
                          ORDER BY "locationAttempts" DESC LIMIT 96`,
            },
        },
    },
    // The texts stage: Text.state, pending split by whether location confirmed where the text
    // starts (only located rows are its queue); needs-vision waits for a paid reading.
    {
        id: "texts",
        dag: "texts",
        name: "extraction",
        describe: "The texts' bodies cut from the read pages, with the opening and closing checks.",
        depends: ["location"],
        label: "remaining",
        ledger: {
            states: { table: `"Text"`, column: `state` },
            queue: `SELECT count(*)::int AS value FROM "Text" WHERE state = 'pending' AND "pdfStart" IS NOT NULL`,
            held: `SELECT (SELECT count(*)::int FROM "Text" WHERE state = 'pending' AND "pdfStart" IS NULL)
                       + (SELECT count(*)::int FROM "Text" WHERE state = 'needs-vision') AS value`,
            failed: `SELECT count(*)::int AS value FROM "Text" WHERE state = 'error'`,
            done: `SELECT count(*)::int AS value FROM "Text" WHERE state IN ('ok', 'review')`,
            last: `SELECT max("updatedAt") AS value FROM "Text" WHERE state IN ('ok', 'review', 'needs-vision', 'error')`,
            flow: {
                table: `"Text"`,
                column: `"updatedAt"`,
                tail: `AND state IN ('ok', 'review', 'needs-vision', 'error') AND ("seededAt" IS NULL OR "updatedAt" > "seededAt")`,
            },
            failures: {
                groups: `SELECT error AS message, count(*)::int AS count FROM "Text" WHERE state = 'error' GROUP BY 1`,
                samples: `SELECT error AS message, language || '/' || number || '#' || position AS subject FROM "Text"
                         WHERE state = 'error' ORDER BY attempts DESC LIMIT 96`,
            },
        },
    },
    // The paid stages, their queues as absences (enrichers/akn.ts, enrichers/rules.ts): a text
    // with no act, an act with no companion. A body over the conversion limit parks (one answer
    // cannot hold it: AKN_MAX_CHARS' default); a stored act the gate refused is the stage's
    // failure. What is in flight is in a provider's batches (batchPurpose); a provider's errored
    // items join the worklist under the stage that sent them.
    {
        id: "akn",
        dag: "drains",
        name: "conversion",
        describe: "Each parsed text converted to its Akoma Ntoso act, gated on the schema and fidelity.",
        depends: ["texts"],
        label: "remaining",
        batchPurpose: "akn",
        ledger: {
            states: { table: `(SELECT * FROM "AknManifestation" WHERE format = 'akn') AS m`, column: `CASE WHEN valid THEN 'valid' ELSE 'invalid' END` },
            queue: `SELECT count(*)::int AS value FROM "Text" t
                    WHERE t.state = 'ok' AND t."chars" IS NOT NULL AND t."chars" <= 40000
                      AND (t."aknRejectedAt" IS NULL OR t."aknRejectedAt" < now() - interval '30 days')
                      AND NOT EXISTS (SELECT 1 FROM "AknManifestation" m
                                      WHERE m.expression = t."manifestationExpression" AND m.format = 'akn' AND m.key IS NOT NULL)`,
            held: `SELECT count(*)::int AS value FROM "Text" t
                   WHERE t.state = 'ok' AND t."chars" IS NOT NULL AND t."chars" > 40000
                     AND NOT EXISTS (SELECT 1 FROM "AknManifestation" m
                                     WHERE m.expression = t."manifestationExpression" AND m.format = 'akn' AND m.key IS NOT NULL)`,
            failed: `SELECT ((SELECT count(*) FROM "AknManifestation" WHERE format = 'akn' AND NOT valid)
                            + (SELECT count(*) FROM "Text"
                               WHERE "aknRejectedAt" IS NOT NULL AND "aknRejectedAt" >= now() - interval '30 days'))::int AS value`,
            done: `SELECT count(*)::int AS value FROM "AknManifestation" WHERE format = 'akn' AND valid`,
            awaiting: `SELECT count(*)::int AS value FROM "ModelBatchItem" WHERE purpose = 'akn' AND state = 'submitted'`,
            last: `SELECT max("updatedAt") AS value FROM "AknManifestation" WHERE format = 'akn'`,
            // Steering: the texts an operator put ahead of the akn/rules queues.
            extras: { prioritized: `SELECT count(*)::int AS value FROM "Text" WHERE "priority" > 0` },
            flow: { table: `"AknManifestation"`, column: `"createdAt"`, tail: `AND format = 'akn' AND "seededAt" IS NULL` },
            failures: {
                groups: `SELECT "schemaError" AS message, count(*)::int AS count FROM "AknManifestation"
                         WHERE format = 'akn' AND NOT valid GROUP BY 1`,
                samples: `SELECT "schemaError" AS message,
                                 (SELECT t.language || '/' || t.number || '#' || t.position FROM "Text" t
                                  WHERE t."manifestationExpression" = m.expression AND t."manifestationFormat" = m.format LIMIT 1) AS subject
                          FROM "AknManifestation" m
                          WHERE m.format = 'akn' AND NOT m.valid ORDER BY m."updatedAt" DESC LIMIT 96`,
            },
        },
    },
    {
        id: "rules",
        dag: "drains",
        name: "companions",
        describe: "Each stored act's LegalRuleML companion: the norm reading of the workload.",
        depends: ["akn"],
        label: "remaining",
        batchPurpose: "rules",
        ledger: {
            queue: `SELECT count(*)::int AS value FROM "Text" t
                    WHERE t."manifestationExpression" IS NOT NULL
                      AND (t."rulesRejectedAt" IS NULL OR t."rulesRejectedAt" < now() - interval '30 days')
                      AND NOT EXISTS (SELECT 1 FROM "RuleDocument" r
                                      WHERE r.language = t.language AND r.number = t.number AND r.position = t.position)`,
            failed: `SELECT count(*)::int AS value FROM "Text"
                     WHERE "rulesRejectedAt" IS NOT NULL AND "rulesRejectedAt" >= now() - interval '30 days'`,
            done: `SELECT count(*)::int AS value FROM "RuleDocument"`,
            awaiting: `SELECT count(*)::int AS value FROM "ModelBatchItem" WHERE purpose = 'rules' AND state = 'submitted'`,
            last: `SELECT max("updatedAt") AS value FROM "RuleDocument"`,
            flow: { table: `"RuleDocument"`, column: `"createdAt"`, tail: `AND "seededAt" IS NULL` },
        },
    },
    // The referrals: the refs pass sweeps every stored act on each tick and rewrites only what
    // changed, so it has no queue of its own — the edges are what it left behind.
    {
        id: "refs",
        dag: "enrichment",
        name: "citations",
        describe: "Every stored act's references read out of its document, resolved against the corpus' own acts.",
        depends: ["akn"],
        label: "edges",
        ledger: {
            headline: `SELECT count(*)::int AS value FROM "Ref"`,
            last: `SELECT max("createdAt") AS value FROM "Ref"`,
            extras: { resolved: `SELECT count(*)::int AS value FROM "Ref" WHERE "resolvedLanguage" IS NOT NULL` },
            flow: { table: `"Ref"`, column: `"createdAt"` },
        },
    },
    // The categorization: each index entry decided once by SubQ Snap (kind, section, EuroVoc
    // domains, significance), cached by the entry's text and linked from the entry.
    {
        id: "categorize",
        dag: "drains",
        name: "categorization",
        describe: "Index entries classified by SubQ Snap: kind, section, EuroVoc domains, significance; one decision per distinct text.",
        depends: ["index"],
        label: "rows",
        ledger: {
            queue: `SELECT count(*)::int AS value FROM "Entry" WHERE "categoryKey" IS NULL`,
            done: `SELECT count(*)::int AS value FROM "EntryCategory"`,
            last: `SELECT max("createdAt") AS value FROM "EntryCategory"`,
            extras: { linked: `SELECT count(*)::int AS value FROM "Entry" WHERE "categoryKey" IS NOT NULL` },
            flow: { table: `"EntryCategory"`, column: `"createdAt"` },
        },
    },
    // The review stage, fed through the flags the index, location and texts stages raise
    // (their verification failures are Flag rows; a person's decision is an order the stage
    // applies — and deletes, so it leaves no throughput behind).
    {
        id: "review",
        dag: "enrichment",
        name: "review",
        describe: "The backoffice's decisions on core's flags, applied to the flags themselves.",
        depends: ["index", "location", "texts"],
        loop: true,
        label: "decisions",
        ledger: {
            headline: `SELECT count(*)::int AS value FROM "FlagDecision"`,
        },
    },
] as const;

// The pipelines overview (resources/pipeline.ts reads the DAGs through services/stage/dags.ts and
// renders every step the YAML lists) carries a number per step where the report can read one from
// core's own tables: keyed by "<dag>:<step>" — the DAG's name (its file's base name) and the
// step's id. `count` is how many rows the step owns, `last` when it last touched one (its source
// heartbeat), each a single row aliased AS value, the way the ledgers above are. A step with no
// entry here still appears in the overview from what the DAG says — it simply carries no number.
// A shared table (Version across the three parliament DAGs, RegulatorDocument across the portals)
// is narrowed by the column that says whose row it is (`source`, `portal`).
// `flow`, where a step's table dates each row the step made (a createdAt, not a seenAt every pass
// moves), gives the step its throughput, and the graph its marching dots.
export const STEP_LEDGERS: Record<string, { count: string; last: string; flow?: Flow }> = {
    "sgg.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Issue"`,
        last: `SELECT max("seenAt") AS value FROM "Issue"`,
    },
    "sgg.gov.ma:bills": {
        count: `SELECT count(*)::int AS value FROM "Bill"`,
        last: `SELECT max("seenAt") AS value FROM "Bill"`,
    },
    "sgg.gov.ma:bills_reading": {
        count: `SELECT count(*)::int AS value FROM "BillPage"`,
        last: `SELECT max("readAt") AS value FROM "BillPage"`,
        flow: { table: `"BillPage"`, column: `"readAt"` },
    },
    "adala.justice.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "AdalaText"`,
        last: `SELECT max("seenAt") AS value FROM "AdalaText"`,
    },
    "adala.justice.gov.ma:crosscheck": {
        count: `SELECT count(*)::int AS value FROM "CrossCheck"`,
        last: `SELECT max("checkedAt") AS value FROM "CrossCheck"`,
        flow: { table: `"CrossCheck"`, column: `"checkedAt"` },
    },
    "courconstitutionnelle.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Decision"`,
        last: `SELECT max("seenAt") AS value FROM "Decision"`,
    },
    "courconstitutionnelle.ma:archive": {
        count: `SELECT count(*)::int AS value FROM "DecisionAct"`,
        last: `SELECT max("createdAt") AS value FROM "DecisionAct"`,
        flow: { table: `"DecisionAct"`, column: `"createdAt"` },
    },
    "marchespublics.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "ProcurementDocument"`,
        last: `SELECT max("seenAt") AS value FROM "ProcurementDocument"`,
    },
    "parlement.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'parlement.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'parlement.ma'`,
        flow: { table: `"Version"`, column: `"createdAt"`, tail: `AND "source" = 'parlement.ma'` },
    },
    "chambredesrepresentants.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'chambredesrepresentants.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'chambredesrepresentants.ma'`,
        flow: { table: `"Version"`, column: `"createdAt"`, tail: `AND "source" = 'chambredesrepresentants.ma'` },
    },
    "chambredesconseillers.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'chambredesconseillers.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'chambredesconseillers.ma'`,
        flow: { table: `"Version"`, column: `"createdAt"`, tail: `AND "source" = 'chambredesconseillers.ma'` },
    },
    "regulators:bam_listing": {
        count: `SELECT count(*)::int AS value FROM "RegulatorDocument" WHERE "portal" = 'bam.ma'`,
        last: `SELECT max("seenAt") AS value FROM "RegulatorDocument" WHERE "portal" = 'bam.ma'`,
    },
    "regulators:ammc_listing": {
        count: `SELECT count(*)::int AS value FROM "RegulatorDocument" WHERE "portal" = 'ammc.ma'`,
        last: `SELECT max("seenAt") AS value FROM "RegulatorDocument" WHERE "portal" = 'ammc.ma'`,
    },
};

// The report in prose: the corpus told artifact by artifact, in the pipeline's own order — what each
// artifact is, where it lives, which stages make it, and how much of it exists and is still owed —
// so the report reads as the pipeline's architect thinks of it (issues, pages, indexes, documents,
// Akoma Ntoso acts, LegalRuleML companions, citations, flags) rather than as stage counters. Each
// `figures` entry is one integer (… AS value) over core's own tables; `story` is the English
// paragraph with {figure} slots the page fills, bold. Put the paragraph in every locale of the
// application too (backoffice.pipeline.artifacts.<id>.{name,story} in en, fr and ar, same slots): its
// i18n falls back to French, so a story in fr alone would show in French to an English reader. `madeBy` names the stages (REPORTS ids)
// whose state colours the paragraph. An artifact a new stage produces declares itself here once.
export interface Artifact {
    id: string;
    name: string; // English; i18n: backoffice.pipeline.artifacts.<id>.name
    where: string; // where it lives: the tables (and R2 keys) — technical, never translated
    madeBy: string[];
    figures: Record<string, Integer>;
    story: string;
}

const count = (from: string) => `SELECT count(*)::int AS value FROM ${from}`;
const total = (expression: string, from: string) => `SELECT coalesce(${expression}, 0)::int AS value FROM ${from}`;

export const ARTIFACTS: readonly Artifact[] = [
    {
        id: "issues",
        name: "Bulletin officiel issues",
        where: "Issue rows · the PDF in R2 at <language>/<number>.pdf",
        madeBy: ["listing", "archive"],
        figures: {
            total: count(`"Issue"`),
            editions: `SELECT count(DISTINCT language)::int AS value FROM "Issue"`,
            archived: count(`"Issue" WHERE "inspectionState" <> 'waiting'`),
            waiting: count(`"Issue" WHERE "inspectionState" = 'waiting'`),
            changed: count(`"Issue" WHERE "changedAt" IS NOT NULL`),
        },
        story:
            "sgg.gov.ma lists {total} issues of the Bulletin officiel across {editions} editions. {archived} of their PDFs are stored in R2; " +
            "{waiting} still wait for theirs, and {changed} changed on the site after we stored them.",
    },
    {
        id: "pages",
        name: "Pages and their text layer",
        where: "Page rows, one per PDF page (words, printed page number, lines in reading order)",
        madeBy: ["inspection", "reading"],
        figures: {
            inspected: count(`"Issue" WHERE "inspectionState" = 'ok'`),
            pages: count(`"Page"`),
            images: count(`"Page" WHERE image`),
            read: count(`"Issue" WHERE "readingState" = 'ok'`),
            readable: count(`"Page" WHERE readable`),
        },
        story:
            "{inspected} issues have been opened and inspected, giving {pages} pages. {images} of those pages are printed as images — " +
            "they carry no text layer, so only a paid vision read can open them. The text layer has been read for {read} issues; " +
            "{readable} pages read as text in their edition's language.",
    },
    {
        id: "index",
        name: "Indexes",
        where: "Entry rows, one per published text (type, issuer, number, date, title, printed pages)",
        madeBy: ["index"],
        figures: {
            indexed: count(`"Issue" WHERE "indexState" IN ('ok', 'review')`),
            review: count(`"Issue" WHERE "indexState" = 'review'`),
            entries: count(`"Entry"`),
            none: count(`"Issue" WHERE "indexState" = 'none'`),
            waiting: count(
                `"Issue" WHERE "inspectionState" = 'ok' AND ("indexState" = 'pending' OR ("indexState" = 'error' AND "indexAttempts" < 3))`,
            ),
            failed: count(`"Issue" WHERE "indexState" = 'error' AND "indexAttempts" >= 3`),
        },
        story:
            "The index — each issue's table of contents — has been read for {indexed} issues ({review} of them stored under review), " +
            "yielding {entries} entries: one per published text, with its type, issuer, number, date, title and printed pages. " +
            "{none} issues print no index; {waiting} inspected issues still wait for theirs, and {failed} failed every try.",
    },
    {
        id: "location",
        name: "Located texts",
        where: "Text.pdfStart and Text.pdfEnd · Issue.locationState",
        madeBy: ["location"],
        figures: {
            located: count(`"Issue" WHERE "locationState" = 'ok'`),
            partial: count(`"Issue" WHERE "locationState" = 'partial'`),
            textsLocated: count(`"Text" WHERE "pdfStart" IS NOT NULL`),
            texts: count(`"Text"`),
            waiting: count(
                `"Issue" WHERE "indexState" IN ('ok', 'review') AND "readingState" = 'ok' ` +
                    `AND ("locationState" = 'pending' OR ("locationState" = 'error' AND "locationAttempts" < 3))`,
            ),
        },
        story:
            "Location matches each entry's printed pages to the PDF's own. {located} issues have every entry located and {partial} only some " +
            "(the rest are flagged), so {textsLocated} of {texts} texts know the pages they start and end on. " +
            "{waiting} issues are ready and waiting for location.",
    },
    {
        id: "documents",
        name: "Documents",
        where: "Text rows (body lines, characters, articles, opening and closing)",
        madeBy: ["texts"],
        figures: {
            texts: count(`"Text"`),
            extracted: count(`"Text" WHERE state = 'ok'`),
            review: count(`"Text" WHERE state = 'review'`),
            vision: count(`"Text" WHERE state = 'needs-vision'`),
            pending: count(`"Text" WHERE state = 'pending'`),
            failed: count(`"Text" WHERE state = 'error'`),
        },
        story:
            "Each located text's body is cut from the read pages and checked at its opening and its closing. Of {texts} texts, " +
            "{extracted} are extracted and passed both checks, {review} were extracted with something for a person to look at, " +
            "{vision} start on an image page and wait for a paid vision read, {pending} are still to extract, and {failed} failed.",
    },
    {
        id: "akn",
        name: "Akoma Ntoso acts",
        where: "AknManifestation rows, format akn (xml in R2, valid, fidelity, precision)",
        madeBy: ["akn"],
        figures: {
            acts: count(`"AknManifestation" WHERE format = 'akn'`),
            valid: count(`"AknManifestation" WHERE format = 'akn' AND valid`),
            invalid: count(`"AknManifestation" WHERE format = 'akn' AND NOT valid`),
            fidelity: total(`round(avg(fidelity))`, `"AknManifestation" WHERE format = 'akn' AND valid`),
            waiting: count(
                `"Text" t WHERE t.state = 'ok' AND t."chars" IS NOT NULL AND t."chars" <= 40000 AND NOT EXISTS ` +
                    `(SELECT 1 FROM "AknManifestation" m WHERE m.expression = t."manifestationExpression" AND m.format = 'akn' AND m.key IS NOT NULL)`,
            ),
            overlong: count(
                `"Text" t WHERE t.state = 'ok' AND t."chars" > 40000 AND NOT EXISTS ` +
                    `(SELECT 1 FROM "AknManifestation" m WHERE m.expression = t."manifestationExpression" AND m.format = 'akn' AND m.key IS NOT NULL)`,
            ),
            inflight: count(`"ModelBatchItem" WHERE purpose = 'akn' AND state = 'submitted'`),
        },
        story:
            "{acts} extracted texts have been converted to Akoma Ntoso acts — XML carrying the act's structure and metadata — of which " +
            "{valid} pass the schema and the fidelity gate (on average {fidelity}% of the source's words kept in order) and {invalid} were refused. " +
            "{waiting} extracted texts wait for conversion, {inflight} are at a provider now, and {overlong} are too long to convert in one answer.",
    },
    {
        id: "rules",
        name: "LegalRuleML companions",
        where: "RuleDocument rows (xml, obligations, permissions, prohibitions)",
        madeBy: ["rules"],
        figures: {
            companions: count(`"RuleDocument"`),
            valid: count(`"RuleDocument" WHERE valid`),
            obligations: total(`sum(obligations)`, `"RuleDocument"`),
            permissions: total(`sum(permissions)`, `"RuleDocument"`),
            prohibitions: total(`sum(prohibitions)`, `"RuleDocument"`),
            waiting: count(
                `"Text" t WHERE t."manifestationExpression" IS NOT NULL AND NOT EXISTS ` +
                    `(SELECT 1 FROM "RuleDocument" r WHERE r.language = t.language AND r.number = t.number AND r.position = t.position)`,
            ),
            inflight: count(`"ModelBatchItem" WHERE purpose = 'rules' AND state = 'submitted'`),
        },
        story:
            "{companions} acts have a LegalRuleML companion ({valid} valid): their norms read out as {obligations} obligations, " +
            "{permissions} permissions and {prohibitions} prohibitions, each anchored to the act's own provisions. " +
            "{waiting} stored acts wait for theirs; {inflight} are at a provider now.",
    },
    {
        id: "citations",
        name: "Citations",
        where: "Ref rows (href, the act it resolves to)",
        madeBy: ["refs"],
        figures: {
            refs: count(`"Ref"`),
            citing: `SELECT count(DISTINCT (language, number, position))::int AS value FROM "Ref"`,
            resolved: count(`"Ref" WHERE "resolvedLanguage" IS NOT NULL`),
        },
        story:
            "The acts cite other texts {refs} times (from {citing} acts); {resolved} of those references resolve to an act already in the corpus — " +
            "the edges of the citation graph.",
    },
    {
        id: "review",
        name: "Flags and review",
        where: "Flag rows (on an entry or a text) · FlagDecision rows (the review stage's queue)",
        madeBy: ["review"],
        figures: {
            open: count(`"Flag" WHERE state = 'open'`),
            serious: count(`"Flag" WHERE state = 'open' AND severity = 'serious'`),
            warning: count(`"Flag" WHERE state = 'open' AND severity = 'warning'`),
            decisions: count(`"FlagDecision"`),
        },
        story:
            "Index, location and extraction raise a flag wherever one of their checks fails: {open} flags are open ({serious} serious, " +
            "{warning} warnings), each pointing at an entry or a text. {decisions} decisions taken in the backoffice wait for the review stage to apply them.",
    },
] as const;
