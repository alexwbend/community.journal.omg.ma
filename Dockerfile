# Dependencies shared by both images. integration.identity.mathematikoi.co is a private GitHub
# repo fetched over SSH with the host's forwarded ssh-agent (compose `build.ssh`);
# the key is only mounted for this step and never stored in the image.
FROM node:24-alpine AS dependencies
RUN apk add --no-cache git openssh-client python3 make g++ && mkdir -p ~/.ssh && ssh-keyscan github.com >> ~/.ssh/known_hosts
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=ssh npm ci

# SPA: static Vite build (.env.application.production) served by nginx (application:build only; `npm run build`
# would also run api:build, which calls docker and cannot run inside the image).
FROM dependencies AS build
COPY . .
RUN npm run application:build

FROM nginx:alpine AS web
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

# API: Express server run with Node through tsx. It reads the corpus database (Postgres) whose
# migrations core applies; services/database/client is generated from core's schema.
FROM node:24-alpine AS api
# qpdf: PDF extraction, libxslt (xsltproc): HTML rendering, for services/akomantoso.
RUN apk add --no-cache qpdf libxslt
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json tsconfig.json instrumentation.ts index.ts openapi.yaml ./
COPY resources ./resources
COPY services ./services
COPY core/sources/sgg.gov.ma/editions.ts ./core/sources/sgg.gov.ma/editions.ts
COPY core/services/index ./core/services/index
COPY core/services/flags ./core/services/flags
# The stages' own report table (services/stage/report.ts): the api renders whatever core declares.
COPY core/services/stage ./core/services/stage
# The pure regulator text rules (fold, classification) the api's resources import.
COPY core/services/regulators ./core/services/regulators
# The DAGs themselves: the report parses them (services/stage/dags.ts) for the pipelines overview.
COPY core/pipeline/dags ./core/pipeline/dags
# The coverage roadmap, read beside them (services/stage/roadmap.ts) for /coverage.
COPY core/pipeline/roadmap.yaml ./core/pipeline/roadmap.yaml
COPY core/services/models/prices.ts ./core/services/models/prices.ts
COPY core/ontology ./core/ontology
# The registry (resources/registry.ts): the Akoma Ntoso vocabulary, the registry's kinds, and the
# pure modules those import — nothing that touches Bun, the database or the network.
COPY core/services/akn/vocabulary.ts core/services/akn/classify.ts ./core/services/akn/
COPY core/services/registry/index.ts ./core/services/registry/index.ts
COPY core/services/parliament/parse.ts ./core/services/parliament/parse.ts
COPY core/sources/sgg.gov.ma/legislation.ts ./core/sources/sgg.gov.ma/legislation.ts
COPY core/sources/courconstitutionnelle.ma/site.ts ./core/sources/courconstitutionnelle.ma/site.ts
COPY core/sources/marchespublics.gov.ma/documents.ts ./core/sources/marchespublics.gov.ma/documents.ts
COPY core/sources/adala.justice.gov.ma/site.ts ./core/sources/adala.justice.gov.ma/site.ts
# The benchmark harness and its run artifacts, served read-only by resources/bench.ts.
COPY bench ./bench
CMD ["node", "--import", "tsx", "--import", "./instrumentation.ts", "index.ts"]
