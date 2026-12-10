# Dependencies shared by both images. integration.identity.mathematikoi.co is a private GitHub
# repo fetched over SSH with the host's forwarded ssh-agent (compose `build.ssh`);
# the key is only mounted for this step and never stored in the image.
FROM node:24-bookworm-slim AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-client python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/* && mkdir -p ~/.ssh && ssh-keyscan github.com >> ~/.ssh/known_hosts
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

# SWI-Prolog: the rule evaluator's solver (core/services/evaluate). Built from source because no
# distribution package or image reaches the version s(CASP) requires (>= 10) - this is the same
# 11.0.2 the evaluator is developed and tested against. The runtime libraries are installed where
# it is copied, in the api stage; this stage's layers are cached between deploys.
FROM debian:bookworm-slim AS swipl
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake pkg-config curl ca-certificates git \
        libgmp-dev libreadline-dev libarchive-dev libssl-dev libpcre2-dev zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://www.swi-prolog.org/download/stable/src/swipl-11.0.2.tar.gz -o /tmp/swipl.tar.gz \
    && mkdir -p /src \
    && tar -xzf /tmp/swipl.tar.gz -C /src --strip-components=1
WORKDIR /src
RUN cmake -S /src -B /src/build -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=/usr/local -DINSTALL_DOCUMENTATION=OFF \
    && cmake --build /src/build -j"$(nproc)" \
    && cmake --install /src/build
# The s(CASP) pack the driver loads (library(sscasp)). Installed here because pack installation
# builds with make; the api image only receives the result.
RUN swipl -q -g "pack_install(scasp, [interactive(false), test(false)])" -t halt \
    && swipl -q -g "use_module(library(sscasp)),halt" -t halt \
    && rm -rf /root/.local/share/swi-prolog/pack/scasp/.git

# API: Express server run with Node through tsx. It reads the corpus database (Postgres) whose
# migrations core applies; services/database/client is generated from core's schema.
FROM node:24-bookworm-slim AS api
# The corpus is Arabic: a UTF-8 locale so SWI-Prolog reads and writes it as text, not bytes.
ENV LANG=C.UTF-8
# qpdf: PDF extraction, xsltproc: HTML rendering, for services/akomantoso; the rest are the shared
# libraries SWI-Prolog links against.
RUN apt-get update && apt-get install -y --no-install-recommends \
        qpdf xsltproc libgmp10 libreadline8 libarchive13 libssl3 libpcre2-8-0 zlib1g libstdc++6 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=swipl /usr/local/lib/swipl /usr/local/lib/swipl
COPY --from=swipl /usr/local/bin/swipl /usr/local/bin/swipl
# The s(CASP) pack, under root's home, where swipl finds it: the solver is available, or the
# build stops here.
COPY --from=swipl /root/.local/share/swi-prolog/pack /root/.local/share/swi-prolog/pack
RUN swipl -q -g "use_module(library(sscasp)),halt" -t halt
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
COPY core/services/evaluate ./core/services/evaluate
COPY core/sources/sgg.gov.ma/legislation.ts ./core/sources/sgg.gov.ma/legislation.ts
COPY core/sources/courconstitutionnelle.ma/site.ts ./core/sources/courconstitutionnelle.ma/site.ts
COPY core/sources/marchespublics.gov.ma/documents.ts ./core/sources/marchespublics.gov.ma/documents.ts
COPY core/sources/adala.justice.gov.ma/site.ts ./core/sources/adala.justice.gov.ma/site.ts
# The benchmark harness and its run artifacts, served read-only by resources/bench.ts.
COPY bench ./bench
CMD ["node", "--import", "tsx", "--import", "./instrumentation.ts", "index.ts"]
