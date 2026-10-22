# Dependencies shared by both images. integration.identity.mathematikoi.co is a private GitHub
# repo fetched over SSH with the host's forwarded ssh-agent (compose `build.ssh`);
# the key is only mounted for this step and never stored in the image.
FROM node:24-alpine AS dependencies
RUN apk add --no-cache git openssh-client && mkdir -p ~/.ssh && ssh-keyscan github.com >> ~/.ssh/known_hosts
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

# API: Express server run with Bun.
FROM oven/bun:1-alpine AS api
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json tsconfig.json instrumentation.ts index.ts ./
CMD ["bun", "--preload", "./instrumentation.ts", "index.ts"]
