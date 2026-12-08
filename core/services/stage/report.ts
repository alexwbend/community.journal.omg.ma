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

export type Label = "issues" | "awaiting" | "remaining" | "edges" | "decisions";

export interface StageReport {
    id: string; // the DAG step's id (core/pipeline/dags) — the report orders itself by this list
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
        name: "listing",
        describe: "sgg.gov.ma's listing reconciled with the stored issues: new ones created, changed ones flagged.",
        depends: [],
        label: "issues",
        ledger: {
            headline: `SELECT count(*)::int AS value FROM "Issue"`,
            flow: { table: `"Issue"`, column: `"createdAt"` },
        },
    },
    {
        id: "archive",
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
            last: `SELECT max("indexedAt") AS value FROM "Issue"`,
            flow: { table: `"Issue"`, column: `"indexedAt"` },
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
        name: "conversion",
        describe: "Each parsed text converted to its Akoma Ntoso act, gated on the schema and fidelity.",
        depends: ["texts"],
        label: "remaining",
        batchPurpose: "akn",
        ledger: {
            states: { table: `"AknDocument"`, column: `CASE WHEN valid THEN 'valid' ELSE 'invalid' END` },
            queue: `SELECT count(*)::int AS value FROM "Text" t
                    WHERE t.state = 'ok' AND t."chars" IS NOT NULL AND t."chars" <= 40000
                      AND NOT EXISTS (SELECT 1 FROM "AknDocument" a
                                      WHERE a.language = t.language AND a.number = t.number AND a.position = t.position)`,
            held: `SELECT count(*)::int AS value FROM "Text" t
                   WHERE t.state = 'ok' AND t."chars" IS NOT NULL AND t."chars" > 40000
                     AND NOT EXISTS (SELECT 1 FROM "AknDocument" a
                                     WHERE a.language = t.language AND a.number = t.number AND a.position = t.position)`,
            failed: `SELECT count(*)::int AS value FROM "AknDocument" WHERE NOT valid`,
            done: `SELECT count(*)::int AS value FROM "AknDocument" WHERE valid`,
            awaiting: `SELECT count(*)::int AS value FROM "ModelBatchItem" WHERE purpose = 'akn' AND state = 'submitted'`,
            last: `SELECT max("updatedAt") AS value FROM "AknDocument"`,
            flow: { table: `"AknDocument"`, column: `"createdAt"`, tail: `AND "seededAt" IS NULL` },
            failures: {
                groups: `SELECT "schemaError" AS message, count(*)::int AS count FROM "AknDocument"
                         WHERE NOT valid GROUP BY 1`,
                samples: `SELECT "schemaError" AS message, language || '/' || number || '#' || position AS subject FROM "AknDocument"
                          WHERE NOT valid ORDER BY "updatedAt" DESC LIMIT 96`,
            },
        },
    },
    {
        id: "rules",
        name: "companions",
        describe: "Each stored act's LegalRuleML companion: the norm reading of the workload.",
        depends: ["akn"],
        label: "remaining",
        batchPurpose: "rules",
        ledger: {
            queue: `SELECT count(*)::int AS value FROM "AknDocument" a
                    WHERE NOT EXISTS (SELECT 1 FROM "RuleDocument" r
                                      WHERE r.language = a.language AND r.number = a.number AND r.position = a.position)`,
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
    // The review stage, fed through the flags the index, location and texts stages raise
    // (their verification failures are Flag rows; a person's decision is an order the stage
    // applies — and deletes, so it leaves no throughput behind).
    {
        id: "review",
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
export const STEP_LEDGERS: Record<string, { count: string; last: string }> = {
    "sgg.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Issue"`,
        last: `SELECT max("seenAt") AS value FROM "Issue"`,
    },
    "sgg.gov.ma:bills": {
        count: `SELECT count(*)::int AS value FROM "Bill"`,
        last: `SELECT max("seenAt") AS value FROM "Bill"`,
    },
    "sgg.gov.ma:bills-reading": {
        count: `SELECT count(*)::int AS value FROM "BillPage"`,
        last: `SELECT max("readAt") AS value FROM "BillPage"`,
    },
    "adala.justice.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "AdalaText"`,
        last: `SELECT max("seenAt") AS value FROM "AdalaText"`,
    },
    "adala.justice.gov.ma:crosscheck": {
        count: `SELECT count(*)::int AS value FROM "CrossCheck"`,
        last: `SELECT max("checkedAt") AS value FROM "CrossCheck"`,
    },
    "courconstitutionnelle.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Decision"`,
        last: `SELECT max("seenAt") AS value FROM "Decision"`,
    },
    "courconstitutionnelle.ma:archive": {
        count: `SELECT count(*)::int AS value FROM "DecisionAct"`,
        last: `SELECT max("createdAt") AS value FROM "DecisionAct"`,
    },
    "marchespublics.gov.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "ProcurementDocument"`,
        last: `SELECT max("seenAt") AS value FROM "ProcurementDocument"`,
    },
    "parlement.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'parlement.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'parlement.ma'`,
    },
    "chambredesrepresentants.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'chambredesrepresentants.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'chambredesrepresentants.ma'`,
    },
    "chambredesconseillers.ma:listing": {
        count: `SELECT count(*)::int AS value FROM "Version" WHERE "source" = 'chambredesconseillers.ma'`,
        last: `SELECT max("seenAt") AS value FROM "Version" WHERE "source" = 'chambredesconseillers.ma'`,
    },
    "regulators:bam-listing": {
        count: `SELECT count(*)::int AS value FROM "RegulatorDocument" WHERE "portal" = 'bam.ma'`,
        last: `SELECT max("seenAt") AS value FROM "RegulatorDocument" WHERE "portal" = 'bam.ma'`,
    },
    "regulators:ammc-listing": {
        count: `SELECT count(*)::int AS value FROM "RegulatorDocument" WHERE "portal" = 'ammc.ma'`,
        last: `SELECT max("seenAt") AS value FROM "RegulatorDocument" WHERE "portal" = 'ammc.ma'`,
    },
};
