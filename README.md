# journal.omg.ma

Morocco's Bulletin officiel and the legal sources around it as open, machine-readable law: 12,744 issues from
1912 to today, in Arabic and French, converted to Akoma Ntoso, joined into FRBR works, and served by a public
explorer, an open JSON:API and a legal chat that cites the article it answers from.

- Live: https://journal.omg.ma
- API: https://api.journal.omg.ma (JSON:API 1.1; `/openapi.yaml`, `/docs`)

An independent open-data project of Open Moroccan Governance; not an official government service.

**Building from this repository.** The deployment secrets are not part of this public copy: start from the
`.sample` files beside `secrets/` and `core/secrets/`. The SPA depends on a private package,
`integration.identity.mathematikoi.co`, fetched over SSH, so `npm install` at the root needs access to it; the
pipeline (`core/`) and the API's code read without it.

## Built with SubQ Savant

The pipeline's model work runs on Subquadratic's SubQ models (`core/services/models/subquadratic.ts`, the
OpenAI-compatible chat API at api.subq.ai), chosen per lane in `core/services/models/lanes.ts`:

- **SubQ Savant 1.4** answers first in every text lane: `vision` (a scanned page read into lines, the index's
  tables of contents and the texts' scanned bodies, a whole range of pages in one request when the index reads
  them together), `akn` and `akn-retry` (each parsed text converted to Akoma Ntoso, then retried with the
  gate's findings), and `rules` and `rules-retry` (each stored act's LegalRuleML companion).
- **SubQ Snap 1.3** is the decision model of `categorize`: it scores every option of an index entry's
  classification (kind, section, EuroVoc domains, significance) in one call, cached by the entry's normalized
  text, so the same text is decided once.

Long context is the point: a Bulletin issue runs to hundreds of pages, and Savant reads an issue's pages in
one request instead of summarized chunks. Every lane is a fallback list: when SubQ is paused for credit or a
key is missing, the next provider's model answers instead (`MODELS_<LANE>` overrides a lane's list).

## A case session on Savant: one request, the whole file

`datasets/cases/dismissal/` is a lawyer's discovery file for a contested dismissal: 1,321 documents (14 years
of badge logs, payslips, bank statements, CNSS declarations, an email archive, contracts, letters, minutes).
The file is **fictional** and says so on the first line of every document; the laws it is read against are
real, read from the scanned Bulletin officiel by this pipeline: the Code du travail (loi n° 65-99, Bulletin
n° 5167, 168 scanned pages read by Savant vision) and the social security dahir (n° 1-72-184).

`datasets/cases/run.ts` sends the case file and both laws, whole, to SubQ Savant 1.4 in one request with one
question, and checks every quote in the answer by code against the context. The opening run
(`datasets/cases/dismissal/runs/q0.json`, 2026-12-19):

| | |
| --- | --- |
| Tokens in the request (SubQ's count) | 1,838,756 |
| Documents in context | 1,155, plus the two laws |
| Question | whether the dismissal letter's account of 14 May 2026 stands against the badge and gate records |
| Answer | it finds the one badge line that decides it (`14/05/2026;13:12:07;0457;P1;SORTIE`, one line in 166 monthly logs) and the truck's real driver, a near-namesake, in the gate register |
| Quotes found verbatim in the context | 11 of 12 (the twelfth, an Arabic article, is not verbatim) |
| Time, cost | 198 s; about $0.18 of input at Savant's price |

With the other side's reply and exhibits added (`runs/q6.json`, the opening file plus turns 1 and 2: 1,196
documents), the same session is **3,165,608 tokens in one request**, and the question is a reasoned draft
judgement: facts, issues, eleven findings, figures and a dispositif, each tied to documents and to articles of
the Code du travail as printed in the Bulletin. 58 of its 63 quotes are found verbatim; 523 s.

The answer key (`facts.md`) was written before the runs. What this is not: the run goes straight to the Savant
API, not yet through the product's chat; there is no retrieval baseline on the same model; the file's legal
references are placeholders, and the answer cites articles only from the law texts in its context.

## Architecture

SPA and API, started from `application.boilerplates.mathematikoi.agency` (git remote `starter`).

- `index.html`, `index.tsx`, `features/`, `components/`, `services/theme`: the SPA (React, Vite, antd), one
  application with three areas, signed in through `integration.identity.mathematikoi.co`:
  - `/` landing page (`features/landing`), public;
  - `/explorer` public explorer (`features/explorer`), own layout; it checks for an existing session (Keycloak
    `check-sso`, `public/silent-check-sso.html`) without forcing a sign-in;
  - `/backoffice` (`features/backoffice`: sidebar layout, `gazette/`, `documents/`, and the corpus review screens —
    entries, texts, acts, ontology, rule companions, flags, research — plus the pipeline report below), behind `Guard`: it starts
    the sign-in when there is no session and shows a 403 to users without the backoffice role.
    The old `/gazette` and `/documents` paths redirect to `/backoffice/...`.
  - The pipeline's report, at `/backoffice/pipeline` in the backoffice: the corpus database read back as core's stages leave
    it — one card a stage (`listing · archive`, inspection, reading, index, location, extraction, conversion, companions,
    citations, review), each bar stacking what is done, queued, held and failed — so the operators can see without opening
    Dagu whether the pipeline is progressing, what is blocking it (a provider that stopped billing, a queue no longer moving,
    a batch interrupted in flight) and which failures to tackle. `GET /pipeline` (the api serving it,
    `resources/pipeline.ts`) is one read of the corpus: per-stage queues and stamps, the failed rows grouped by their
    message with links to the issues and texts they are about, the flags' open count and the paid calls' spend. Deliberately
    not JSON:API and out of the openapi, like the throwaway coverage tracker whose place it took. All the numbers refresh
    themselves; a stage whose queue stands while its last finished work keeps getting older is called stalled, and a
    provider pause blocks its stages in plain sight.
  - Dagu's own UI (runs, history, queue, terminal) hangs off the backoffice home page: the **api** proxies it at
    `/backoffice/pipeline` on its own origin (`https://api.journal.openmoroccangovernment.site/backoffice/pipeline`) —
    the machine room the report points to, for the run's own log.
    `resources/pipeline-ui.ts` is a dumb pipe to core's pipeline container — Dagu's subpath hosting (`base_path` in
    `core/pipeline/config.yaml`) keeps paths untouched and websockets riding along — and Dagu's own basic auth, the
    credentials of `core/secrets/pipeline.env`, is the only wall there, by choice: whoever answers the browser's
    prompt is one shared operator, not an identified user. `PIPELINE_URL` in `secrets/api.env*` overrides the
    pipeline address for development (`http://localhost:8080`).
- `index.ts`, `resources/`, `services/`: the API (Express, run with Node through tsx), reading the corpus
  database through Prisma (`services/database`) and object storage (`services/storage`).
- `core/`: the pipeline (Bun, Dagu, Postgres), which owns the corpus database: its schema, its migrations and
  every write. Added from `pipeline.boilerplates.mathematikoi.agency` as a git subtree (remote `pipeline-starter`);
  see `core/README.md`. `services/database/client` is generated from core's schema: `cd core && bunx prisma generate`.

## Gazette archive

core acquires the Bulletin officiel from sgg.gov.ma (`core/sources/sgg.gov.ma`, DAG `sgg.gov.ma`) once a day,
in its four editions, and keeps every issue's PDF in the R2 bucket (`R2_BUCKET_NAME`):

| key | edition | sgg.gov.ma module |
|-----|---------|-------------------|
| `ar/<number>.pdf` | Arabic, general edition (النشرة العامة), 1913– | 3111 |
| `fr/<number>.pdf` | French, official translation (Édition de traduction officielle), 1912– | 2873 |
| `ar-conventions/<number>.pdf` | Arabic, international conventions edition (نشرة الاتفاقيات الدولية), 2018– | 3110 |
| `fr-conventions/<number>.pdf` | French, international conventions edition (Édition des conventions internationales), 2018– | 3076 |

`<number>` is the issue number as sgg.gov.ma lists it, e.g. `7559` or `7554-bis`; the two general editions share
that numbering (a number and its translation), while the conventions editions carry their own numbering from
no 1 (December 2018). Since 2018 the general editions publish only a ratified treaty's ratification law; the
treaty text itself is published in the conventions edition, its own series. This layout is what other projects
(digits.solutions) read the gazette through. A few issues listed by sgg.gov.ma have no PDF there (404, or a
corrupt file) and are missing from the bucket; the daily archive pass retries them. An issue whose listing entry
changes on sgg.gov.ma is flagged (`change`, `changedAt`), not overwritten.

What the corpus acquires and what it deliberately leaves out is decided in
[`core/sources/sgg.gov.ma/README.md`](core/sources/sgg.gov.ma/README.md).

The same source (`core/sources/sgg.gov.ma`, DAG `sgg.gov.ma`) also acquires sgg.gov.ma's **bill tracking**,
the legislation pipeline before the gazette — bills are not Bulletin officiel issues, so they live in their
own `Bill` rows and under their own keys, and nothing about the `ar/`/`fr/` layout reads or writes them:

| key | what sgg.gov.ma lists |
|-----|----------------------|
| `bills/parliament/…` | bills deposited at parliament (the Legislation page's first tab) |
| `bills/government/…` | text drafts distributed to the government's members, with the dates of the Government and Ministerial Councils that examined them |
| `bills/impact/…` | the impact studies the site publishes for some bills |
| `bills/council/…` | each Conseil de gouvernement meeting's order of business |

A bill's listing entry that changes is flagged, not overwritten, like an issue's. Of the downstream stages,
only the text layer runs on bills so far; the api does not serve them yet — the scope decisions are recorded
at the `Bill` model in `core/services/database/schema.prisma`.

The api serves, as JSON:API 1.1, the issues under `/issues` (`/issues/<language>/<number>`, plus `/akn`, `/akn.xml`, `/akn.html` for Akoma Ntoso) and the entries of their indexes under `/entries` (`/entries/<language>/<number>/<position>`; one entry per text an issue publishes). The texts themselves are under `/texts` (same ids as their entries; the body comes with a single text, or as plain text at `…/body.txt`). The plumbing both share is `resources/jsonapi.ts`. The registry of every acquired document is under `/registry`, and `/coverage` joins the pipeline's source workflows (from its DAGs) with the roadmap of targets they do not run yet (`core/pipeline/roadmap.yaml`): the site's coverage page reads both. The OpenAPI description is `openapi.yaml`, served at `GET /openapi.yaml`; its Swagger UI is the api's `/docs` page, which is where the landing page's “API documentation” button sends people.

## Corpus datasets

Research reads the corpus as versioned datasets, not by paginating the api (`services/datasets`,
`datasets/publish.ts`). One version is an immutable snapshot of the selected tables as gzipped
NDJSON (one row per line), with a manifest and a changelog:

- `GET /dataset` is the latest manifest, `GET /dataset/{version}` a pinned one, and
  `GET /dataset/{version}/{file}` downloads one of its files through the api (whether or not the
  corpus bucket is public). Deliberately plain JSON, not JSON:API: it is a document for research
  tooling.
- `asOf` is the exclusive cut of the snapshot (one millisecond past the newest timestamp it saw);
  a row stamped after it belongs to the next version. A result cites the version it pinned.
- The changelog between two versions follows the timestamps: it carries inserts and updates, not
  deletes (a deleted row leaves nothing to read).
- Files live in the corpus bucket under `corpus/`, or in a directory with `--storage=local`.

Publish with the corpus database in the environment:

```
DATABASE_URL=postgresql://… npm run datasets:publish
DATABASE_URL=… npm run datasets:publish -- --tables=entries,issues --storage=local --dir=/tmp/datasets
```

The R2 driver is the default; `DATASETS_STORAGE=local`, `DATASETS_DIR` and `DATASETS_PREFIX` move it.
The tables, their keys and their timestamp fields are `services/datasets/tables.ts`.

Run the listing or the archive pass by hand, for one edition or all of them, and the bills' passes
over sgg.gov.ma's legislation pipeline:

```bash
cd core
npm run listing:development -- [ar|fr|ar-conventions|fr-conventions]
npm run archive:development -- [ar|fr|ar-conventions|fr-conventions]
npm run bills:development
npm run bills-archive:development
npm run bills-reading:development
```

## Run

```bash
npm install                       # fetches integration.identity.mathematikoi.co over SSH: load a key with GitHub access first
(cd core && bun install && npm run development)   # Postgres and the pipeline; applies core's migrations
npm run application:development   # SPA on http://localhost:5173
npm run api:development           # API on the PORT of secrets/api.development.env
```

The env files themselves are not in this public copy: start from `secrets/api.env.sample`
(core's from `core/secrets/pipeline.env.sample`) and fill in your own values.

The SPA reads these from `.env.application.development` (`application:development`) and
`.env.application.production` (`application:build`):

| variable | meaning |
|----------|---------|
| `VITE_IDENTITY_URL`, `VITE_IDENTITY_REALM`, `VITE_IDENTITY_CLIENT_ID` | Keycloak server, realm and client (one for the whole app) |
| `VITE_API_URL` | api base URL (default `http://localhost:3001`; production `https://api.journal.omg.ma`) |
| `VITE_BACKOFFICE_ROLE` | role required for `/backoffice` (default `administrator`), a realm role or a role of the app's client |

The role must exist in the Keycloak realm and be assigned to the users who may use the backoffice; until it does,
`/backoffice` answers 403 to everyone. The client also needs `/*` of the app's origin as a valid redirect URI
(sign-in returns to the requested page, and `silent-check-sso.html` is loaded in an iframe).

## Internationalisation

The SPA is available in Arabic (`ar`, right to left), French (`fr`) and English (`en`), with i18next and
react-i18next (`services/i18n`).

- Translations are JSON files, one per language: `services/i18n/locales/{ar,fr,en}.json`, nested by area
  (`common`, `landing`, `explorer`, `notFound`, `backoffice`). To add a string: add the same key to the three files,
  then `const { t } = useTranslation(); t("landing.explore.title")`. A key missing from a language is shown in
  French (the fallback); values may use `{{variables}}`.
- The language is the saved choice (`localStorage`, key `language`, written by the switcher only), else the
  browser's languages, else Arabic.
- `components/LanguageSwitcher` (landing page, explorer header, backoffice sidebar) changes and saves the language.
- On every change `<html lang dir>` is updated (`services/i18n`), and `services/theme` gives antd's `ConfigProvider`
  its locale (`ar_EG`, `fr_FR`, `en_US`) and `direction` (`rtl` for Arabic). Use logical utilities in layouts
  (`ms-`, `me-`, `ps-`, `pe-`, `start`, `end`), not `left`/`right`.
- Dates and numbers: `useFormat()` (`services/i18n/format`), with `ar-MA`, `fr-MA` and `en`; days are read in UTC.
- There is no language prefix in URLs (one URL per page whatever the language). That can be revisited for SEO
  (`/ar/...`, `/fr/...`, with `hreflang`), which would also need server-side rendering or prerendering.
- Not translated: data (issue numbers, XML, API messages), the documents' contents, and the names of the editions
  (each is written in its own language).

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
