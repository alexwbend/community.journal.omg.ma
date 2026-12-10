// The coverage roadmap (core/pipeline/roadmap.yaml), read at request time and joined with the
// DAGs: a target whose `module` a DAG step runs is shipped, whatever state the roadmap says.
// So the site's coverage page reflects what the pipeline runs the moment a DAG ships, and the
// roadmap only holds what is still missing. A target's `workflows` are the DAGs (and their
// steps) that run its module; empty means no workflow yet.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { dags } from "./dags";

export interface Target {
    id: string;
    name: string;
    module: string | null; // the source module (a directory under core/sources/), when one exists
    portal: string | null; // the portal's domain, when the target is a source
    issue: number | null; // the GitHub issue of journal.omg.ma tracking it
    state: string; // not-started · wip · pending · parked, from the roadmap
    note: string | null; // the next step or the blocker
    workflows: { dag: string; steps: string[] }[]; // the DAG steps that run `module`
}

// The roadmap sits beside the DAGs, two directories up from this one (core/pipeline).
const FILE = fileURLToPath(new URL("../../pipeline/roadmap.yaml", import.meta.url));
// The roadmap's own states (core/pipeline/roadmap.yaml), plus done: a target the coverage
// workload closed stays in the file as a record, but the page leaves it out of the roadmap.
const STATES = ["not-started", "wip", "pending", "parked", "done"] as const;

// The source module a step command runs, if any: `bun run sources/<module>/…`.
export function moduleOf(command: string | null): string | null {
    return command?.match(/sources\/([a-z0-9.-]+)\//)?.[1] ?? null;
}

interface RawTarget {
    id?: string;
    name?: string;
    module?: string;
    portal?: string;
    issue?: number;
    state?: string;
    note?: string;
}

export function roadmap(): Target[] {
    let raw: { targets?: RawTarget[] };
    try {
        raw = parse(readFileSync(FILE, "utf8")) as { targets?: RawTarget[] };
    } catch {
        return []; // a declaration that does not parse leaves the page's roadmap empty rather than breaking it
    }
    const read = dags();
    return (raw.targets ?? [])
        .filter((target): target is RawTarget & { id: string; name: string } => Boolean(target?.id && target?.name))
        .map((target) => {
            const module = target.module?.trim() || null;
            const workflows = module
                ? read
                      .map((dag) => ({ dag: dag.id, steps: dag.steps.filter((step) => moduleOf(step.command) === module).map((step) => step.id) }))
                      .filter((workflow) => workflow.steps.length > 0)
                : [];
            return {
                id: target.id,
                name: target.name,
                module,
                portal: target.portal?.trim() || null,
                issue: typeof target.issue === "number" ? target.issue : null,
                state: (STATES as readonly string[]).includes(target.state ?? "") ? (target.state as string) : "pending",
                note: target.note?.trim() || null,
                workflows,
            };
        });
}
