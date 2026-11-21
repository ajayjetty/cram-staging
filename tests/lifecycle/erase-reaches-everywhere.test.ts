/**
 * ERASE MEANS GONE: A DELETED KNOWLEDGE ENTRY'S WORDS ARE IN NO TABLE OF THE ACCOUNT.
 *
 * An entry with a phrase that appears nowhere else is kept. The phrase is then searched for in every column of every table
 * that holds the account's rows. It is found (the entry is really stored and indexed). The entry is erased. The same sweep
 * then finds the phrase nowhere: not in the entry, its versions, the search index, or the record of changes.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const PHRASE = "zanzibar quillfeather 7731";

/** Every table with an account column, and how many of this account's rows hold the phrase in any column. */
async function sweep(bizId: number): Promise<Record<string, number>> {
  const tables = await rows<{ t: string }>(`
    select c.relname as t from pg_class c
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'businessId' and not a.attisdropped
    where c.relkind = 'r' order by 1`);
  const found: Record<string, number> = {};
  for (const { t } of tables) {
    const [r] = await rows<{ n: string }>(`select count(*) as n from "${t}" x where x."businessId" = $1 and x::text ilike $2`, [bizId, `%${PHRASE}%`]);
    if (Number(r.n) > 0) found[t] = Number(r.n);
  }
  return found;
}

describe("erase reaches every store", () => {
  it("a deleted entry's words are in no table of the account", async () => {
    const { bizId, userId } = await newBusiness("erase");
    const { withBusinessScope } = await import("../../server/tenant");
    const { keepEntry, changeEntry, eraseEntry } = await import("../../server/knowledge");
    const kept = await withBusinessScope(bizId, () => keepEntry(bizId, {
      words: `The landlord's private note: ${PHRASE}. Keep this between us.`, summary: `A private note about ${PHRASE}`,
      medium: "text", kind: "note", usage: "private", sensitivity: [],
    } as never, { userId, said: `remember this: ${PHRASE}` }));
    expect("refused" in kept ? kept.refused : "", JSON.stringify(kept).slice(0, 300)).toBe("");
    const id = (kept as { id: number }).id;
    // A second version, so the sweep also covers an earlier version's words.
    await withBusinessScope(bizId, () => changeEntry(bizId, id, { words: `Changed wording, still about ${PHRASE}.`, summary: `Second version about ${PHRASE}` } as never, { userId, said: "change it", tz: "America/Los_Angeles" })).catch(() => undefined);

    const before = await sweep(bizId);
    expect(Object.keys(before).length, "the phrase is stored somewhere before the erase").toBeGreaterThan(0);

    const erased = await withBusinessScope(bizId, () => eraseEntry(bizId, id, { userId, tz: "America/Los_Angeles" }));
    expect("refused" in erased ? erased.refused : "", JSON.stringify(erased).slice(0, 300)).toBe("");

    const after = await sweep(bizId);
    expect(after, `still holding the phrase after the erase (before: ${JSON.stringify(before)})`).toEqual({});
  });
});
