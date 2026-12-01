// Prisma CLI settings for the corpus database. Bun loads DATABASE_URL from the environment:
// the container's, or secrets/pipeline.development.env through --env-file on the machine.
// `prisma generate` runs without it, so the URL is read without env(), which would throw.
// The shadow database (migrate dev, diffing the migrations directory) lives next to the corpus,
// on the same server and account: create it once, the CLI drops and rebuilds it.
import { defineConfig } from "prisma/config"

const url = process.env.DATABASE_URL!
const shadow = process.env.SHADOW_DATABASE_URL ?? url.replace(/\/[^/?]+(\?.*)?$/, "/journal_shadow$1")

export default defineConfig({
    schema: "services/database/schema.prisma",
    migrations: {
        path: "services/database/migrations",
    },
    datasource: {
        url,
        shadowDatabaseUrl: shadow,
    },
})
