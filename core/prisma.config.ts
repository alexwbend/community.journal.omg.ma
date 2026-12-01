// Prisma CLI settings for the corpus database. Bun loads DATABASE_URL from the environment:
// the container's, or secrets/pipeline.development.env through --env-file on the machine.
// `prisma generate` runs without it, so the URL is read without env(), which would throw.
import { defineConfig } from "prisma/config"

export default defineConfig({
    schema: "services/database/schema.prisma",
    migrations: {
        path: "services/database/migrations",
    },
    datasource: {
        url: process.env.DATABASE_URL!,
    },
})
