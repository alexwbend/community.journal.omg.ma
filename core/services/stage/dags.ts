// The pipeline's DAGs as the report discovers them: core/pipeline/dags/*.yaml, read at request time
// and parsed straight — so a DAG a PR adds, or a step it adds to one, appears in the report's
// pipelines overview the moment it ships, with no second place to edit. This is the half the YAML
// itself holds: which DAGs run, each one's steps in order, what each step says it does, its
// schedule, and the within-DAG order (`depends`). What the YAML does not hold — how one stage's
// output feeds the next across DAG boundaries (the enrichment steps carry no `depends`: they
// drain their own queues and hand off through the database) — stays curated in report.ts, where
// the flow graph and the per-stage numbers live. A step's own count, when the report can read it
// from core's tables, is matched on "<dag>:<step>" in report.ts's STEP_LEDGERS; a step with none
// still shows, number-less, from what the DAG says alone.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export interface DagStep {
    id: string;
    description: string | null; // the step's own one line, as the DAG writes it
    command: string | null; // what the step runs, as the DAG writes it (a source module shows here)
    depends: string[]; // the steps this one waits on inside the same DAG
}

export interface Dag {
    id: string; // the DAG's name, as Dagu reads it: the file's base name (sgg.gov.ma, enrichment, …)
    description: string | null; // the DAG's own description block, trimmed
    schedule: string | null; // the cron the DAG ticks on, null for a DAG started by hand
    steps: DagStep[];
}

// The DAGs live beside the pipeline, two directories up from this one (core/pipeline/dags).
const DIR = fileURLToPath(new URL("../../pipeline/dags", import.meta.url));

// Dagu's `depends` is a step id, a list of them, or absent.
function depends(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === "string") return [value];
    return [];
}

interface RawDag {
    description?: string;
    schedule?: string;
    steps?: { id?: string; description?: string; command?: string; depends?: unknown }[];
}

// Every DAG the directory holds, sorted by name, each with its steps in the order the file lists
// them. A file that does not parse, or holds no steps, is skipped rather than breaking the report.
export function dags(): Dag[] {
    const files = readdirSync(DIR)
        .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml"))
        .sort();
    const read: Dag[] = [];
    for (const name of files) {
        let raw: RawDag;
        try {
            raw = parse(readFileSync(`${DIR}/${name}`, "utf8")) as RawDag;
        } catch {
            continue;
        }
        const steps = (raw.steps ?? [])
            .filter((step): step is { id: string } & typeof step => typeof step?.id === "string")
            .map((step) => ({
                id: step.id,
                description: step.description?.trim() || null,
                command: typeof step.command === "string" ? step.command.trim() : null,
                depends: depends(step.depends),
            }));
        if (steps.length === 0) continue;
        read.push({
            id: name.replace(/\.ya?ml$/, ""),
            description: raw.description?.trim() || null,
            schedule: typeof raw.schedule === "string" ? raw.schedule : null,
            steps,
        });
    }
    return read;
}
