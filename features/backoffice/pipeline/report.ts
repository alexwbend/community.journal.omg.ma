// The report /pipeline hands over (dates as ISO strings, as they travel), shared by the pipeline
// page and its graph view: buckets disjoint, total their sum, so each stage stacks into one bar.
export interface Stage {
    queue: number; // picked up on the next pass
    awaiting: number; // of the queue, the requests sitting in a provider's batches
    held: number; // parked: an earlier stage has not reached them yet
    failed: number; // error with the try budget spent — the rows to look at
    done: number;
    total: number;
    states: Record<string, number>;
    last: string | null; // when the stage last finished a piece of work
    stale: boolean;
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

export interface Report {
    at: string;
    source: { issues: number; changed: number; examples: string[]; awaiting: number; last: string | null; stale: boolean };
    stages: { inspection: Stage; reading: Stage; index: Stage; location: Stage; texts: Stage; akn: Stage; rules: Stage };
    refs: { acts: number; edges: number; resolved: number; last: string | null };
    review: { queue: number };
    batches: {
        waiting: number;
        skipped: number;
        stuck: { id: string; provider: string; purpose: string; items: number; createdAt: string }[];
        failed: { id: string; provider: string; purpose: string; items: number; error: string | null; createdAt: string }[];
    };
    pauses: { provider: string; reason: string; since: string; probes: number; lastProbeAt: string }[];
    flags: Record<string, number>;
    models: { calls: number; spentUsd: number };
    flow: { hours: number; stages: Partial<Record<"listing" | "inspection" | "reading" | "index" | "location" | "texts" | "akn" | "rules" | "refs", Throughput>> };
}
