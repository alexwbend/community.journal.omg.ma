import { NodeSDK } from "@opentelemetry/sdk-node";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";

// Preloaded before index.ts. Endpoint, ingestion key and service name come from the standard
// OTEL_* variables (docker-compose.yml, secrets/api.env); without OTEL_EXPORTER_OTLP_ENDPOINT
// nothing is exported.
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  new NodeSDK({
    instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()],
  }).start();
}
