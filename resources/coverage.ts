import express from "express";
import { dags } from "../core/services/stage/dags";
import { moduleOf, roadmap } from "../core/services/stage/roadmap";
import { handler, send } from "./jsonapi";

// The coverage roadmap and the pipeline's source workflows, as the site's coverage page
// reports them: what runs today (core/pipeline/dags) and what is still missing
// (core/pipeline/roadmap.yaml). One document, read-only and public like /registry: the
// page needs both halves to say what the corpus covers and what it does not yet.
const router = express.Router();

router.get(
    "/",
    handler(async (_request, response) => {
        // Every DAG that runs a source module, with each step and the module it runs: the
        // page lists the sources per workflow, and the roadmap's shipped test reads the same.
        const workflows = dags()
            .map((dag) => ({
                dag: dag.id,
                schedule: dag.schedule,
                steps: dag.steps.map((step) => ({ id: step.id, source: moduleOf(step.command) })),
            }))
            .filter((workflow) => workflow.steps.some((step) => step.source !== null));

        send(response, {
            data: {
                type: "coverage",
                id: "coverage",
                attributes: {
                    workflows,
                    targets: roadmap().map((target) => ({
                        id: target.id,
                        name: target.name,
                        module: target.module,
                        portal: target.portal,
                        issue: target.issue,
                        state: target.state,
                        note: target.note,
                        shipped: target.workflows.length > 0,
                        workflows: target.workflows.map((workflow) => workflow.dag),
                    })),
                },
                links: { self: "/coverage" },
            },
        });
    }),
);

export default router;
