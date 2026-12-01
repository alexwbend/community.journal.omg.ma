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

# API: Express server run with Node through tsx (Bun cannot load better-sqlite3, used by Prisma).
# Pending migrations are applied to the SQLite database on the `data` volume at start.
FROM node:24-alpine AS api
# qpdf: PDF extraction, libxslt (xsltproc): HTML rendering, for services/akomantoso.
RUN apk add --no-cache qpdf libxslt
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json tsconfig.json prisma.config.ts instrumentation.ts index.ts ./
COPY resources ./resources
COPY services ./services
CMD ["sh", "-c", "npx prisma migrate deploy && exec node --import tsx --import ./instrumentation.ts index.ts"]
