/**
 * A READ THAT FAILED IS SAID AS FAILED, NEVER AS "NONE ON FILE".
 *
 * For each main read, the table it reads is made unreadable for a moment (renamed away, in the throwaway database), the
 * read is made the way the app makes it, and the table is put back. The read must either throw, or answer in words that
 * say it could not be read. It must never answer that there is nothing on file, and never answer with an empty list as
 * if that were the truth.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql, rows, tool } from "./helpers";

let bizId = 0, userId = 0;
beforeAll(async () => {
  ({ bizId, userId } = await newBusiness("failed-read"));
  await tool(bizId, "new_client", { name: "Corvid Partners", kind: "company", company: [], samePerson: [false] }, "add Corvid Partners");
});
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

/** Runs `read` while `table` cannot be read, then puts the table back whatever happened. */
async function whileUnreadable<T>(table: string, read: () => Promise<T>): Promise<{ threw: string | null; out: T | null }> {
  await rows(`alter table "${table}" rename to "${table}__away"`);
  try {
    try { return { threw: null, out: await read() }; }
    catch (e) { return { threw: String((e as Error)?.message ?? e), out: null }; }
  } finally { await rows(`alter table "${table}__away" rename to "${table}"`); }
}

/** Words that would tell the owner there is nothing, when the truth is that the read failed. */
const SAYS_NONE = /\b(no|none|nothing|0)\b[^.\n]{0,40}\b(on file|yet|found|contacts?|customers?|buildings?|searches|deals?|tasks?)\b/i;
const SAYS_FAILED = /could not be read|couldn't be read|could not read|not read just now|cannot be read|failed/i;

const READS: Array<{ name: string; table: string; kind: string }> = [
  { name: "contacts", table: "customers", kind: "contact" },
  { name: "buildings", table: "properties", kind: "property" },
  { name: "client searches", table: "searches", kind: "client_search" },
  { name: "deals", table: "deals", kind: "deal" },
  { name: "tasks", table: "tasks", kind: "task" },
];

describe("a failed read is said as failed", () => {
  for (const r of READS) {
    it(`reading ${r.name} through the read tool`, async () => {
      const { threw, out } = await whileUnreadable(r.table, () => tool(bizId, "query_records", { kind: r.kind }));
      if (threw != null) return; // Thrown to the caller: the chat loop reports a thrown tool as failed.
      const text = (out as { text: string }).text;
      expect(text, text).toMatch(SAYS_FAILED);
      expect(text.split("\n{")[0], text).not.toMatch(SAYS_NONE);
    });
  }

  // The screens' own reads, called as the web app calls them (the signed-in owner's request).
  const SCREENS: Array<{ name: string; table: string; call: (c: any) => Promise<unknown>; emptyIs: (out: any) => boolean }> = [
    { name: "the Customers screen's list", table: "customers", call: (c) => c.retention.listContacts({}), emptyIs: (o) => Array.isArray(o) ? o.length === 0 : Array.isArray(o?.contacts ?? o?.items ?? o?.rows) && (o.contacts ?? o.items ?? o.rows).length === 0 },
    { name: "the Customers screen's counts", table: "customers", call: (c) => c.retention.stats(), emptyIs: (o) => !!o && Number(o.total ?? o.customers ?? -1) === 0 },
    { name: "the Deals screen's list", table: "deals", call: (c) => c.deals.list({}), emptyIs: (o) => Array.isArray(o) ? o.length === 0 : Array.isArray(o?.deals) && o.deals.length === 0 },
    { name: "the Clients screen", table: "searches", call: (c) => c.deals.clientsParts(), emptyIs: (o) => !!o && !o.notRead && !JSON.stringify(o).includes("could not") && Array.isArray(o.clients ?? o.rows ?? o.searches) && (o.clients ?? o.rows ?? o.searches).length === 0 },
    { name: "the Properties screen", table: "properties", call: (c) => c.deals.propertyOverview(), emptyIs: (o) => !!o && !JSON.stringify(o).includes("could not") && Array.isArray(o.properties ?? o.buildings ?? o.rows) && (o.properties ?? o.buildings ?? o.rows).length === 0 },
  ];
  for (const sc of SCREENS) {
    it(`${sc.name} does not answer an empty list when its table cannot be read`, async () => {
      const { appRouter } = await import("../../server/routers");
      const { getUserById } = await import("../../server/db");
      const user = await getUserById(userId);
      const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: {} as never, user: user as never });
      // With the table readable, the call works: so a failure below is the unreadable table, not a wrong call.
      await sc.call(caller);
      const { threw, out } = await whileUnreadable(sc.table, () => sc.call(caller));
      if (threw != null) return; // The request fails and the screen shows its error state.
      expect(sc.emptyIs(out), `answered as if empty: ${JSON.stringify(out).slice(0, 300)}`).toBe(false);
    });
  }

  it("the table is back afterwards, and the same read answers normally", async () => {
    const after = await tool(bizId, "query_records", { kind: "contact" });
    expect(after.text).toContain("Corvid Partners");
  });

  it("a read says none only when it found none, so a reply that says none can be checked against it", async () => {
    const { withJudgmentLabels } = await import("../../server/_core/judgmentLabels");
    const { judgmentsNotLabeled } = await import("../../server/judgmentCheck");
    // Contacts are on file: the read gives no "none" label, and a reply that says there are none is rejected.
    const found = await withJudgmentLabels(() => tool(bizId, "query_records", { kind: "contact" }));
    expect(found.labels.some((l) => l.label === "none")).toBe(false);
    expect(judgmentsNotLabeled("You have no contacts.", found.labels).map((r) => r.judgment)).toContain("none");
    // No deals are on file: the read gives the "none" label, and a reply that says so passes.
    const empty = await withJudgmentLabels(() => tool(bizId, "query_records", { kind: "deal" }));
    expect(empty.labels.some((l) => l.label === "none")).toBe(true);
    expect(judgmentsNotLabeled("There are no deals.", empty.labels)).toEqual([]);
  });
});
