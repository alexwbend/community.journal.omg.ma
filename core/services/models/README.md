# services/models

Paid model calls for the stages: vision (scanned indexes, page transcription) through
OpenRouter, conversion to Akoma Ntoso through Anthropic's Message Batches API. Every call goes
through this module so that nothing is paid twice, bulk work runs at batch prices, running out of
credit pauses instead of crashing, and a run never spends more than `MODEL_BUDGET_USD`.

| File | What it holds |
| --- | --- |
| `index.ts` | `call`, `cached`, `latest`, `submit`, `poll`, `resolve`: the cache, batch state, credit pauses, the budget and the lanes' choice. |
| `lanes.ts` | Which models may answer each kind of work, in order, and the rules a stand-in must meet. |
| `attempts.ts` | `settle`: gated work in attempts, one lane per attempt (the akn and rules enrichers). |
| `prices.ts` | The models core may call, their provider, whether they read images, and their price (USD per MTok), with sources. |
| `provider.ts` | The `Provider` interface, its errors, and the HTTP helper (retries, retry-after). |
| `anthropic.ts`, `openrouter.ts` | The two providers, plain `fetch`. |
| `imported.ts` | digits.solutions' imported answers as a provider: nothing is ever called through it — `text()` serves a stored transcription in the reader's protocol. |
| `fake.ts`, `*.test.ts` | A fake provider and the tests (no paid call). |

## Use

```ts
import models from "../services/models"

// One call, answered from the cache when the same request was already paid for.
const page = await models.call({
    purpose: "transcription",
    subject: "ar/7559#p3",
    model: "qwen/qwen3.7-flash",
    prompt: "Transcribe this page.",
    images: [{ mediaType: "image/png", data: png }],
    maxTokens: 8000,
})
page.text, page.stopReason, page.cached, page.costUsd

// The newest answer filed under a purpose, subject and model whose stored request passes a test,
// without the request's images: services/pages finds a page's transcription this way, without
// rendering the page again.
const read = await models.latest({ purpose: "page", subject: "ar/3000#p2", model }, (request) => request.prompt === prompt)

// Bulk work through a Batch API (Anthropic): each run of the stage polls, uses what came back,
// and submits what is still missing. Nothing in flight is submitted again.
await models.poll({ purpose: "akn" })
const missing = []
for (const request of requests) {
    const answer = await models.cached(request)
    if (answer) save(answer.text)
    else missing.push(request)
}
await models.submit(missing) // { submitted, cached, inFlight, exhausted, batches }
```

Every request names a model listed in `prices.ts`; any other is refused before a call is made.
`parameters` passes other fields to the provider's API as they are (for Anthropic,
`output_config: { effort }`; API version 2026-10-21 refuses `temperature`, and Claude Opus 5.5
and Sonnet 5.5 refuse disabled thinking). A response that stopped early (`stopReason` `max_tokens` or `refusal`) is still cached:
the stage decides, and changes the request (and so its hash) to ask again.

## Lanes

A stage names a lane, never a model. `resolve(lane)` picks, per run, the lane's first model whose
provider has its key and is not paused for credit, so a missing key or a spent account moves the
work to the next model instead of stopping the stage. Only a lane with no callable model waits:
`resolve` says which model was passed over and why, and a request sent anyway throws `Unavailable`,
a `Stop`. A missing key is never a request's failure and never spends a row's attempts.

| Lane | Models, in order | Rules |
| --- | --- | --- |
| `vision` | `google/gemini-3.8-flash`, `claude-sonnet-5-5` | images; stand-ins at most $10/MTok output |
| `akn`, `akn-retry` | `claude-sonnet-5-5`, `z-ai/glm-5.3-flash`; `claude-opus-5-5`, `z-ai/glm-5.3` | the gate judges every answer |
| `rules`, `rules-retry` | `z-ai/glm-5.3-flash`, `claude-sonnet-5-5`; `z-ai/glm-5.3`, `claude-opus-5-5` | the gate judges every answer |

The rules are checked when a lane is read, and a lane that breaks them throws:

- **Allow-list.** Only a lane's own models ever answer its work.
- **Images.** In a lane that sends images, every model must read them (`images` in `prices.ts`).
- **Ceiling.** A stand-in that costs more per MTok of output than the lane's `ceiling` is dropped. The first model is exempt because someone chose it.
- **`fallback: false`.** The lane uses its first model only.

Every shipped lane is checked downstream, and that is what makes a stand-in safe: vision feeds the
index's verification and the texts' checks, and akn and rules answers pass their gate before
anything is stored.

`MODELS_<LANE>` (upper case, `-` as `_`) replaces a lane's list, comma-separated. The older
single-model variables still work: `PAGES_VISION_MODEL`, `AKN_MODEL`, `AKN_RETRY_MODEL`,
`RULES_MODEL` and `RULES_RETRY_MODEL` put their model first, with the lane's own list after it as
stand-ins.

An answer is judged out of the cache whichever model of the lane wrote it, and a request already in
a batch is waited for. A key that arrives later therefore never pays again for work a stand-in
already did.

## Behaviour

- **Cache.** An answer is keyed by `purpose`, `subject`, `model` and `inputHash`. A hit returns the
  stored response with no network call and costs nothing.
- **Imported rows.** `digits.solutions` is not an API: the seed (sources/digits.solutions)
  copies the answers it already paid for into ModelCall, filed by the reader's purpose and
  subject, at the cost it paid, with the constant `digits.solutions` where our own rows carry
  the request's hash (they are never looked up by it, only found by purpose and subject).
  `latest` serves them to any model, which is how the reader never re-pays for a page
  digits.solutions already read.
- **Batches.** `submit` leaves out requests already answered, in a batch not yet collected, or that
  failed `MODEL_MAX_TRIES` times; it splits the rest at the provider's limits (100,000 requests,
  about 200 MB) and records each batch and its items before sending it. `poll` asks the provider
  about each `submitted` batch and, once it has ended, stores the answers in `ModelCall` and each
  item's outcome. Everything is in the database: a restarted process continues from there.
- **Credit.** A provider that refuses to bill (Anthropic: a 400 about the credit balance, a 402, or
  the 429 of a reached spend cap; OpenRouter: a 402 other than the in-flight budget) gets a
  `ModelPause` row. Calls to it wait; every `MODEL_PROBE_MS` one process sends a minimal call
  (Claude Haiku 5.5 or Qwen 3.7 Flash, 16 output tokens at most) and logs one line; when it goes
  through, the row is deleted and every waiting call resumes. The stage keeps running all along,
  so Dagu shows it running, and a SIGTERM ends the wait cleanly.
- **Budget.** `MODEL_BUDGET_USD` caps what one process pays (calls and collected batches). Once
  reached, `call` and `submit` throw `BudgetReached`, a `Stop`: `runStage` logs
  `spending limit reached: $… spent this run, MODEL_BUDGET_USD=…; stopping` and the run succeeds.
  Calls already in flight finish, and a submitted batch is paid when it is collected, so a run can
  end slightly above the limit.
- **Transient errors** (408, 409, 429, 5xx, 529, dropped connections) are retried up to six times
  with exponential backoff, or after the delay `retry-after` gives. Creating a batch is never
  retried after a dropped connection, since the provider may already have it.

| Variable | Default | |
| --- | --- | --- |
| `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `HETZNER_KEY` | | Whichever are set decide what each lane resolves to. |
| `MODELS_<LANE>` | `lanes.ts` | A lane's models, in order, comma-separated. |
| `MODEL_BUDGET_USD` | no limit | Per process. |
| `MODEL_PROBE_MS` | `900000` (15 min) | |
| `MODEL_MAX_TRIES` | `3` | Failed tries of a batch request. |

## Tables

The contract for any stage that reads or writes these tables, in whatever language. Column names
are camelCase and must be quoted in SQL (`"inputHash"`). Prisma does not create database defaults
for `updatedAt`: set it on insert and update.

### `ModelCall`: answers

| Column | Type | |
| --- | --- | --- |
| `purpose` | text | What the call is for: `index`, `transcription`, `akn`. |
| `subject` | text | What it is about: `ar/7559`, `ar/7559#p3`. |
| `model` | text | As sent: `claude-sonnet-5-5`, `qwen/qwen3.7-flash`. |
| `inputHash` | text | sha256 (hex) of the request, below. |
| `provider` | text | `anthropic`, `openrouter`. |
| `request` | jsonb | The hashed request: images by their sha256, never their bytes. |
| `response` | jsonb | The provider's response body, as returned (for a batch, the result's message). |
| `inputTokens`, `outputTokens` | integer | `inputTokens` counts the whole prompt, cache reads and writes included. |
| `costUsd` | numeric(16,10) | What it cost, batch discount included. |
| `batchId` | text, null | The `ModelBatch` it came back in. |
| `createdAt` | timestamp | |

Primary key `(purpose, subject, model, inputHash)`. Write with `INSERT … ON CONFLICT DO NOTHING`:
the first answer stays.

`inputHash` is the sha256 of this object serialised as JSON with keys sorted at every level, no
whitespace and UTF-8 (Python: `json.dumps(value, sort_keys=True, separators=(",", ":"),
ensure_ascii=False)`), and the object itself is what `request` holds:

```json
{
  "images": [{ "mediaType": "image/png", "sha256": "<sha256 of the image bytes, hex>" }],
  "maxTokens": 8000,
  "model": "qwen/qwen3.7-flash",
  "parameters": {},
  "prompt": "Transcribe this page.",
  "system": null
}
```

Numbers in `parameters` must serialise alike in both languages (prefer integers and strings) for
two writers to share answers.

### `ModelBatch`: batches sent to a provider

| Column | Type | |
| --- | --- | --- |
| `id` | text | uuid. |
| `provider` | text | |
| `providerBatchId` | text, unique, null | The provider's id (`msgbatch_…`), null until it answers. |
| `purpose` | text | One purpose per batch. |
| `state` | text | `submitting` → `submitted` → `ended`, or `failed`. |
| `items`, `succeeded`, `errored`, `skipped` | integer | Counts, set when the batch is collected. |
| `costUsd` | numeric(16,10) | Its answers' cost, at batch prices. |
| `error` | text, null | |
| `createdAt`, `endedAt` | timestamp | |

### `ModelBatchItem`: one request in one batch

| Column | Type | |
| --- | --- | --- |
| `batchId`, `customId` | text | Primary key. `customId` is the sha256 (hex) of the JSON array `[purpose, subject, model, inputHash]`. |
| `purpose`, `subject`, `model`, `inputHash` | text | The cache key. |
| `request` | jsonb | As in `ModelCall`. |
| `state` | text | `submitted`, `succeeded`, `errored` (a try), `skipped` (expired, canceled or refused for credit: not a try). |
| `error` | text, null | |
| `createdAt`, `updatedAt` | timestamp | |

A request is in flight while one of its rows is `submitted`; its tries are its `errored` rows.
Retrying it adds a row in a new batch: the rows are its history.

### `ModelPause`: providers out of credit

| Column | Type | |
| --- | --- | --- |
| `provider` | text | Primary key. The row exists while the provider is paused. |
| `reason` | text | The provider's message. |
| `since`, `lastProbeAt` | timestamp | |
| `probes` | integer | |

To probe, a process first moves `lastProbeAt` with
`UPDATE … SET "lastProbeAt" = now() WHERE provider = $1 AND "lastProbeAt" = $2` (the value it
read, at least `MODEL_PROBE_MS` old); only the process whose update matched a row probes. A probe
that goes through deletes the row.

## Stuck batches

A batch stays `submitting` when its submission was interrupted: the process stopped before the
provider answered, or the connection dropped after the request was sent. The provider may have
it, so its items stay in flight and are not sent again; `poll` logs it after an hour. Look in the
provider's console (Anthropic: Batches) for a batch created at that time with that many requests:
if there is one, set the row's `providerBatchId` to its id and `state` to `submitted`; if not, set
`state` to `failed` and its items' `state` to `skipped`, and they will be sent again.

## Tests

```bash
bun --env-file=secrets/pipeline.development.env test services/models
```

`models.test.ts` uses the local database and cleans up its own rows; `providers.test.ts` runs the
real providers against a local HTTP server. Neither calls a paid API.
