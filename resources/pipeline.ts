import express from "express";
import database from "../services/database";
import { handler } from "./jsonapi";
// The stages the report renders, declared by core with the pipeline itself: each entry's numbers
// are SQL over core's own tables, so a stage a PR lands declares itself there once and appears —
// verdict, graph, cards, worklist — without this file changing.
import { ARTIFACTS, REPORTS, STEP_LEDGERS } from "../core/services/stage/report";
// The DAGs themselves, parsed from core/pipeline/dags at request time: the pipelines overview
// lists every DAG and step the YAML holds, so a DAG a PR adds — or a step added to one — appears
// without this file changing. Counts come from STEP_LEDGERS where the report can read them.
import { dags } from "../core/services/stage/dags";

// The pipeline's report: the corpus database read back as core's stages leave it — the answer to
// "did it progress, where is it blocked, what needs our eye", without opening Dagu. Progress and
// failure are durable under core's own words (Issue.inspectionState, Text.state, the paid-call
// ledgers), so the whole report is one read of them; Dagu, which only starts the stages and
// records their exit codes, does not know most of it. Freshness (`last`, `stale`) is the
// pipeline's heart rate: the enrichment DAG ticks every 15 minutes, so a stage whose queue is not
// empty, with nothing in flight, and which finished nothing inside the window is not moving.
//
// A purpose-built document, deliberately not JSON:API and out of openapi.yaml (like the coverage
// tracker whose place it takes — that one counted; this one reads): the api's contract is the
// corpus; this is the operators' doc, rendered by the backoffice's pipeline page
// (features/backoffice/pipeline) behind the same Guard as the rest of the backoffice, like the
// flags it serves. Dagu's own UI stays where it was, /backoffice/pipeline on the api's origin —
// the machine room; its basic-auth credentials are still the only wall there, and none of them
// reaches this file.
const router = express.Router();

// The report's windows (the env dials they mirror live with the pipeline container,
// core/secrets/pipeline.env*): the enrichment DAG ticks */15 (the sgg.gov.ma DAG once a day),
// and a provider's failures are worth a look for a week.
const ENRICHMENT_STALE = 2 * 60 * 60 * 1000;
const SOURCE_STALE = 26 * 60 * 60 * 1000;
const RECENT = 7 * 24 * 60 * 60 * 1000;
const STUCK_BATCH = 60 * 60 * 1000; // the age at which core itself calls an interrupted submitting batch stuck

// One stage as its declaration is assembled. The buckets are disjoint and total is their sum, so
// the page stacks them into one bar; `states` carries core's own state words besides, for the
// tooltips' detail.
interface Stage {
    id: string;
    name: string; // core's English word (the application's i18n overrides: backoffice.pipeline.stages.<id>)
    describe: string | null;
    depends: string[]; // the stages whose output this one queues behind: the graph's edges
    loop: boolean; // fed through the flagged feedback: its edges draw as the dashed loop
    label: string; // what the number the stage carries is (backoffice.pipeline.flow.labels.<label>)
    batchPurpose: string | null; // the batch purpose whose failed items join this stage's worklist
    dag: string; // the DAG the step runs in (core/pipeline/dags/<dag>.yaml)
    discovered: boolean; // read off the DAG alone (no declaration): the graph draws it in its DAG's own lane
    queue: number;
    awaiting: number;
    held: number;
    failed: number;
    done: number;
    total: number;
    states: Record<string, number>;
    headline: number; // the number the graph's node carries (an enricher's backlog: queue + awaiting)
    last: Date | null;
    stale: boolean; // queue not empty, nothing in flight, nothing finished inside the window
    extras: Record<string, number>;
    failures: { count: number; message: string | null; subjects: string[] }[];
}

// One value out of a declaration's SQL, aliased the way core writes it (… AS value).
async function integer(sql: string): Promise<number> {
    const rows = await database.$queryRawUnsafe<{ value: number | null }[]>(sql);
    return Number(rows[0]?.value ?? 0);
}

// One date out of a declaration's SQL (SELECT max(<stamp>) AS value), null until the stage worked.
async function moment(sql: string): Promise<Date | null> {
    const rows = await database.$queryRawUnsafe<{ value: Date | null }[]>(sql);
    return rows[0]?.value ?? null;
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
// `hourly` is oldest first, `lastDay`/`previousDay` how the latest two days shake out of it.
const HOURS = 7 * 24;

async function throughput(flow: { table: string; column: string; tail?: string }): Promise<number[]> {
    const since = new Date(Date.now() - HOURS * 60 * 60 * 1000);
    const rows = await database.$queryRawUnsafe<{ bucket: Date; finished: number }[]>(
        `SELECT date_trunc('hour', ${flow.column}) AS bucket, count(*)::int AS finished FROM ${flow.table} ` +
            `WHERE ${flow.column} >= $1 ${flow.tail ?? ""} GROUP BY 1`,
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

        // The source DAG's own card, beside the stages the declaration provides: every issue
        // moves seenAt on each pass, so its max is when the source last looked, and `changed`
        // flags await review.
        const [issues, changed, changedExamples, awaitingPdf, seen] = await Promise.all([
            database.issue.count(),
            database.issue.count({ where: { changedAt: { not: null } } }),
            database.issue.findMany({
                where: { changedAt: { not: null } },
                orderBy: { changedAt: "desc" },
                take: 4,
                select: { language: true, number: true },
            }),
            database.issue.count({ where: { inspectionState: "waiting" } }),
            database.issue.aggregate({ _max: { seenAt: true } }),
        ]);

        // A provider's errored batch items belong to the paid stage that sent them: a request
        // that failed its tries never converts, and its subject stays in the queue with nothing
        // left to trigger it — precisely a thing to look at.
        const recent = new Date(at - RECENT);
        const [itemErrors, itemErrorSamples] = await Promise.all([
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
        ]);

        // The stages, exactly as core declares them (core/services/stage/report.ts): every
        // declaration is its own ledgers, and this assembles them the one way for all. Held
        // derives from the declared total (everything owned minus picked, spent and settled)
        // unless the stage declares its own parked rows; total falls back to the buckets' sum.
        const flows: { hourly: number[] | null }[] = [];
        const stages = await Promise.all(
            REPORTS.map(async (declaration): Promise<Stage> => {
                const ledger = declaration.ledger;
                const [
                    queue,
                    awaiting,
                    held,
                    failed,
                    done,
                    total,
                    headline,
                    last,
                    statesRows,
                    extras,
                    groups,
                    samples,
                    hourly,
                ] = await Promise.all([
                    ledger.queue ? integer(ledger.queue) : Promise.resolve(0),
                    ledger.awaiting ? integer(ledger.awaiting) : Promise.resolve(0),
                    ledger.held ? integer(ledger.held) : Promise.resolve(0),
                    ledger.failed ? integer(ledger.failed) : Promise.resolve(0),
                    ledger.done ? integer(ledger.done) : Promise.resolve(0),
                    ledger.total ? integer(ledger.total) : Promise.resolve(0),
                    ledger.headline ? integer(ledger.headline) : Promise.resolve(0),
                    ledger.last ? moment(ledger.last) : Promise.resolve(null),
                    ledger.states
                        ? database.$queryRawUnsafe<{ state: string | null; count: number }[]>(
                              `SELECT ${ledger.states.column} AS state, count(*)::int AS count FROM ${ledger.states.table} GROUP BY 1`,
                          )
                        : Promise.resolve([]),
                    Promise.all(
                        Object.entries(ledger.extras ?? {}).map(async ([key, sql]) => [key, await integer(sql)] as const),
                    ),
                    ledger.failures
                        ? database.$queryRawUnsafe<{ message: string | null; count: number }[]>(ledger.failures.groups)
                        : Promise.resolve([]),
                    ledger.failures
                        ? database.$queryRawUnsafe<{ message: string | null; subject: string }[]>(ledger.failures.samples)
                        : Promise.resolve([]),
                    ledger.flow ? throughput(ledger.flow) : Promise.resolve(null),
                ]);

                const states: Record<string, number> = {};
                for (const row of statesRows) states[row.state ?? "unset"] = row.count;
                const derivedHeld = held || (ledger.total ? total - queue - failed - done : 0);
                const stage: Stage = {
                    id: declaration.id,
                    name: declaration.name,
                    describe: declaration.describe ?? null,
                    depends: declaration.depends,
                    loop: declaration.loop ?? false,
                    label: declaration.label,
                    batchPurpose: declaration.batchPurpose ?? null,
                    dag: declaration.dag,
                    discovered: false,
                    queue,
                    awaiting,
                    held: derivedHeld,
                    failed,
                    done,
                    total: ledger.total ? total : queue + derivedHeld + failed + done,
                    states,
                    // An enricher's number is its standing backlog; a tally stage declares its own.
                    headline: ledger.headline ? headline : declaration.label === "remaining" ? queue + awaiting : 0,
                    last,
                    stale:
                        queue > 0 &&
                        !awaiting &&
                        (!last || Date.now() - last.getTime() > ENRICHMENT_STALE),
                    extras: Object.fromEntries(extras),
                    failures: failureGroups(
                        groups.map((group) => ({ message: group.message, count: group.count })),
                        samples.map((sample) => ({ message: sample.message, subject: sample.subject })),
                    ),
                };
                if (declaration.batchPurpose) {
                    const merged = failureGroups(
                        itemErrors.filter((group) => group.purpose === declaration.batchPurpose).map((group) => ({ message: group.error, count: group._count._all })),
                        itemErrorSamples.filter((sample) => sample.purpose === declaration.batchPurpose).map((sample) => ({ message: sample.error, subject: sample.subject })),
                    );
                    stage.failures = [...stage.failures, ...merged].sort((left, right) => right.count - left.count).slice(0, 5);
                }
                flows[REPORTS.indexOf(declaration)] = { hourly };
                return stage;
            }),
        );

        // The providers' own states and the ledgers the report keeps beside the stages: a provider
        // that refused to bill pauses its stages (services/models) while the ModelPause row
        // stands — the plainest block there is — and the flags wait for a person.
        const [openFlags, waitingItems, skippedItems, stuckBatches, failedBatches, pauses, calls, spent] = await Promise.all([
            database.flag.groupBy({ by: ["severity"], where: { state: "open" }, _count: { _all: true } }),
            database.modelBatchItem.count({ where: { state: "submitted" } }),
            database.modelBatchItem.count({ where: { state: "skipped", updatedAt: { gte: recent } } }),
            database.modelBatch.findMany({
                where: { state: "submitting", createdAt: { lt: new Date(at - STUCK_BATCH) } },
                select: { id: true, provider: true, purpose: true, items: true, createdAt: true },
            }),
            database.modelBatch.findMany({
                where: { state: "failed" },
                orderBy: { createdAt: "desc" },
                take: 6,
                select: { id: true, provider: true, purpose: true, items: true, error: true, createdAt: true },
            }),
            database.modelPause.findMany({ select: { provider: true, reason: true, since: true, probes: true, lastProbeAt: true } }),
            database.modelCall.count(),
            database.modelCall.aggregate({ _sum: { costUsd: true } }),
        ]);

        // The pipelines overview, straight from the DAGs (core/pipeline/dags, through dags()): every
        // DAG and every step the YAML lists, each step's count and last run where STEP_LEDGERS can
        // read one from core's tables. A DAG the team adds — or a step added to one — is here on the
        // next read with no edit to this file; a declaration only gives it its number.
        // The DAG steps no declaration claims, read off the YAML alone, become stages of their own
        // (id "<dag>/<step>", since every source DAG has its own listing and archive): the graph
        // draws each DAG's in a lane of its own under the curated flow, edges from the DAG's own
        // `depends`, the number and the throughput from STEP_LEDGERS when it has them. A DAG a PR
        // adds is in the graph on the next read; a declaration in REPORTS only moves it into the flow.
        const declared = new Set(REPORTS.map((declaration) => `${declaration.dag}:${declaration.id}`));
        const parsed = dags();
        const discovered = await Promise.all(
            parsed.flatMap((dag) =>
                dag.steps
                    .filter((step) => !declared.has(`${dag.id}:${step.id}`))
                    .map(async (step): Promise<{ stage: Stage; hourly: number[] | null }> => {
                        const ledger = STEP_LEDGERS[`${dag.id}:${step.id}`];
                        const [count, last, hourly] = await Promise.all([
                            ledger ? integer(ledger.count) : Promise.resolve(0),
                            ledger ? moment(ledger.last) : Promise.resolve(null),
                            ledger?.flow ? throughput(ledger.flow) : Promise.resolve(null),
                        ]);
                        // A step it waits on is a declared stage (its bare id) or a step of the same lane.
                        const linked = (id: string) => (declared.has(`${dag.id}:${id}`) ? id : `${dag.id}/${id}`);
                        return {
                            hourly,
                            stage: {
                                id: `${dag.id}/${step.id}`,
                                name: step.id,
                                describe: step.description,
                                depends: step.depends.map(linked),
                                loop: false,
                                label: ledger ? "rows" : "uncounted",
                                batchPurpose: null,
                                dag: dag.id,
                                discovered: true,
                                queue: 0,
                                awaiting: 0,
                                held: 0,
                                failed: 0,
                                done: count,
                                total: count,
                                states: {},
                                headline: count,
                                last,
                                stale: false,
                                extras: {},
                                failures: [],
                            },
                        };
                    }),
            ),
        );

        // The report in prose: each artifact core declares (ARTIFACTS), its figures read the one way.
        const artifacts = await Promise.all(
            ARTIFACTS.map(async (artifact) => ({
                id: artifact.id,
                name: artifact.name,
                where: artifact.where,
                madeBy: artifact.madeBy,
                story: artifact.story,
                figures: Object.fromEntries(
                    await Promise.all(Object.entries(artifact.figures).map(async ([key, sql]) => [key, await integer(sql)] as const)),
                ),
            })),
        );

        const pipelines = await Promise.all(
            parsed.map(async (dag) => ({
                id: dag.id,
                description: dag.description,
                schedule: dag.schedule,
                steps: await Promise.all(
                    dag.steps.map(async (step) => {
                        const ledger = STEP_LEDGERS[`${dag.id}:${step.id}`];
                        const [count, last] = ledger ? await Promise.all([integer(ledger.count), moment(ledger.last)]) : [null, null];
                        return { id: step.id, description: step.description, depends: step.depends, count, last };
                    }),
                ),
            })),
        );

        response.type("application/json; charset=utf-8").send(
            JSON.stringify({
                at: new Date(at).toISOString(),
                source: {
                    issues,
                    changed,
                    examples: changedExamples.map((example) => `${example.language}/${example.number}`),
                    awaiting: awaitingPdf,
                    last: seen._max.seenAt,
                    stale: issues > 0 && (!seen._max.seenAt || at - seen._max.seenAt.getTime() > SOURCE_STALE),
                },
                // The report, in core's declaration order — the pages read top to bottom.
                stages: Object.fromEntries([...stages, ...discovered.map((entry) => entry.stage)].map((stage) => [stage.id, stage])),
                // The corpus artifact by artifact, in prose — the page's opening section.
                artifacts,
                // Every DAG and step, discovered from the YAML — the pipelines overview.
                pipelines,
                batches: { waiting: waitingItems, skipped: skippedItems, stuck: stuckBatches, failed: failedBatches },
                pauses,
                flags: Object.fromEntries(openFlags.map((group) => [group.severity, group._count._all])),
                models: { calls, spentUsd: Number((Number(spent._sum.costUsd ?? 0)).toFixed(2)) },
                flow: {
                    hours: HOURS,
                    stages: Object.fromEntries([
                        ...REPORTS.flatMap((declaration, index) => {
                            const { hourly } = flows[index] ?? {};
                            return hourly ? [[declaration.id, pace(hourly)] as const] : [];
                        }),
                        ...discovered.flatMap((entry) => (entry.hourly ? [[entry.stage.id, pace(entry.hourly)] as const] : [])),
                    ]),
                },
            }),
        );
    }),
);

export default router;
