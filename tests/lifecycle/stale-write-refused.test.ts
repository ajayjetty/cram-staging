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
});
