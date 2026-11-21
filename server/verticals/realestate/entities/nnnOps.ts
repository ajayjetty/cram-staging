/**
 * A BUILDING'S TRIPLE-NET FIGURES, RECORDED, DECLARED ON THEIR DESCRIPTION (tenancies rebuilt on the descriptions, 10-18). Each
 * figure is its own typed row (nnnEntries): a month's estimate or a year's actual bill by expense, a tenant's share, what a
 * tenant paid toward a year. A figure said again for an expense on file (case aside), or one he names as replacing a line by
 * its #id, replaces that line (marked not current, pointing at the new one); a line he takes off is marked not current.
 * Nothing is deleted, and two names are never decided to be one expense. Run by change_record; every write through the
 * figure's store, one change set per call. The year-end reconciliation (nnnWork.ts) reads them.
 */
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import type { EntityContract, Projection } from "../../../entities/defineEntity";
import { dayIn } from "../leaseDay";
import { zoneOf } from "../zone";
import { sayUnit } from "../units";
import { NNN_ENTRY_STORE, PROPERTY_STORE } from "./index";
import { NNN_ENTRY } from "./tenancy";
import { refuse, usd } from "./tenancyShared";
import { inputId } from "../../../records/inputId";

const N = NNN_ENTRY as unknown as EntityContract;
const YEAR = z.number().int().min(2000).max(2100).describe("The year it is for, four digits (2026).");
const WHO = {
  tenancyId: z.number().int().positive().optional().describe("The tenant's #id, when on file."),
  unit: z.string().trim().min(1).max(80).optional().describe("The tenant's unit, as said."),
  label: z.string().trim().min(1).max(200).optional().describe("Who it is, as said, when no unit."),
};
type Entry = { id: number; kind: string; period: string | null; category: string | null; amount: number; unit: string | null; label: string | null; tenancyId: number | null };
type Who = { tenancyId?: number; unit?: string; label?: string };

async function buildingOf(businessId: number, id: number) {
  return (await PROPERTY_STORE.get(businessId, id)) ?? refuse(`There is no building #${id} on file. Nothing was filed.`);
}
/** The building's figures in force, newest first. A read that fails throws. */
async function current(businessId: number, propertyId: number): Promise<Entry[]> {
  const found = await NNN_ENTRY_STORE.find(businessId, { propertyId: [propertyId], current: true });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map((p) => ({ id: p.id, ...(p.facts as Omit<Entry, "id">), amount: Number(p.facts.amount) })).sort((a, b) => b.id - a.id);
}
/** One figure kept, through its store; the ones it replaces marked not current, pointing at it. */
async function keep(businessId: number, propertyId: number, e: Partial<Entry> & { kind: string; amount: number }, replaces: number[], ctx: ApplyCtx): Promise<Projection> {
  const given = Object.fromEntries(Object.entries({ propertyId, kind: e.kind, period: e.period, category: e.category, amount: e.amount, unit: e.unit, label: e.label, tenancyId: e.tenancyId }).filter(([, v]) => v != null));
  const w = await NNN_ENTRY_STORE.create(businessId, given, { op: "record", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  const made = w as { id: number; after: Projection };
  for (const old of replaces) {
    const r = await NNN_ENTRY_STORE.update(businessId, old, { current: false, replacedBy: made.id }, { domain: true, op: "replace", said: ctx.reason });
    if (!r.ok) refuse(r.refused);
  }
  return made.after;
}
/** Who a share or a payment is: the tenancy, else the unit, else the name as said. */
const whoKey = (w: Who | Entry): string => (w.tenancyId != null ? `t:${w.tenancyId}` : w.unit ? `u:${w.unit.replace(/\s+/g, "").toUpperCase()}` : `n:${String(w.label ?? "").trim().toLowerCase()}`); // parse-only: a unit's key form
const whoSaid = (w: Who | Entry) => (w.unit ? sayUnit(w.unit) : w.label ?? (w.tenancyId != null ? `tenant #${w.tenancyId}` : "the tenant"));
const yearNow = async (businessId: number) => Number(dayIn(await zoneOf(businessId)).slice(0, 4));
const done = (after: Projection, said: string): Applied => {
  const row = rowOfProjection(N, after);
  return { before: { id: 0, label: row.label, fields: {} }, after: row, changed: [{ field: "amount", after: String(row.fields.amount ?? "") }], said };
};

// ── Estimates and actual bills ───────────────────────────────────────────────────

/** A line on file, as he names it: its #id, or its name as filed (the same name, case aside; two names are never one expense). */
const LINE = z.union([z.number().int().positive(), z.string().trim().min(1).max(60)]);
const RECORD_FORM = {
  propertyId: z.number().int().positive().describe("The building's #id."),
  kind: z.enum(["estimate", "actual"]).describe("estimate (what is charged each month) or actual (the year's bills); never one filed as the other: ask him when his words do not say."),
  year: YEAR.optional(),
  charges: z.array(z.object({
    category: z.string().trim().min(1).max(60).describe("The expense in his words: taxes, insurance, utilities, common area maintenance, any he names."),
    amount: z.number().min(0).describe("The dollars, a number: a month's estimate, or the year's bill."),
    replaces: LINE.optional().describe("The line on file this charge is, under another name: its #id, or its name exactly as filed."),
  }).strict()).min(1).optional(),
  drop: z.array(LINE).min(1).optional().describe("Lines on file to take off, each by its #id or its name exactly as filed (kept, no longer in force)."),
};

async function recordFigures(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingOf(businessId, inputId(patch.propertyId, "propertyId"));
  const address = String(b.facts.address ?? "");
  const kind = String(patch.kind);
  const isEstimate = kind === "estimate";
  const period = String(typeof patch.year === "number" ? patch.year : await yearNow(businessId));
  const given = (patch.charges ?? []) as Array<{ category: string; amount: number; replaces?: number | string }>;
  const dropsGiven = (patch.drop ?? []) as Array<number | string>;
  if (!given.length && !dropsGiven.length) refuse("No figure was given. Nothing was filed.");
  const all = await current(businessId, b.id);
  // The year's lines of this kind, one per expense (the newest), by the name it is filed under.
  const lines = new Map<string, Entry>();
  for (const e of all) if (e.kind === kind && (e.period ?? "") === period && e.category && !Array.from(lines.keys()).some((k) => k.toLowerCase() === e.category!.toLowerCase())) lines.set(e.category, e);
  const byId = new Map(Array.from(lines.values()).map((e) => [e.id, e] as const));
  // A LINE HE NAMES, RESOLVED TO ITS #ID (the old NNN recording's keys: "replaces" and "drop" by the name as filed): by its #id, or
  // by its whole name as filed, case aside; a name or #id that is no line of the year is refused with the lines, by #id and name.
  const idOf = (x: number | string): number | null => (typeof x === "number" ? (byId.has(x) ? x : null) : (Array.from(lines.values()).find((e) => e.category!.toLowerCase() === x.trim().toLowerCase())?.id ?? null));
  const bad = [...given.map((c) => c.replaces).filter((r): r is number | string => r != null), ...dropsGiven].filter((x) => idOf(x) === null);
  if (bad.length) refuse(`No ${isEstimate ? "estimate" : `${period} bill`} line on file for ${address} is ${bad.map((x) => (typeof x === "number" ? `#${x}` : `"${x}"`)).join(", ")}. Nothing was filed. Lines on file: ${Array.from(lines.values()).map((e) => `#${e.id} ${e.category} ${usd(e.amount)}`).join(", ") || "none"}.`);
  const charges = given.map((c) => ({ ...c, replaces: c.replaces != null ? idOf(c.replaces)! : undefined }));
  const drops = dropsGiven.map((x) => idOf(x)!);
  let last: Projection | null = null;
  const said: string[] = [];
  const saidNow = new Set<number>();
  for (const c of charges) {
    // The line it is: the one he named by #id, else the same expense (case aside); else a new line.
    const on = c.replaces != null ? byId.get(c.replaces)! : Array.from(lines.values()).find((e) => e.category!.toLowerCase() === c.category.toLowerCase());
    const filedAs = on ? on.category! : c.category;
    last = await keep(businessId, b.id, { kind, period, category: filedAs, amount: c.amount }, on ? [on.id] : [], ctx);
    if (on) saidNow.add(on.id);
    // As its store wrote it (rule 5).
    const k = last.facts as { category?: string; amount?: number };
    said.push(`- ${k.category ?? filedAs}: ${usd(Number(k.amount))}${isEstimate ? " a month" : ` for ${period}`}${on && on.amount !== k.amount ? ` (it was ${usd(on.amount)})` : ""}${c.replaces != null && filedAs !== c.category ? `, in place of ${filedAs} on file` : ""}`);
  }
  const removed: Entry[] = [];
  for (const id of drops) {
    if (saidNow.has(id)) continue;
    const r = await NNN_ENTRY_STORE.update(businessId, id, { current: false }, { domain: true, op: "retire", said: ctx.reason });
    if (!r.ok) refuse(r.refused);
    removed.push(byId.get(id)!);
  }
  // The year's lines now, and what is still missing of the other half.
  const now = await current(businessId, b.id);
  const ofYear = (k: string) => now.filter((e) => e.kind === k && (e.period ?? "") === period && e.category);
  const mine = ofYear(kind), other = ofYear(isEstimate ? "actual" : "estimate");
  const total = mine.reduce((s, e) => s + e.amount, 0);
  const missing = mine.filter((e) => !other.some((o) => o.category!.toLowerCase() === e.category!.toLowerCase())).map((e) => e.category);
  const lines2 = [
    `Recorded the ${isEstimate ? "estimates" : `${period} actual bills`} for ${address}:`,
    ...said,
    ...(removed.length ? [`Taken off ${period}: ${removed.map((e) => `${e.category} ${usd(e.amount)}`).join(", ")} (kept, no longer in force).`] : []),
    `${period} in all: ${usd(total)}${isEstimate ? " a month" : ""} across ${mine.length} line${mine.length === 1 ? "" : "s"} (${mine.map((e) => `#${e.id} ${e.category}`).join(", ")}).`,
    missing.length ? `Still missing for ${period}: the ${isEstimate ? "actual bill" : "estimate"} for ${missing.join(", ")}. Those stay out of any reconciliation rather than being guessed.` : `Both halves are on file for ${period}.`,
  ];
  if (!last) {
    const row = { id: removed[0].id, label: String(removed[0].category ?? ""), fields: {} };
    return { before: row, after: row, changed: [{ field: "current", after: "no" }], said: lines2.join("\n") };
  }
  return done(last, lines2.join("\n"));
}

// ── Shares and what each tenant paid ─────────────────────────────────────────────

const SHARE_FORM = {
  propertyId: z.number().int().positive().describe("The building's #id."),
  shares: z.array(z.object({ ...WHO, percent: z.number().positive().max(100).optional().describe("Their share, a percent, a number (40)."), sf: z.number().positive().optional().describe("Or their square feet, a number: their share is that over the building's size on file.") }).strict()).min(1),
};

async function recordShares(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingOf(businessId, inputId(patch.propertyId, "propertyId"));
  const address = String(b.facts.address ?? "");
  const size = typeof b.facts.buildingSf === "number" ? b.facts.buildingSf : null;
  const all = await current(businessId, b.id);
  let last: Projection | null = null;
  const said: string[] = [];
  for (const s of patch.shares as Array<Who & { percent?: number; sf?: number }>) {
    if (s.tenancyId == null && !s.unit && !s.label) refuse("A share needs whose it is: the tenant's #id, their unit, or their name. Nothing was filed.");
    let pct = s.percent;
    if (pct == null) {
      if (s.sf == null) refuse(`A share for ${whoSaid(s)} needs its percent or its square feet. Nothing was filed.`);
      if (!size) refuse(`${address} has no size on file, so ${s.sf!.toLocaleString("en-US")} SF cannot be made a share. Nothing was filed; say the building's size or the percent.`);
      pct = Math.round((s.sf! / size!) * 10000) / 100;
    }
    const was = all.filter((e) => e.kind === "share" && whoKey(e) === whoKey(s)).map((e) => e.id);
    last = await keep(businessId, b.id, { kind: "share", amount: pct, unit: s.unit ?? null, label: s.label ?? null, tenancyId: s.tenancyId ?? null }, was, ctx);
    // As its store wrote it (rule 5).
    said.push(`Recorded: ${whoSaid(s)} carries ${Number(last.facts.amount)}% of ${address}${s.sf != null && s.percent == null ? ` (${s.sf.toLocaleString("en-US")} of ${size!.toLocaleString("en-US")} SF)` : ""}.`);
  }
  const shares = (await current(businessId, b.id)).filter((e) => e.kind === "share");
  const sum = Math.round(shares.reduce((t, e) => t + e.amount, 0) * 100) / 100;
  said.push(shares.length > 1 ? `Shares on file for ${address}: ${shares.map((e) => `${whoSaid(e)} ${e.amount}%`).join(", ")}. ${sum}% in all.` : `That is the only share on file for ${address} so far.`);
  return done(last!, said.join("\n"));
}

const PAID_FORM = {
  propertyId: z.number().int().positive().describe("The building's #id."),
  year: YEAR,
  paid: z.array(z.object({ ...WHO, amount: z.number().min(0).describe("What they paid toward the year in all, a number.") }).strict()).min(1),
};

async function recordPaid(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingOf(businessId, inputId(patch.propertyId, "propertyId"));
  const period = String(patch.year);
  const all = await current(businessId, b.id);
  let last: Projection | null = null;
  const said: string[] = [`Recorded what each tenant paid toward ${period} at ${String(b.facts.address ?? "")}:`];
  for (const p of patch.paid as Array<Who & { amount: number }>) {
    if (p.tenancyId == null && !p.unit && !p.label) refuse("A payment needs whose it is: the tenant's #id, their unit, or their name. Nothing was filed.");
    const was = all.filter((e) => e.kind === "paid" && (e.period ?? "") === period && whoKey(e) === whoKey(p)).map((e) => e.id);
    last = await keep(businessId, b.id, { kind: "paid", period, amount: p.amount, unit: p.unit ?? null, label: p.label ?? null, tenancyId: p.tenancyId ?? null }, was, ctx);
    // As its store wrote it (rule 5).
    said.push(`- ${whoSaid(p)}: ${usd(Number(last.facts.amount))}`);
  }
  return done(last!, said.join("\n"));
}

export const NNN_OPS: Record<string, OpSpec> = {
  record: {
    effect: "internal", creates: true, fields: ["propertyId", "kind"], form: RECORD_FORM,
    describe: "file a building's triple-net estimates (a month) or a year's actual bills, each expense with its amount; the same expense said again replaces the one on file; a line on file replaced under another name or taken off by its #id or its name as filed",
    example: { say: "the actual bills for 2026 at 2200 Alder (#7) were taxes 5,700 and insurance 2,040", patch: { propertyId: 7, kind: "actual", year: 2026, charges: [{ category: "taxes", amount: 5700 }, { category: "insurance", amount: 2040 }] } },
    run: recordFigures,
  },
  share: {
    effect: "internal", creates: true, fields: ["propertyId"], form: SHARE_FORM,
    describe: "each tenant's share of a building's triple-net, as a percent or their square feet",
    example: { say: "unit 110 is 40 percent of 2200 Alder (#7)", patch: { propertyId: 7, shares: [{ unit: "110", percent: 40 }] } },
    run: recordShares,
  },
  paid: {
    effect: "internal", creates: true, fields: ["propertyId"], form: PAID_FORM,
    describe: "what each tenant paid toward a year's triple-net, one total each",
    example: { say: "unit 110 paid 27,000 toward 2026 at 2200 Alder (#7)", patch: { propertyId: 7, year: 2026, paid: [{ unit: "110", amount: 27000 }] } },
    run: recordPaid,
  },
};
