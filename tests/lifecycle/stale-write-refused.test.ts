/**
 * TWO PEOPLE EDIT THE SAME TASK FROM THE SAME STARTING POINT: THE SECOND EDIT IS REFUSED, NOT SILENTLY LAID OVER THE FIRST.
 *
 * Both read the task at version N. The first write goes through and raises the version. The second, still saying it read
 * version N, is refused as stale and changes nothing. A write that read the new version goes through.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("a stale write is refused", () => {
  it("the second of two edits made on the same version changes nothing", async () => {
    const { bizId } = await newBusiness("stale-write");
    const { withBusinessScope } = await import("../../server/tenant");
    const { createTask, TASK_STORE } = await import("../../server/taskStore");
    const task = await withBusinessScope(bizId, () => createTask(bizId, { title: "Call the landlord about the roof" }, { said: "remind me to call the landlord about the roof" }));
    const read = async () => one<{ title: string; version: number }>(`select title, version from tasks where id = $1`, [task.id]);
    const seen = (await read()).version;

    const first = await withBusinessScope(bizId, () => TASK_STORE.update(bizId, task.id, { title: "Call the landlord about the roof leak" }, { domain: true, op: "update", expectVersion: seen, said: "first editor" }));
    expect(first.ok, JSON.stringify(first).slice(0, 200)).toBe(true);
    expect((await read()).version).toBeGreaterThan(seen);

    const second = await withBusinessScope(bizId, () => TASK_STORE.update(bizId, task.id, { title: "Email the landlord instead" }, { domain: true, op: "update", expectVersion: seen, said: "second editor" }));
    expect(second.ok).toBe(false);
    expect((second as { stale?: boolean }).stale).toBe(true);
    // The first editor's words stand.
    expect((await read()).title).toBe("Call the landlord about the roof leak");

    const now = (await read()).version;
    const third = await withBusinessScope(bizId, () => TASK_STORE.update(bizId, task.id, { title: "Email the landlord instead" }, { domain: true, op: "update", expectVersion: now, said: "second editor, after reading again" }));
    expect(third.ok).toBe(true);
    expect((await read()).title).toBe("Email the landlord instead");
  });

  // A contact, a building, a listing, a client's search, a deal and a listing deal (task 36): the same two writers, through each kind's own store.
  for (const kind of ["contact", "property", "market_listing", "client_search", "deal", "listing"]) {
    it(`the same holds for a ${kind}`, async () => {
      const { allContracts } = await import("../../server/entities/registry");
      const { getTableName } = await import("drizzle-orm");
      const { storeOf } = await import("../../server/entities/store");
      const { withBusinessScope } = await import("../../server/tenant");
      const { changeTries, seedRecord } = await import("./anyRecord");
      const c = ((await allContracts()) as any[]).find((x) => x.name === kind);
      expect(c?.version, `${kind} keeps a version`).toBeTruthy();
      const table = getTableName(c.table);
      const { bizId } = await newBusiness(`stale-${kind}`);
      const id = await seedRecord(c, bizId, table);
      const version = async () => Number((await one<{ version: number }>(`select version from "${table}" where "${c.idColumn.name}" = $1`, [id])).version);
      const write = (patch: Record<string, unknown>, expectVersion: number) => withBusinessScope(bizId, () => storeOf(c).update(bizId, id, patch, { domain: true, op: "update", expectVersion, said: "an edit" } as never)) as Promise<{ ok: boolean; stale?: boolean }>;
      // Two different values one fact of the kind takes: the first editor's and the second's.
      const seen = await version();
      let field = "", first: unknown, second: unknown;
      for (const [k, f] of Object.entries(c.fields) as Array<[string, any]>) {
        const tries = changeTries(c, k, f);
        const v1 = tries[0], v2 = typeof v1 === "string" ? `${v1} again` : null;
        if (v2 == null) continue;
        if ((await write({ [k]: v1 }, seen)).ok) { field = k; first = v1; second = v2; break; }
      }
      expect(field, `a fact of the ${kind} its store takes`).not.toBe("");
      expect(await version()).toBeGreaterThan(seen);
      const column = c.fields[field].column.name;
      const stale = await write({ [field]: second }, seen);
      expect(stale.ok).toBe(false);
      expect(stale.stale).toBe(true);
      expect((await one<Record<string, unknown>>(`select "${column}" as v from "${table}" where "${c.idColumn.name}" = $1`, [id])).v).toBe(first);
      expect((await write({ [field]: second }, await version())).ok).toBe(true);
    });
  }
});
