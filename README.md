# application.boilerplates.mathematikoi.agency

Starter for an SPA and its API.

- `index.html`, `index.tsx`, `services/`: the SPA (React, Vite, antd), signed in through
  `integration.identity.mathematikoi.co`.
- `index.ts`: the API (Express, run with Bun).

## Run

```bash
npm install                       # fetches integration.identity.mathematikoi.co over SSH: load a key with GitHub access first
npm run application:development   # SPA on http://localhost:5173
npm run api:development           # API on the PORT of secrets/api.development.env
```

`secrets/*.env` are encrypted with git-crypt: run `git-crypt unlock` after cloning.
`secrets/*.env.sample` lists the variables each one holds.

The SPA reads the identity server, realm and client from `.env.application.development` (`application:development`)
and `.env.application.production` (`application:build`). Both point at `development.mathematikoi.agency`, the
shared realm for development on https://identity.mathematikoi.co, and its public client `application`
(any redirect URI). Each project points production at its own realm.

## Deploy

`docker-compose.yml` builds both images on the host from the `Dockerfile`; no image is pushed.
Set `x-context` to the project's host and the Traefik `Host(...)` rules to its domains, then:

```bash
ssh-add   # the build fetches integration.identity.mathematikoi.co over SSH
docker --context <x-context> compose up -d --build
```

Container logs and the API's traces (`instrumentation.ts`) go to observability.mathematikoi.co.
Put the project's HyperDX ingestion key in `OTEL_EXPORTER_OTLP_HEADERS` of `secrets/api.env`.

## Start a project from it

```bash
git clone git@github.com:didmathematikoi/application.boilerplates.mathematikoi.agency.git <project>
cd <project>
git remote rename origin starter
git remote add origin <project repository>
```

Before the first commit, replace every `application.boilerplates.mathematikoi.agency` with the
project's name. Later changes to the starter are merged with `git fetch starter && git merge starter/main`.
