/**
 * SCENARIO F, FAILURES AND CONCURRENCY (the owner's order, 10-20): unsupported fields, malformed values, duplicate imports,
 * retries, interrupted jobs, concurrent updates and a partial database failure. Failures are visible and data is protected:
 * every assertion is on the rows read back. Regression tests of FINDINGS AUDIT-4 (one unknown filter name refused the whole
 * search, without the entry form), AUDIT-9 (a failed report save kept no database reason) and T-9 (a refused write replayed
 * in its own turn after the fix it asked for).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { jsonl, read } from "./reportStandIn";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const HEAD = ["Address", "City", "Suite", "Available SF", "Rent", "Lease Type", "CAM"];
const live = (bizId: number) => rows<Record<string, unknown> & { id: number; address: string; space: string | null }>(`select * from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]);
/** A row of HEAD as the reader's program writes it, in our field names (a blank cell left out); `extra`: more keys on each line. */
const lineOf = (r: Array<string | number | null>, extra: Record<string, unknown> = {}) => Object.fromEntries(Object.entries({
  address: r[0], town: r[1], space: r[2], sfMin: r[3], sfMax: r[3], rentMin: r[4], rentMax: r[4], leaseStructure: r[5], basis: r[5], opexMonth: r[6], ...extra,
}).filter(([, v]) => v != null && v !== ""));
async function importSheet(bizId: number, name: string, data: Array<Array<string | number | null>>, extra: Record<string, unknown> = {}, head = HEAD) {
  const up = await upload(bizId, name, await xlsx("Sheet1", head, data), XLSX);
  read.forUpload.set(up.id, { spaces: jsonl(data.map((r) => lineOf(r, extra))), about: JSON.stringify({ report: "listings", listings: data.length, spaces: data.length, buildings: [], fields: [] }) });
  const out = await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, `here is ${name}`);
  return { docId: up.id, out };
}
const historyOf = (bizId: number, docId: number) => rows(`select id from "listingHistory" where "businessId" = $1 and "documentId" = $2`, [bizId, docId]);
type Job = { id: number; status: string; result: Record<string, unknown> | null; error: string | null };
const lastJob = (bizId: number, after: number) => until("the job", () => rows<Job>(`select id, status, result, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and id > $2 order by id desc limit 1`, [bizId, after]),
  (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000).then((r) => r[0]);

describe("F: failures and concurrency", () => {
  it("F1 a fact no fixed field holds among good ones: the good fields are read, the fact is kept among the extras, typed by its entry (the owner, 10-22)", async () => {
    const { bizId } = await newBusiness("f1");
    const { docId } = await importSheet(bizId, "with-cam.xlsx", [["633 Lorimer St", "San Carlos", "Suite A", 3172, 4.25, "NNN", null]], { camRate: 1.45 });
    const j = await lastJob(bizId, 0);
    const h = await historyOf(bizId, docId);
    expect(h.length, JSON.stringify(j.result)).toBe(1);
    const [l] = await rows<{ extras: Record<string, { value: unknown }>; sfMin: number }>(`select extras, "sfMin" from listings where "businessId" = $1`, [bizId]);
    expect({ cam: l.extras.camRate?.value, sf: l.sfMin }).toEqual({ cam: 1.45, sf: 3172 });
  });

  it("F2 malformed cells: the row is kept, each bad value none with its raw kept, the good values typed", async () => {
    const { bizId } = await newBusiness("f2");
    const { docId } = await importSheet(bizId, "bad-cells.xlsx", [["633 Lorimer St", "San Carlos", "Suite A", "TBD", "Call", "NNN", null], ["637 Lorimer St", "San Carlos", "Suite 100", 2050, 3.75, "NNN", null]]);
    await until("the import", () => historyOf(bizId, docId), (r) => r.length === 2);
    const l = await live(bizId);
    const a = l.find((x) => x.address === "633 Lorimer St")!, b = l.find((x) => x.address === "637 Lorimer St")!;
    expect({ sf: a.sfMin, rent: a.rentMonthMin, basis: a.leaseBasis, sfRaw: a.sfRaw, rentRaw: a.rentRaw }).toEqual({ sf: null, rent: null, basis: "NNN", sfRaw: "TBD", rentRaw: "Call" });
    expect({ sf: Number(b.sfMin), rent: Number(b.rentMonthMin) }).toEqual({ sf: 2050, rent: 3.75 });
    const cells = await rows(`select id from "listingCells" where "listingId" = $1 and kind = 'notTyped'`, [a.id]);
    expect(cells.length, "nothing kept as written: a value is typed or none").toBe(0);
  });

  it("F3 the same file imported twice, and named twice: no duplicate listing, one reading per file", async () => {
    const { bizId } = await newBusiness("f3");
    const data = [["633 Lorimer St", "San Carlos", "Suite A", 3172, 4.25, "NNN", null]];
    const first = await importSheet(bizId, "lorimer.xlsx", data);
    await until("the import", () => historyOf(bizId, first.docId), (r) => r.length === 1);
    await tool(bizId, "change_record", { kind: "upload", targetId: first.docId, op: "name", patch: { kind: "market_export" } }, "here it is again");
    const second = await importSheet(bizId, "lorimer (1).xlsx", data);
    await until("the second import", () => historyOf(bizId, second.docId), (r) => r.length === 1);
    await new Promise((r) => setTimeout(r, 1500));
    expect((await live(bizId)).length).toBe(1);
    expect((await historyOf(bizId, first.docId)).length, "naming the same file again writes no second reading").toBe(1);
  });

  it("F4 the same change asked twice is done once: one value, one line on the record of changes", async () => {
    const { bizId } = await newBusiness("f4");
    const { docId } = await importSheet(bizId, "one.xlsx", [["633 Lorimer St", "San Carlos", "Suite A", 3172, 4.25, "NNN", null]]);
    await until("the import", () => historyOf(bizId, docId), (r) => r.length === 1);
    const id = (await live(bizId))[0].id;
    const call = { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "hoodInstalled", value: true, label: "Hood installed", type: "boolean", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } };
    const first = await tool(bizId, "change_record", call, "it has a hood");
    const again = await tool(bizId, "change_record", call, "it has a hood");
    // A listing's added fact is kept among its other facts (extras, #93): one value, and the second ask changed nothing.
    const l = await one<{ extras: Record<string, { value: unknown }> }>(`select extras from listings where id = $1`, [id]);
    expect(l.extras.hoodInstalled?.value, first.text).toBe(true);
    expect(again.text).toMatch(/already (on file|held that)|nothing changed/i);
    const lines = await rows(`select id from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch ? 'extras' and patch->'extras' ? 'hoodInstalled'`, [bizId, id]);
    expect(lines.length, `${first.text}\n${again.text}`).toBe(1);
  });

  it("F5 (T-9) a write refused in a turn runs again in that turn once the fix it asked for is made", async () => {
    const { bizId } = await newBusiness("f5");
    const row = await one<{ id: number }>(`insert into jobs ("businessId", kind, label, status, "startedAt") values ($1, 'chat', 'a turn', 'running', now()) returning id`, [bizId]);
    const { durableSteps } = await import("../../server/turnSteps");
    // The chat's runner: change_record's result as routers.ts hands it to the step ledger (text, held, onCard; no refused flag).
    const run = durableSteps(() => row.id, (t) => t === "query_records", (c: { tool: string; args: Record<string, unknown> }) => tool(bizId, c.tool, c.args, "The Halden deal is 3,600 square feet"));
    const round = { tool: "change_record", args: { kind: "deal", targetId: 999999, op: "update", patch: { spaceSf: 3600, stated: ["spaceSf"] } } };
    const first = await run(round);
    expect(first.text).not.toMatch(/^Done/);
    // The fix: the client and the deal are opened, and its #id is the one the call names (the model passes the id it was given).
    const made = await tool(bizId, "new_client", { name: "Halden Aero", kind: "company", company: [], samePerson: [false] }, "add Halden Aero");
    const clientId = Number(made.text.match(/#(\d+)/)?.[1]);
    expect(Number.isInteger(clientId), made.text).toBe(true);
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const deal = await tool(bizId, "open_deal", { clientId: [clientId], clientSaid: [], kind: "tenant_rep", listingIds: [], facts }, "open a deal for Halden Aero");
    const dealId = Number(deal.text.match(/"dealId":(\d+)/)?.[1]);
    expect(Number.isInteger(dealId), deal.text).toBe(true);
    const again = await run({ tool: "change_record", args: { ...round.args, targetId: dealId } });
    const sameAgain = await run(round);
    const d = await one<{ spaceSf: number | null }>(`select "spaceSf" from deals where id = $1`, [dealId]);
    expect(Number(d.spaceSf), `${deal.text}\n${again.text}`).toBe(3600);
    // The refused call itself, sent again unchanged after the fix (its deal #999999 is still none, so it is refused again, by running: not replayed).
    const ledger = await one<{ l: unknown }>(`select result->'ledger' l from jobs where id = $1`, [row.id]);
    const entries = (ledger.l as Array<{ status: string; refused?: boolean }>) ?? [];
    expect(entries.filter((e) => e.status === "done").some((e) => e.refused), `the refused step is saved as refused, so it is never replayed; ${sameAgain.text.slice(0, 120)}`).toBe(true);
  });

  it("F6 an interrupted report read: the earlier read's rows are kept exactly, the job says why on its own row (AUDIT-9)", async () => {
    const { bizId } = await newBusiness("f6");
    const up = await upload(bizId, "Report.pdf", await pdf([["1. 633 Lorimer St, San Carlos", "Suite A 3,172 SF $4.25 NNN"]]), "application/pdf");
    const line = { listing: "1", page: 1, address: "633 Lorimer St", city: "San Carlos", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25, basis: "NNN" };
    read.queue.push({ spaces: jsonl([line]), about: JSON.stringify({ report: "listings", listings: 1, spaces: 1, buildings: [], fields: [] }) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the report");
    const j1 = await lastJob(bizId, 0);
    expect(j1.status, j1.error ?? "").toBe("done");
    const before = await live(bizId);
    read.queue.push({ fail: "overloaded_error: the call was cut off" });
    await tool(bizId, "change_record", { kind: "market_listing", op: "reread_report", patch: { fileId: up.id } }, "read it again");
    const j2 = await lastJob(bizId, j1.id);
    const after = await live(bizId);
    expect(j2.status).toBe("failed");
    expect(after.map((l) => [l.id, Number(l.sfMin), Number(l.rentMonthMin)])).toEqual(before.map((l) => [l.id, Number(l.sfMin), Number(l.rentMonthMin)]));
    const why = JSON.stringify(await rows(`select result, error from jobs where "businessId" = $1 and id >= $2`, [bizId, j2.id]));
    expect(why, "the reason is on the read's own row").toMatch(/overloaded_error|did not finish|not read/);
  });

  it("F7 a space whose address no listing can keep: the other space is stored, the space left out is named; no check refuses the file (the owner, 10-22)", async () => {
    const { bizId } = await newBusiness("f7");
    const up = await upload(bizId, "Report2.pdf", await pdf([["two listings"]]), "application/pdf");
    const long = `${"9".repeat(330)} Lorimer St`;
    const lines = [
      { listing: "1", page: 1, address: "633 Lorimer St", city: "San Carlos", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25, basis: "NNN" },
      { listing: "2", page: 1, address: long, city: "San Carlos", sfMin: 1000, sfMax: 1000 },
    ];
    read.queue.push({ spaces: jsonl(lines), about: JSON.stringify({ report: "listings", listings: 2, spaces: 2, buildings: [], fields: [] }) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the report");
    const j = await lastJob(bizId, 0);
    expect(j.status, j.error ?? "").toBe("done");
    const all = await rows<{ address: string }>(`select address from listings where "businessId" = $1`, [bizId]);
    expect(all.map((l) => l.address)).toEqual(["633 Lorimer St"]);
    const run = await until("the run's checks", () => rows<{ status: string; flags: string[]; check_ms: number | null }>(`select status, flags, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, up.id]), (r) => r.length > 0 && r[0].check_ms != null);
    expect(run[0].status).toBe("saved");
    expect(run[0].flags.some((f) => f.includes("listing 2") && f.includes("no address")), JSON.stringify(run[0].flags)).toBe(true);
  });

  it("F8 concurrent updates of one listing: both fields kept; one value of a field stays current, the other in its history", async () => {
    const { bizId } = await newBusiness("f8");
    const { docId } = await importSheet(bizId, "one.xlsx", [["633 Lorimer St", "San Carlos", "Suite A", 3172, 4.25, "NNN", null]]);
    await until("the import", () => historyOf(bizId, docId), (r) => r.length === 1);
    const id = (await live(bizId))[0].id;
    const set = (key: string, value: unknown, type: string) => tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key, value, label: key, type, ...(type === "number" ? { unit: "ft" } : {}), differentFrom: "a fact of the test's own that no field holds", provenance: "stated" } }, `${key} ${String(value)}`);
    await set("hoodInstalled", true, "boolean");
    const first = await set("frontageFt", 40, "number");
    const said = await Promise.all([set("hoodInstalled", false, "boolean"), set("frontageFt", 45, "number"), set("frontageFt", 50, "number")]);
    // The listing's other facts (extras, #93) hold both fields, untouched by the other's write; the last value of frontage is current.
    const l = await one<{ extras: Record<string, { value: unknown }> }>(`select extras from listings where id = $1`, [id]);
    expect(l.extras.frontageFt?.value, [first, ...said].map((o) => o.text.slice(0, 300)).join("\n")).toBeDefined();
    expect(l.extras.hoodInstalled?.value).toBe(false);
    expect([45, 50]).toContain(Number(l.extras.frontageFt?.value));
    // The value before stays in the history of changes.
    const history = await rows<{ value: string }>(`select distinct patch->'extras'->'frontageFt'->>'value' as value from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch ? 'extras' and patch->'extras' ? 'frontageFt'`, [bizId, id]);
    expect(history.map((h) => Number(h.value))).toEqual(expect.arrayContaining([45, 50]));
  });

  it("F9 two imports of the same space at once make one listing", async () => {
    const { bizId } = await newBusiness("f9");
    const data = [["633 Lorimer St", "San Carlos", "Suite A", 3172, 4.25, "NNN", null]];
    const [a, b] = await Promise.all([importSheet(bizId, "a.xlsx", data), importSheet(bizId, "b.xlsx", data)]);
    await until("both imports", async () => [(await historyOf(bizId, a.docId)).length, (await historyOf(bizId, b.docId)).length], (n) => n[0] === 1 && n[1] === 1);
    expect((await live(bizId)).length).toBe(1);
  });

  it("F12 many imports at once across accounts, beside a report read, all land: none starved or blocked", async () => {
    const t0 = Date.now();
    const accounts = await Promise.all([1, 2, 3, 4].map((i) => newBusiness(`f12-${i}`)));
    const report = await upload(accounts[0].bizId, "Busy.pdf", await pdf([["1. 633 Lorimer St"]]), "application/pdf");
    read.queue.push({ spaces: jsonl([{ listing: "1", page: 1, address: "700 Lorimer St", city: "San Carlos", sfMin: 1000, sfMax: 1000 }]), about: JSON.stringify({ report: "listings", listings: 1, spaces: 1, buildings: [], fields: [] }) });
    const sheets = accounts.flatMap(({ bizId }) => [1, 2, 3].map((n) => ({ bizId, name: `batch-${n}.xlsx`, data: [[`${100 * n} Elm St`, "San Carlos", `Suite ${n}`, 1000 * n, 2 + n, "NNN", null]] })));
    const [, ...docs] = await Promise.all([
      tool(accounts[0].bizId, "change_record", { kind: "upload", targetId: report.id, op: "name", patch: { kind: "market_export" } }, "the busy report"),
      ...sheets.map((s) => importSheet(s.bizId, s.name, s.data)),
    ]);
    await until("every import", async () => (await Promise.all(sheets.map((s, i) => historyOf(s.bizId, (docs[i] as { docId: number }).docId)))).map((r) => r.length), (n) => n.every((x) => x === 1), 120_000);
    for (const { bizId } of accounts) expect((await live(bizId)).filter((l) => /Elm St/.test(l.address)).length).toBe(3);
    await until("the report read beside them", () => rows(`select id from listings where "businessId" = $1 and address = '700 Lorimer St'`, [accounts[0].bizId]), (r) => r.length === 1, 120_000);
    console.log(`[F12] 12 sheet imports on 4 accounts and 1 report read landed in ${Date.now() - t0} ms`);
  });

  it("F10 (AUDIT-4) a condition with an op that is none of the read's turns the call back, naming the ops it takes", async () => {
    const { bizId } = await newBusiness("f10");
    const out = await tool(bizId, "query_records", { kind: "contact", where: [{ field: "lastVisitDate", op: "equals", value: "2026-08-01" }] }, "who visited that day");
    const o = JSON.parse(out.text.split("\n")[0]) as { refused?: string[] };
    expect(o.refused?.join(" ")).toMatch(/is none of eq, ne/);
  });

  it("F11 nothing in the whole run reached another host", () => {
    // The listings' background geocoder (listingCoords.ts, the Census service) tries and is refused here; nothing else may try.
    expect(((globalThis as { __lifecycleOutside?: string[] }).__lifecycleOutside ?? []).filter((u) => !u.includes("geocoding.geo.census.gov"))).toEqual([]);
    expect(read.refused).toEqual([]);
  });
});
