# journal.omg.ma

SPA and API, started from `application.boilerplates.mathematikoi.agency` (git remote `starter`).

- `index.html`, `index.tsx`, `features/`, `components/`, `services/theme`: the SPA (React, Vite, antd), signed in
  through `integration.identity.mathematikoi.co`.
- `index.ts`, `resources/`, `services/`: the API (Express, run with Node through tsx; Bun cannot load
  `better-sqlite3`), with Prisma on SQLite (`services/database`) and object storage (`services/storage`).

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
