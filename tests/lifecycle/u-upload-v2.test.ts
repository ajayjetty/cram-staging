/**
 * THE UPLOAD PIPELINE, PROVED FREE (UPLOAD-PLAN phases 0-4, the owner's approval 10-22): the two answer keys as the hand-back
 * Claude's parser would write (uploadV2StandIn.ts), through the app's own job on a laptop database, read back from the database.
 *  - the V2 portfolio (Retail_Portfolio_Stress_12PlusMB_V2.pdf, 132 properties, 462 suites) and the realistic 2026 report
 *    (Retail_Leasing_Stress_Realistic_2026.pdf, 184 properties, 551 suites): every suite stored, 0 wrong core values, extras typed;
 *  - the save's time, the checks after the save on extraction_runs, every row stamped upload_v2 with its parser and job;
 *  - the same layout again (another account): the cached parser is used, the parser writing skipped;
 *  - a forced failure part way through the save: nothing of the document stays (one transaction);
 *  - an old upload function called inside the job: the job fails, "old upload path called", counted.
 * The two PDFs are read from ~/Downloads when present (the owner's files); absent, the scenarios that need them are skipped.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { portfolioHandBack, realisticHandBack, type HandBackFiles, type KeyProperty } from "./uploadV2StandIn";
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";
import { OLD_CALLS } from "../../server/verticals/realestate/uploadV2/guard";
import { pagesOf } from "../../server/verticals/realestate/uploadV2/pages";

const WORK = join(homedir(), "Desktop/Claude Projects/Cram-work");
const V2_PDF = join(homedir(), "Downloads/Retail_Portfolio_Stress_12PlusMB_V2.pdf");
const R26_PDF = join(homedir(), "Downloads/Retail_Leasing_Stress_Realistic_2026.pdf");
const V2_KEY = join(WORK, "ground-truth/expected-portfolio-v2.json");
const R26_KEY = join(WORK, "night-1019/runs-1021/expected-realistic-2026.json");
const have = existsSync(V2_PDF) && existsSync(R26_PDF) && existsSync(V2_KEY) && existsSync(R26_KEY);

/** What the stand-in sandbox hands back, by upload id; and what each call was given. */
const handBacks = new Map<number, HandBackFiles | (() => Promise<HandBackFiles>)>();
const given: Array<{ docId: number; extra: string[]; instruction: string }> = [];
modelPart.sandbox = async ({ docId, extra, instruction }) => {
  given.push({ docId, extra: extra.map((e) => e.name), instruction });
  const h = handBacks.get(docId);
  if (!h) throw new Error(`no stand-in hand-back for upload ${docId}`);
  const f = typeof h === "function" ? await h() : h;
  return { callMs: 1234, files: [{ name: "parser.py", text: f.program }, { name: "listings.jsonl", text: f.listings }, { name: "properties.jsonl", text: f.properties }, { name: "report.json", text: f.report }] };
};
modelPart.page = async () => { throw new Error("no page fallback expected in this test"); };

type Job = { id: number; status: string; result: Record<string, unknown> | null; error: string | null };
async function readAndWait(bizId: number, docId: number): Promise<Job> {
  const before = (await rows<{ m: number | null }>(`select max(id) as m from jobs where "businessId" = $1`, [bizId]))[0]?.m ?? 0;
  const named = await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "Here is the report");
  expect(named.text).toMatch(/named market_export/);
  return until("the read's job", () => rows<Job>(`select id, status, result, error from jobs where "businessId" = $1 and kind = 'document' and id > $2 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId, before]),
    (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 300_000).then((r) => r[0]);
}
type Run = Record<string, unknown> & { status: string; status_line: string | null; check_ms: number | null };
const runOf = (bizId: number, docId: number) => until("the run's checks", () => rows<Run>(`select * from extraction_runs where business_id = $1 and doc_id = $2 order by id desc limit 1`, [bizId, docId]),
  (r) => r.length > 0 && (r[0].status === "failed" || r[0].check_ms != null), 120_000).then((r) => r[0]);

/** Each stored suite against the key: the core values, field by field; every difference named. */
async function wrongCoreValues(bizId: number, docId: number, key: KeyProperty[], rentOf: (s: Record<string, unknown>) => { value: number | null; unit: string | null; perSfMonth: number | null }, availOf: (s: Record<string, unknown>) => string): Promise<string[]> {
  const stored = await rows<Record<string, unknown>>(`select h.*, h."availableBy"::text as "availableBy" from "listingHistory" h where h."businessId" = $1 and h."documentId" = $2 and h."removedAt" is null`, [bizId, docId]);
  const at = new Map(stored.map((s) => [`${s.reportListing}|${s.space}`, s] as const));
  const out: string[] = [];
  const near = (a: unknown, b: number | null) => (b == null ? a == null : typeof a === "number" && Math.abs(a - b) < 0.0001);
  for (const p of key) for (const s of p.suites) {
    const k = `${p.pid}|${s.suite}`;
    const r = at.get(k);
    if (!r) { out.push(`${k}: not stored`); continue; }
    const rent = rentOf(s);
    const checks: Array<[string, boolean]> = [["address", r.address === p.address], ["town", r.town === p.town], ["sf", r.sfMin === s.sf && r.sfMax === s.sf],
      ["rent value", near(r.rentMin, rent.value)], ["rent unit", (r.rentQuoteUnit ?? null) === rent.unit], ["rent per SF per month", near(r.rentMonthMin, rent.perSfMonth)],
      ["basis", (r.leaseBasis ?? null) === (s.basis ?? null)], ["availability", r.availability === availOf(s)], ["contact email", r.contactEmail === String(p.email).toLowerCase()],
      ["contact", r.contact === p.contact], ["company", r.leasingCompany === p.company]];
    for (const [f, ok] of checks) if (!ok) out.push(`${k}: ${f}`);
  }
  return out;
}

describe.skipIf(!have)("U: the upload pipeline, the hand-back from the answer keys, saved on a laptop database", () => {
  let bizA = 0, v2Doc = 0, r26Doc = 0;
  let v2Job: Job, r26Job: Job;
  const v2Key = have ? (JSON.parse(readFileSync(V2_KEY, "utf8")) as KeyProperty[]) : [];
  const r26Key = have ? (JSON.parse(readFileSync(R26_KEY, "utf8")) as KeyProperty[]) : [];
  const ms: Record<string, number> = {};

  beforeAll(async () => {
    ({ bizId: bizA } = await newBusiness("u"));
    const v2 = await upload(bizA, "Retail_Portfolio_Stress_12PlusMB_V2.pdf", readFileSync(V2_PDF), "application/pdf");
    v2Doc = v2.id;
    handBacks.set(v2Doc, portfolioHandBack(v2Key, pagesOf(v2.text), { properties: 132, spaces: 462 }));
    let t = Date.now();
    v2Job = await readAndWait(bizA, v2Doc);
    ms.v2 = Date.now() - t;
    const r26 = await upload(bizA, "Retail_Leasing_Stress_Realistic_2026.pdf", readFileSync(R26_PDF), "application/pdf");
    r26Doc = r26.id;
    handBacks.set(r26Doc, realisticHandBack(r26Key, pagesOf(r26.text), { properties: 184, spaces: 551 }));
    t = Date.now();
    r26Job = await readAndWait(bizA, r26Doc);
    ms.r26 = Date.now() - t;
  }, 900_000);

  it("V2: 462 suites and 132 properties stored, 0 wrong core values", async () => {
    expect(v2Job.status, v2Job.error ?? "").toBe("done");
    const n = await one<{ n: number }>(`select count(*)::int n from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null`, [bizA, v2Doc]);
    expect(n.n).toBe(462);
    const p = await one<{ n: number }>(`select count(*)::int n from properties where "businessId" = $1 and "sourceDocumentId" = $2`, [bizA, v2Doc]);
    expect(p.n).toBe(132);
    const wrong = await wrongCoreValues(bizA, v2Doc, v2Key, (s) => {
      const v = s.rentAmount as number | null, u = s.rentUnit as string | null, sf = s.sf as number;
      return { value: v, unit: u, perSfMonth: v == null ? null : Math.round((u === "usd_per_sf_per_month" ? v : u === "usd_per_sf_per_year" ? v / 12 : v / sf) * 10000) / 10000 };
    }, (s) => String(s.availability));
    console.log(`[U] V2 wrong core values: ${wrong.length}${wrong.length ? `: ${wrong.slice(0, 20).join("; ")}` : ""}`);
    expect(wrong).toEqual([]);
  });

  it("realistic 2026: 551 suites and 184 properties stored, 0 wrong core values", async () => {
    expect(r26Job.status, r26Job.error ?? "").toBe("done");
    const n = await one<{ n: number }>(`select count(*)::int n from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null`, [bizA, r26Doc]);
    expect(n.n).toBe(551);
    const p = await one<{ n: number }>(`select count(*)::int n from properties where "businessId" = $1 and "sourceDocumentId" = $2`, [bizA, r26Doc]);
    expect(p.n).toBe(184);
    const wrong = await wrongCoreValues(bizA, r26Doc, r26Key, (s) => ({ value: s.rent as number, unit: "usd_per_sf_per_month", perSfMonth: s.rent as number }), (s) => String(s.avail));
    console.log(`[U] realistic wrong core values: ${wrong.length}${wrong.length ? `: ${wrong.slice(0, 20).join("; ")}` : ""}`);
    expect(wrong).toEqual([]);
  });

  it("extras are typed on suites and buildings; property facts in their columns with their raw twins", async () => {
    const s = await one<{ extras: Record<string, { value: unknown; unit: string }> }>(`select extras from listings where "businessId" = $1 and "lastDocumentId" = $2 and extras ? 'power' limit 1`, [bizA, v2Doc]);
    expect(typeof s.extras.power.value).toBe("number");
    expect(s.extras.power.unit).toBe("amps");
    const b = await one<Record<string, unknown> & { extras: Record<string, { value: unknown; unit: string | null }> }>(`select * from properties where "businessId" = $1 and "sourcePropertyId" = 'PR-26001'`, [bizA]);
    expect(b.extras.frontage).toMatchObject({ value: 55, unit: "ft" });
    expect(b.extras.parking_ratio).toMatchObject({ value: 2, unit: "per_1000_sf" });
    expect(b.yearBuilt).toBe(1980);
    expect(b.yearBuiltRaw).toBe("1980");
    const v = await one<Record<string, unknown>>(`select * from properties where "businessId" = $1 and "sourcePropertyId" = 'PRT-02026'`, [bizA]);
    expect(v.buildingSf).toBe(28500);
    expect(v.buildingSfRaw).toBe("28,500");
    expect(v.leasingContactId).not.toBeNull();
  });

  it("every row written by upload_v2 with its parser and job; no value kept as text in a typed field", async () => {
    for (const doc of [v2Doc, r26Doc]) {
      const h = await rows<{ pipeline: string | null; n: number; parser: number; job: number }>(`select pipeline, count(*)::int n, count("parserVersion")::int parser, count("pipelineJobId")::int job from "listingHistory" where "businessId" = $1 and "documentId" = $2 group by pipeline`, [bizA, doc]);
      expect(h).toHaveLength(1);
      expect(h[0].pipeline).toBe("upload_v2");
      expect(h[0].parser).toBe(h[0].n);
      expect(h[0].job).toBe(h[0].n);
      const cells = await one<{ n: number }>(`select count(*)::int n from "listingCells" c join "listingHistory" h on h.id = c."historyId" where h."documentId" = $1`, [doc]);
      expect(cells.n).toBe(0);
    }
    const l = await rows<{ pipeline: string | null; n: number }>(`select pipeline, count(*)::int n from listings where "businessId" = $1 group by pipeline`, [bizA]);
    expect(l.map((x) => x.pipeline)).toEqual(["upload_v2"]);
    const c = await rows<{ pipeline: string | null }>(`select distinct pipeline from customers where "businessId" = $1`, [bizA]);
    expect(c.map((x) => x.pipeline)).toEqual(["upload_v2"]);
    const fields = await one<{ n: number }>(`select count(*)::int n from "entityAttributeDefs" where "businessId" = $1`, [bizA]);
    expect(fields.n).toBe(0);
    expect(Array.from(OLD_CALLS.keys())).toEqual([]);
  });

  it("each phase timed on extraction_runs, and the checks after the save written with one status line", async () => {
    const run = await runOf(bizA, v2Doc);
    console.log(`[U] V2 run: ${JSON.stringify({ text: run.text_ms, parser: run.parser_ms, fix: run.fix_rounds_ms, fallback: run.fallback_ms, save: run.save_ms, checks: run.check_ms, total: run.total_ms, wall: ms.v2, line: run.status_line, flags: run.flags })}`);
    const r = await runOf(bizA, r26Doc);
    console.log(`[U] realistic run: ${JSON.stringify({ text: r.text_ms, parser: r.parser_ms, fix: r.fix_rounds_ms, fallback: r.fallback_ms, save: r.save_ms, checks: r.check_ms, total: r.total_ms, wall: ms.r26, line: r.status_line, flags: r.flags })}`);
    expect(run.status).toBe("saved");
    expect(run.stored_spaces).toBe(462);
    expect(run.rounds).toBe(2);
    expect(run.fix_rounds_ms).toHaveLength(1);
    for (const k of ["text_ms", "parser_ms", "save_ms", "check_ms", "total_ms"]) expect(typeof run[k], k).toBe("number");
    expect(run.status_line).toMatch(/^462 suites and 132 properties saved from /);
    expect((run.null_rate as Record<string, number>).sfMin).toBe(0);
    // A whole space's monthly rent divided by its size against a rent per SF a month: flagged as a unit to check, never changed.
    expect(Array.isArray(run.rent_outliers)).toBe(true);
    expect(run.cache_hit).toBe(false);
  });

  it("the same layout in another account: the cached parser is run, the parser writing skipped", async () => {
    const { bizId: bizB } = await newBusiness("u2");
    const v2 = await upload(bizB, "Retail_Portfolio_Stress_12PlusMB_V2.pdf", readFileSync(V2_PDF), "application/pdf");
    handBacks.set(v2.id, portfolioHandBack(v2Key, pagesOf(v2.text), { properties: 132, spaces: 462 }));
    const job = await readAndWait(bizB, v2.id);
    expect(job.status, job.error ?? "").toBe("done");
    const run = await runOf(bizB, v2.id);
    expect(run.cache_hit).toBe(true);
    const call = given.filter((g) => g.docId === v2.id).pop()!;
    expect(call.extra).toContain("cached_parser.py");
    expect(call.instruction).toMatch(/A PARSER KEPT FOR THIS LAYOUT/);
    const c = await one<{ uses: number }>(`select uses from parser_cache where fingerprint = $1`, [run.fingerprint]);
    expect(c.uses).toBe(2);
    // The kept parser holds no account's data: no account column on its table.
    const cols = await rows<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'parser_cache'`);
    expect(cols.map((x) => x.column_name)).not.toContain("business_id");
  });

  it("a fault of the database part way through the save leaves nothing of the document (one transaction)", async () => {
    const { bizId: bizC } = await newBusiness("u3");
    const v2 = await upload(bizC, "Retail_Portfolio_Stress_12PlusMB_V2.pdf", readFileSync(V2_PDF), "application/pdf");
    const good = portfolioHandBack(v2Key, pagesOf(v2.text), { properties: 132, spaces: 462 });
    // A fault of the database itself (test code: a trigger on this account's listings), met when the suites are written, after the
    // contacts and the buildings were written in the same transaction. No check refuses a file; a fault of the database rolls it back.
    await rows(`create or replace function lifecycle_fault() returns trigger language plpgsql as $$ begin if new."businessId" = ${bizC} then raise exception 'lifecycle: a forced database fault'; end if; return new; end $$`);
    await rows(`create trigger lifecycle_fault_t before insert on listings for each row execute function lifecycle_fault()`);
    try {
      handBacks.set(v2.id, good);
      const job = await readAndWait(bizC, v2.id);
      expect(job.status).toBe("failed");
      expect(String(job.error)).toMatch(/Nothing of it was stored/);
      for (const t of ["listings", "\"listingHistory\"", "properties", "customers"]) {
        const n = await one<{ n: number }>(`select count(*)::int n from ${t} where "businessId" = $1`, [bizC]);
        expect(n.n, t).toBe(0);
      }
      const run = await runOf(bizC, v2.id);
      expect(run.status).toBe("failed");
      // The database's own failure, as the driver gives it: the suites' insert.
      expect(String(run.failed_why)).toMatch(/insert into "listings"/);
    } finally { await rows(`drop trigger if exists lifecycle_fault_t on listings`); }
  });

  it("an old upload function called inside the job fails the job, named and counted", async () => {
    const { bizId: bizD } = await newBusiness("u4");
    const v2 = await upload(bizD, "Retail_Portfolio_Stress_12PlusMB_V2.pdf", readFileSync(V2_PDF), "application/pdf");
    handBacks.set(v2.id, async () => { (await import("../../server/verticals/realestate/reportSpaces")).figuresIn("$3.50/SF/MO"); throw new Error("unreachable"); });
    const job = await readAndWait(bizD, v2.id);
    expect(job.status).toBe("failed");
    expect(String(job.error)).toMatch(/old upload path called: figuresIn/);
    expect(OLD_CALLS.get("figuresIn")).toBe(1);
    OLD_CALLS.clear();
  });
});
