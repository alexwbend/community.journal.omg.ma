# pipeline.boilerplates.mathematikoi.agency

Starter for a data pipeline: code that ingests data from somewhere, enriches it in
stages, and keeps it in Postgres for other projects to read. Everything runs in one
container, where [Dagu](https://github.com/dagu-org/dagu) supervises the sources,
schedules the enrichers and shows every run in a UI.

Generalized from the pipeline of `domains.cyber.omg.ma`. New to data pipelines? Read
the primer in [pipeline/README.md](pipeline/README.md) first.

## Layout

| Path | What lives there |
| --- | --- |
| `sources/` | Ingestion. One folder per source; `sources/sgg.gov.ma/` acquires the Bulletin officiel and the site's bill tracking: the issue listing pass (`index.ts`) and the archive pass (`archive.ts`); the bills' passes (`bills.ts`, `bills-archive.ts`, `bills-reading.ts`) reconcile the Legislation page's listings and the Conseil de gouvernement agenda into `Bill` rows, store the PDFs under `bills/<kind>/…` and read their text layers. `sources/courconstitutionnelle.ma/` acquires the Cour constitutionnelle's decisions the same way (`index.ts`, `archive.ts`), reading the acts each ruling judges out of its document (`acts.ts`): the BO prints notices of the decisions, the rulings and their dissents live on the court's own site. `sources/digits.solutions/` is a one-off seed: it imports digits.solutions' index results (entries and issue status) into `Entry` and the issues' index columns (`seed.ts`), and the texts it extracted (the body of each text published in an issue) into `Text`, one per entry (`texts.ts`, run by `seed.ts` after the entries). `sources/marchespublics.gov.ma/` acquires the quasi-normative procurement documents: one row per language version of one entry of the portal's Veille juridique & réglementaire page — the cahiers des charges and the rest of the class that is normative for every bidder — via a listing pass (`index.ts`) over the page and an archive pass (`archive.ts`) over the PDFs, PDFs kept in R2 under `marchespublics/<name>.pdf`. The parliamentary sources — `sources/chambredesrepresentants.ma/`, `sources/chambredesconseillers.ma/`, `sources/parlement.ma/` — acquire the documents of the legislative process in the same shape (listing pass, archive pass, a `Cursor` row each): the works of a text and their versions as `Work` and `Version` (`services/parliament` holds the reconcile they share), with their files in R2 under `parliament/<site>/<work>/<position>.<ext>`; the three DAGs beside `sgg.gov.ma.yaml` schedule them, after the gazette's own run. `sources/adala.justice.gov.ma/` acquires the cross-check corpus — the Ministry of Justice portal's consolidated in-force texts and its مستجدات feed (`AdalaText`, `AdalaRelease`; the listing pass also `site.ts` reads the pages) and stores each version's PDF under `adala/<path>` (the archive pass). `sources/adala.justice.gov.ma/crosscheck.ts` is its cross-check: our parsed bodies against the portal's consolidated readings of the same law numbers → `CrossCheck` + the crosscheck flags; free, drained by the same DAG. |
| `enrichers/` | One file per enricher. `inspection.ts` reads each archived PDF's text layer: pages, words and printed page number per page, text or scan, whether it has an index. `reading.ts` then reads every inspected page's text layer into lines in reading order, and whether it is readable (free; never calls a model). `location.ts` turns each index entry's printed pages into PDF pages and confirms that a heading for the text sits at its start page (Text: `pdfStart`, `pdfEnd`, `located`, `startLine`; the `page-unconfirmed` flag on Entry; free, from what reading stored). |
| `services/` | Shared modules: `database` (Prisma client + `schema.prisma`), `stage` (the run modes every enricher uses), `storage` (R2), `pdf` (a PDF's text layer, read from R2 with range requests, through pdf.js), `models` (paid model calls: cache, batches, credit; see [services/models/README.md](services/models/README.md)), `pages` (the page reader: any page as its lines in reading order, from the text layer, or read by a vision model on demand when the page is a scan or its layer reads as noise; see the top of `services/pages/index.ts`), `index` (the vocabulary of an entry's type and the verification of entries, which flags what a misread digit shows in; see the top of `services/index/verify.ts`), `location` (where each entry's text starts and ends in the PDF, and whether its heading is there: pure functions; see the top of `services/location/index.ts`), `parliament` (what the three parliamentary sources share: the reconcile of a listing into `Work` and `Version`, the R2 keys of a document, and the parsing helpers with their tests; see the top of `services/parliament/index.ts`). |
| `pipeline/` | Dagu's config and DAGs: which stage runs when, and after what. |
| `secrets/` | Environment files, encrypted with git-crypt. |

## Run

```bash
bun install
git-crypt unlock               # decrypts secrets/*.env
npm run development            # Postgres, schema, pipeline → UI on http://localhost:8080/backoffice/pipeline
npm run development:stop
```

Log in with `PIPELINE_USERNAME` / `PIPELINE_PASSWORD` from
`secrets/pipeline.development.env`. The `sgg.gov.ma` DAG runs daily at 21:00
(Africa/Casablanca): the listing pass, then the archive pass, then the bills' three passes
(bills, bills-archive, bills-reading). The `marchespublics.gov.ma` DAG
runs daily at 05:00, likewise: the listing pass over the portal's Veille juridique &
réglementaire page, then the archive pass. The `courconstitutionnelle.ma`
DAG runs daily at 04:00: its three institutional listings swept and reconciled first, then
its decisions' documents archived. The `enrichment` DAG runs
every 15 minutes and drains the enrichers' backlog (inspection, then reading, then location). Start either from the UI
to run it straight away.

A single stage can also run on the machine, against the same settings:

```bash
npm run listing:development -- [ar|fr|ar-conventions|fr-conventions]   # one listing pass, every edition when omitted
npm run archive:development -- [ar|fr|ar-conventions|fr-conventions]   # one archive pass
npm run marchespublics-listing:development   # one listing pass over marchespublics.gov.ma's documents
npm run marchespublics-archive:development   # one archive pass over them
npm run court:listing:development        # the Cour constitutionnelle's decision listings
npm run court:archive:development        # its rulings' documents → R2, and the acts judged
npm run inspection:development           # inspects pending issues until none is left (drain)
npm run reading:development              # reads the text layer of inspected issues (drain)
npm run location:development             # locates the entries of read, indexed issues (drain)
npm run seed:development -- <corpus folder>   # imports digits.solutions' index results (idempotent; --dry-run writes nothing)
```

The same DAG also runs the bills' passes over sgg.gov.ma's legislation pipeline (Issue's own
model is untouched: bills live in `Bill` rows, under their own `bills/` keys; see
`services/database/schema.prisma` for the scope decisions):

```bash
cd core
npm run bills:development                                          # listings → Bill
npm run bills-archive:development                                   # Bill PDFs → R2
npm run bills-reading:development                                   # Bill PDFs → text layers
```

The enrichers also take issues as arguments, `<language>/<number> …`: they process exactly those, one
at a time, whatever their state and run mode, so a chosen set can be pushed through the stages by hand:

```bash
bun --env-file=secrets/pipeline.development.env enrichers/inspection.ts ar/6922 ar/7073-bis
bun --env-file=secrets/pipeline.development.env enrichers/reading.ts ar/6922 ar/7073-bis
bun --env-file=secrets/pipeline.development.env enrichers/location.ts ar/6922 ar/7073-bis
```

## Secrets

| File | Used by |
| --- | --- |
| `secrets/pipeline.development.env` | `npm run development` and the `*:development` scripts. |
| `secrets/pipeline.env` | Production: compose's `--env-file` and the pipeline container's `env_file`. Each project creates its own. |
| `secrets/pipeline.env.sample` | Not encrypted. Documents every variable. |

`secrets/*.env` are encrypted with git-crypt. To give someone access, run
`git-crypt add-gpg-user --no-commit <their key>`, then commit the new key file.
Without `--no-commit`, git-crypt commits on its own.

## Deploy

Set `x-context` in `docker-compose.yml` to the project's host, create
`secrets/pipeline.env` from the sample, then:

```bash
docker --context <x-context> compose --env-file secrets/pipeline.env up -d --build
docker --context <x-context> compose --env-file secrets/pipeline.env run --rm pipeline bunx prisma db push   # first deploy, and after schema changes
```

The UI is bound to `127.0.0.1` on the host — as `http://localhost:8080/backoffice/pipeline`, the
same path the api proxies on the server. Reach it over an SSH tunnel:
`ssh -L 8080:localhost:8080 <host>`. Container logs go to observability.mathematikoi.co
under each service's `otel.service.name`.

## Start a project from it

```bash
git clone git@github.com:didmathematikoi/pipeline.boilerplates.mathematikoi.agency.git <project>
cd <project>
git remote rename origin starter
git remote add origin <project repository>
```

Before the first commit:

- replace every `pipeline.boilerplates.mathematikoi.agency` and
  `pipeline-boilerplates-mathematikoi-agency` with the project's name;
- know that a clone shares the starter's git-crypt key: anyone who can unlock the
  starter can unlock the project's `secrets/`;
- replace the example source, enricher and `Item` model with the project's own.

Later changes to the starter are merged with `git fetch starter && git merge starter/main`.

## Not done yet

- **Backups**: the `recovery` service and `recovery.recipe=postgres` label (recovery.mathematikoi.co).
- **Data health**: pending backlog and freshness exported as metrics to HyperDX.
- **Data contracts**: whether ODCS contracts for published datasets belong in the template.
