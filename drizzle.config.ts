import dotenv from "dotenv";
import { defineConfig } from "drizzle-kit";

dotenv.config({ path: [".env.local", ".env"] });
const directUrl = process.env.DIRECT_URL;
const runtimeUrl = process.env.DATABASE_URL;

// The migration command is intentionally restricted to the owner-verified
// development branch. This is fail-closed even when shell variables override
// values from .env.local. Change this allowlist only through a separately
// reviewed environment migration.
const isMigrationCommand = process.argv.some((argument) => argument === "migrate");
if (isMigrationCommand) {
  const developmentDirectHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
  const developmentPooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";

  let directTarget: URL;
  let runtimeTarget: URL;
  try {
    if (!directUrl || !runtimeUrl) throw new Error();
    directTarget = new URL(directUrl);
    runtimeTarget = new URL(runtimeUrl);
  } catch {
    throw new Error("Blocked database migration: valid DIRECT_URL and DATABASE_URL are required for the approved development branch.");
  }

  if (directTarget.hostname !== developmentDirectHost
    || runtimeTarget.hostname !== developmentPooledHost
    || directTarget.pathname !== "/neondb"
    || runtimeTarget.pathname !== "/neondb"
    || !["postgres:", "postgresql:"].includes(directTarget.protocol)
    || !["postgres:", "postgresql:"].includes(runtimeTarget.protocol)) {
    throw new Error("Blocked database migration: configured endpoints do not match the approved werks-c3-dev branch.");
  }
}

const databaseUrl = directUrl ?? runtimeUrl;

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: databaseUrl ?? "postgres://placeholder:placeholder@localhost:5432/werks" },
  strict: true,
  verbose: true,
});
