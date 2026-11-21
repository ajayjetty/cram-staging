/**
 * THE LAST MODEL CALLS, EACH WITH ITS SIZE, TIME AND COST.
 *
 *   pnpm run model:calls            the last 20
 *   pnpm run model:calls -- 50      the last 50
 *
 * Reads the database named by DATABASE_URL. With none set it reads the demo's own database, which is up while
 * `pnpm demo` runs. It only reads. Every model call writes one row to the usage table (server/_core/usage.ts); a call
 * inside a chat turn also has a row with how long it took (chatRounds), joined here by its turn.
 */
import postgres from "postgres";

const url = (process.env.DATABASE_URL ?? "").trim() || `postgres://postgres:postgres@127.0.0.1:${Number(process.env.DEMO_DB_PORT || 54329)}/postgres`;
const asked = Number(process.argv.slice(2).find((a) => Number.isInteger(Number(a)) && Number(a) > 0));
const limit = Math.min(asked || 20, 500);

type Call = { at: Date; businessId: number | null; feature: string; model: string; promptTokens: number; cachedTokens: number; completionTokens: number; costMicros: number; ms: string | null };

const local = new URL(url).hostname === "127.0.0.1" || new URL(url).hostname === "localhost";
const sql = postgres(url, { max: 1, ssl: local || process.env.DATABASE_SSL === "false" ? false : "require", onnotice: () => undefined });

try {
  const calls = await sql<Call[]>`
    select u."createdAt" as at, u."businessId", u.feature, u.model, u."promptTokens", u."cachedTokens", u."completionTokens", u."costMicros",
           (select string_agg(r.ms::text, '+' order by r.round) from "chatRounds" r where r."turnId" = u."turnId" and u."turnId" is not null) as ms
    from "aiUsage" u order by u.id desc limit ${limit}`;
  if (!calls.length) {
    console.log("No model call is on record yet. The built-in stand-in is not a model and records none; set a model key and ask something.");
  } else {
    const head = ["when (UTC)", "account", "feature", "model", "in", "cached", "out", "cost USD", "turn ms"];
    const lines = calls.map((c) => [
      c.at.toISOString().slice(0, 19).replace("T", " "), c.businessId == null ? "none" : String(c.businessId), c.feature, c.model,
      String(c.promptTokens), String(c.cachedTokens), String(c.completionTokens), (c.costMicros / 1_000_000).toFixed(6), c.ms ?? "not in a chat turn",
    ]);
    const width = head.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i].length)));
    for (const row of [head, ...lines]) console.log(row.map((cell, i) => cell.padEnd(width[i])).join("  "));
    const total = calls.reduce((sum, c) => sum + c.costMicros, 0) / 1_000_000;
    console.log(`\n${calls.length} call(s), ${total.toFixed(6)} USD in all. "turn ms" is each model round of the chat turn the call ran in.`);
  }
} catch (e) {
  console.error(`The model calls could not be read from ${new URL(url).host}: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}
