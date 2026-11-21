/**
 * THE LENDER OR INVESTOR PACKET (New feature 57, the part that was not built; plan:
 * Next Phase - Planning Phase/PLAN-new-feature-57-lender-packet.md).
 *
 * One PDF: a cover, a summary, a page or more for each building (occupancy, the rent roll as
 * a table, leases ending, repairs, income from the owner statements on file), then the owner
 * statements themselves and any document he names. fill_document `merged_packet` with kind "lender" or
 * "investor" comes here.
 *
 * EVERY FIGURE IS COUNTED FROM THE RECORDS, by the code `portfolio` uses (`buildingFacts`,
 * `summarise`). A figure not on file is said to be not on file. No model writes a word of it:
 * the pages are drawn here, from the rows, without the browser engine.
 *
 * His filed uploads are NOT swept in (a building's file may hold a tenant's application): what
 * is on file and not included is listed with its id, and he says which to add. Nothing is sent.
 */
import { tenancyRentShown } from "./rentWords";
import { and, desc, eq } from "drizzle-orm";
import { ONLY_YOU_PACKET } from "./docWork";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { deliverables } from "../../../drizzle/schema";
import { ENV } from "../../_core/env";
import { getBusinessDocumentRows, getCustomersByBusinessId, getDb } from "../../db";
import { fileDocument } from "./documentValues";
import { storagePut } from "../../storage";
import type { ListCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { absoluteUrl, replyWithCard } from "./cardText";
import { deliverableHeadlines } from "./deliverablesRead";
import { documentSlug } from "./docSlug";
import { buildingFacts, summarise, type BuildingFacts } from "./entities/tenancyReads";
import { kindOf } from "./propertyKinds";
import { sayUnit } from "./units";
import { pdfBytesOf, propertyForWrite } from "./propertyWork";
import { endingStands } from "./entities/tenancyShared";
import { periodKey } from "./statementKey";
import { namePossessive } from "../../../shared/possessive";
import { safeZone } from "../../timezone";

type Biz = { id: number; name: string; timezone?: string | null };
export type PacketKind = "lender" | "investor";

export type Block =
  | { kind: "line"; text: string; bold?: boolean }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "gap" };
export type Section = { title: string; blocks: Block[] };

/** As `portfolio` says money: whole dollars as whole, a figure with cents keeps them. */
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / DAY_MS);
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A lease's day: the typed day on file said as a date (g5-rent); with none, his words exactly as written. */
const dayAsWritten = (day: string | null | undefined, words: string | null | undefined): string => {
  if (day) return sayDay(day);
  const s = (words ?? "").trim();
  return s || "not on file";
};

/**
 * The statements a lender is shown for a building: only ones that are READY (one held for the
 * owner to look at is not put in front of a lender, its figures included), and one per period
 * (made again after a mistake, the newest stands; both would double the income).
 */
export function statementsToShow(x: BuildingFacts): BuildingFacts["statements"] {
  const ready = x.statements.filter((st) => !st.status || st.status === "ready");
  const newest = new Map<string, BuildingFacts["statements"][number]>();
  const loose: BuildingFacts["statements"] = [];
  for (const st of ready) {
    // The month however it was written: "Oct 2026" and "October 2026" are one period (Bug 248).
    const period = periodKey(st.period);
    if (!period) { loose.push(st); continue; }
    const had = newest.get(period);
    if (!had || (st.madeAt ?? 0) >= (had.madeAt ?? 0)) newest.set(period, st);
  }
  return [...Array.from(newest.values()), ...loose];
}


/** One building's page, from its rows. Pure. */
export function buildingSection(x: BuildingFacts, today: string, nowMs: number, tz: string): Section {
  const s = summarise(x, today, nowMs, tz);
  // The year is the business's own, as in `portfolio`: on December 31 evening it is still this year here.
  const year = Number(today.slice(0, 4));
  const yearOf = (iso: string) => Number(new Date(iso).toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 4));
  const blocks: Block[] = [];
  const kind = x.building.propertyType ? kindOf(x.building.propertyType).label : "";
  if (kind) blocks.push({ kind: "line", text: `Kind of building: ${kind}.` });

  blocks.push({
    kind: "line",
    // Occupancy is UNITS with someone in them (two tenants in one unit are one unit), as `portfolio` counts it.
    text: s.units
      ? `Occupancy: ${plural(s.tenants, "tenant")} in place, ${s.occupied} of ${plural(s.units, "unit")} occupied (${Math.round((s.occupied / s.units) * 100)}%).`
      : `Occupancy: ${plural(s.tenants, "tenant")} in place. The unit count is not on file, so no occupancy figure.`,
  });
  blocks.push({
    kind: "line",
    text: !s.tenants ? "Rent roll: no tenant is on file."
      : s.rentsStated ? `Rent roll: ${usd(s.rentRoll)} a month, from the ${s.rentsStated} of ${s.tenants} leases that state a rent.`
      : "Rent roll: no lease on file states a rent.",
  });
  blocks.push({ kind: "line", text: s.owed > 0 ? `Owed today: ${usd(s.owed)}, by ${plural(s.behind, "tenant")}.` : "Owed today: nothing is on file as owed." });

  if (x.tenancies.length) {
    blocks.push({ kind: "gap" }, { kind: "line", text: "Rent roll", bold: true });
    blocks.push({
      kind: "table",
      head: ["Tenant", "Unit", "Lease start", "Lease end", "Rent", "Owed"],
      rows: [...x.tenancies].sort((a, b) => (a.t.unit ?? "").localeCompare(b.t.unit ?? "", "en", { numeric: true }) || a.t.tenantName.localeCompare(b.t.tenantName))
        .map(({ t, f }) => [
          t.tenantName, t.unit ?? "", dayAsWritten(t.leaseStartOn, null), dayAsWritten(t.leaseEndOn, null), tenancyRentShown(t) || "not on file",
          f.balance?.amount != null && f.balance.amount > 0 ? usd(f.balance.amount) : "",
        ]),
    });
  }

  const ends = x.tenancies.map(({ t, f }) => ({ t, f, end: t.leaseEndOn })).filter((e) => e.end && daysBetween(today, e.end) <= 180)
    .sort((a, b) => a.end!.localeCompare(b.end!));
  blocks.push({ kind: "gap" }, { kind: "line", text: "Leases ending within 180 days", bold: true });
  if (!ends.length) blocks.push({ kind: "line", text: "None on file." });
  for (const e of ends) {
    const d = daysBetween(today, e.end!);
    blocks.push({
      kind: "line",
      text: `${e.t.tenantName}${e.t.unit ? `, ${sayUnit(e.t.unit)}` : ""}: ${d < 0 ? `ended ${sayDay(e.end!)}, the tenant still on file` : `${sayDay(e.end!)}, ${plural(d, "day")}`}; ${endingStands(e.f, sayDay)}.`,
    });
  }

  const cost = x.repairs.filter(({ f }) => f.cost?.amount && yearOf(f.cost.at) === year).reduce((sum, { f }) => sum + Number(f.cost!.amount), 0);
  blocks.push({ kind: "gap" }, { kind: "line", text: "Repairs", bold: true });
  blocks.push({ kind: "line", text: `${s.repairsOpen ? `${plural(s.repairsOpen, "repair")} open.` : "No repair is open."} ${cost > 0 ? `Repairs cost ${usd(cost)} in ${year}.` : `No repair cost is on file for ${year}.`}` });

  blocks.push({ kind: "gap" }, { kind: "line", text: "Income, from the owner statements on file", bold: true });
  const shown = statementsToShow(x);
  const years = [year, year - 1].map((y) => ({ y, rows: shown.filter((st) => st.year === y) })).filter((r) => r.rows.length);
  if (!years.length) blocks.push({ kind: "line", text: "No owner statement is on file for this building, so there is no income figure." });
  else {
    const sum = (rows: BuildingFacts["statements"], k: "grossIncome" | "totalOut" | "netToOwner") => rows.reduce((a, r) => a + r[k], 0);
    blocks.push({
      kind: "table", head: ["Year", "Statements", "Income", "Out", "Net to owner"],
      rows: years.map(({ y, rows }) => [String(y), String(rows.length), usd(sum(rows, "grossIncome")), usd(sum(rows, "totalOut")), usd(sum(rows, "netToOwner"))]),
    });
    blocks.push({ kind: "line", text: "Each year is the sum of the statements on file for it, not a full year unless twelve are on file." });
  }
  return { title: `${x.building.address}${x.building.city ? `, ${x.building.city}` : ""}`, blocks };
}

/** The totals and one row a building. Only when there is more than one. Pure. */
export function summarySection(all: BuildingFacts[], today: string, nowMs: number, tz: string): Section | null {
  if (all.length < 2) return null;
  const rows = all.map((x) => summarise(x, today, nowMs, tz));
  const total = (k: "tenants" | "rentRoll" | "owed" | "behind" | "ending" | "repairsOpen" | "rentsStated" | "occupied") => rows.reduce((a, r) => a + r[k], 0);
  const units = rows.every((r) => r.units != null) ? rows.reduce((a, r) => a + (r.units ?? 0), 0) : null;
  return {
    title: "Summary",
    blocks: [
      { kind: "line", text: `${plural(rows.length, "building")}. ${plural(total("tenants"), "tenant")} in place${units ? `, ${total("occupied")} of ${plural(units, "unit")} occupied (${Math.round((total("occupied") / units) * 100)}%)` : "; a unit count is missing on at least one building, so no occupancy in all"}.` },
      {
        kind: "line",
        text: !total("tenants") ? "Rent roll: no tenant is on file."
          : total("rentsStated") ? `Rent roll: ${usd(total("rentRoll"))} a month, from the ${total("rentsStated")} of ${total("tenants")} leases that state a rent.`
          : "Rent roll: no lease on file states a rent.",
      },
      { kind: "line", text: total("owed") > 0 ? `Owed today: ${usd(total("owed"))}, by ${plural(total("behind"), "tenant")}.` : "Owed today: nothing is on file as owed." },
      { kind: "gap" },
      { kind: "line", text: "Ending: leases ending within 180 days. Repairs: repairs open today." },
      {
        kind: "table", head: ["Building", "Tenants", "Units", "Occupied", "Rent roll", "Owed", "Ending", "Repairs"],
        rows: rows.map((r) => [
          r.address, String(r.tenants), r.units != null ? String(r.units) : "not on file",
          r.units ? `${Math.round((r.occupied / r.units) * 100)}%` : "",
          // Never "$0" for a rent that is not on file, and a partial figure says it is partial.
          !r.rentsStated ? "not on file" : r.rentsStated < r.tenants ? `${usd(r.rentRoll)} (${r.rentsStated} of ${r.tenants})` : usd(r.rentRoll),
          r.owed > 0 ? usd(r.owed) : "", String(r.ending), String(r.repairsOpen),
        ]),
      },
    ],
  };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

const W = 612, H = 792, M = 54;
/** The built-in fonts hold Latin letters and their common accents: anything else is said in the nearest character they have. */
const plain = (s: string) => s
  // parse-only: whitespace and character cleanup for display
  .replace(/[\t\r\n]+/g, " ")
  // parse-only: whitespace and character cleanup for display
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u00B7/g, "-")
  // The built-in font prints Latin with its accents. A letter it lacks is said without its
  // accent; only what is left after that (an emoji, another script) becomes "?".
  // parse-only: whitespace and character cleanup for display
  .replace(/[^\x20-\x7E\xA1-\xFF]/g, (ch) => { const bare = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); return /^[\x20-\x7E\xA1-\xFF]+$/.test(bare) ? bare : "?"; });
const fit = (text: string, font: PDFFont, size: number, width: number): string => {
  let t = plain(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t}...`;
};
const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const word of plain(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) line = next;
    else { if (line) out.push(line); line = font.widthOfTextAtSize(word, size) <= width ? word : fit(word, font, size, width); }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
};

export type PacketCover = { title: string; bizName: string; forWhom?: string; day: string; contents: string[] };

/**
 * The packet's bytes: the cover, each section on pages of its own, then each item's pages. An
 * item with no pages, or one that will not open, is skipped and named.
 */
export async function drawPacket(cover: PacketCover, sections: Section[], items: Array<{ title: string; bytes: Buffer | null }>): Promise<{ bytes: Buffer; skipped: string[]; summaryPages: number }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.07, 0.07), grey = rgb(0.4, 0.4, 0.4), rule = rgb(0.8, 0.8, 0.8);
  const width = W - 2 * M;

  const first = doc.addPage([W, H]);
  let y = 690;
  for (const l of wrap(cover.title, bold, 22, width)) { first.drawText(l, { x: M, y, size: 22, font: bold, color: ink }); y -= 28; }
  y -= 4;
  first.drawText(plain(`Prepared by ${cover.bizName}`), { x: M, y, size: 11, font, color: grey }); y -= 16;
  if (cover.forWhom) { first.drawText(fit(`Prepared for ${cover.forWhom}`, font, 11, width), { x: M, y, size: 11, font, color: grey }); y -= 16; }
  first.drawText(plain(cover.day), { x: M, y, size: 11, font, color: grey }); y -= 30;
  for (const l of wrap("Every figure in this packet is counted from the manager's own records on the day above. A figure that is not on file is said to be not on file; none is an estimate.", font, 10, width)) {
    first.drawText(l, { x: M, y, size: 10, font, color: ink }); y -= 14;
  }
  y -= 16;
  first.drawText("Contents", { x: M, y, size: 12, font: bold, color: ink }); y -= 18;
  for (let i = 0; i < cover.contents.length; i++) {
    if (y <= 76 && i < cover.contents.length - 1) {
      first.drawText(`and ${cover.contents.length - i} more, in the pages that follow`, { x: M, y, size: 11, font, color: grey });
      break;
    }
    first.drawText(fit(`${i + 1}. ${cover.contents[i]}`, font, 11, width), { x: M, y, size: 11, font, color: ink }); y -= 16;
  }

  let summaryPages = 1;
  for (const s of sections) {
    let page: PDFPage = doc.addPage([W, H]);
    summaryPages++;
    let at = H - M;
    const room = (need: number) => {
      if (at - need >= M) return;
      page = doc.addPage([W, H]); summaryPages++; at = H - M;
      page.drawText(fit(`${s.title} (continued)`, font, 9, width), { x: M, y: at, size: 9, font, color: grey });
      at -= 20;
    };
    for (const l of wrap(s.title, bold, 16, width)) { page.drawText(l, { x: M, y: at - 12, size: 16, font: bold, color: ink }); at -= 22; }
    at -= 8;
    for (const b of s.blocks) {
      if (b.kind === "gap") { at -= 10; continue; }
      if (b.kind === "line") {
        const f = b.bold ? bold : font, size = b.bold ? 11 : 10;
        for (const l of wrap(b.text, f, size, width)) { room(14); page.drawText(l, { x: M, y: at - 10, size, font: f, color: ink }); at -= 14; }
        continue;
      }
      // A table: every column after the first is as wide as its widest cell, and the first
      // takes what they leave (never less than a third of the page; past that the others give).
      const n = b.head.length;
      const want = Array.from({ length: n }, (_, i) =>
        Math.max(bold.widthOfTextAtSize(plain(b.head[i] ?? ""), 9), ...b.rows.map((r) => font.widthOfTextAtSize(plain(r[i] ?? ""), 9))) + 14);
      const rest = want.slice(1).reduce((a, w) => a + w, 0);
      const squeeze = rest > width * (2 / 3) ? (width * (2 / 3)) / rest : 1;
      const others = want.slice(1).map((w) => w * squeeze);
      const cols = [width - others.reduce((a, w) => a + w, 0), ...others];
      const row = (cells: string[], f: PDFFont, color = ink) => {
        room(16);
        let x = M;
        cells.forEach((c, i) => { page.drawText(fit(c, f, 9, cols[i] - 6), { x, y: at - 10, size: 9, font: f, color }); x += cols[i]; });
        at -= 14;
        page.drawLine({ start: { x: M, y: at }, end: { x: M + width, y: at }, thickness: 0.5, color: rule });
        at -= 2;
      };
      row(b.head, bold, grey);
      b.rows.forEach((r) => row(r, font));
    }
  }

  const skipped: string[] = [];
  for (const item of items) {
    if (!item.bytes) { skipped.push(item.title); continue; }
    try {
      const src = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
      (await doc.copyPages(src, src.getPageIndices())).forEach((pg) => doc.addPage(pg));
    } catch {
      skipped.push(item.title);
    }
  }
  return { bytes: Buffer.from(await doc.save()), skipped, summaryPages };
}

// ── The tool ─────────────────────────────────────────────────────────────────

export type PortfolioPacketArgs = {
  kind?: unknown; for?: unknown; name?: unknown; property?: string; propertyId?: number | string; ownerContactId?: unknown;
  pieces?: Array<{ uploadId?: number | string; documentId?: number | string }>;
};

// parse-only: an id as typed (#12) read as a number
const idOf = (v: unknown): number | null => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };

export const PACKET_CAUTION = "THIS PACKET NAMES YOUR TENANTS AND WHAT EACH OWES. Read it before it leaves your hands.";

/** fill_document merged_packet with kind "lender" or "investor". */
export async function execPortfolioPacket(biz: Biz, args: PortfolioPacketArgs, said: string): Promise<string> {
  const kind: PacketKind = args.kind === "investor" ? "investor" : "lender";
  const word = kind === "investor" ? "Investor packet" : "Lender packet";
  const tz = safeZone(biz.timezone);
  const nowMs = Date.now();
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: tz });

  // A read that fails is said as that, never as "no building" (buildingFacts throws since -7).
  let all: BuildingFacts[];
  try { all = await buildingFacts(biz.id); }
  catch { return "I could not read your buildings just now, so no packet was built. Nothing was changed; try again in a moment."; }
  if (!all.length) return "No building is on file as one you manage, so there is nothing to put in a packet. Nothing was built. Say which buildings you manage first.";

  // Which buildings: one, one owner's, or all he manages.
  let chosen = all;
  let about = all.length === 1 ? all[0].building.address : "the portfolio";
  let onePropertyId: number | null = all.length === 1 ? all[0].building.id : null;
  if (args.property?.trim() || args.propertyId != null) {
    const found = await propertyForWrite(biz.id, args.propertyId, args.property);
    if (!found.ok) return `${found.ask} Nothing was built.`;
    chosen = all.filter((x) => x.building.id === found.p.id);
    if (!chosen.length) return `${found.p.address} is not on file as a building you manage (no tenant, repair, move-in or owner is on it), so there is nothing to put in a packet. Nothing was built.`;
    about = found.p.address;
    onePropertyId = found.p.id;
  } else if (args.ownerContactId !== undefined && args.ownerContactId !== null && String(args.ownerContactId).trim() !== "" && idOf(args.ownerContactId) == null) {
    // A name where an id belongs must not fall through to "every building": that would put
    // every owner's tenants in a packet he asked for one owner.
    return `Which owner? Pass the owner's contact id (the owners tool lists each with its id); "${String(args.ownerContactId).slice(0, 60)}" is not one. Nothing was built.`;
  } else if (idOf(args.ownerContactId) != null) {
    const ownerId = idOf(args.ownerContactId)!;
    chosen = all.filter((x) => x.building.ownerContactId === ownerId);
    if (!chosen.length) return `No building you manage is on file as owned by contact #${ownerId}. Nothing was built. The owners tool lists each owner with their id.`;
    const owner = ((await getCustomersByBusinessId(biz.id)) as Array<{ id: number; name: string }>).find((c) => c.id === ownerId);
    about = owner ? `${namePossessive(owner.name)} buildings` : `the buildings of owner #${ownerId}`;
    onePropertyId = chosen.length === 1 ? chosen[0].building.id : null;
  }

  // Who it is for: only as he said it.
  // Who it is for, and its name, as Claude typed them; the packet is his to read before it goes.
  const forRaw = typeof args.for === "string" ? args.for.trim() : "";
  const forWhom = forRaw && forRaw.length <= 120 ? forRaw : undefined;
  const nameRaw = typeof args.name === "string" ? args.name.trim() : "";
  const title = nameRaw && nameRaw.length <= 120 ? nameRaw : `${word}: ${about}`;

  // The owner statements on file for these buildings, newest first: their own pages. A building's by its id on the
  // statement (g9b-propertyid), never by the address it was made for.
  const chosenIds = new Set(chosen.map((x) => x.building.id));
  const db = await getDb();
  // Each statement's own values through its store (2.10 B, documents), beside its document's row.
  const docs = db
    ? await db.select({ id: deliverables.id, title: deliverables.title, slug: deliverables.slug, status: deliverables.status, propertyId: deliverables.propertyId })
        .from(deliverables).where(and(eq(deliverables.businessId, biz.id), eq(deliverables.kind, "property_report"))).orderBy(desc(deliverables.id))
    : [];
  const { statementsBy } = await import("./entities/documentParts");
  const ofDoc = await statementsBy(biz.id, docs.map((d) => d.id));
  const made = docs.map((d) => ({ ...d, periodLabel: ofDoc.get(d.id)?.periodLabel ?? null }));
  const seenPeriod = new Set<string>();
  const statements = made
    .filter((d) => d.status === "ready" && d.slug && d.propertyId != null && chosenIds.has(d.propertyId))
    // Newest first already: a period made again after a mistake keeps its newest only.
    .filter((d) => {
      const period = String(d.periodLabel ?? "").trim().toLowerCase();
      if (!period) return true;
      const k = `#${d.propertyId}|${period}`;
      if (seenPeriod.has(k)) return false;
      seenPeriod.add(k);
      return true;
    });
  const items: Array<{ title: string; bytes: Buffer | null }> = [];
  for (const st of statements) items.push({ title: st.title ?? "Owner statement", bytes: await pdfBytesOf({ kind: "document", slug: st.slug as string }) });

  // What he named, by id, as with any packet.
  const uploads = (await getBusinessDocumentRows(biz.id)) as Array<{ id: number; fileName: string; label?: string | null; fileKey: string | null; mimeType: string | null; propertyId?: number | null }>;
  const pieces = Array.isArray(args.pieces) ? args.pieces : [];
  const headlines = pieces.some((p) => idOf(p?.documentId) != null) ? await deliverableHeadlines(biz.id) : [];
  const named = new Set<number>();
  const missing: string[] = [];
  for (const piece of pieces) {
    const u = idOf(piece?.uploadId) != null ? uploads.find((x) => x.id === idOf(piece.uploadId)) : undefined;
    // An activity report holds every company's terms on a listing and goes to the landlord or seller only: it is never put in a packet (New feature 71).
    const d = !u && idOf(piece?.documentId) != null ? headlines.find((x) => x.id === idOf(piece.documentId) && x.status === "ready" && String(x.kind) !== "listing_report") : undefined;
    if (u) { named.add(u.id); items.push({ title: u.label ?? u.fileName, bytes: await pdfBytesOf({ kind: "upload", fileKey: u.fileKey, fileName: u.fileName, mimeType: u.mimeType }) }); }
    else if (d) items.push({ title: d.title ?? "Document", bytes: await pdfBytesOf({ kind: "document", slug: d.slug as string }) });
    else missing.push(piece?.uploadId != null ? `upload #${piece.uploadId}` : `document #${piece?.documentId}`);
  }
  // On file for these buildings and NOT included: his to add, by id.
  const ids = new Set(chosen.map((x) => x.building.id));
  const left = uploads.filter((u) => u.propertyId != null && ids.has(u.propertyId) && !named.has(u.id));

  const summary = summarySection(chosen, today, nowMs, tz);
  const sections = [...(summary ? [summary] : []), ...chosen.map((x) => buildingSection(x, today, nowMs, tz))];
  const day = new Date(nowMs).toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric", year: "numeric" });
  const { bytes, skipped, summaryPages } = await drawPacket(
    { title, bizName: biz.name, forWhom, day, contents: [...sections.map((s) => s.title), ...items.map((i) => i.title)] },
    sections, items,
  );

  let key = "";
  try { ({ key } = await storagePut(`packets/${biz.id}/${Date.now()}.pdf`, bytes, "application/pdf", { bucket: ENV.supabaseDocsBucket })); } catch { key = ""; }
  if (!key) return "I could not store the packet just now. Nothing was built; try again in a moment.";
  const slug = documentSlug("packet", title);
  await fileDocument({
    businessId: biz.id, kind: "packet", title, status: "ready", slug, propertyId: onePropertyId,
    // parse-only: file extension or MIME type
    fileKey: key, fileName: `${title.replace(/[^\w.-]+/g, "-")}.pdf`,
    // His alone until his approved email to it goes or he shares its link (the desk, 10-15; docWork.letterHeldUntilSent).
    heldUntilShared: true,
  }, { paper: { packetKind: kind, contents: [...sections.map((s) => s.title), ...items.map((i) => i.title)] } });
  const url = absoluteUrl(`/d/${slug}.pdf`);

  // parse-only: membership in a typed list of ids, keys or enum values
  const merged = items.filter((i) => !skipped.includes(i.title));
  const notIn = left.map((u) => `upload #${u.id} ${u.label ?? u.fileName}`);
  const lines = [
    PACKET_CAUTION,
    "",
    `**${title}** is ready: ${plural(summaryPages, "page")} counted from your records for ${plural(chosen.length, "building")}${merged.length ? `, and ${plural(merged.length, "document")} merged in` : ""}. ${ONLY_YOU_PACKET}`,
    ...sections.map((s, i) => `${i + 1}. ${s.title}`),
    // parse-only: membership in a typed list of ids, keys or enum values
    ...items.map((it, i) => `${sections.length + i + 1}. ${it.title}${skipped.includes(it.title) ? " (named on the cover, not merged: it could not be turned into pages)" : ""}`),
    ...(!statements.length ? ["No owner statement is on file for " + (chosen.length === 1 ? "this building" : "these buildings") + ", so the packet has no statement pages and says so."] : []),
    ...(notIn.length ? ["", `On file for ${chosen.length === 1 ? "this building" : "these buildings"} and NOT included (say which to add and I build it again with them): ${notIn.join("; ")}.`] : []),
    ...(missing.length ? [`Not found: ${missing.join(", ")}.`] : []),
    ...(forRaw && !forWhom ? [`I left out who it is for (${forRaw.slice(0, 60)}: longer than 120 characters).`] : []),
    "",
    "Nothing has been sent. Open it, read it, and send it yourself.",
  ];
  const card: ListCard = {
    kind: "list", title,
    subtitle: `${plural(summaryPages, "page")} from your records${merged.length ? `, ${plural(merged.length, "document")} merged` : ""}`,
    rows: [...sections.map((s, i) => ({ name: `${i + 1}. ${s.title}`, right: "from your records" })),
      // parse-only: membership in a typed list of ids, keys or enum values
      ...items.map((it, i) => ({ name: `${sections.length + i + 1}. ${it.title}`, right: skipped.includes(it.title) ? "listed, not merged" : "in the PDF", tone: skipped.includes(it.title) ? ("gap" as const) : undefined }))],
    total: sections.length + items.length,
    links: [{ label: "Open the packet", url, primary: true, icon: "file" }],
    note: `${PACKET_CAUTION} Nothing has been sent.`,
    agent: agentTypeFor("availability_report"),
  };
  return replyWithCard(card, lines) ?? [...lines, `Open it: ${url}`].join("\n");
}
