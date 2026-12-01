# journal.omg.ma

SPA and API, started from `application.boilerplates.mathematikoi.agency` (git remote `starter`).

- `index.html`, `index.tsx`, `features/`, `components/`, `services/theme`: the SPA (React, Vite, antd), signed in
  through `integration.identity.mathematikoi.co`.
- `index.ts`, `resources/`, `services/`: the API (Express, run with Node through tsx), reading the corpus
  database through Prisma (`services/database`) and object storage (`services/storage`).
- `core/`: the pipeline (Bun, Dagu, Postgres), which owns the corpus database: its schema, its migrations and
  every write. Added from `pipeline.boilerplates.mathematikoi.agency` as a git subtree (remote `pipeline-starter`);
  see `core/README.md`. `services/database/client` is generated from core's schema: `cd core && bunx prisma generate`.

## Gazette archive

core acquires the Bulletin officiel from sgg.gov.ma (`core/sources/sgg.gov.ma`, DAG `sgg.gov.ma`) once a day,
in two editions, and keeps every issue's PDF in the R2 bucket (`R2_BUCKET_NAME`):

| key | edition | sgg.gov.ma module |
|-----|---------|-------------------|
| `ar/<number>.pdf` | Arabic, general edition (النشرة العامة), 1913– | 3111 |
| `fr/<number>.pdf` | French, official translation (Édition de traduction officielle), 1912– | 2873 |

`<number>` is the issue number as sgg.gov.ma lists it, e.g. `7559` or `7554-bis`; numbers are shared across
editions. This layout is what other projects (digits.solutions) read the gazette through. A few issues listed
by sgg.gov.ma have no PDF there (404, or a corrupt file) and are missing from the bucket; the daily archive
pass retries them. An issue whose listing entry changes on sgg.gov.ma is flagged (`change`, `changedAt`), not
overwritten.

The api serves the issues as JSON:API 1.1 under `/issues` (`/issues/<language>/<number>`, plus `/akn`, `/akn.xml`, `/akn.html` for Akoma Ntoso); the OpenAPI description is `openapi.yaml`, served at `GET /openapi.yaml`.

Run the listing or the archive pass by hand, for one edition or both:

```bash
cd core
npm run listing:development -- [ar|fr]
npm run archive:development -- [ar|fr]
```

## Run

```bash
npm install                       # fetches integration.identity.mathematikoi.co over SSH: load a key with GitHub access first
(cd core && bun install && npm run development)   # Postgres and the pipeline; applies core's migrations
npm run application:development   # SPA on http://localhost:5173
npm run api:development           # API on the PORT of secrets/api.development.env
```

`secrets/*.env` are encrypted with git-crypt: run `git-crypt unlock` after cloning.
`secrets/api.env.sample` lists the variables they hold; core's are in `core/secrets/`.

The SPA reads the identity server, realm and client from `.env.application.development` (`application:development`)
and `.env.application.production` (`application:build`).

## Deploy

`docker-compose.yml` builds both images on the host from the `Dockerfile`; no image is pushed.
Set `x-context` to the project's host, then:

```bash
ssh-add   # the build fetches integration.identity.mathematikoi.co over SSH
docker --context <x-context> compose up -d --build
```

`docker-compose.yml` includes `core/docker-compose.yml`: the pipeline applies pending migrations to Postgres
at start, and the API reads it. Production needs `core/secrets/pipeline.env` (from its sample) and the same
Postgres password in the `DATABASE_URL` of `secrets/api.env`.
Container logs and the API's traces (`instrumentation.ts`) go to observability.mathematikoi.co.
Put the project's HyperDX ingestion key in `OTEL_EXPORTER_OTLP_HEADERS` of `secrets/api.env`.

## Starter

Changes to the starter are merged with `git fetch starter && git merge starter/main`.
