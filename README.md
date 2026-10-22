# application.boilerplates.mathematikoi.agency

Starter for an SPA and its API.

- `index.html`, `index.tsx`, `services/`: the SPA (React, Vite, antd), signed in through
  `integration.identity.mathematikoi.co`.
- `index.ts`: the API (Express, run with Bun).

## Run

```bash
npm install   # fetches integration.identity.mathematikoi.co over SSH: load a key with GitHub access first
npm run dev   # SPA on http://localhost:5173
npm run api   # API on the PORT of .env.api
```

## Start a project from it

```bash
git clone git@github.com:didmathematikoi/application.boilerplates.mathematikoi.agency.git <project>
cd <project>
git remote rename origin starter
git remote add origin <project repository>
```

Before the first commit, replace every `application.boilerplates.mathematikoi.agency` with the
project's name. Later changes to the starter are merged with `git fetch starter && git merge starter/main`.
