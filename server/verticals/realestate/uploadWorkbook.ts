/**
 * ONE UPLOAD AS A WORKBOOK, READ FROM WHAT WAS SAVED (phase 9 of the upload plan, the owner's yes 10-22; shared/workbook.ts).
 *
 * Every row comes from the stored rows of that one upload, never from a copy, on the fixed schema of 0096:
 *   - each space as the file stated it: its readings (listingHistory, the upload's id, not taken off: LISTING_SNAPSHOT.where),
 *     with the raw twins (sfRaw, rentRaw, availability), the unit the rent was quoted in (rentQuoteUnit), the rent per SF per
 *     month (rentMonthMin/Max), the page (sourcePage; before 0096 the report reader's reportPage) and every other fact (extras);
 *   - each building: the building its listing is a space of (listings.propertyId) and every building this upload read
 *     (properties.sourceDocumentId), with its report's property ID (externalRef), raw twins, page and extras;
 *   - each contact named for them (listingHistory.contactId, properties.leasingContactId: customers).
 * Three sheets: Summary (by town, the total first), Listings (one row per space), Properties (one row per building).
 * Code only reads typed columns and says them (figures with their units); nothing here reads a word to decide anything.
 * Reads only the rows of this upload (operating rules 3.3): its readings by its id, and the listings, buildings and contacts
 * they name.
 */
import { asc, eq, or } from "drizzle-orm";
import { businessDocuments, customers, listingHistory, listings, properties, type ExtraValue } from "../../../drizzle/schema";
import { inList } from "../../inList";
import { entityView } from "../../entities/view";
import { UPLOAD } from "../../entities/horizontal/upload";
import { CONTACT } from "../../entities/horizontal/contact";
import { LISTING_SNAPSHOT, MARKET_LISTING } from "./entities/marketListing";
import { PROPERTY } from "./entities/property";
import type { Sheet, SheetCell, SheetColumn, SheetRow, SheetUnit, Workbook } from "../../../shared/workbook";

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dollars = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (v == null ? "" : String(v).trim());

const NONE: SheetCell = { text: "", sort: null };
const withRaw = (c: SheetCell, raw: unknown): SheetCell => { const r = str(raw); return r ? { ...c, raw: r } : c; };
const words = (v: unknown): SheetCell => { const s = str(v); return s ? { text: s, sort: s } : NONE; };
/** How a unit is said: the figure with what goes before it, and the unit after ("$", "3.26", "/SF/mo"). */
type Say = { fig: (v: number) => string; after: string };
/** A figure, or a range of two, said in its unit, the unit once: "7,850 SF", "1,500 to 3,500 SF", "$2.86 to $3.26/SF/mo". */
function range(lo: number | null, hi: number | null, say: Say): SheetCell {
  const a = lo ?? hi, b = hi ?? lo;
  if (a == null || b == null) return NONE;
  return a === b ? { text: `${say.fig(a)}${say.after}`, sort: a, value: a } : { text: `${say.fig(Math.min(a, b))} to ${say.fig(Math.max(a, b))}${say.after}`, sort: Math.min(a, b) };
}
const one = (v: number | null, say: Say) => range(v, v, say);
const SF: Say = { fig: n0, after: " SF" };
const PER_SF_MONTH: Say = { fig: money, after: "/SF/mo" };
const sfSaid = (v: number) => `${n0(v)} SF`;
const perMonthSaid = (v: number) => `${money(v)}/SF/mo`;
const count = (v: number | null): SheetCell => (v == null ? NONE : { text: n0(v), sort: v, value: v });
const year = (v: number | null): SheetCell => (v == null ? NONE : { text: String(Math.round(v)), sort: v, value: v });

/** How a rent was quoted (0096 rentQuoteUnit; before it, rentUnit month or year per SF), as the screen says it and the spreadsheet keeps it. */
const QUOTE: Record<string, Say> = {
  usd_per_sf_per_month: PER_SF_MONTH,
  usd_per_sf_per_year: { fig: money, after: "/SF/yr" },
  usd_per_month: { fig: dollars, after: "/mo" },
  usd_per_year: { fig: dollars, after: "/yr" },
};
const OLD_QUOTE: Record<string, string> = { month: "usd_per_sf_per_month", year: "usd_per_sf_per_year" };

/** The day it is free, as exact as it was given (0096 availablePrecision: day, month, quarter, year). */
function freeBy(v: unknown, precision: unknown): SheetCell {
  const s = str(v).slice(0, 10);
  if (!s) return NONE;
  const d = new Date(`${s}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return { text: s, sort: s };
  const p = str(precision);
  const text = p === "year" ? String(d.getUTCFullYear())
    : p === "quarter" ? `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`
      : p === "month" ? d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return { text, sort: s };
}

/** An extra's unit as the screen says it; a unit not listed here is said by the words as printed. */
const EXTRA_SAY: Record<string, (v: number) => string> = {
  sf: sfSaid, sq_ft: sfSaid, usd_per_sf_per_month: perMonthSaid, usd_per_sf_per_year: (v) => `${money(v)}/SF/yr`,
  usd_per_month: (v) => `${dollars(v)}/mo`, usd_per_year: (v) => `${dollars(v)}/yr`, usd: dollars, amps: (v) => `${n0(v)}A`, ft: (v) => `${v} ft`,
  count: n0, year: (v) => String(Math.round(v)), stalls: (v) => `${n0(v)} stalls`, percent: (v) => `${v}%`,
};
/** One extra (0096 extras entry) as a cell: its value in its unit, with its words as printed; "Not stated" is no value. */
function extraCell(e: ExtraValue | undefined): SheetCell {
  if (!e) return NONE;
  const raw = str(e.raw);
  if (e.value == null) return raw && raw !== "Not stated" ? { text: raw, sort: raw } : NONE;
  if (typeof e.value === "number") {
    const say = e.unit ? EXTRA_SAY[e.unit] : n0;
    const text = say ? say(e.value) : raw || String(e.value);
    return withRaw({ text: e.basis ? `${text} ${e.basis}` : text, sort: e.value, ...(e.unit ? {} : { value: e.value }) }, raw);
  }
  if (typeof e.value === "boolean") return withRaw({ text: e.value ? "Yes" : "No", sort: e.value ? "Yes" : "No" }, raw);
  return withRaw(words(e.value), raw);
}
/** An extra's key as a heading: its words, the first capitalised ("parkingStalls" and "parking_stalls" are "Parking stalls"). Pure. */
export function extraHeading(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase(); // parse-only: a key's spelling into words
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : key;
}
/** Every extra's key the rows hold, in the order they first appear. */
const extraKeysOf = (rows: Array<{ extras: Record<string, ExtraValue> | null }>): string[] => {
  const keys = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r.extras ?? {})) keys.add(k);
  return Array.from(keys);
};

const col = (label: string, unit?: SheetUnit): SheetColumn => (unit ? { label, figure: true, unit } : { label, figure: false });
const pageCell = (page: string | null): SheetCell => (page ? { text: page, sort: Number(page) || page, ...(Number(page) ? { value: Number(page) } : {}) } : NONE);

const READING_COLUMNS = {
  id: listingHistory.id, listingId: listingHistory.listingId, address: listingHistory.address, town: listingHistory.town, space: listingHistory.space,
  sfMin: listingHistory.sfMin, sfMax: listingHistory.sfMax, sfRaw: listingHistory.sfRaw,
  rentMin: listingHistory.rentMin, rentMax: listingHistory.rentMax, rentUnit: listingHistory.rentUnit, rentQuoteUnit: listingHistory.rentQuoteUnit, rentRaw: listingHistory.rentRaw,
  rentMonthMin: listingHistory.rentMonthMin, rentMonthMax: listingHistory.rentMonthMax,
  leaseBasis: listingHistory.leaseBasis, leaseStructure: listingHistory.leaseStructure, leaseType: listingHistory.leaseType,
  availability: listingHistory.availability, availableBy: listingHistory.availableBy, availablePrecision: listingHistory.availablePrecision,
  spaceUse: listingHistory.spaceUse, buildingSf: listingHistory.buildingSf, yearBuilt: listingHistory.yearBuilt,
  contact: listingHistory.contact, contactPhone: listingHistory.contactPhone, contactEmail: listingHistory.contactEmail, contactId: listingHistory.contactId,
  leasingCompany: listingHistory.leasingCompany, sourcePage: listingHistory.sourcePage, reportPage: listingHistory.reportPage,
  extras: listingHistory.extras,
};
type Reading = { [K in keyof typeof READING_COLUMNS]: (typeof READING_COLUMNS)[K]["_"]["data"] | null };
/** One upload's spaces as the file stated them, in the file's order (the readings' contract; none taken off). */
const UPLOAD_SPACES = entityView(LISTING_SNAPSHOT, { name: "an upload's spaces for its table", select: READING_COLUMNS, order: () => [asc(listingHistory.id)], shape: (r) => r as Reading });
/** The building each listing is a space of. */
const LISTING_BUILDINGS = entityView(MARKET_LISTING, { name: "listings' buildings for an upload's table", select: { id: listings.id, propertyId: listings.propertyId }, shape: (r) => r });

const PROPERTY_COLUMNS_READ = {
  id: properties.id, address: properties.address, addressRaw: properties.addressRaw, city: properties.city, externalRef: properties.externalRef,
  buildingSf: properties.buildingSf, buildingSfRaw: properties.buildingSfRaw, yearBuilt: properties.yearBuilt, yearBuiltRaw: properties.yearBuiltRaw,
  sourcePage: properties.sourcePage, sourceDocumentId: properties.sourceDocumentId, leasingContactId: properties.leasingContactId, extras: properties.extras,
};
type Building = { [K in keyof typeof PROPERTY_COLUMNS_READ]: (typeof PROPERTY_COLUMNS_READ)[K]["_"]["data"] | null };
const UPLOAD_BUILDINGS = entityView(PROPERTY, { name: "an upload's buildings for its table", select: PROPERTY_COLUMNS_READ, order: () => [asc(properties.id)], shape: (r) => r as Building });
type Contact = { id: number; name: string; company: string | null; email: string | null; phone: string | null };
const UPLOAD_CONTACTS = entityView(CONTACT, { name: "an upload's contacts for its table", select: { id: customers.id, name: customers.name, company: customers.company, email: customers.email, phone: customers.phone }, shape: (r) => r as Contact });
/** An upload's name and when it came, without its text. */
const UPLOAD_HEAD = entityView(UPLOAD, { name: "an upload's name for its table", leaveOut: [businessDocuments.extractedText], select: { id: businessDocuments.id, fileName: businessDocuments.fileName, createdAt: businessDocuments.createdAt }, shape: (r) => r });

/** The page a space was read from: 0096's typed page, else the report reader's own. */
const pageOf = (r: Reading): string | null => (r.sourcePage != null ? String(r.sourcePage) : str(r.reportPage) || null);

/** The rows grouped by building, in the file's order: a space's building on file, else its address and town in this file. */
type Group = { key: string; building: Building | null; address: string; town: string; spaces: Reading[]; pages: string[] };

/** Thrown when the upload is not this account's, or is taken off. */
export class UploadNotFound extends Error {}

/** Whether this upload is this account's and on file (not taken off). */
export async function uploadOnFile(businessId: number, documentId: number): Promise<boolean> {
  return !!(await UPLOAD_HEAD.first(businessId, [eq(businessDocuments.id, documentId)]));
}

/**
 * THE WORKBOOK OF ONE UPLOAD, from its stored rows. A read that fails throws (never "none"); an upload with no saved space
 * gives its sheets with no rows.
 */
export async function uploadWorkbook(businessId: number, documentId: number): Promise<Workbook> {
  const doc = await UPLOAD_HEAD.first(businessId, [eq(businessDocuments.id, documentId)]);
  if (!doc) throw new UploadNotFound(`upload ${documentId} is not on this account`);

  const readings = await UPLOAD_SPACES.rows(businessId, [eq(listingHistory.documentId, documentId), eq(listingHistory.source, "file")]);

  // The building each space is of: its listing's building (listings.propertyId), read for these listings only.
  const listingIds = Array.from(new Set(readings.map((r) => r.listingId).filter((x): x is number => x != null)));
  const toBuilding = new Map<number, number>();
  if (listingIds.length) {
    for (const l of await LISTING_BUILDINGS.rows(businessId, [inList(listings.id, listingIds)])) if (l.propertyId != null) toBuilding.set(l.id, l.propertyId);
  }
  const buildingIds = Array.from(new Set(Array.from(toBuilding.values())));
  const buildingRows = await UPLOAD_BUILDINGS.rows(businessId, [buildingIds.length ? or(eq(properties.sourceDocumentId, documentId), inList(properties.id, buildingIds))! : eq(properties.sourceDocumentId, documentId)]);
  const buildingById = new Map(buildingRows.map((b) => [b.id!, b] as const));

  // The contacts named for them, read by their ids only.
  const contactIds = Array.from(new Set([...readings.map((r) => r.contactId), ...buildingRows.map((b) => b.leasingContactId)].filter((x): x is number => x != null)));
  const contacts = new Map<number, Contact>();
  if (contactIds.length) {
    for (const c of await UPLOAD_CONTACTS.rows(businessId, [inList(customers.id, contactIds)])) contacts.set(c.id, c);
  }

  const groups = new Map<string, Group>();
  const groupOf = (key: string, building: Building | null, address: string, town: string) => {
    let g = groups.get(key);
    if (!g) { g = { key, building, address, town, spaces: [], pages: [] }; groups.set(key, g); }
    return g;
  };
  for (const r of readings) {
    const pid = r.listingId != null ? toBuilding.get(r.listingId) : undefined;
    const b = pid != null ? buildingById.get(pid) ?? null : null;
    const g = b ? groupOf(`b${b.id}`, b, b.address ?? str(r.address), b.city ?? str(r.town))
      : groupOf(`a${str(r.address).toLowerCase()}|${str(r.town).toLowerCase()}`, null, str(r.address), str(r.town));
    g.spaces.push(r);
    const page = pageOf(r);
    if (page && g.pages.indexOf(page) < 0) g.pages.push(page);
  }
  // A building this upload read that no space of it names (a building with none available) still stands, with no spaces.
  for (const b of buildingRows) if (!groups.has(`b${b.id}`) && b.sourceDocumentId === documentId) groupOf(`b${b.id}`, b, str(b.address), str(b.city));
  const all = Array.from(groups.values());
  const refOf = new Map(all.map((g) => [g.key, str(g.building?.externalRef)] as const));
  const groupOfReading = new Map<number, Group>();
  for (const g of all) for (const r of g.spaces) groupOfReading.set(r.id!, g);

  /* LISTINGS: one row per space, in the file's order. */
  const listingExtras = extraKeysOf(readings as Array<{ extras: Record<string, ExtraValue> | null }>);
  const listingColumns: SheetColumn[] = [
    col("Address"), col("Suite"), col("Town"), col("Size", "sf"), col("Asking rent per SF a month", "usd_sf_month"), col("Rent as quoted"),
    col("Lease basis"), col("Availability"), col("Available by", "day"), col("Lease type"), col("Space use"),
    col("Contact"), col("Company"), col("Phone"), col("Email"),
    ...listingExtras.map((k) => ({ label: extraHeading(k), figure: false })),
    col("Property ID"), col("Page"),
  ];
  const listingRow = (r: Reading): SheetRow => {
    const page = pageOf(r);
    const c = r.contactId != null ? contacts.get(r.contactId) : undefined;
    const quoteUnit = str(r.rentQuoteUnit) || OLD_QUOTE[str(r.rentUnit)] || "";
    const q = QUOTE[quoteUnit];
    const quotedCell = q ? range(num(r.rentMin), num(r.rentMax), q) : NONE;
    return {
      page,
      cells: [
        words(r.address), words(r.space), words(r.town),
        withRaw(range(num(r.sfMin), num(r.sfMax), SF), r.sfRaw),
        withRaw(range(num(r.rentMonthMin), num(r.rentMonthMax), PER_SF_MONTH), r.rentRaw),
        withRaw(quotedCell.text ? quotedCell : words(r.rentRaw), r.rentRaw),
        withRaw(words(r.leaseBasis), r.leaseStructure),
        words(r.availability), withRaw(freeBy(r.availableBy, r.availablePrecision), r.availability), words(r.leaseType), words(r.spaceUse),
        // rule4-ok: the listing's contact by its id holds these: the same person's own record, read by id (RC1)
        words(r.contact || c?.name), words(c?.company || r.leasingCompany), words(r.contactPhone || c?.phone), words(r.contactEmail || c?.email),
        ...listingExtras.map((k) => extraCell((r.extras as Record<string, ExtraValue> | null)?.[k])),
        words(refOf.get(groupOfReading.get(r.id!)?.key ?? "")), pageCell(page),
      ],
    };
  };

  /* PROPERTIES: one row per building, its spaces counted from this upload. */
  const propertyExtras = extraKeysOf(all.map((g) => ({ extras: (g.building?.extras as Record<string, ExtraValue> | null) ?? null })));
  const lowest = (xs: Array<number | null>) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const highest = (xs: Array<number | null>) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.max(...v) : null; };
  const firstOf = (rs: Reading[], k: keyof Reading) => rs.map((r) => str(r[k])).find(Boolean) ?? "";
  const propertyColumns: SheetColumn[] = [
    col("Address"), col("Town"), col("Property ID"), col("Spaces", "count"), col("Smallest space", "sf"), col("Largest space", "sf"), col("Asking rent per SF a month"),
    col("Building size", "sf"), col("Year built", "year"),
    ...propertyExtras.map((k) => ({ label: extraHeading(k), figure: false })),
    col("Contact"), col("Company"), col("Phone"), col("Email"), col("Page"),
  ];
  const propertyRow = (g: Group): SheetRow => {
    const b = g.building;
    const c = b?.leasingContactId != null ? contacts.get(b.leasingContactId) : undefined;
    const page = b?.sourcePage != null ? String(b.sourcePage) : g.pages.join(", ") || null;
    const sizeOf = (r: Reading) => num(r.sfMax) ?? num(r.sfMin);
    return {
      page,
      cells: [
        withRaw(words(g.address), b?.addressRaw), words(g.town), words(b?.externalRef), count(g.spaces.length),
        one(lowest(g.spaces.map((r) => num(r.sfMin) ?? num(r.sfMax))), SF), one(highest(g.spaces.map(sizeOf)), SF),
        range(lowest(g.spaces.map((r) => num(r.rentMonthMin) ?? num(r.rentMonthMax))), highest(g.spaces.map((r) => num(r.rentMonthMax) ?? num(r.rentMonthMin))), PER_SF_MONTH),
        withRaw(one(num(b?.buildingSf) ?? lowest(g.spaces.map((r) => num(r.buildingSf))), SF), b?.buildingSfRaw),
        withRaw(year(num(b?.yearBuilt) ?? lowest(g.spaces.map((r) => num(r.yearBuilt)))), b?.yearBuiltRaw),
        ...propertyExtras.map((k) => extraCell((b?.extras as Record<string, ExtraValue> | null)?.[k])),
        words(c?.name || firstOf(g.spaces, "contact")), words(c?.company || firstOf(g.spaces, "leasingCompany")),
        words(c?.phone || firstOf(g.spaces, "contactPhone")), words(c?.email || firstOf(g.spaces, "contactEmail")),
        pageCell(page),
      ],
    };
  };

  /* SUMMARY: the upload by town, the total first. */
  const summaryColumns: SheetColumn[] = [
    col("Town"), col("Properties", "count"), col("Spaces", "count"), col("SF available", "sf"), col("Spaces with a rent per SF", "count"), col("Asking rent per SF a month"),
  ];
  const summaryRow = (name: string, gs: Group[]): SheetRow => {
    const spaces = gs.flatMap((g) => g.spaces);
    // SF available: each space's own size (its largest where the file gives a range), added up; a space with no size adds nothing.
    const sizes = spaces.map((r) => num(r.sfMax) ?? num(r.sfMin)).filter((x): x is number => x != null);
    const total = sizes.reduce((a, b) => a + b, 0);
    const rents = spaces.filter((r) => num(r.rentMonthMin) != null || num(r.rentMonthMax) != null);
    return {
      cells: [
        { text: name, sort: name }, count(gs.length), count(spaces.length), sizes.length ? { text: sfSaid(total), sort: total, value: total } : NONE, count(rents.length),
        range(lowest(rents.map((r) => num(r.rentMonthMin) ?? num(r.rentMonthMax))), highest(rents.map((r) => num(r.rentMonthMax) ?? num(r.rentMonthMin))), PER_SF_MONTH),
      ],
    };
  };
  const towns = new Map<string, Group[]>();
  // rule4-ok: the heading of the group whose town is not on file, said as not stated
  for (const g of all) { const t = g.town || "Town not stated"; towns.set(t, [...(towns.get(t) ?? []), g]); }
  const uploadedSaid = doc.createdAt ? new Date(doc.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

  return {
    documentId, fileName: doc.fileName, uploadedAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
    sheets: [
      {
        name: "Summary",
        lines: [doc.fileName, [uploadedSaid ? `Uploaded ${uploadedSaid}` : "", `${n0(all.length)} ${all.length === 1 ? "property" : "properties"}`, `${n0(readings.length)} ${readings.length === 1 ? "space" : "spaces"} saved`].filter(Boolean).join(" · ")],
        columns: summaryColumns,
        rows: [summaryRow("All towns", all), ...Array.from(towns.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([t, gs]) => summaryRow(t, gs))],
      },
      { name: "Listings", columns: listingColumns, rows: readings.map(listingRow) },
      { name: "Properties", columns: propertyColumns, rows: all.map(propertyRow) },
    ],
  };
}

/** The spreadsheet's number format for a column's unit (Excel's own codes). */
const FORMAT: Record<SheetUnit, string> = {
  sf: '#,##0" SF"', usd_sf_month: '"$"#,##0.00"/SF/mo"', usd_sf_year: '"$"#,##0.00"/SF/yr"', usd_month: '"$"#,##0"/mo"', usd_year: '"$"#,##0"/yr"', count: "#,##0", year: "0", day: "mmm d, yyyy",
};

/**
 * THE SAME SHEETS AS A SPREADSHEET (.xlsx): each sheet's lines, then its heading row frozen with a filter on it, then its rows.
 * A single figure is written as a number in its unit's format; a range or words as the screen says them. A row's page is its
 * own column, as on the screen; a cell whose words as printed differ from what it says carries them as its note.
 */
export async function uploadWorkbookXlsx(wb: Workbook): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default as unknown as { Workbook: new () => any };
  const book = new ExcelJS.Workbook();
  book.creator = "Cram";
  for (const sheet of wb.sheets) {
    const ws = book.addWorksheet(sheet.name);
    const lines = sheet.lines ?? [];
    lines.forEach((l, i) => { ws.getCell(i + 1, 1).value = l; if (i === 0) ws.getCell(1, 1).font = { bold: true, size: 13 }; });
    const headAt = lines.length ? lines.length + 2 : 1;
    const head = ws.getRow(headAt);
    sheet.columns.forEach((c, j) => { head.getCell(j + 1).value = c.label; });
    head.font = { bold: true };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
    sheet.rows.forEach((r, i) => {
      const row = ws.getRow(headAt + 1 + i);
      r.cells.forEach((c, j) => {
        const unit = sheet.columns[j]?.unit;
        const cell = row.getCell(j + 1);
        if (unit === "day" && typeof c.sort === "string" && c.text && /^\d{4}-\d{2}-\d{2}$/.test(c.sort)) { cell.value = new Date(`${c.sort}T12:00:00Z`); cell.numFmt = FORMAT.day; } // parse-only: an ISO day
        else if (unit && c.value != null) { cell.value = c.value; cell.numFmt = FORMAT[unit]; }
        else if (c.value != null && !unit && sheet.columns[j]?.label === "Page") cell.value = c.value;
        else cell.value = c.text || null;
        if (c.raw && c.raw !== c.text) cell.note = `As written: ${c.raw}`;
      });
    });
    ws.views = [{ state: "frozen", ySplit: headAt, xSplit: sheet.name === "Summary" ? 0 : 1 }];
    if (sheet.columns.length) ws.autoFilter = { from: { row: headAt, column: 1 }, to: { row: headAt + Math.max(sheet.rows.length, 1), column: sheet.columns.length } };
    sheet.columns.forEach((c, j) => {
      const longest = Math.max(c.label.length, ...sheet.rows.slice(0, 500).map((r) => (r.cells[j]?.text ?? "").length));
      ws.getColumn(j + 1).width = Math.min(48, Math.max(8, longest + 2));
    });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** His uploads that have saved spaces, newest first, each with how many: the Library's shelf of them. Reads heads and counts only. */
export async function uploadsWithTables(businessId: number): Promise<Array<{ documentId: number; fileName: string; uploadedAt: string | null; spaces: number; listings: number }>> {
  const { readingCounts } = await import("./marketStore");
  const heads = await UPLOAD_HEAD.rows(businessId);
  const counts = await readingCounts(businessId, heads.map((h) => h.id));
  return heads.filter((h) => (counts.get(h.id)?.readings ?? 0) > 0)
    // rule4-ok: a sort key: one with none sorts at the end; not a record's value
    .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime() || b.id - a.id)
    .map((h) => ({ documentId: h.id, fileName: h.fileName, uploadedAt: h.createdAt ? new Date(h.createdAt).toISOString() : null, spaces: counts.get(h.id)!.readings, listings: counts.get(h.id)!.listings }));
}
