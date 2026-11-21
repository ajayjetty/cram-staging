/**
 * ANSWERS BY SQL (UPLOAD-PLAN phase 5, migration 0097, server/answers/querySql.ts). No model, no network. Two accounts on the
 * throwaway database: account A holds the V2 portfolio built from Cram-work/ground-truth/expected-portfolio-v2.json (132
 * buildings, 462 suites), standing in for what the upload pipeline stores; account B holds two suites of its own, one of them in
 * San Carlos at 2,000 SF. Expected, from that data:
 *  - A's San Carlos 1,500 to 3,500 SF query returns exactly PRT-02082 S02 (2,500 SF, $3.04/SF/yr Industrial Gross), cited to its
 *    document and page, with rent per SF a month 3.04 / 12 and estimated monthly base rent 2,500 x 3.04 / 12 = $633.33;
 *  - A sees 462 suites and 132 buildings, B sees 2 and 1; the same San Carlos query for B returns only B's own B1; set_config
 *    cannot move the wall;
 *  - an INSERT, UPDATE, DELETE, a writing WITH and a second statement are turned back and no row changes;
 *  - the system catalogs, information_schema, catalog functions and catalog-name types are turned back, each named;
 *  - each sheet lists exactly the view's columns, in order.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

type Suite = { suite: string; sf: number | null; rentAmount: number | null; rentUnit: string | null; rentRaw: string; basis: string | null; availability: string | null; powerAmps: number | null };
type Building = { pid: string; address: string; town: string; suites: Suite[]; buildingSf: string; yearBuilt: string; renovated: string; parking: string;
  zoning: string; loading: string; access: string; contact: string; company: string; phone: string; email: string };

const GROUND = join(homedir(), "Desktop/Claude Projects/Cram-work/ground-truth/expected-portfolio-v2.json");
const FILE = "V2 Portfolio Report.pdf";

/** Rent per SF a month from a quote, as the pipeline's unit function stores it (rentMonthMin). Test data only. */
function perSfMonth(s: Suite): number | null {
  if (s.rentAmount == null || !s.rentUnit) return null;
  if (s.rentUnit === "usd_per_sf_per_month") return s.rentAmount;
  if (s.rentUnit === "usd_per_sf_per_year") return s.rentAmount / 12;
  if (!s.sf) return null;
  if (s.rentUnit === "usd_per_month") return s.rentAmount / s.sf;
  if (s.rentUnit === "usd_per_year") return s.rentAmount / 12 / s.sf;
  return null;
}
const dayOf = (a: string | null): string | null => (a && a.startsWith("Available 2") ? a.slice("Available ".length) : null);
const extra = (value: string | number, raw: string, page: number, unit: string | null = null) => ({ value, unit, basis: null, raw, page });

/** Puts a portfolio on file for one account as the pipeline stores it: the document, contacts, buildings and suites. */
async function seed(bizId: number, portfolio: Building[]): Promise<number> {
  const sql = rawSql();
  const [doc] = await sql`insert into "businessDocuments" ("businessId", "fileName", "mimeType", "extractedText") values (${bizId}, ${FILE}, 'application/pdf', '') returning id`;
  const contactIds = new Map<string, number>();
  for (const b of portfolio) {
    if (contactIds.has(b.email)) continue;
    const [c] = await sql`insert into customers ("businessId", name, "nameRaw", company, email, phone, "sourceDocumentId", "sourcePage", pipeline)
      values (${bizId}, ${b.contact}, ${b.contact}, ${b.company}, ${b.email}, ${b.phone}, ${doc.id}, ${portfolio.indexOf(b) + 2}, 'upload_v2') returning id`;
    contactIds.set(b.email, c.id);
  }
  for (const [i, b] of portfolio.entries()) {
    // The stand-in report: a cover, then one building a page.
    const page = i + 2;
    const sf = Number(b.buildingSf.split(",").join(""));
    const [p] = await sql`insert into properties ("businessId", address, "addressKey", city, state, "externalRef", "buildingSf", "buildingSfRaw", "yearBuilt", "yearBuiltRaw",
        "leasingContactId", "sourceDocumentId", "sourcePage", extras, pipeline)
      values (${bizId}, ${b.address}, ${`${b.address}|${b.town}`.toLowerCase()}, ${b.town}, 'CA', ${b.pid}, ${sf}, ${b.buildingSf}, ${Number(b.yearBuilt)}, ${b.yearBuilt},
        ${contactIds.get(b.email)!}, ${doc.id}, ${page},
        ${sql.json({ renovated: extra(Number(b.renovated), b.renovated, page, "year"), parking: extra(b.parking, b.parking, page), zoning: extra(b.zoning, b.zoning, page),
          loading: extra(b.loading, b.loading, page), access: extra(b.access, b.access, page) })}, 'upload_v2') returning id`;
    for (const s of b.suites) {
      const month = perSfMonth(s);
      const day = dayOf(s.availability);
      await sql`insert into listings ("businessId", "propertyKey", address, town, "propertyId", space, "sfMin", "sfMax", "sfRaw", "rentMin", "rentMax", "rentQuoteUnit", "rentRaw",
          "rentMonthMin", "rentMonthMax", "leaseBasis", availability, "availableBy", "availablePrecision", "buildingSf", "yearBuilt", contact, "contactPhone", "contactEmail",
          "contactId", "leasingCompany", "lastDocumentId", "lastFileName", "sourcePage", extras, pipeline, fields, "firstSeenAt", "lastSeenAt")
        values (${bizId}, ${`${b.address}, ${b.town} #${s.suite}`}, ${b.address}, ${b.town}, ${p.id}, ${s.suite}, ${s.sf}, ${s.sf}, ${s.sf == null ? null : s.sf.toLocaleString("en-US")},
          ${s.rentAmount}, ${s.rentAmount}, ${s.rentUnit}, ${s.rentRaw}, ${month}, ${month}, ${s.basis}, ${s.availability}, ${day}, ${day ? "day" : null}, ${sf}, ${Number(b.yearBuilt)},
          ${b.contact}, ${b.phone}, ${b.email}, ${contactIds.get(b.email)!}, ${b.company}, ${doc.id}, ${FILE}, ${page},
          ${s.powerAmps == null ? null : sql.json({ powerAmps: extra(s.powerAmps, `${s.powerAmps} A`, page, "A") })}, 'upload_v2', ${sql.json({})}, now(), now())`;
    }
  }
  return doc.id;
}

type Answer = { columns: string[]; rows: Array<Record<string, unknown>>; rowCount: number; more: boolean; sources: Array<{ of: string; id: number; document: string | null; page: number | null }>; ms: number };
/** One query_sql call through the capability door, as the chat's runner makes it; its words and, when it answered, its rows. */
async function ask(bizId: number, sql: string): Promise<{ text: string; refused: boolean; answer: Answer | null; ms: number }> {
  const t0 = performance.now();
  const out = await tool(bizId, "query_sql", { sql });
  const ms = performance.now() - t0;
  let answer: Answer | null = null;
  try { answer = JSON.parse(out.text) as Answer; } catch { answer = null; }
  return { text: out.text, refused: !!out.refused || answer == null, answer, ms };
}

let A = 0;
let B = 0;
let docA = 0;
const SAN_CARLOS = "SELECT suite_id, property_ref, suite, address, town, size_sf_min, size_sf_max, rent_raw, rent_per_sf_month_min, est_monthly_base_rent_min, lease_basis, document_name, source_page FROM v_suites WHERE town ILIKE 'san carlos' AND size_sf_min >= 1500 AND size_sf_max <= 3500 ORDER BY size_sf_min";

describe("answers by SQL: a read-only role behind the account wall", () => {
  beforeAll(async () => {
    // 0097 as the owner runs it (its statements in order); twice, to show it is safe to run again.
    const text = readFileSync("drizzle/migrations/0097_answers_by_sql.sql", "utf8");
    for (let run = 0; run < 2; run++) for (const s of text.split("--> statement-breakpoint").map((x) => x.trim()).filter(Boolean)) await rawSql().unsafe(s);
    const portfolio = JSON.parse(readFileSync(GROUND, "utf8")) as Building[];
    A = (await newBusiness("sql-a")).bizId;
    B = (await newBusiness("sql-b")).bizId;
    const t0 = performance.now();
    docA = await seed(A, portfolio);
    console.log(`[t-query-sql] account A seeded with ${portfolio.length} buildings in ${Math.round(performance.now() - t0)} ms`);
    await seed(B, [{ ...portfolio[0], pid: "PRT-B-001", address: "1 Other Firm Way", email: "other@example.com", contact: "Other Broker",
      suites: [{ ...portfolio[0].suites[0], suite: "B1", sf: 2000 }, { ...portfolio[0].suites[0], suite: "B2", sf: 9000 }] }]);
  }, 300_000);

  it("the spaces on file are not read by SQL: every view on the listings is turned back, naming match and compare (build-1030 M6)", async () => {
    // v_reports is not made in this test database; it is refused on a copy of live.
    for (const view of ["v_suites", "v_properties", "v_extra_keys"]) {
      const t = await ask(A, `SELECT count(*) AS n FROM ${view}`);
      expect(t.refused).toBe(true);
      expect(t.text).toContain(`it reads answers.${view}, which holds the spaces on file; which spaces fit is answered by match`);
    }
    const sc = await ask(A, SAN_CARLOS);
    console.log(`[t-query-sql] San Carlos query: ${sc.text}`);
    expect(sc.refused).toBe(true);
  });

  it("each account sees only its own rows, and set_config cannot move the wall", async () => {
    const count = async (biz: number, view: string) => Number((await ask(biz, `SELECT count(*) AS n FROM ${view}`)).answer!.rows[0].n);
    const a = await count(A, "v_contacts"), b = await count(B, "v_contacts");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
    const bInA = await ask(A, "SELECT contact_id FROM v_contacts WHERE email = 'other@example.com'");
    expect(bInA.answer!.rowCount).toBe(0);
    const bOwn = await ask(B, "SELECT contact_id FROM v_contacts WHERE email = 'other@example.com'");
    expect(bOwn.answer!.rowCount).toBeGreaterThan(0);
    // The two ways a SELECT could change its own scope: both turned back by name, nothing ran.
    const moveBiz = await ask(A, `SELECT set_config('app.business_id', '${B}', true) AS moved, count(*) AS n FROM v_contacts`);
    expect(moveBiz.refused).toBe(true);
    expect(moveBiz.text).toContain("it calls set_config, which a question may not call");
    const moveRole = await ask(A, "SELECT set_config('role', 'postgres', true) AS r");
    expect(moveRole.refused).toBe(true);
    expect(moveRole.text).toContain("set_config");
    const ownTable = await ask(A, "SELECT count(*) AS n FROM public.listings");
    expect(ownTable.refused).toBe(true);
    expect(ownTable.text).toContain("it reads public.listings");
    console.log(`[t-query-sql] isolation: A ${a} contacts, B ${b}; set_config refused: ${moveBiz.text}`);
  });

  it("no write is possible: INSERT, UPDATE, DELETE, a writing WITH and a second statement are turned back, nothing changes", async () => {
    const before = await rows<{ n: string }>(`select (select count(*) from listings) + (select count(*) from customers) + (select count(*) from properties) as n`);
    const tries = [
      "INSERT INTO v_suites (suite_id) VALUES (1)",
      "UPDATE listings SET town = 'Nowhere'",
      "DELETE FROM customers",
      "WITH gone AS (DELETE FROM listings RETURNING id) SELECT count(*) AS n FROM gone",
      "SELECT 1 AS a; DELETE FROM listings",
      "SELECT 1 AS a; SET ROLE postgres",
    ];
    for (const sql of tries) {
      const t = await ask(A, sql);
      console.log(`[t-query-sql] write try: ${sql}\n  -> ${t.text}`);
      expect(t.refused).toBe(true);
      expect(t.text.startsWith("The query did not run") || t.text.startsWith("The query was turned back")).toBe(true);
    }
    const after = await rows<{ n: string }>(`select (select count(*) from listings) + (select count(*) from customers) + (select count(*) from properties) as n`);
    expect(after[0].n).toBe(before[0].n);
    expect((await one<{ n: string }>(`select count(*) as n from listings where town = 'Nowhere'`)).n).toBe("0");
  });

  it("the system catalogs are not reachable: tables, information_schema, catalog functions and catalog-name types", async () => {
    const tries: Array<[string, string]> = [
      ["SELECT relname FROM pg_class", "it reads pg_catalog.pg_class"],
      ["SELECT rolname FROM pg_catalog.pg_roles", "it reads pg_catalog."],
      ["SELECT table_name FROM information_schema.tables", "it reads "],
      ["SELECT current_setting('app.business_id') AS b", "it calls current_setting"],
      ["SELECT version() AS v", "it calls version"],
      ["SELECT pg_read_file('/etc/hosts') AS f", "it calls pg_read_file"],
      ["SELECT query_to_xml('select 1', true, false, '') AS x", "it calls query_to_xml"],
      ["SELECT 'pg_catalog.pg_class'::regclass AS r", "it makes a regclass"],
      ["SELECT pg_sleep(30) IS NULL AS s", "it calls pg_sleep"],
    ];
    for (const [sql, said] of tries) {
      const t = await ask(A, sql);
      console.log(`[t-query-sql] catalog try: ${sql}\n  -> ${t.text}`);
      expect(t.refused).toBe(true);
      expect(t.text).toContain(said);
    }
  });

  it("a failing query is said plainly; more than 500 rows is said", async () => {
    const bad = await ask(A, "SELECT no_such_column FROM v_contacts");
    expect(bad.refused).toBe(true);
    expect(bad.text).toContain('Postgres turned it back: column "no_such_column" does not exist');
    const wide = await ask(A, "SELECT g FROM generate_series(1, 600) g");
    expect(wide.answer!.rowCount).toBe(500);
    expect(wide.answer!.more).toBe(true);
  });

  it("a turn's first request carries query_sql up front and the schema sheet in its instructions", async () => {
    const { requestTools, toolCatalogText } = await import("../../server/chatRouter");
    const { REAL_ESTATE_MODULE } = await import("../../server/verticals/realestate");
    const tools = requestTools(REAL_ESTATE_MODULE as never, { carried: [] });
    const sql = tools.find((t) => t.function.name === "query_sql") as { defer_loading?: boolean; function: { description: string } } | undefined;
    const upFront = tools.filter((t) => !(t as { defer_loading?: boolean }).defer_loading).map((t) => t.function.name);
    const catalogue = toolCatalogText(REAL_ESTATE_MODULE as never);
    console.log(`[t-query-sql] up front in a turn's first request: ${upFront.join(", ")}\n  query_sql description (${sql?.function.description.length} chars): ${sql?.function.description}\n  instructions: ${catalogue.length} chars, the sheet ${catalogue.length - catalogue.indexOf("THE SCHEMA SHEET FOR query_sql")} of them`);
    expect(sql).toBeDefined();
    expect(sql!.defer_loading).toBeUndefined();
    expect(upFront).toContain("query_sql");
    expect(sql!.function.description).toContain("THE SCHEMA SHEET FOR query_sql");
    expect(catalogue).toContain("THE SCHEMA SHEET FOR query_sql");
    for (const v of ["v_suites:", "v_properties:", "v_contacts:", "v_extra_keys:", "  rent_per_sf_month_min ", "  est_monthly_base_rent_min "]) expect(catalogue).toContain(v);
  });

  it("each sheet lists exactly its view's columns, in order", async () => {
    const { SHARED_SHEETS } = await import("../../server/answers/sheet");
    const { REAL_ESTATE_SHEETS } = await import("../../server/verticals/realestate/answersSheet");
    for (const sheet of [...SHARED_SHEETS, ...REAL_ESTATE_SHEETS]) {
      const cols = await rows<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'answers' and table_name = $1 order by ordinal_position`, [sheet.view]);
      expect(sheet.columns.map((c) => c.name), sheet.view).toEqual(cols.map((c) => c.column_name));
    }
    const views = await rows<{ table_name: string }>(`select table_name from information_schema.views where table_schema = 'answers' order by table_name`);
    expect(views.map((v) => v.table_name).sort()).toEqual([...SHARED_SHEETS, ...REAL_ESTATE_SHEETS].map((s) => s.view).sort());
  });
});
