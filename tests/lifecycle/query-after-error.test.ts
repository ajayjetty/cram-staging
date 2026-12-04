/** A query that fails answers for itself, and the next one on the same connection gets its own answer. */
import { expect, it } from "vitest";
import postgres from "postgres";

it("a failed query never shifts the answers after it", async () => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const ask = (q: string, params: number[] = []) => sql.unsafe(q, params).then((r) => r[0]?.n ?? "no row", (e: { code?: string }) => e.code);
  await ask("create temp table t_after_error (n int not null)");
  const got: unknown[] = [];
  for (let i = 1; i <= 3; i++) {
    got.push(await ask("select nope from users")); // refused when read
    got.push(await ask("select $1::int as n", [i]));
    got.push(await ask("insert into t_after_error select nullif($1::int, $1::int) returning n", [i])); // refused when run
    got.push(await ask("select $1::int + 10 as n", [i]));
  }
  await sql.end();
  expect(got).toEqual([1, 2, 3].flatMap((i) => ["42703", i, "23502", i + 10]));
});
