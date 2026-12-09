// The report /pipeline hands over (dates as ISO strings, as they travel), shared by the pipeline
// page and its graph view. The stages are as many as core declares (core/services/stage/report.ts,
// read by resources/pipeline.ts): the record carries them in that order — the pipeline's own flow —
// and every value the page shows is in the stage row, so a stage a PR adds appears whole.
export interface Stage {
    id: string;
    name: string; // core's English word, shown when the locale has none for the stage
    describe: string | null;
    depends: string[]; // the stages whose output this one queues behind: the graph's edges
    loop: boolean; // fed through the flagged feedback: its edges draw as the dashed loop
    label: "issues" | "awaiting" | "remaining" | "edges" | "decisions" | "rows" | "uncounted";
    batchPurpose: string | null;
    dag: string; // the DAG the step runs in (core/pipeline/dags/<dag>.yaml)
    discovered: boolean; // read off the DAG alone, no declaration: the graph draws it in its DAG's lane
    queue: number; // picked up on the next pass
    awaiting: number; // of the queue, the requests sitting in a provider's batches
    held: number; // parked: an earlier stage has not reached them yet
    failed: number; // error with the try budget spent — the rows to look at
    done: number;
    total: number;
    states: Record<string, number>;
    headline: number; // the number the graph's node carries
    last: string | null; // when the stage last finished a piece of work
    stale: boolean;
    extras: Record<string, number>;
    failures: { count: number; message: string | null; subjects: string[] }[];
}

// What one stage finished, hour by hour over the last week: `hourly` oldest first, one bucket an
// hour; the two day-sums shake out of the same array. Only the corpus-dated stages have one —
// the archive pass and the review stage leave no timestamp behind.
export interface Throughput {
    hourly: number[];
    lastDay: number;
    previousDay: number;
}

// One DAG as the report reads it from its YAML (core/pipeline/dags, via core/services/stage/dags.ts):
// every step the file lists, each with its count and last run where the report can read them. A DAG
// a PR adds appears here on its own — the overview is driven by the YAML, not by this file.
export interface Pipeline {
    id: string; // the DAG's name (its file's base name): sgg.gov.ma, enrichment, regulators, …
    description: string | null;
    schedule: string | null; // the cron it ticks on, null when it is started by hand
    steps: { id: string; description: string | null; depends: string[]; count: number | null; last: string | null }[];
}

// One artifact of the corpus as the report tells it (core/services/stage/report.ts, ARTIFACTS): its
// story is a paragraph with {figure} slots the page fills from `figures`, bold.
export interface Artifact {
    id: string;
    name: string; // English; backoffice.pipeline.artifacts.<id>.name overrides
    where: string; // the tables (and R2 keys) it lives in
    madeBy: string[]; // the stages (ids of `stages`) that make it
    story: string; // English; backoffice.pipeline.artifacts.<id>.story overrides, same slots
    figures: Record<string, number>;
}

export interface Report {
    at: string;
    source: { issues: number; changed: number; examples: string[]; awaiting: number; last: string | null; stale: boolean };
    stages: Record<string, Stage>;
    pipelines: Pipeline[];
    artifacts: Artifact[];
    batches: {
        waiting: number;
        skipped: number;
        stuck: { id: string; provider: string; purpose: string; items: number; createdAt: string }[];
        failed: { id: string; provider: string; purpose: string; items: number; error: string | null; createdAt: string }[];
    };
    pauses: { provider: string; reason: string; since: string; probes: number; lastProbeAt: string }[];
    flags: Record<string, number>;
    models: { calls: number; spentUsd: number };
    flow: { hours: number; stages: Record<string, Throughput> };
}
