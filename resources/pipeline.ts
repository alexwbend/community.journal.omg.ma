import express from "express";
import database from "../services/database";
import { handler } from "./jsonapi";

// The pipeline's report: the corpus database read back as core's stages leave it — the answer to
// "did it progress, where is it blocked, what needs our eye", without opening Dagu. Progress and
// failure are durable in these tables under core's own words (Issue.inspectionState, Text.state,
// the paid-call ledgers), so the whole report is one read of them; Dagu, which only starts the
// stages and records their exit codes, does not know most of it. Freshness (`last`, `stale`) is
// the pipeline's heart rate: the enrichment DAG ticks every 15 minutes, so a stage whose queue is
// not empty, with nothing in flight, and which finished nothing inside the window is not moving.
//
// A purpose-built document, deliberately not JSON:API and out of openapi.yaml (like the coverage
// tracker whose place it takes — that one counted; this one reads): the api's contract is the
// corpus; this is the operators' doc, rendered by the backoffice's pipeline page
// (features/backoffice/pipeline) behind the same Guard as the rest of the backoffice, like the
// flags it serves. Dagu's own UI stays where it was, /backoffice/pipeline on the api's origin —
// the machine room, when a run's own log is what is wanted; its basic-auth credentials are still
// the only wall there, and none of them reaches this file.
const router = express.Router();

// core's dials, mirrored at their defaults (the env overrides live with the pipeline container,
// core/secrets/pipeline.env*): an error row that has spent its tries is the report's business,
// a pass that ran a day ago is a source pass due, and a text longer than the conversion limit
// cannot be paid in one answer (the chunked half of the workload is not built yet).
const FAILED_ATTEMPTS = 3; // INSPECTION_MAX_ATTEMPTS and its siblings
const AKN_MAX_CHARS = 40_000; // AKN_MAX_CHARS
const ENRICHMENT_STALE = 2 * 60 * 60 * 1000; // the enrichment DAG ticks */15 (core/pipeline/dags/enrichment.yaml)
const SOURCE_STALE = 26 * 60 * 60 * 1000; // the sgg.gov.ma DAG runs once a day at 04:00, with slack
const RECENT = 7 * 24 * 60 * 60 * 1000; // how far back a provider's failures are still worth a look
const STUCK_BATCH = 60 * 60 * 1000; // the age at which core itself calls an interrupted submitting batch stuck

// One enricher stage of the pipeline, as the corpus rows it owns tell it. The buckets are disjoint
// and total is their sum, so the page can stack them into one bar; `states` carries core's own
// state words besides, for the tooltips' detail.
interface Stage {
    queue: number; // picked up on the next pass: ready, not tried out
    awaiting: number; // of the queue, the requests sitting in a provider's batches
    held: number; // parked: an earlier stage has not reached them yet (or a vision read is owed)
    failed: number; // error with the try budget spent — the rows to look at
    done: number; // work that left the stage: "ok" and the states settled in
    total: number; // queue + held + failed + done
    states: Record<string, number>;
    last: Date | null; // when the stage last finished a piece of work
    stale: boolean; // queue not empty, nothing in flight, nothing finished inside the window
    failures: { count: number; message: string | null; subjects: string[] }[];
}

// groupBy(["<column>"]) rows turned into { value: count }, core's own state words kept.
function count(
    rows: (Record<string, unknown> & { _count: { _all: number } })[],
    column: string,
): Record<string, number> {
    const states: Record<string, number> = {};
    for (const row of rows) states[String(row[column] ?? "unset")] = row._count._all;
    return states;
}

const counted = (states: Record<string, number>, keys: string[]): number => keys.reduce((total, key) => total + (states[key] ?? 0), 0);

// A stage's buckets from its pieces; `window` is how old `last` may be while the queue stands
// before the stage is called stale — a queue that is not being worked on is the report's reason
// to exist. A stage waiting on a provider's batches is not stale: the answer is still owed.
function stage(pieces: {
    queue: number;
    awaiting?: number;
    held: number;
    failed: number;
    done: number;
    states: Record<string, number>;
    last: Date | null;
    window: number;
}): Stage {
    return {
        queue: pieces.queue,
        awaiting: pieces.awaiting ?? 0,
        held: pieces.held,
        failed: pieces.failed,
        done: pieces.done,
        total: pieces.queue + pieces.held + pieces.failed + pieces.done,
        states: pieces.states,
        last: pieces.last,
        stale:
            pieces.queue > 0 &&
            !pieces.awaiting &&
            (!pieces.last || Date.now() - pieces.last.getTime() > pieces.window),
        failures: [],
    };
}

// Failed rows into the report's failure list: grouped by message, largest first, each group
// keeping a few example subjects for the page to link to (core caps messages at 200 characters).
function failureGroups(
    groups: { message: string | null; count: number }[],
    samples: { message: string | null; subject: string }[],
): Stage["failures"] {
    const examples = samples.reduce((acc, sample) => {
        const kept = acc.get(sample.message) ?? [];
        if (kept.length < 3) kept.push(sample.subject);
        return acc.set(sample.message, kept);
    }, new Map<string | null, string[]>());
    return groups
        .map((group) => ({ ...group, subjects: examples.get(group.message) ?? [] }))
        .sort((left, right) => right.count - left.count)
        .slice(0, 5);
}

// What one stage finished, hour by hour over the last week: the throughput the corpus itself
// records, one "when the work on it ended" stamp a row — no writer needed, no snapshot kept.
// The flow view of the pipeline page animates its graph from these buckets; `hourly` is oldest
// first, `lastDay`/`previousDay` how the latest two days shake out of the same array.
const HOURS = 7 * 24;

// The bucketed finished work of one column: date_trunc is postgres' own; `extra` is WHERE's tail
// (texts counts only rows whose state leaves the pipeline, and skips the seed's one-time imports
// the way core re-extracts them — `updatedAt` newer than their `seededAt`; acts and companions
// never pass the seed's rows through the stage at all, so a plain NULL test says `ours`).
async function throughput(table: string, column: string, extra = ""): Promise<number[]> {
    const since = new Date(Date.now() - HOURS * 60 * 60 * 1000);
    const rows = await database.$queryRawUnsafe<{ bucket: Date; finished: number }[]>(
        `SELECT date_trunc('hour', "${column}") AS bucket, count(*)::int AS finished FROM "${table}" ` +
            `WHERE "${column}" >= $1 ${extra} GROUP BY 1`,
        since,
    );
    const hours = new Array<number>(HOURS).fill(0);
    for (const row of rows) {
        const index = Math.floor((row.bucket.getTime() - since.getTime()) / 3_600_000);
        if (index >= 0 && index < HOURS) hours[index] = row.finished;
    }
    return hours;
}

const pace = (hourly: number[]) => ({
    hourly,
    lastDay: hourly.slice(-24).reduce((total, count) => total + count, 0),
    previousDay: hourly.slice(-48, -24).reduce((total, count) => total + count, 0),
});

router.get(
    "/",
    handler(async (_request, response) => {
        const at = Date.now();

        // The source DAG (core/pipeline/dags/sgg.gov.ma.yaml): the listing pass reconciles
        // sgg.gov.ma with the stored issues (`changed` flags await review), then the archive
        // pass stores the PDFs. Every issue moves seenAt on each pass, so its max is when the
        // source last looked; `waiting` issues have no PDF in R2 yet — the archive step's own
        // queue, as the inspection stage parked it.
        const [issues, changed, changedExamples, awaitingPdf, issueAges] = await Promise.all([
            database.issue.count(),
            database.issue.count({ where: { changedAt: { not: null } } }),
            database.issue.findMany({
                where: { changedAt: { not: null } },
                orderBy: { changedAt: "desc" },
                take: 4,
                select: { language: true, number: true },
            }),
            database.issue.count({ where: { inspectionState: "waiting" } }),
            database.issue.aggregate({ _max: { seenAt: true, inspectedAt: true, readAt: true, indexedAt: true, locatedAt: true } }),
        ]);

        // The issue-level enrichers, one block each: [state groups, queue, failed rows, failure
        // groups, failure samples]. The queue is read the way the enricher reads it itself —
        // only issues the earlier stages have readied, error rows counting while attempts are
        // left. `settled` holds the states a pass ends in that leave the queue for good (`none`:
        // the issue has no table of contents; `partial`: located, some entries flagged; the
        // index's `review`: stored under a source's flag) — their remainders are review work the
        // flags queue already holds, so their work is done; `waiting` and not-yet-reached rows
        // land in `held`.
        const settled = { inspection: ["ok"], reading: ["ok"], index: ["ok", "none", "review"], location: ["ok", "partial"] };
        const [inspection, reading, index, location] = await Promise.all([
            Promise.all([
                database.issue.groupBy({ by: ["inspectionState"], _count: { _all: true } }),
                database.issue.count({
                    where: { OR: [{ inspectionState: "pending" }, { inspectionState: "error", inspectionAttempts: { lt: FAILED_ATTEMPTS } }] },
                }),
                database.issue.count({ where: { inspectionState: "error", inspectionAttempts: { gte: FAILED_ATTEMPTS } } }),
                database.issue.groupBy({
                    by: ["inspectionError"],
                    where: { inspectionState: "error", inspectionAttempts: { gte: FAILED_ATTEMPTS } },
                    _count: { _all: true },
                }),
                database.issue.findMany({
                    where: { inspectionState: "error", inspectionAttempts: { gte: FAILED_ATTEMPTS } },
                    orderBy: { inspectionAttempts: "desc" },
                    take: 96,
                    select: { language: true, number: true, inspectionError: true },
                }),
            ]),
            Promise.all([
                database.issue.groupBy({ by: ["readingState"], _count: { _all: true } }),
                database.issue.count({
                    where: { inspectionState: "ok", OR: [{ readingState: "pending" }, { readingState: "error", readingAttempts: { lt: FAILED_ATTEMPTS } }] },
                }),
                database.issue.count({ where: { readingState: "error", readingAttempts: { gte: FAILED_ATTEMPTS } } }),
                database.issue.groupBy({
                    by: ["readingError"],
                    where: { readingState: "error", readingAttempts: { gte: FAILED_ATTEMPTS } },
                    _count: { _all: true },
                }),
                database.issue.findMany({
                    where: { readingState: "error", readingAttempts: { gte: FAILED_ATTEMPTS } },
                    orderBy: { readingAttempts: "desc" },
                    take: 96,
                    select: { language: true, number: true, readingError: true },
                }),
            ]),
            Promise.all([
                database.issue.groupBy({ by: ["indexState"], _count: { _all: true } }),
                database.issue.count({
                    where: { inspectionState: "ok", OR: [{ indexState: "pending" }, { indexState: "error", indexAttempts: { lt: FAILED_ATTEMPTS } }] },
                }),
                database.issue.count({ where: { indexState: "error", indexAttempts: { gte: FAILED_ATTEMPTS } } }),
                database.issue.groupBy({
                    by: ["indexError"],
                    where: { indexState: "error", indexAttempts: { gte: FAILED_ATTEMPTS } },
                    _count: { _all: true },
                }),
                database.issue.findMany({
                    where: { indexState: "error", indexAttempts: { gte: FAILED_ATTEMPTS } },
                    orderBy: { indexAttempts: "desc" },
                    take: 96,
                    select: { language: true, number: true, indexError: true },
                }),
            ]),
            Promise.all([
                database.issue.groupBy({ by: ["locationState"], _count: { _all: true } }),
                database.issue.count({
                    where: {
                        indexState: { in: ["ok", "review"] },
                        readingState: "ok",
                        OR: [{ locationState: "pending" }, { locationState: "error", locationAttempts: { lt: FAILED_ATTEMPTS } }],
                    },
                }),
                database.issue.count({ where: { locationState: "error", locationAttempts: { gte: FAILED_ATTEMPTS } } }),
                database.issue.groupBy({
                    by: ["locationError"],
                    where: { locationState: "error", locationAttempts: { gte: FAILED_ATTEMPTS } },
                    _count: { _all: true },
                }),
                database.issue.findMany({
                    where: { locationState: "error", locationAttempts: { gte: FAILED_ATTEMPTS } },
                    orderBy: { locationAttempts: "desc" },
                    take: 96,
                    select: { language: true, number: true, locationError: true },
                }),
            ]),
        ]);

        // Each issue stage's buckets from its block; the whole issue corpus is each one's reach.
        const issueStage = (id: "inspection" | "reading" | "index" | "location", block: unknown[]) => {
            const [byState, queue, failed, groups, samples] = block as unknown as [
                (Record<string, unknown> & { _count: { _all: number } })[],
                number,
                number,
                (Record<string, unknown> & { _count: { _all: number } })[],
                (Record<string, unknown> & { language: string; number: string })[],
            ];
            const states = count(byState, `${id}State`);
            const done = counted(states, settled[id]);
            const row = stage({
                queue,
                held: issues - queue - failed - done,
                failed,
                done,
                states,
                last: (issueAges._max as Record<string, Date | null>)[
                    { inspection: "inspectedAt", reading: "readAt", index: "indexedAt", location: "locatedAt" }[id]
                ] ?? null,
                window: ENRICHMENT_STALE,
            });
            row.failures = failureGroups(
                groups.map((group) => ({ message: group[`${id}Error`] as string | null, count: group._count._all })),
                samples.map((sample) => ({
                    message: sample[`${id}Error`] as string | null,
                    subject: `${sample.language}/${sample.number}`,
                })),
            );
            return row;
        };

        // The texts stage (core/enrichers/texts.ts): Text.state, `pending` split by whether the
        // location stage confirmed where the text starts — only located rows are its queue;
        // `needs-vision` waits for a paid reading (its start page is an image), on demand.
        const [textGroups, textQueue, textUnlocated, textAges, textErrors, textErrorSamples] = await Promise.all([
            database.text.groupBy({ by: ["state"], _count: { _all: true } }),
            database.text.count({ where: { state: "pending", pdfStart: { not: null } } }),
            database.text.count({ where: { state: "pending", pdfStart: null } }),
            database.text.aggregate({ where: { state: { in: ["ok", "review", "needs-vision", "error"] } }, _max: { updatedAt: true } }),
            database.text.groupBy({ by: ["error"], where: { state: "error" }, _count: { _all: true } }),
            database.text.findMany({
                where: { state: "error" },
                orderBy: { attempts: "desc" },
                take: 96,
                select: { language: true, number: true, position: true, error: true },
            }),
        ]);
        const textStates = count(textGroups, "state");
        const texts = stage({
            queue: textQueue,
            held: textUnlocated + (textStates["needs-vision"] ?? 0),
            failed: textStates["error"] ?? 0,
            done: (textStates["ok"] ?? 0) + (textStates["review"] ?? 0),
            states: textStates,
            last: textAges._max.updatedAt,
            window: ENRICHMENT_STALE,
        });
        texts.failures = failureGroups(
            textErrors.map((group) => ({ message: group.error, count: group._count._all })),
            textErrorSamples.map((sample) => ({ message: sample.error, subject: `${sample.language}/${sample.number}#${sample.position}` })),
        );

        // The paid stages hold their queues as absences — a text with no act (enrichers/akn.ts),
        // an act with no companion (enrichers/rules.ts) — so both count their queue over the
        // texts/acts tables. A body over the conversion limit parks (one answer cannot hold it);
        // a stored act the gate refused is this stage's failure (a model's conversion, or the
        // seed imports', judged as digits.solutions left them). What is in flight is in a
        // provider's batches, in the model tables core documents (services/models); what a
        // provider errored this week is still to look at.
        const recent = new Date(at - RECENT);
        const stuck = new Date(at - STUCK_BATCH);
        const [
            actsValid,
            actsInvalid,
            actsBySchema,
            invalidSamples,
            aknCandidates,
            aknOverlong,
            aknAwaiting,
            aknAges,
            ruleCompanions,
            rulesQueue,
            rulesAwaiting,
            rulesAges,
            itemErrors,
            itemErrorSamples,
            sweepAges,
            edges,
            resolved,
        ] = await Promise.all([
            database.aknDocument.count({ where: { valid: true } }),
            database.aknDocument.count({ where: { valid: false } }),
            database.aknDocument.groupBy({ by: ["schemaError"], where: { valid: false }, _count: { _all: true } }),
            database.aknDocument.findMany({
                where: { valid: false },
                orderBy: { updatedAt: "desc" },
                take: 96,
                select: { language: true, number: true, position: true, schemaError: true },
            }),
            database.text.count({ where: { state: "ok", chars: { not: null }, AknDocument: null } }),
            database.text.count({ where: { state: "ok", AknDocument: null, AND: [{ chars: { not: null } }, { chars: { gt: AKN_MAX_CHARS } }] } }),
            database.modelBatchItem.count({ where: { purpose: "akn", state: "submitted" } }),
            database.aknDocument.aggregate({ _max: { updatedAt: true } }),
            database.ruleDocument.count(),
            database.aknDocument.count({ where: { Rules: null } }),
            database.modelBatchItem.count({ where: { purpose: "rules", state: "submitted" } }),
            database.ruleDocument.aggregate({ _max: { updatedAt: true } }),
            database.modelBatchItem.groupBy({
                by: ["purpose", "error"],
                where: { state: "errored", updatedAt: { gte: recent } },
                _count: { _all: true },
            }),
            database.modelBatchItem.findMany({
                where: { state: "errored", updatedAt: { gte: recent } },
                orderBy: { updatedAt: "desc" },
                take: 96,
                select: { purpose: true, subject: true, error: true },
            }),
            database.ref.aggregate({ _max: { createdAt: true } }),
            database.ref.count(),
            database.ref.count({ where: { resolvedLanguage: { not: null } } }),
        ]);
        const akn = stage({
            queue: aknCandidates - aknOverlong,
            awaiting: aknAwaiting,
            held: aknOverlong,
            failed: actsInvalid,
            done: actsValid,
            states: { valid: actsValid, invalid: actsInvalid },
            last: aknAges._max.updatedAt,
            window: ENRICHMENT_STALE,
        });
        akn.failures = failureGroups(
            actsBySchema.map((group) => ({ message: group.schemaError, count: group._count._all })),
            invalidSamples.map((sample) => ({ message: sample.schemaError, subject: `${sample.language}/${sample.number}#${sample.position}` })),
        );
        const rules = stage({
            queue: rulesQueue,
            awaiting: rulesAwaiting,
            held: 0,
            failed: 0,
            done: ruleCompanions,
            states: {},
            last: rulesAges._max.updatedAt,
            window: ENRICHMENT_STALE,
        });
        // A provider's errored batch items belong to the paid stage that sent them: a request
        // that failed its tries never converts, and its subject stays in the queue with nothing
        // left to trigger it — precisely a thing to look at.
        const withItemErrors = (row: Stage, purpose: string) => {
            const merged = failureGroups(
                itemErrors.filter((group) => group.purpose === purpose).map((group) => ({ message: group.error, count: group._count._all })),
                itemErrorSamples.filter((sample) => sample.purpose === purpose).map((sample) => ({ message: sample.error, subject: sample.subject })),
            );
            row.failures = [...row.failures, ...merged].sort((left, right) => right.count - left.count).slice(0, 5);
        };
        withItemErrors(akn, "akn");
        withItemErrors(rules, "rules");

        // The queues core shares with the back office itself: the review stage's pending
        // decisions, and the flags the stages raised that wait for a person; plus the providers'
        // own states — a provider that refused to bill pauses its stages (services/models) while
        // the ModelPause row stands, the plainest block there is.
        const [decisions, openFlags, waitingItems, skippedItems, stuckBatches, failedBatches, pauses, calls, spent] = await Promise.all([
            database.flagDecision.count(),
            database.flag.groupBy({ by: ["severity"], where: { state: "open" }, _count: { _all: true } }),
            database.modelBatchItem.count({ where: { state: "submitted" } }),
            database.modelBatchItem.count({ where: { state: "skipped", updatedAt: { gte: recent } } }),
            database.modelBatch.findMany({
                where: { state: "submitting", createdAt: { lt: stuck } },
                select: { id: true, provider: true, purpose: true, items: true, createdAt: true },
            }),
            database.modelBatch.findMany({
                where: { state: "failed" },
                orderBy: { createdAt: "desc" },
                take: 6,
                select: { id: true, provider: true, purpose: true, items: true, error: true, createdAt: true, endedAt: true },
            }),
            database.modelPause.findMany({ select: { provider: true, reason: true, since: true, probes: true, lastProbeAt: true } }),
            database.modelCall.count(),
            database.modelCall.aggregate({ _sum: { costUsd: true } }),
        ]);

        // The throughput, straight from core's stamps: the stages whose work the corpus dates —
        // the archive pass and the review stage leave none (a PDF stores no state, an applied
        // decision deletes itself), so they carry no flow; the graph shows their backlog only.
        const [listingHours, inspectionHours, readingHours, indexHours, locationHours, textsHours, aknHours, rulesHours, refsHours] = await Promise.all([
            throughput("Issue", "createdAt"),
            throughput("Issue", "inspectedAt"),
            throughput("Issue", "readAt"),
            throughput("Issue", "indexedAt"),
            throughput("Issue", "locatedAt"),
            throughput("Text", "updatedAt", "AND state IN ('ok', 'review', 'needs-vision', 'error') AND (\"seededAt\" IS NULL OR \"updatedAt\" > \"seededAt\")"),
            throughput("AknDocument", "createdAt", "AND \"seededAt\" IS NULL"),
            throughput("RuleDocument", "createdAt", "AND \"seededAt\" IS NULL"),
            throughput("Ref", "createdAt"),
        ]);

        // The report, in the pipeline's own flow: the source DAG, then the enrichment stages,
        // then the passes that sweep what the enrichment produced.
        response.type("application/json; charset=utf-8").send(
            JSON.stringify({
                at: new Date(at).toISOString(),
                source: {
                    issues,
                    changed,
                    examples: changedExamples.map((example) => `${example.language}/${example.number}`),
                    awaiting: awaitingPdf,
                    last: issueAges._max.seenAt,
                    stale: issues > 0 && (!issueAges._max.seenAt || at - issueAges._max.seenAt.getTime() > SOURCE_STALE),
                },
                stages: {
                    inspection: issueStage("inspection", inspection),
                    reading: issueStage("reading", reading),
                    index: issueStage("index", index),
                    location: issueStage("location", location),
                    texts,
                    akn,
                    rules,
                },
                // The refs pass sweeps every stored act on each tick and rewrites only what
                // changed, so it has no queue of its own: the corpus' edges are what it left.
                refs: { acts: actsValid + actsInvalid, edges, resolved, last: sweepAges._max.createdAt },
                review: { queue: decisions },
                batches: { waiting: waitingItems, skipped: skippedItems, stuck: stuckBatches, failed: failedBatches },
                pauses,
                flags: Object.fromEntries(openFlags.map((group) => [group.severity, group._count._all] as const)),
                models: { calls, spentUsd: Number((Number(spent._sum.costUsd ?? 0)).toFixed(2)) },
                flow: {
                    hours: HOURS,
                    stages: {
                        listing: pace(listingHours),
                        inspection: pace(inspectionHours),
                        reading: pace(readingHours),
                        index: pace(indexHours),
                        location: pace(locationHours),
                        texts: pace(textsHours),
                        akn: pace(aknHours),
                        rules: pace(rulesHours),
                        refs: pace(refsHours),
                    },
                },
            }),
        );
    }),
);

export default router;
