/**
 * HIS COMPS, ON THEIR DESCRIPTION (comps rebuilt on the descriptions, 10-18): signed leases and closed sales read from a comps
 * export of his into the comp contract's rows (marketListing.ts COMP), by the headings Claude names; listed by query_records
 * kind comp (its typed filters, and the town as its own filter), newest by the day it was signed or closed.
 *
 * Claude reads the file and says whether it is lease comps or sale comps, which heading holds each field and whether the
 * rent is a month's or a year's; code only maps the cells under the headings named. Every row is written through
 * COMP_STORE, one change set per row: written over its own row of an earlier read of the file, made, or (a row the file no
 * longer has) MARKED taken off, never deleted.
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import type { DoorOverlay } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { COMP, COMP_KINDS } from "./marketListing";
import type { EntityContract } from "../../../entities/defineEntity";
import { formBut } from "../../../entities/saidFields";
import { propertyKey } from "../deals";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
type CompKind = (typeof COMP_KINDS)[number];
const CC = COMP as unknown as EntityContract;
/** The facts the import writes itself, never from a heading. */
const SET_BY_IMPORT = {
  documentId: "the file read", fileName: "the file's name", rowNo: "the row's place under the headings",
  kind: "lease or sale, said once for the file", fields: "the file's whole row as written",
};
/**
 * THE COMP'S FACTS A HEADING CAN HOLD: its create form (the comp's contract, rule 1) but what the import writes itself. A fact
 * added to the comp's contract can be named to a heading the day it is added; each cell is read by its fact's own type.
 */
const COLUMN_FACTS = formBut(CC.createShape, SET_BY_IMPORT);
/** A figure a year (the starting rent): the file's column may be a month's, said by rentUnit. */
const A_YEAR = "usd_per_year";
type ColumnMap = Partial<Record<string, string>> & { rentUnit?: "month" | "year" };
type CompIn = { rowNo: number; address: string; values: Record<string, unknown>; fields: Record<string, string> };

/** A starting rent above this per SF per year is not a per-SF rent (a month's total in a per-SF column). */
const MAX_RENT_SF_YEAR = 1000;
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); // parse-only: a heading's letters and digits, the key it is matched by
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The column under each heading Claude named, matched by its letters and digits, case aside. Pure. */
function columnsOf(headings: string[], map: ColumnMap): Record<string, number> {
  const at: Record<string, number> = {};
  const hs = headings.map(norm);
  for (const f of COLUMN_FACTS) { const want = map[f]; if (!want) continue; const i = hs.indexOf(norm(want)); if (i >= 0) at[f] = i; }
  return at;
}

/** The first figure in a cell: "$4.10/SF/yr NNN" is 4.1, "1,250,000" is 1250000. Null when none. Pure. */
function figureIn(cell: string): number | null {
  const m = /-?\d[\d,]*(\.\d+)?/.exec(cell.replace(/\$/g, "")); // parse-only: a number in a spreadsheet cell
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, "")); // parse-only: a number's commas
  return Number.isFinite(n) ? n : null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** A day as a file writes it: 2026-03-03, 3/3/2026, March 3, 2026; a month and year as that month's first day. Null when none. Pure. */
function dayIn(cell: string): string | null {
  const s = cell.trim();
  const pad = (n: number) => String(n).padStart(2, "0");
  // parse-only: a date cell of a spreadsheet, in the forms a file writes it
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return `${y}-${pad(+m[1])}-${pad(+m[2])}`; }
  m = /^([A-Za-z]+)\.? (\d{1,2}),? (\d{4})$/.exec(s);
  if (m) { const i = MONTHS.findIndex((x) => x.startsWith(m![1].toLowerCase().slice(0, 3))); if (i >= 0) return `${m[3]}-${pad(i + 1)}-${pad(+m[2])}`; }
  m = /^(\d{1,2})\/(\d{4})$/.exec(s) ?? /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) { const [mo, y] = m[1].length === 4 ? [+m[2], m[1]] : [+m[1], m[2]]; if (mo >= 1 && mo <= 12) return `${y}-${pad(mo)}-01`; }
  m = /^([A-Za-z]+)\.?,? (\d{4})$/.exec(s);
  if (m && m[1].length >= 3) { const i = MONTHS.findIndex((x) => x.startsWith(m![1].toLowerCase().slice(0, 3))); if (i >= 0) return `${m[2]}-${pad(i + 1)}-01`; }
  return null;
}

/**
 * ONE CELL READ BY ITS FACT'S OWN TYPE (rule 1): a figure, a day, words of the column's length, any other by the fact's
 * schema; `why` when the cell holds no value of that type (the cell stays in the file's row as written). Pure.
 */
function valueOf(n: string, cell: string, monthly: boolean): { value: unknown } | { why: string } | null {
  if (!cell) return null;
  const d = CC.fields[n];
  const f = CC.facts[d.fact] as { kind: string; unit?: string; maxLength?: number };
  if (f.kind === "number" || f.kind === "integer") {
    const x = figureIn(cell);
    if (x == null) return { why: "no figure in it" };
    const v = f.unit === A_YEAR && monthly ? x * 12 : x;
    return { value: f.kind === "integer" ? Math.round(v) : Math.round(v * 100) / 100 };
  }
  if (f.kind === "date") { const day = dayIn(cell); return day ? { value: day } : { why: "not a date" }; }
  if (f.kind === "text") return f.maxLength && cell.length > f.maxLength ? { why: `longer than its column holds (${f.maxLength} characters)` } : { value: cell };
  const ok = (d.schema as z.ZodTypeAny).safeParse(cell);
  return ok.success ? { value: ok.data } : { why: `not ${f.kind === "enum" ? "one of its choices" : `a ${f.kind}`}` };
}

/**
 * The comps of a sheet by the columns Claude named, and what was left out, each named by its row and address: a row needs an
 * address and a rent (a lease) or a price (a sale); a monthly rent is put per year; a size with no price per SF gives it.
 * Every other fact named to a heading is read by its own type, whatever the comp's kind; a cell that is no value of its
 * fact's type is said, and the row is kept with it as written (rule 3). Pure.
 */
function compsFromSheet(rows: string[][], kind: CompKind, map: ColumnMap) {
  const [headings = [], ...body] = rows;
  const col = columnsOf(headings, map);
  const cell = (r: string[], what: string) => (col[what] != null ? (r[col[what]] ?? "").trim() : "");
  const monthly = map.rentUnit === "month";
  const comps: CompIn[] = [];
  const leftOut: string[] = [], notPerSf: string[] = [], daysNotTyped: string[] = [];
  const named = (i: number, address: string) => `row ${i + 1}${address ? ` (${address})` : ""}`;
  body.forEach((r, i) => {
    const address = cell(r, "address");
    const values: Record<string, unknown> = {};
    const notTyped: string[] = [];
    for (const n of Object.keys(col)) {
      const v = valueOf(n, cell(r, n), monthly);
      if (!v) continue;
      if ("why" in v) notTyped.push(`${CC.fieldLabel(n)} "${cell(r, n)}" (${v.why})`); else values[n] = v.value;
    }
    if (values.pricePerSf == null && typeof values.price === "number" && typeof values.sizeSf === "number" && values.sizeSf) values.pricePerSf = Math.round((values.price / values.sizeSf) * 100) / 100;
    const ok = !!address && "address" in values && (kind === "lease" ? values.rentYear != null : values.price != null || values.pricePerSf != null);
    if (!ok) { if (r.some((c) => c.trim())) leftOut.push(named(i, address)); return; }
    if (kind === "lease" && typeof values.rentYear === "number" && values.rentYear > MAX_RENT_SF_YEAR) { notPerSf.push(named(i, address)); return; }
    if (notTyped.length) daysNotTyped.push(`${named(i, address)}: ${notTyped.join(", ")}`);
    comps.push({
      rowNo: i + 1, address, values,
      fields: Object.fromEntries(headings.map((h, j) => [h || `column ${j + 1}`, (r[j] ?? "").trim()]).filter(([, v]) => v)),
    });
  });
  return { comps, leftOut, notPerSf, daysNotTyped, columns: col, headings };
}

/**
 * A COMP'S OWN IDENTITY IN ITS FILE (rule 4: never its row's place, so a reordered or sorted file never writes one comp's
 * figures onto another): its address and town as the building key makes them (deals.ts propertyKey, typed parts), the day
 * it was signed or closed, and its size. Rows of one file with the same identity are paired in the file's order. Pure.
 */
const compKey = (v: Record<string, unknown>) => [propertyKey(String(v.address ?? ""), (v.town as string | null | undefined) ?? null), String(v.dealOn ?? ""), String(v.sizeSf ?? "")].join("|");

/** The heading row Claude named (its number, or a heading's text), else the row holding the address heading, else the first. Pure. */
function headingRow(rows: string[][], headerRow: number | string | undefined, address: string | undefined): number {
  if (headerRow == null) return 0;
  const holds = (row: string[] | undefined, h: string | undefined) => !!row && !!h && row.some((c) => norm(c) === norm(h));
  if (typeof headerRow === "number" && rows[headerRow - 1] && (!address || holds(rows[headerRow - 1], address))) return headerRow - 1;
  for (const h of [typeof headerRow === "string" ? headerRow : undefined, address]) { const i = rows.findIndex((r) => holds(r, h)); if (i >= 0) return i; }
  return 0;
}
/** The sheet's first rows as data (2.10), each row's filled cells whole (rule 1: no cut). */
const firstRowsOf = (rows: string[][], n = 5) => rows.slice(0, n).map((r) => r.filter((c) => c.trim()).map((c) => c.trim()));

/** One comps file's rows through COMP_STORE, one change set per row; a row the file no longer has, marked taken off. */
async function writeComps(businessId: number, file: { id: number; fileName: string }, kind: CompKind, all: CompIn[], ctx: ApplyCtx): Promise<{ notWritten: string[]; differs: string[]; made: number; matched: number; takenOff: number; onFile: Array<{ facts: Record<string, unknown> }> }> {
  const { COMP_STORE } = await import("./index");
  const { inChangeSet, changeKeyFor } = await import("../../../entities/store");
  const found = await COMP_STORE.find(businessId, { documentId: [file.id] }, { withRemoved: true });
  if (!Array.isArray(found)) refuse(found.refused);
  type OnFile = { id: number; facts: Record<string, unknown>; bookkeeping: Record<string, unknown> };
  // The comps of this file on file, by their identity (compKey), each identity's comps in their row order.
  const onFile = (found as OnFile[]).slice().sort((a, b) => Number(a.facts.rowNo) - Number(b.facts.rowNo));
  const byKey = new Map<string, OnFile[]>();
  for (const p of onFile) byKey.set(compKey(p.facts), [...(byKey.get(compKey(p.facts)) ?? []), p]);
  const matched = new Set<number>();
  let made = 0, takenOff = 0;
  const said = ctx.reason.slice(0, 2000) || `import of ${file.fileName}`;
  const sure = <W extends { ok: boolean; refused?: string }>(w: W): W => (w.ok ? w : refuse(String(w.refused)));
  const notWritten: string[] = [];
  /** Each value the file read again gives that differs from the comp's value on file, kept as on file (rule 2). */
  const differs: string[] = [];
  const { COMP: C } = await import("./marketListing");
  const { factValueSaid } = await import("../../../entities/display");
  const failed = (what: string, e: unknown) => {
    const why = e instanceof RefusedWrite ? e.words : (e as Error)?.message?.split("\n")[0] ?? String(e);
    console.error(`[comps] biz=${businessId} file ${file.id}: ${what} could not be written: ${why}`);
    notWritten.push(`${what} (${why.slice(0, 160)})`);
  };
  for (const c of all) {
    const facts: Record<string, unknown> = { fileName: file.fileName, kind, ...c.values, fields: c.fields };
    const was = (byKey.get(compKey(c.values)) ?? []).find((p) => !matched.has(p.id));
    if (was) matched.add(was.id);
    try {
      await inChangeSet(businessId, changeKeyFor(null), async () => {
        if (was) {
          if (was.bookkeeping.removedAt) sure(await COMP_STORE.restore(businessId, was.id, { op: "import", said }));
          // THE FILE READ AGAIN NEVER CLEARS OR WRITES OVER A COMP (rule 2): what its row states is written where the comp has
          // none; a value that differs is kept as on file and its difference logged and said. The file's name and its row as
          // written are the read's own, written as they are now.
          const { fileName, fields, ...values } = facts;
          const read = sure(await COMP_STORE.fill(businessId, was.id, values, { op: "import", said, noteDifferences: true }));
          for (const d of read.ok ? read.notWrittenOver ?? [] : []) {
            // A link has no name read here, so it has no line (reg-display: never "<kind> on file"); a file's cells hold no #id.
            const onFile = factValueSaid(C, d.field, d.stored, undefined, undefined, null), inFile = factValueSaid(C, d.field, d.given, undefined, undefined, null);
            if (onFile != null && inFile != null) differs.push(`row ${c.rowNo % 100_000} (${c.address}), ${d.label}: ${onFile} on file, ${inFile} in the file`);
          }
          // Its place in the file read now, its name and its row as written: the read's own.
          sure(await COMP_STORE.update(businessId, was.id, { fileName, fields, rowNo: c.rowNo }, { domain: true, op: "import", said }));
        } else { sure(await COMP_STORE.create(businessId, { documentId: file.id, rowNo: c.rowNo, ...Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null)) }, { op: "import", said })); made++; }
      });
    } catch (e) { failed(`row ${c.rowNo % 100_000} (${c.address})`, e); }
  }
  // A comp of this file the file read now no longer has (no row of its identity): marked taken off, never deleted.
  for (const was of onFile) {
    if (matched.has(was.id) || was.bookkeeping.removedAt) continue;
    try { await inChangeSet(businessId, changeKeyFor(null), async () => { sure(await COMP_STORE.remove(businessId, was.id, { op: "import", said })); }); takenOff++; }
    catch (e) { failed(`taking off ${String(was.facts.address)}, which the file no longer has`, e); }
  }
  // WHAT IS ON FILE NOW FROM THIS FILE (rule 5): its comps read back through their store after the writes.
  const back = await COMP_STORE.find(businessId, { documentId: [file.id] });
  if (!Array.isArray(back)) refuse(back.refused);
  return { notWritten, differs, made, matched: matched.size, takenOff, onFile: back as Array<{ facts: Record<string, unknown> }> };
}

const HEADING = z.string().trim().min(1).max(200);
const IMPORT_FORM = {
  fileId: z.number().int().positive().describe("The comps upload's #id."),
  kind: z.enum(COMP_KINDS).describe("lease (signed leases) or sale (closed sales), as the file is."),
  headerRow: z.union([z.number().int().positive(), HEADING]).optional().describe("The heading row's number, or a heading's text, when a title sits above the headings."),
  columns: z.object({
    // Each fact of the comp a heading can hold, by the comp's own field name (its contract).
    ...Object.fromEntries(COLUMN_FACTS.map((n) => [n, HEADING.optional().describe(`The heading holding the comp's ${CC.fieldLabel(n)}: ${CC.facts[CC.fields[n].fact].describe}`)])),
    rentUnit: z.enum(["month", "year"]).optional().describe("Whether the rent column (rentYear) is per SF a month or a year."),
  }).strict().describe("The file's own heading for each fact of the comp, by the comp's field name."),
};

/** A COMPS EXPORT READ INTO HIS COMPS: by the headings Claude named; read again, its rows are brought up to it. */
async function importComps(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const kind = patch.kind as CompKind;
  const map = patch.columns as ColumnMap;
  const { getBusinessDocumentOf } = await import("../../../db");
  const doc = (await getBusinessDocumentOf(businessId, inputId(patch.fileId, "fileId"))) as { id: number; fileName: string; extractedText?: string | null } | undefined;
  if (!doc) refuse(`There is no upload #${String(patch.fileId)}. Nothing was read.`);
  const d = doc!;
  const { sheetsOf } = await import("../../../sheetSummary");
  const sheetsAll = sheetsOf(d.fileName, d.extractedText ?? "")?.filter((s) => s.rows.length > 1) ?? [];
  if (!sheetsAll.length) refuse(`${d.fileName} is not a spreadsheet with rows I can read, so no comps were read from it.`);
  const sheets = sheetsAll.map((s) => ({ ...s, rows: s.rows.slice(headingRow(s.rows, patch.headerRow as number | string | undefined, map.address)) })).filter((s) => s.rows.length > 1);
  if (!sheets.length) refuse(`${d.fileName} has no rows under the heading row named, so no comps were read from it.\n${resultLine({ firstRows: firstRowsOf(sheetsAll[0].rows) }, [{ job: "change_a_record", kind: "comp", args: { field: "headerRow" } }])}`);
  const headingsOnFile = Array.from(new Set(sheets.flatMap((s) => s.rows[0] ?? []).filter(Boolean)));
  const missing: string[] = (kind === "lease" ? ["address", "rentYear"] : ["address"]).filter((f) => !map[f]);
  if (kind === "sale" && !map.price && !map.pricePerSf) missing.push("price");
  if (missing.length) refuse(`Which heading holds the ${missing.join(" and the ")}? Read ${d.fileName} and name the file's own heading for each (its headings: ${headingsOnFile.join(", ")}). Nothing was read.`);
  if (kind === "lease" && !map.rentUnit) refuse(`Is the rent in ${d.fileName} per SF per month or per year? Name columns.rentUnit month or year. Nothing was read.`);
  const absent = COLUMN_FACTS.filter((f) => map[f] && !sheets.some((s) => columnsOf(s.rows[0] ?? [], { [f]: map[f] })[f] != null));
  if (absent.length) refuse(`${d.fileName} has no heading ${absent.map((f) => `"${map[f]}" (${f})`).join(", ")} on the row read as its headings (${headingsOnFile.join(", ")}). Nothing was read.\n\n${resultLine({ absent: absent.map((f) => ({ field: f, heading: map[f] })), headingsOnFile, firstRows: firstRowsOf(sheetsAll[0].rows) }, [{ job: "change_a_record", kind: "comp", args: { field: "headerRow" } }])}`);
  const read = sheets.map((s) => compsFromSheet(s.rows, kind, map));
  const all = read.flatMap((s, si) => s.comps.map((c) => ({ ...c, rowNo: si * 100_000 + c.rowNo })));
  if (!all.length) refuse(`No ${kind} comps could be read from ${d.fileName}: no row has an address and ${kind === "lease" ? "a rent" : "a price"} under the headings named. Its headings are: ${(read[0]?.headings ?? []).filter(Boolean).join(", ")}. Nothing was kept.`);
  const { notWritten, differs, made, matched, takenOff, onFile } = await writeComps(businessId, { id: d.id, fileName: d.fileName }, kind, all, ctx);
  // Said from the comps on file now (rule 5), never from the rows read.
  const dated = onFile.map((c) => c.facts.dealOn).filter((x): x is string => typeof x === "string" && !!x).sort();
  const towns = Array.from(new Set(onFile.map((c) => c.facts.town).filter((t): t is string => typeof t === "string" && !!t)));
  const leftOut = read.flatMap((s) => s.leftOut), notPerSf = read.flatMap((s) => s.notPerSf), noDay = read.flatMap((s) => s.daysNotTyped);
  const unused = (read[0]?.headings ?? []).filter((h, i) => h && !Object.values(read[0].columns).includes(i)); // parse-only: a list of column numbers
  const none: RecordRow = { id: 0, label: d.fileName, fields: {} };
  return {
    before: none, after: none, wrote: all.length > notWritten.length, changed: [],
    said: [
      `On file from ${d.fileName}: ${onFile.length} ${kind === "lease" ? "signed lease" : "closed sale"} comp${onFile.length === 1 ? "" : "s"} (${made} new, ${matched} already on file${takenOff ? `, ${takenOff} the file no longer has taken off` : ""})${towns.length ? ` in ${towns.join(", ")}` : ""}${dated.length ? `, ${dated.length === onFile.length ? "" : `${dated.length} dated, `}from ${sayDay(dated[0])} to ${sayDay(dated[dated.length - 1])}` : ", none with a date on file"}.`,
      ...(leftOut.length ? [`Left out ${leftOut.length} row${leftOut.length === 1 ? "" : "s"} with no address or no ${kind === "lease" ? "rent" : "price"}: ${leftOut.join("; ")}.`] : []),
      ...(notPerSf.length ? [`Left out ${notPerSf.length} row${notPerSf.length === 1 ? "" : "s"} whose rent is too large to be per square foot (a month's total, most likely): ${notPerSf.join("; ")}. Check ${notPerSf.length === 1 ? "it" : "them"} in the file.`] : []),
      ...(noDay.length ? [`Kept without these, each kept in the file's row as written (not a value of its kind): ${noDay.join("; ")}.`] : []),
      ...(unused.length ? [`Kept as they are, not read as a figure: ${unused.join(", ")}.`] : []),
      ...(differs.length ? [`Kept as on file, because the file says otherwise (${differs.length}): ${differs.join("; ")}.`] : []),
      ...(notWritten.length ? [`Not kept, because the row could not be written just now (${notWritten.length}): ${notWritten.join("; ")}. Reading the file again writes them.`] : []),
      "An opinion of value, a market snapshot and the renewals list cite them with their dates.",
    ].join("\n"),
  };
}

export const COMP_OPS: Record<string, OpSpec> = {
  import: {
    effect: "internal", creates: true, fields: [], form: IMPORT_FORM,
    describe: "read a comps export of his (fileId) into his comps: lease or sale, the file's own heading for each field; read again, its rows are brought up to it",
    example: { say: "read my lease comps file", patch: { fileId: 640, kind: "lease", columns: { address: "Property Address", town: "City", sizeSf: "SF Leased", rentYear: "Rent/SF/Mo", rentUnit: "month", dealOn: "Sign Date" } } },
    run: importComps,
  },
};

export const COMP_DOOR: DoorOverlay = {
  entities: [COMP.name],
  withhold: { remove: "a comp is taken off only by its own file read again without it" },
  ops: COMP_OPS,
};
