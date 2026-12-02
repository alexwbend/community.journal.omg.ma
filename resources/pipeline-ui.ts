import { createProxyMiddleware } from "http-proxy-middleware";

// Dagu's own UI, driven under this api by its pathname: the machine room of core's `pipeline`
// container — the runs, the queues, the history, the terminal — where the backoffice's pipeline
// page (the coverage tracker at SPA /backoffice/pipeline) hands over to the orchestrator itself
// at API /backoffice/pipeline, e.g. https://api.journal.openmoroccangovernment.site/backoffice/pipeline.
//
// The gateway adds nothing: Dagu's own basic auth (DAGU_AUTH_BASIC_USERNAME /
// DAGU_AUTH_BASIC_PASSWORD of core/secrets/pipeline.env) is the whole wall, and the browser's
// credentials prompt the whole ceremony. Whoever answers it reaches the pipeline as one shared
// operator — not as an identified user — and the credentials never enter api code or api logs.
// Subpath hosting is Dagu's supported pattern: core/pipeline/config.yaml sets base_path to this
// very pathname, so Dagu writes every link, script and API path under it and requests pass
// through untouched; the terminal's websockets ride along (ws).
//
// The pipeline container sits on the compose network the api shares with core (core's
// compose file is included in the stack's). PIPELINE_URL overrides the address only where
// that network is absent: development, where the api runs on the host against core's
// 127.0.0.1:${PIPELINE_PORT} publishing.
const PIPELINE = process.env.PIPELINE_URL ?? "http://pipeline:8080";
const basePath = "/backoffice/pipeline";

const gateway = createProxyMiddleware({
    target: PIPELINE,
    ws: true,
    // Mounted without an express prefix: the request's path must reach Dagu as it arrived
    // (base_path matches it), and websocket upgrades never get express's path handling, so
    // the gateway filters its own prefix instead of letting someone else strip it.
    pathFilter: (pathname) => pathname === basePath || pathname.startsWith(`${basePath}/`),
});

export default gateway;
