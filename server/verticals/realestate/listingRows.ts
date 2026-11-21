/**
 * ONE ROW OF HIS LISTINGS FILE IS ONE LISTING (the listing contract, 10-18; the owner's Industrial-216locations.xlsx: 216 rows
 * were kept as 215 listings, 485 Vista Way's direct lease folded into its sublease, and its Space Count kept nowhere typed).
 *
 * The file's stored text is read by the columns Claude named for it (ColumnMap, the upload op name) and by nothing else:
 *  - every row under the heading row with an address is a listing of its own; the same row written twice is one;
 *  - each named column's cell is kept as the listing contract types its fact (LISTING_COLUMNS): words as written, a figure
 *    as a number; what Claude said a column's words mean (meanings) is kept as said;
 *  - each column the contract has no name for is a typed field of his listings (ColumnMap.custom), its cell kept as that type;
 *  - a cell that is not of its type, and a lease structure word Claude named no basis for, is kept as written on the row
 *    and listed as not understood (`notTyped`), never forced to a near value;
 *  - a listing's key is its identity (identityOf): its address and ZIP with what the row states of its space (suite, floor,
 *    lease type, size), never who lists it, so the same file read again keeps the same keys; a second row stating the same
 *    space another way takes its place in the file after the key.
 * Pure: the save (listingsTable.ts writeReportRows) writes what this returns through the stores.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import { splitRow, cellNumber } from "../../../shared/rowCells";
import { COLUMN_NAMES, columnKindOf, comparedName, ONE_CELL_RANGES, partIsFigure, MARKET_LISTING, type ColumnName } from "./entities/marketListing";
import { structureOf } from "./requirement";
import { USE_KINDS } from "./entities/vocabularies";
import { meaningFor, sameHeading, type ColumnMap } from "./columnMaps";
import type { CustomColumn } from "./listingForms";
import { availableOn, daysFromNow, isoDay } from "./moveIn";
import { townForZip, townInAddress, zipInAddress } from "./places";
import { propertyKey } from "./exportInventory";
import { SPACE_MARK, type ListingFields } from "./listingsTable";
import { checkValue, type CustomInput } from "../../entities/customFields";
import { isIsoDay } from "../../entities/facts";

/** A row's custom field values, by field key: the value as the store takes it, or null where its cell is blank or not understood. */
export type CustomValues = Record<string, CustomInput | null>;
/**
 * ONE CELL THAT COULD NOT BE READ AS A VALUE (the owner, 10-19: "invalid values are never silently ignored"): the listing it is on
 * (its address), the field or column it would have fed, the cell as written, and why, in his words. The cell is kept as written
 * on the listing, not understood; the list is said in the import's or the read's finish, its result, and the log.
 */
export type CellNotRead = { listing: string; field: string; asWritten: string; why: string; /** In a report: its listing number and page. */ where?: string };
export type ListingOfRow = { key: string; fields: ListingFields; custom: CustomValues;
  /** Each custom field's cell as written, by field key (a value the store refuses on the write is kept as written). */ written?: Record<string, string>;
  /** Each cell of the row that could not be read as a value. */ notRead?: CellNotRead[];
  /** Its evidence, for the record of changes: a sheet's row under its headings and each value's heading; a report's page and cells. */ source?: string };
export type FileRead = {
  listings: ListingOfRow[];
  /** Lines under the heading rows read, blank lines not counted. */
  rowsInFile: number;
  /** Rows written twice, word for word: kept once. */
  duplicates: number;
  /** Headings named for neither a contract column nor a field of his: kept on each listing's row as written. */
  unmapped: string[];
  /** Why nothing could be read, when the file itself tells us. */
  problem?: string;
  /** Rows with cells but no address: no listing can be kept without one, so each is named here, its cells as written. */
  noAddress?: string[];
  /** Lines under the headings with none of the table's separators (a title or a note mid-sheet): in no listing, each named as written. */
  notRows?: string[];
};

/** The figure facts the contract keeps per SF per month, by their typed unit (a rent in the file's unit is put per month). */
const PER_MONTH = new Set(Object.entries(MARKET_LISTING.facts).filter(([, f]) => (f as { unit?: string }).unit === "usd_per_sf_per_month").map(([k]) => k));

/** What separates a heading line's cells: the separator under which the address heading is a whole cell. Pure. */
function separatorOf(line: string, heading: string): string | null {
  oldPathCalled("separatorOf");
  for (const d of ["\t", ";", ","]) if (line.indexOf(d) >= 0 && splitRow(line, d).some((c) => sameHeading(c, heading))) return d;
  return null;
}

/** A figure cell as a number: one number as exports write one, never a percent; null when it is none. Pure. */
function figureOf(cell: string): number | null {
  oldPathCalled("figureOf");
  return cell.indexOf("%") >= 0 ? null : cellNumber(cell);
}

/** A range in one cell ("3,800 - 4,600"): its two figures; one figure is both ends. Null when it is neither. Pure. */
function rangeOf(cell: string): [number, number] | null {
  oldPathCalled("rangeOf");
  const one = figureOf(cell);
  if (one != null) return [one, one];
  const parts = cell.split("-").map((p) => p.trim()); // parse-only: the dash between a range's two figures
  if (parts.length !== 2) return null;
  const [lo, hi] = parts.map(figureOf);
  return lo != null && hi != null ? [Math.min(lo, hi), Math.max(lo, hi)] : null;
}

/**
 * A CUSTOM FIELD'S CELL AS THE VALUE THE STORE TAKES: THE ONE CONVERSION, for a spreadsheet and for a PDF report alike (a report's
 * rows are read here too: listingsTable.ts writeReportRows). Claude's typed value for the cell as written first ("3 Spaces": 3,
 * "$2,621/month": 2621), else the cell's own figure; put in the shape the store's write takes (a money figure as {value}: the
 * store adds the field's unit) and checked by the store's own check (customFields.ts checkValue), so a value this hands on is
 * one the store takes. A cell that is not of its field's type comes back with why, in his words. Pure.
 */
export function customValueOf(c: CustomColumn, cell: string): { value: CustomInput } | { why: string } {
  oldPathCalled("customValueOf");
  const said = c.meanings && Object.prototype.hasOwnProperty.call(c.meanings, cell) ? c.meanings[cell] : undefined;
  const figure = () => (typeof said === "number" ? said : figureOf(cell));
  let raw: unknown;
  switch (c.field.type) {
    case "integer": case "number": raw = figure() ?? undefined; break;
    case "money": { const n = figure(); raw = n == null ? undefined : { value: n }; break; }
    case "date": raw = cell; break;
    case "boolean": raw = said; break;
    case "enum": raw = typeof said === "string" ? said : cell; break;
    case "text": raw = cell; break;
  }
  const ok = checkValue(c.field, raw);
  return "why" in ok ? { why: ok.said } : { value: raw as CustomInput };
}

/** One spelling of a part of a key: lower case, letters, digits and points. Format only. Pure. */
export { keyBit } from "./identity";
import { keyBit, suiteIdentity } from "./identity";

/**
 * THE TABLE'S ROWS AS LINES, A QUOTED CELL WHOLE (the owner's live read of 10-20 on 36: a report's "Property Overview" and
 * "Leasing Highlights" are paragraphs and lists, and each line break inside one began a row of its own, so 108 spaces were
 * stored as 173). A line whose quotes are still open goes on to the next line, the break kept inside its cell. Parse-only: the
 * table's own quoting ("" inside a quoted cell is one quote, so a whole cell always holds an even count). Pure.
 */
function rowLinesOf(text: string): string[] {
  oldPathCalled("rowLinesOf");
  const out: string[] = [];
  let open = "";
  for (const line of text.split("\n")) {
    const joined = open ? `${open}\n${line}` : line;
    // parse-only: the table's own quote marks, counted
    if (joined.split("\"").length % 2 === 0) { open = joined; continue; }
    out.push(joined);
    open = "";
  }
  if (open) out.push(open);
  return out;
}

/**
 * A LISTING'S IDENTITY, FROM ITS TYPED PARTS ONLY (the owner's lifecycle rule 4, 10-20): its address and ZIP (exportInventory.ts
 * propertyKey, one spelling of the address), then what it states of its own space: its suite or space, its floor, its lease
 * type (a direct lease and a sublease of one space are two listings) and its size. Never who lists it: a leasing company or a
 * contact written another way in a later report is the same space (the key had them, and a broker's name spelled again made a
 * second listing of one space). The size part is spelled as the keys on file were (a blank largest size as the smallest), so
 * a file read again keeps its listings' keys; only the key, never the stored size. Pure.
 */
export function identityOf(f: { address?: unknown; zip?: unknown; town?: unknown; space?: unknown; floor?: unknown; leaseType?: unknown; sfMin?: unknown; sfMax?: unknown }): string {
  // A SUITE WITH ITS OWN LABEL IS ITS BUILDING, ITS SUITE, ITS FLOOR AND ITS LEASE TYPE (L67, the desk's decision 10-22: a report that
  // re-measures a suite made a second suite, and one file listing a suite three times stored it three times; the owner 10-23: a direct
  // lease and a sublease of one suite are two listings): its size is a value on it, each file's a reading, the newer winning. A SPACE WITH NO SUITE LABEL IS ITS BUILDING ONLY
  // (the owner, 10-22: never guessed from its size); which of a building's unlabeled spaces a row is, the save decides from what is on
  // file and flags when it cannot tell (listingsTable.ts matcherOf). ITS BUILDING IS ITS ADDRESS AND TOWN (RC1, the owner 10-23: it was
  // its address and ZIP, another key than its building's own, so a file without the ZIP made a second suite): identity.ts.
  return suiteIdentity(f);
}

/** A LISTING'S IDENTITY AS IT WAS KEPT FROM L67 TO RC1 (its building as its address and ZIP): only to find this same file's own
 *  earlier reading of an unlabeled space by the key it was kept under then, never another file's. Pure. */
export function identityZipOf(f: { address?: unknown; zip?: unknown; space?: unknown; floor?: unknown }): string {
  const space = keyBit(f.space) !== "" ? [f.space, f.floor].map(keyBit).join("|") : "";
  return `${propertyKey({ label: String(f.address ?? ""), attributes: { postcode: (f.zip as string | null | undefined) ?? null } })}${SPACE_MARK}${space}`.slice(0, 300);
}

/** A LISTING'S IDENTITY AS IT WAS BEFORE L67 (its lease type and size in it): only to find this same file's own earlier reading of an
 *  unlabeled space by the key it was kept under then, never another file's. Pure. */
export function identityBeforeOf(f: { address?: unknown; zip?: unknown; space?: unknown; floor?: unknown; leaseType?: unknown; sfMin?: unknown; sfMax?: unknown }): string {
  // rule4-ok: an identity key's part, spelled as every stored key was spelled; changing it would move stored listings (rule 18)
  const space = [f.space, f.floor, f.leaseType, f.sfMin, f.sfMax ?? f.sfMin].map(keyBit).join("|");
  return `${propertyKey({ label: String(f.address ?? ""), attributes: { postcode: (f.zip as string | null | undefined) ?? null } })}${SPACE_MARK}${space}`.slice(0, 300);
}

/** The town a row is in: its town column (a "Town, CA 94545" cell is the town), else its ZIP's, else its address's. Pure. */
function townOf(cityCell: string | null, zip: string | null, address: string): string | null {
  oldPathCalled("townOf");
  if (cityCell) return zipInAddress(cityCell) ? cityCell.split(",")[0].trim() : cityCell;
  return townForZip(zip)?.city ?? townForZip(zipInAddress(address))?.city ?? townInAddress(address);
}

/**
 * EVERY LISTING OF ONE FILE, BY THE COLUMNS CLAUDE NAMED (see the head of this file). Each sheet holding the address heading
 * is read under its own heading row. `asOf` is the file's date: an availability of "30 Days" counts from it, on the business's own
 * calendar (`zone`, BUILD-1031 rule 4: never a default zone). Pure.
 */
export function listingsOfFile(text: string, asOf: Date, columns: ColumnMap, readerNo: number, zone: string): FileRead {
  oldPathCalled("listingsOfFile");
  if (!columns?.address) return { listings: [], rowsInFile: 0, duplicates: 0, unmapped: [], problem: "its columns have not been named" };
  // The sheets of a workbook as the extractor writes them ("# Sheet: name"), blank lines left out.
  const sheets: string[][] = [];
  const sheetNames: string[] = [];
  for (const raw of rowLinesOf(text ?? "")) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith("# Sheet:")) { sheets.push([]); sheetNames.push(l.slice("# Sheet:".length).trim()); continue; } // parse-only: our own extracted-text layout
    if (!sheets.length) { sheets.push([]); sheetNames.push(""); }
    sheets[sheets.length - 1].push(l);
  }
  const skip = new Set(columns.skipRows ?? []);
  const unit = columns.rentUnit;
  const out: ListingOfRow[] = [];
  const keys = new Map<string, number>();
  const seenLines = new Set<string>();
  const unmapped = new Set<string>();
  const noAddress: string[] = [];
  const notRows: string[] = [];
  let rowsInFile = 0, rowNo = 0, duplicates = 0, headed = false;

  for (let sheetAt = 0; sheetAt < sheets.length; sheetAt++) {
    const lines = sheets[sheetAt];
    const sheetName = sheetNames[sheetAt];
    // The heading row: the one Claude named (its number, or one heading on it), else the first holding the address heading.
    let at = -1, delimiter = "\t";
    const take = (i: number) => { const d = i >= 0 && i < lines.length ? separatorOf(lines[i], columns.address) : null; if (d) { at = i; delimiter = d; } return !!d; };
    const hr = columns.headerRow;
    if (typeof hr === "number") take(hr - 1);
    else if (typeof hr === "string") for (let i = 0; i < lines.length && at < 0; i++) if (separatorOf(lines[i], hr)) take(i);
    for (let i = 0; i < lines.length && at < 0; i++) take(i);
    if (at < 0) continue;
    headed = true;
    const headings = splitRow(lines[at], delimiter);
    const col = (h: string | undefined) => (h ? headings.findIndex((x) => sameHeading(x, h)) : -1);
    const named = new Set<number>();
    const byColumn = COLUMN_NAMES.map((k) => [k, col(columns[k] as string | undefined)] as const).filter(([, i]) => i >= 0);
    byColumn.forEach(([, i]) => named.add(i));
    const customAt = (columns.custom ?? []).map((c) => [c, col(c.heading)] as const).filter(([, i]) => i >= 0);
    customAt.forEach(([, i]) => named.add(i));
    headings.forEach((h, i) => { if (h && !named.has(i)) unmapped.add(h); });
    const data = lines.slice(at + 1);
    rowsInFile += data.length;

    for (let n = 0; n < data.length; n++) {
      if (skip.has(rowNo + n + 1)) continue;
      const line = data[n];
      const cells = splitRow(line, delimiter);
      // A line with none of the table's separators is a title or a note mid-sheet, no row of the table.
      // Named, never dropped in silence (the owner's lifecycle rule 3): it is in no listing.
      if (headings.length > 1 && cells.length === 1) { notRows.push(line.trim()); continue; }
      const cell = (i: number) => (cells[i] ?? "").trim();
      const address = cell(col(columns.address));
      if (!address) {
        // A row with cells but no address is no listing; it is named, never dropped in silence.
        if (cells.some((x) => x.trim())) noAddress.push(cells.map((x) => x.trim()).filter(Boolean).join(" | "));
        continue;
      }
      if (seenLines.has(line)) { duplicates++; continue; }
      seenLines.add(line);

      const f: Record<string, unknown> = { address };
      const meant: Record<string, "yes" | "no"> = {};
      const notTyped: Array<[string, string]> = [];
      /** The same cells by the fact each would have fed (a rent per SF per month, as the listing keeps it), or his field. */
      const notUnderstood: Array<{ fact?: string; field?: string; label?: string; asWritten: string }> = [];
      const notRead: CellNotRead[] = [];
      const doubt = (k: ColumnName, c: string, why: string) => {
        notTyped.push([columns[k] as string, c]);
        notRead.push({ listing: address, field: columns[k] as string, asWritten: c, why });
        notUnderstood.push({ fact: k === "rentMin" ? "rentMonthMin" : k === "rentMax" ? "rentMonthMax" : k, asWritten: c });
      };
      for (const [k, i] of byColumn) {
        if (k === "address") continue;
        const c = cell(i);
        if (!c) continue;
        const m = meaningFor(columns, k, c);
        // THE ONE READING OF A CELL, BY ITS FACT'S OWN KIND (the listing contract; the owner's lifecycle rule 1): words as written
        // (and, for the words that name a basis, kinds of space or the day it is free, the fact Claude's meaning feeds); a
        // choice, a list of kinds or a day as typed; a figure as a number. A cell that is none of its kind is kept as written.
        const { kind, choices } = columnKindOf(k);
        if (k === "leaseStructure") {
          f.leaseStructure = c;
          if (typeof m === "string" && m !== "yes" && m !== "no" && m !== "not stated") f.leaseBasis ??= m;
          else if (m !== "not stated") doubt(k, c, "no lease basis named for it");
          continue;
        }
        if (k === "spaceUse") { f.spaceUse = c; if (Array.isArray(m)) f.spaceUseKinds ??= m; continue; }
        if (k === "availability") {
          f.availability = c;
          // A day Claude named is that day exactly (columnMaps.ts DayMeant): no count from another day, no clock's zone.
          const dayNamed = typeof m === "string" && isIsoDay(m) ? m : null;
          if (dayNamed) { f.availableBy ??= dayNamed; continue; }
          const free = m === "yes" ? asOf : typeof m === "number" ? daysFromNow(m, "day", asOf, zone) : availableOn(c, asOf);
          if (free) f.availableBy ??= isoDay(free);
          continue;
        }
        if (kind === "enum") {
          // A choice as typed (one of the fact's own), or the name Claude typed for it (a basis: structureOf), or its meaning.
          const typed = choices?.includes(c) ? c : structureOf(c) ?? (typeof m === "string" && choices?.includes(m) ? m : undefined); // parse-only: membership in a typed list, our own keys or ids
          if (typed) f[k] = typed; else if (m !== "not stated") doubt(k, c, `not one of ${(choices ?? []).join(", ")}`);
          continue;
        }
        if (kind === "list") {
          // Kinds of space as typed, one or a list ("office, flex"), each one of the fact's own; else Claude's meaning for the cell.
          const items = Array.isArray(m) ? m : c.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean); // parse-only: our own list of typed names
          if (items.length && items.every((x) => (USE_KINDS as readonly string[]).includes(String(x)))) f[k] = Array.from(new Set(items)); // parse-only: membership in a typed list, our own keys or ids
          else doubt(k, c, `not kinds of space (${USE_KINDS.join(", ")})`);
          continue;
        }
        if (kind === "date") {
          const said = typeof m === "string" ? m : null;
          const day = isIsoDay(c) ? c : said && isIsoDay(said) ? said : said === "yes" ? isoDay(asOf) : typeof m === "number" ? isoDay(daysFromNow(m, "day", asOf, zone)) : null;
          if (day) f[k] = day; else if (m !== "not stated") doubt(k, c, "not a day, YYYY-MM-DD");
          continue;
        }
        if (m === "yes" || m === "no") meant[comparedName(k)] = m;
        if (k === "contactEmail") {
          // AN EMAIL ADDRESS, CHECKED AS ONE BY ITS FACT (marketListing.ts contactEmail, 0095): kept in lower case; a cell that is
          // no address is kept as written and said, never stored as the address.
          const address = MARKET_LISTING.facts.contactEmail.schema.safeParse(c);
          if (address.success) f[k] = address.data; else doubt(k, c, "not an email address");
          continue;
        }
        if (!partIsFigure(k)) { f[k] = c; continue; }
        // A figure: Claude's meaning for the word first (a count, none, not stated), else the cell's own figure.
        if (typeof m === "number") { f[k] = m; continue; }
        if (m === "no") { f[k] = 0; continue; }
        if (m === "yes" || m === "not stated") continue;
        // One column named for both ends of a range holds the range in its cells.
        const band = ONE_CELL_RANGES.find((r) => r.includes(k)); // parse-only: membership in a typed list, our own keys or ids
        const both = !!band && columns[band[0]] === columns[band[1]];
        const range = both ? rangeOf(c) : null;
        const v = both ? (range ? range[k === band![0] ? 0 : 1] : null) : figureOf(c);
        if (v == null) { doubt(k, c, both ? "not a figure or a range of two" : "not a figure"); continue; }
        // A figure of a thousand or more in a rent column is money for the whole space, no rate per SF.
        if ((k === "rentMin" || k === "rentMax") && v >= 1000) { doubt(k, c, "a figure for the whole space, not a rent per SF"); continue; }
        // A charge per SF per month from a file whose rents' unit was not named: not known per month, so kept as written and said.
        if (PER_MONTH.has(k) && !unit) { doubt(k, c, "the file's rent unit (month or year) was not named, so it is not known per month"); continue; }
        f[k] = v;
      }
      const custom: CustomValues = {};
      const written: Record<string, string> = {};
      for (const [c, i] of customAt) {
        const asWritten = cell(i);
        // A blank cell states no value (rule 2): no key, so nothing on file is ever cleared by it.
        if (!asWritten) continue;
        const v = customValueOf(c, asWritten);
        if ("why" in v) {
          notTyped.push([c.heading, asWritten]);
          notUnderstood.push({ field: c.field.key, label: c.field.label, asWritten });
          notRead.push({ listing: address, field: c.field.label, asWritten, why: v.why });
          // Not understood: no value given (rule 2); the cell is kept as written (notTyped, notUnderstood).
        } else { custom[c.field.key] = v.value; written[c.field.key] = asWritten; }
      }
      // Rents in the file's unit, and per SF per month as the contract keeps them (none known: not known).
      const perMonth = (r: unknown) => (typeof r !== "number" || !unit ? null : Math.round((unit === "year" ? r / 12 : r) * 100) / 100);
      for (const k of Array.from(PER_MONTH)) if (k in f && k !== "rentMonthMin" && k !== "rentMonthMax") f[k] = perMonth(f[k]);
      // A blank cell is kept as none: one column's value is never put in another's (rule 3: the file's 75 blank largest
      // sizes were kept as the smallest).
      f.rentUnit = unit ?? null;
      f.rentMonthMin = perMonth(f.rentMin);
      f.rentMonthMax = perMonth(f.rentMax);
      f.town = townOf((f.town as string | undefined) ?? null, (f.zip as string | undefined) ?? null, address);
      // Every column of the row, a blank one too, as the file writes it.
      f.row = headings.map((h, i): [string, string] => [h, cell(i)]).filter(([h]) => h);
      if (Object.keys(meant).length) f.meant = meant;
      if (notTyped.length) f.notTyped = notTyped;
      if (notUnderstood.length) f.notUnderstood = notUnderstood;
      f.reader = readerNo;
      const fields = f as unknown as ListingFields;
      const base = identityOf(fields);
      const nth = (keys.get(base) ?? 0) + 1;
      keys.set(base, nth);
      // ITS EVIDENCE (the same as a report's page and cell ids): its sheet, its row under its headings as read (blank rows not
      // counted), and the heading each value was read from. Never a cell address the text cannot give.
      const from = [...byColumn.filter(([k, i]) => k !== "address" && cell(i)).map(([k, i]) => `${k} "${headings[i]}"`), ...customAt.filter(([, i]) => cell(i)).map(([c, i]) => `${c.field.key} "${headings[i]}"`)];
      const source = [`${sheetName ? `sheet ${sheetName}, ` : ""}row ${n + 1} under its headings`, `address "${headings[col(columns.address)]}"`, ...from].join("; ");
      out.push({ key: nth === 1 ? base : `${base}|${nth}`, fields, custom, written, notRead, source });
    }
    rowNo += data.length;
  }
  if (!headed) return { listings: [], rowsInFile: 0, duplicates: 0, unmapped: [], problem: `the heading named for its addresses ("${columns.address}") is not in it` };
  return { listings: out, rowsInFile, duplicates, unmapped: Array.from(unmapped), ...(noAddress.length ? { noAddress } : {}), ...(notRows.length ? { notRows } : {}) };
}

/** The rows the store refused, each by its listing number, page and address, with why. Pure. */
export function rowsNotSaid(rows: Array<{ listing: string; where?: string; why: string }>): string {
  return rows.map((r) => `${r.where ? `${r.where}, ` : ""}${r.listing} (${r.why})`).join("; ");
}

/**
 * WHAT COULD NOT BE KEPT, NAMED FOR HIM (the owner, 10-19: one bad cell never sinks the report, and nothing is ignored in silence):
 * each cell that could not be read as a value (listing, field, as written, why), each row the store refused, each row with no
 * address, each column whose field could not be kept. "" when there is none. Pure.
 */
export function notKeptSaid(cells: Array<{ listing: string; where?: string; field: string; asWritten: string; why: string }>, rows: Array<{ listing: string; where?: string; why: string }>, noAddress: string[], fieldsRefused: string[]): string {
  const out: string[] = [];
  if (cells.length) out.push(`${cells.length.toLocaleString("en-US")} ${cells.length === 1 ? "cell" : "cells"} could not be read as ${cells.length === 1 ? "a value and is" : "values and are"} kept as written, not understood: ${cells.map((c) => `${c.where ? `${c.where}, ` : ""}${c.listing}: ${c.field} "${c.asWritten}" (${c.why})`).join("; ")}.`);
  if (rows.length) out.push(`${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "space" : "spaces"} could not be stored: ${rowsNotSaid(rows)}.`);
  if (noAddress.length) out.push(`${noAddress.length.toLocaleString("en-US")} ${noAddress.length === 1 ? "row has" : "rows have"} no address and ${noAddress.length === 1 ? "is" : "are"} not kept as a listing: ${noAddress.join("; ")}.`);
  if (fieldsRefused.length) out.push(fieldsRefused.join(" "));
  return out.join(" ");
}
