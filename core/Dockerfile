# The whole pipeline in one image: the project's sources and enrichers, and Dagu, which
# schedules them, supervises the long-running ones, and serves the UI. Every stage runs
# as a local process in this one container. See pipeline/README.md.

# --- Dagu: one static binary, downloaded and checked against the release checksums ---
FROM debian:bookworm-slim AS dagu
ARG DAGU_VERSION=2.27.0
ARG TARGETARCH
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /tmp/dagu
RUN asset="dagu_${DAGU_VERSION}_linux_${TARGETARCH}.tar.gz" \
 && base="https://github.com/dagu-org/dagu/releases/download/v${DAGU_VERSION}" \
 && curl -fsSLO "$base/$asset" \
 && curl -fsSLO "$base/checksums.txt" \
 && grep " $asset\$" checksums.txt | sha256sum -c - \
 && tar -xzf "$asset" dagu \
 && install -m 755 dagu /usr/local/bin/dagu

# --- Pipeline ---
FROM oven/bun:1.3

# Prisma's query engine links against OpenSSL; libxml2-utils brings xmllint, which both
# converted-document gates validate with (the Akoma Ntoso schema, the LegalRuleML one).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates libxml2-utils \
 && rm -rf /var/lib/apt/lists/*

COPY --from=dagu /usr/local/bin/dagu /usr/local/bin/dagu

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# core's client only: the api's client (generator `api`) is generated into the application.
COPY prisma.config.ts ./
COPY services/database/schema.prisma services/database/schema.prisma
# The config reads DATABASE_URL (process.env.url…replace); a placeholder is enough for generate.
ENV DATABASE_URL=postgresql://postgres:postgres@localhost:5432/journal
RUN bunx prisma generate --generator core

COPY ontology ontology
COPY sources sources
COPY enrichers enrichers
COPY services services
COPY pipeline/config.yaml pipeline/config.yaml
COPY pipeline/dags pipeline/dags

# Dagu reads $DAGU_HOME/config.yaml. DAGs and config ship in the image; run history
# and logs go to /var/lib/dagu (a volume, see config.yaml).
# Pending migrations are applied to the corpus database before Dagu starts any stage.
ENV DAGU_HOME=/app/pipeline
EXPOSE 8080
CMD ["sh", "-c", "bunx prisma migrate deploy && exec dagu start-all"]
