// The corpus database, read by the api. Its schema and migrations belong to core
// (core/services/database); ./client is generated from there by `bunx prisma generate` in core/.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./client/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const database = new PrismaClient({ adapter });

export default database;
