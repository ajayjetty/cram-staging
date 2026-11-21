/**
 * THE DATABASE IS AT THE MIGRATION THE CODE EXPECTS (the owner's order, 10-22: golden run 2 read five PDFs through the paid model,
 * then failed because the test database lacked 0099's properties.sourceAsOf). The code's expected migration is the newest tag of
 * drizzle/migrations/meta/_journal.json, read from the journal, never written here; the database's is its own record of applied
 * migrations, the one scripts/db-migrate.ts keeps (drizzle.__drizzle_migrations: each migration's file hash, and its journal time; applied is read by the hash only).
 *  - uploadReady: before any upload job calls Claude, the database must have the newest tag and every tag the upload pipeline
 *    writes; else the job fails at once, "database not up to date", with the missing tags, and no model call is made.
 *  - announceMigrations: at app start, "[db] migrations: database at X, code expects Y".
 * A database migrated by hand without a record (production's 0030 to 0041) is read by its record only, as db-migrate reads it.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FOLDER = join(process.cwd(), "drizzle/migrations");
/** The migrations the upload pipeline writes columns and tables of (uploadV2/): each must be applied before it runs. */
export const UPLOAD_PIPELINE_TAGS = ["0096_upload_pipeline_schema", "0098_upload_pipeline_more", "0099_property_source_as_of", "0100_listing_source_as_of"] as const;

const PIPELINE_TAGS = new Set<string>(UPLOAD_PIPELINE_TAGS);
type Entry = { tag: string; when: number; hash: string; /** Runs only by its name (db-migrate.ts --only): never counted as missing. */ byName: boolean };
let journal: Entry[] | null = null;
/** The journal's entries in order, each with its file's hash, as db-migrate.ts hashes it. Read once. */
function entries(): Entry[] {
  if (journal) return journal;
  const j = JSON.parse(readFileSync(join(FOLDER, "meta/_journal.json"), "utf8")) as { entries: Array<{ tag: string; when: number; byName?: boolean }> };
  journal = j.entries.map((e) => ({ tag: e.tag, when: e.when, byName: e.byName === true, hash: createHash("sha256").update(readFileSync(join(FOLDER, `${e.tag}.sql`)).toString()).digest("hex") }));
  return journal;
}

export type MigrationState = { at: string | null; expects: string; missing: string[]; upToDate: boolean };

/** Where the database stands against the code's journal. Throws when either cannot be read. */
export async function migrationState(): Promise<MigrationState> {
  const list = entries();
  const expects = list[list.length - 1]?.tag ?? "none";
  const { outsideScope } = await import("./tenant");
  // The record of migrations is the app's own, read with the app's own login (no account's row).
  const applied = await outsideScope(async () => {
    const { getSql } = await import("./db");
    const sql = await getSql();
    if (!sql) throw new Error("no database");
    const q = sql as unknown as { unsafe: (q: string) => Promise<Array<Record<string, unknown>>> };
    // No record at all (a database no migration was run on by db-migrate.ts): none applied.
    const [t] = await q.unsafe(`select to_regclass('drizzle.__drizzle_migrations') is not null as there`);
    const rows = t?.there ? ((await q.unsafe(`select hash, created_at from drizzle.__drizzle_migrations`)) as Array<{ hash: string; created_at: string | number | null }>) : [];
    return rows;
  });
  const has = appliedByHash(applied.map((r) => r.hash));
  let atIdx = -1;
  list.forEach((e, i) => { if (has(e)) atIdx = i; });
  // A migration that runs only by its name (a one-time change to data) is the owner's to run: never what the code waits on.
  const missing = missingOf(list, has);
  return { at: atIdx >= 0 ? list[atIdx].tag : null, expects, missing, upToDate: missing.length === 0 };
}

/**
 * EVERY JOURNAL ENTRY NOT APPLIED IS MISSING, WHEREVER IT STANDS (the release lane 10-25: branches merged put 0172 before 0174, already on
 * live; counting only the entries after the newest applied one said "up to date" while 0172 had never run, and uploads gate on it). Each
 * entry that runs on a plain run (not byName) and is not in the applied set, by its file's hash (appliedByHash), in journal order;
 * the upload pipeline's own tags always. Pure.
 */
/**
 * APPLIED MEANS ITS FILE'S HASH IS RECORDED, NEVER ITS JOURNAL TIME (the desk, 10-27): a journal time is not unique across branches
 * (trust-1025's 0167 and 0168 shared 1806700000000 and 1806800000000 with live's 0171 and 0172), so matching by time said two
 * migrations never run were applied. db-migrate.ts records and skips by hash; this reads the same way. On live's 10-27 backup all 151
 * journal entries match by hash. Pure.
 */
export const appliedByHash = (hashes: Iterable<string>) => { const set = new Set(hashes); return (e: { hash: string }): boolean => set.has(e.hash); };

export function missingOf<E extends { tag: string; byName: boolean }>(list: E[], has: (e: E) => boolean): string[] {
  return Array.from(new Set(list.filter((e) => (!e.byName || PIPELINE_TAGS.has(e.tag)) && !has(e)).map((e) => e.tag)));
}

export class DatabaseNotUpToDate extends Error {
  constructor(readonly missing: string[]) {
    super(`database not up to date: missing ${missing.join(", ")}. Nothing was read and no model was called.`);
    this.name = "DatabaseNotUpToDate";
  }
}

/** Before an upload job calls Claude: throws DatabaseNotUpToDate with the missing tags; a state that cannot be read throws too. */
export async function uploadReady(): Promise<void> {
  const s = await migrationState();
  if (!s.upToDate) throw new DatabaseNotUpToDate(s.missing);
}

/** The start line: the database's migration and the code's. Never throws. */
export async function announceMigrations(): Promise<string> {
  try {
    const s = await migrationState();
    const line = `[db] migrations: database at ${s.at ?? "none recorded" /* rule4-ok: the startup log line, no migration row in the database */}, code expects ${s.expects}${s.missing.length ? `; missing ${s.missing.join(", ")}` : ""}`;
    console.log(line);
    return line;
  } catch (e) {
    const line = `[db] migrations: could not be read (${(e as Error)?.message ?? e})`;
    console.error(line);
    return line;
  }
}
