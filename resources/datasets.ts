import express from "express";
import { ApiError, handler } from "./jsonapi";
import { readManifest } from "../services/datasets/publish";
import { VERSION } from "../services/datasets/manifest";
import { datasetStore } from "../services/datasets/store";

// The corpus datasets: the versioned snapshots published by `datasets/publish.ts`, with their
// manifest (tables, row counts, checksums, changelog). Deliberately plain JSON, like /pipeline:
// it is a document for research tooling, not a JSON:API resource of the site.
//
// GET /dataset              the latest manifest
// GET /dataset/{version}    a pinned one
// GET /dataset/{version}/{file}  one of that version's files, through the api (works whether or
//                               not the corpus bucket is public)
const router = express.Router();

function version(parameter: string | undefined): string {
    if (!parameter || !VERSION.test(parameter)) {
        throw new ApiError(400, "Invalid version", `"${parameter}" is not a dataset version (v20261211T014500Z).`);
    }
    return parameter;
}

router.get(
    "/",
    handler(async (_request, response) => {
        const manifest = await readManifest(datasetStore());
        if (!manifest) throw new ApiError(404, "Not found", "No dataset has been published yet.");
        response.json(manifest);
    }),
);

router.get(
    "/:version",
    handler(async (request, response) => {
        const pinned = version((request.params as Record<string, string>).version);
        const manifest = await readManifest(datasetStore(), `${pinned}/manifest.json`);
        if (!manifest) throw new ApiError(404, "Not found", `No dataset ${pinned}; the latest is at /dataset.`);
        response.json(manifest);
    }),
);

router.get(
    "/:version/:file",
    handler(async (request, response) => {
        const parameters = request.params as Record<string, string>;
        const pinned = version(parameters.version);
        const file = parameters.file!;
        const store = datasetStore();
        const manifest = await readManifest(store, `${pinned}/manifest.json`);
        if (!manifest) throw new ApiError(404, "Not found", `No dataset ${pinned}; the latest is at /dataset.`);

        // Only the files the manifest names: a version is a closed set, not a key space to walk.
        const table = manifest.tables.find((entry) => entry.file === file);
        const changes = manifest.changes && manifest.changes.file.split("/").pop() === file ? manifest.changes.file : null;
        const key = table ? `${pinned}/${table.file}` : changes;
        if (!key) throw new ApiError(404, "Not found", `No file "${file}" in dataset ${pinned}.`);

        response.type("application/gzip").send(Buffer.from(await store.get(key)));
    }),
);

export default router;
