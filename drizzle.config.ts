import { defineConfig } from "drizzle-kit";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required to run drizzle commands");
}

export default defineConfig({
  schema: "./drizzle/schema.ts",
  // Migrations live in their own folder, not beside schema.ts. `drizzle-kit generate`
  // writes numbered SQL here; `drizzle-kit migrate` applies whichever have not run.
  // NEVER `drizzle-kit push`: push diffs the schema file against the live database and
  // works out the change itself, which is how a colleague's column gets dropped because
  // it was not in our file. A migration applies exactly what is written and nothing else.
  out: "./drizzle/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: connectionString,
  },
});
