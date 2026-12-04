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

  // The screens' own reads, called as the web app calls them (the signed-in owner's request). What each must do when its
  // table cannot be read is stated exactly: fail the request (the screen shows its error state), or name what was not read.
  const callerFor = async () => {
    const { appRouter } = await import("../../server/routers");
    const { getUserById } = await import("../../server/db");
    return appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: {} as never, user: (await getUserById(userId)) as never }) as any;
  };
  const MUST_FAIL: Array<{ name: string; table: string; call: (c: any) => Promise<unknown> }> = [
    { name: "the Customers screen's list", table: "customers", call: (c) => c.retention.listContacts({}) },
    { name: "the Customers screen's counts", table: "customers", call: (c) => c.retention.stats() },
    { name: "the Deals screen's list", table: "deals", call: (c) => c.deals.list({}) },
    { name: "the Properties screen", table: "properties", call: (c) => c.deals.propertyOverview() },
  ];
  for (const sc of MUST_FAIL) {
    it(`${sc.name} fails the request when its table cannot be read, and answers again once it can`, async () => {
      const caller = await callerFor();
      // Readable: the call answers. So the failure below is the unreadable table and nothing else.
      await expect(sc.call(caller)).resolves.toBeDefined();
      const { threw, out } = await whileUnreadable(sc.table, () => sc.call(caller));
      expect(threw, `it answered instead of failing: ${JSON.stringify(out).slice(0, 200)}`).not.toBeNull();
      await expect(sc.call(caller)).resolves.toBeDefined();
    });
  }

  it("the Clients screen names what it could not read, instead of showing an empty list as the truth", async () => {
    const caller = await callerFor();
    const fine = await caller.deals.clientsParts();
    expect(fine.notRead).toEqual([]);
    const { threw, out } = await whileUnreadable("searches", () => caller.deals.clientsParts());
    expect(threw).toBeNull();
    expect((out as { notRead: string[] }).notRead).toContain("searches");
  });

  it("the table is back afterwards, and the same read answers normally", async () => {
    const after = await tool(bizId, "query_records", { kind: "contact" });
    expect(after.text).toContain("Corvid Partners");
  });

  it("a read says none only when it found none, so a reply that says none can be checked against it", async () => {
    const { withJudgmentLabels } = await import("../../server/_core/judgmentLabels");
    const { rejectionsFromClaims } = await import("../../server/judgmentCheck");
    const noneClaim = (sentence: string, records: string[] = []) => [{ judgment: "none" as const, stance: "stated" as const, saysZero: true, sentence, records }];
    // Contacts are on file: the read gives no "none" label, and a reply that says there are none is rejected.
    const found = await withJudgmentLabels(() => tool(bizId, "query_records", { kind: "contact" }));
    expect(found.labels.some((l) => l.label === "none")).toBe(false);
    expect(rejectionsFromClaims("You have no contacts.", noneClaim("You have no contacts."), found.labels).map((r) => r.judgment)).toContain("none");
    // No deals are on file: the read gives the "none" label, and a reply that says so passes.
    const empty = await withJudgmentLabels(() => tool(bizId, "query_records", { kind: "deal" }));
    expect(empty.labels.some((l) => l.label === "none")).toBe(true);
    expect(rejectionsFromClaims("There are no deals.", noneClaim("There are no deals.", empty.labels.find((l) => l.label === "none")?.names ?? []), empty.labels)).toEqual([]);
  });

  it("a name in a reply is said as not read, never as not on file", async () => {
    const { renderMarkers } = await import("../../server/nameMarkers");
    const { withBusinessScope } = await import("../../server/tenant");
    const [c] = await rows<{ id: number }>(`select id from customers where "businessId" = $1`, [bizId]);
    const { out } = await whileUnreadable("customers", () => withBusinessScope(bizId, () => renderMarkers(bizId, `It is for {{contact:${c.id}}}`)));
    expect(out?.text).toBe("It is for a name that could not be read just now");
  });

  it("a letter is not started without the space or the client it is for", async () => {
    const { contactDeal } = await import("../../server/verticals/realestate/generate");
    const { withBusinessScope } = await import("../../server/tenant");
    const [c] = await rows<{ id: number }>(`select id from customers where "businessId" = $1`, [bizId]);
    const start = () => withBusinessScope(bizId, () => contactDeal(bizId, { contactId: c.id, listingId: 1 }));
    expect(await start()).toMatchObject({ title: "Corvid Partners" });
    expect((await whileUnreadable("customers", start)).threw).toBeTruthy();
    expect((await whileUnreadable("listings", start)).threw).toBeTruthy();
  });

  it("a fact tied to a record that could not be read is not refused as no such record", async () => {
    const { keepEntry } = await import("../../server/knowledge");
    const { withBusinessScope } = await import("../../server/tenant");
    const [c] = await rows<{ id: number }>(`select id from customers where "businessId" = $1`, [bizId]);
    const { threw, out } = await whileUnreadable("customers", () => withBusinessScope(bizId, () => keepEntry(bizId, { summary: "Wants parking", words: "They want parking.", medium: "text", usage: "internal", sensitivity: [], links: [{ kind: "contact", id: c.id }] } as never, {})));
    expect(threw ?? JSON.stringify(out)).not.toContain("there is no contact");
    expect(threw).toBeTruthy();
  });
});
