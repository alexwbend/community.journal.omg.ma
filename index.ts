import express from "express";
import cors from "cors";
import path from "node:path";

const api = express();

// filter[language]=ar is parsed into { filter: { language: "ar" } } (JSON:API query parameters); Express 5 defaults to "simple".
api.set("query parser", "extended");

api.use(cors());

// Dagu's own UI under this api's origin at /backoffice/pipeline (resources/pipeline-ui.ts),
// behind Dagu's basic auth — the wall — and nothing of ours. Mounted before express.json: a
// parsed body is consumed, and the proxy would forward a POST (start, enqueue, retry) with a
// Content-Length and no body, which Dagu waits on until the request fails.
import pipelineUi from "./resources/pipeline-ui";

api.use(pipelineUi);

// Product analytics (services/analytics/server.ts): one event per answered request, after Dagu's UI
// so its polling stays out of them.
import { requests as analytics, shutdown as analyticsShutdown } from "./services/analytics/server";

api.use(analytics);

// JSON:API 1.1 documents come as application/vnd.api+json; plain application/json is taken too.
api.use(express.json({ type: ["application/json", "application/vnd.api+json"] }));

import document from "./resources/document";

api.use("/document", document);

import issues from "./resources/issues";

api.use("/issues", issues);

import entries from "./resources/entries";

api.use("/entries", entries);

import texts from "./resources/texts";

api.use("/texts", texts);

import akns from "./resources/akns";

api.use("/akns", akns);

import ontology from "./resources/ontology";

api.use("/ontology", ontology);

import refs from "./resources/refs";

api.use("/refs", refs);

import rules from "./resources/rules";

api.use("/rules", rules);

// The registry: every acquired document, typed the Akoma Ntoso way (resources/registry.ts).
import registry from "./resources/registry";

api.use("/registry", registry);

// The coverage roadmap and the pipeline's source workflows, for the site's coverage page.
import coverage from "./resources/coverage";

api.use("/coverage", coverage);

// The work hub: one legal work, all its expressions across sources, its relations (resources/works.ts).
import works from "./resources/works";

api.use("/works", works);

// The pipeline's report (the corpus read back as core's stages leave it), for the backoffice's
// pipeline page. Deliberately not JSON:API; resources/pipeline.ts says why.
import pipeline from "./resources/pipeline";

api.use("/pipeline", pipeline);

// Steering: an operator's priority over the queues, filtered and applied (resources/steering.ts).
import steering from "./resources/steering";

api.use("/steering", steering);

// The benchmark runs (bench/runs), read-only for the backoffice's bench page.
import bench from "./resources/bench";

api.use("/bench", bench);

// The notebooks: temporary labs and inspection surfaces (resources/notebooks.ts).
import notebooks from "./resources/notebooks";

api.use("/notebooks", notebooks);

import flags from "./resources/flags";

api.use("/flags", flags);

// The regulator portals' documents (resources/regulators.ts) and the organizations watching them
// (resources/organizations.ts, the product of RFC-0002).
import regulators from "./resources/regulators";

api.use("/regulators", regulators);

import organizations from "./resources/organizations";

api.use("/organizations", organizations);

import research from "./resources/research";

api.use("/research-projects", research);

// The versioned corpus datasets and their manifests (services/datasets), for research tooling.
import datasets from "./resources/datasets";

api.use("/dataset", datasets);

import chat from "./resources/chat";

api.use("/chat", chat);

// The OpenAPI description of the api, copied next to index.ts in the image.
api.get("/openapi.yaml", (_request, response) => {
  response.type("application/yaml").sendFile(path.join(import.meta.dirname, "openapi.yaml"));
});

// The api documentation, Swagger UI over the description at /openapi.yaml: a page (a CDN copy of
// the bundle, integrity checked) whose requests go back to whichever origin served it — localhost
// or api.journal.openmoroccangovernment.site. The api root sends people there.
const DOCS = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>journal.omg.ma — api</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.29.4/swagger-ui.css"
        integrity="sha384-++DMKo1369T5pxDNqojF1F91bYxYiT1N7b1M15a7oCzEodfljztKlApQoH6eQSKI"
        crossorigin="anonymous">
</head>
<body>
    <div id="swagger"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5.29.4/swagger-ui-bundle.js"
        integrity="sha384-eGAqzBSdqmAnsjFjrz0Ua2nJFnpAzDMmRg4mr6jwRwzcjSmL9FMmXAhMwX+mTFfs"
        crossorigin="anonymous"></script>
    <script>
        window.onload = () => SwaggerUIBundle({
            url: "/openapi.yaml",
            dom_id: "#swagger",
            docExpansion: "list",
            tryItOutEnabled: true,
        });
    </script>
</body>
</html>`;
api.get("/docs", (_request, response) => {
  response.type("text/html; charset=utf-8").send(DOCS);
});

api.get("/", (_request, response) => {
  response.redirect("/docs");
});

const server = api.listen(process.env.PORT, () => {
  console.log(`api server running on port ${process.env.PORT}`);
});

// The terminal in Dagu's UI upgrades HTTP to websockets outside express's reach; those
// upgrades go to the pipeline gateway, whose own path filter decides whether they belong to it.
server.on("upgrade", pipelineUi.upgrade);

// Events still queued for PostHog leave before the process does.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void analyticsShutdown().finally(() => process.exit(0));
  });
}
