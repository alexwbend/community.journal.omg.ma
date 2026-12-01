# journal.omg.ma

SPA and API, started from `application.boilerplates.mathematikoi.agency` (git remote `starter`).

- `index.html`, `index.tsx`, `features/`, `components/`, `services/theme`: the SPA (React, Vite, antd), signed in
  through `integration.identity.mathematikoi.co`.
- `index.ts`, `resources/`, `services/`: the API (Express, run with Node through tsx; Bun cannot load
  `better-sqlite3`), with Prisma on SQLite (`services/database`) and object storage (`services/storage`).

## Gazette archive

The API acquires the Bulletin officiel from sgg.gov.ma (`services/sgg.gov.ma`) once a day, in two editions,
and keeps every issue's PDF in the R2 bucket (`R2_BUCKET_NAME`):

| key | edition | sgg.gov.ma module |
|-----|---------|-------------------|
| `ar/<number>.pdf` | Arabic, general edition (النشرة العامة), 1913– | 3111 |
| `fr/<number>.pdf` | French, official translation (Édition de traduction officielle), 1912– | 2873 |

`<number>` is the issue number as sgg.gov.ma lists it, e.g. `7559` or `7554-bis`; numbers are shared across
editions. This layout is what other projects (digits.solutions) read the gazette through. A few issues listed
by sgg.gov.ma have no PDF there (404, or a corrupt file) and are missing from the bucket; the daily sync retries
them.

Backfill or resync one edition by hand, skipping PDFs already stored:

```bash
node --env-file=secrets/api.development.env --import tsx services/sgg.gov.ma/index.ts <ar|fr> [limit]
```

## Run

```bash
npm install                       # fetches integration.identity.mathematikoi.co over SSH: load a key with GitHub access first
npm run application:development   # SPA on http://localhost:5173
npm run api:development           # API on the PORT of secrets/api.development.env
```

`secrets/*.env` are encrypted with git-crypt: run `git-crypt unlock` after cloning.
`secrets/api.env.sample` lists the variables they hold. The Prisma CLI reads `DATABASE_URL` from a local,
untracked `.env`.

The SPA reads the identity server, realm and client from `.env.application.development` (`application:development`)
and `.env.application.production` (`application:build`).

## Deploy

`docker-compose.yml` builds both images on the host from the `Dockerfile`; no image is pushed.
Set `x-context` to the project's host, then:

```bash
ssh-add   # the build fetches integration.identity.mathematikoi.co over SSH
docker --context <x-context> compose up -d --build
```

The API keeps its SQLite database on the `data` volume and applies pending migrations at start.
Container logs and the API's traces (`instrumentation.ts`) go to observability.mathematikoi.co.
Put the project's HyperDX ingestion key in `OTEL_EXPORTER_OTLP_HEADERS` of `secrets/api.env`.

## Starter

Changes to the starter are merged with `git fetch starter && git merge starter/main`.
