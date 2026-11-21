import { safeZone } from "../../timezone";
/**
 * A REPAIR'S RULES, READ BY EVERY PART OF THE APP THAT SHOWS ONE (New feature 50; moved here from repairFlow.ts when the
 * repair tools were rebuilt on the descriptions, 10-18): whether a quote waits on his yes or the building owner's, what a
 * paid repair says, a repair's line on a list and on Today, its cost in words, the costs of a year, and the repeat jobs and
 * the hourly tick that opens them as repairs. Nothing here is a tool: the repair's own operations are written on its
 * description (entities/repairOps.ts), its reads as its views (entities/repairViews.ts).
 */
import { getDb } from "../../db";
import { tasksByIds } from "../../taskStore";
import { inOneTransaction } from "../../tenant";
import type { Projection } from "../../entities/defineEntity";
import { forClaude } from "../../whichOne";
import { cameInWords, loggedByOwner, repairOf, repairStatusWords, repairTitle, type RepairRecord } from "./tenantOps";
import { factsOf, insertRepairTask, repairTaskRows, type RepairFacts } from "./repairStore";
import type { RepairTrade } from "./entities/vocabularies";
import { unitWords } from "./repairTenant";
import { theIssue } from "./repairWords";

/**
 * True while a quote still waits on someone: the manager's yes, or the building owner's. Pure.
 * Once the cost is recorded as PAID, the manager's yes is no longer waited for (Bug 220): he has
 * paid it, and asking him to approve work already paid for is asking nothing.
 */
export function quoteWaits(q: RepairFacts["quote"] | undefined, cost?: RepairFacts["cost"]): boolean {
  return !!q && (needsHisYes(q, cost) || ownerStillAsked(q, cost));
}

/**
 * True while the BUILDING OWNER's answer on the quote is still worth waiting for: waiting, and
 * not paid since (Bug 165, the same shape as Bug 220). Once it is paid nobody is asked to approve
 * it: not on the repairs list, not in the counts, not on the owner's own page. Pure.
 */
export function ownerStillAsked(q: RepairFacts["quote"] | undefined, cost?: RepairFacts["cost"]): boolean {
  return q?.owner?.status === "waiting" && !paidSince(q, cost);
}

/**
 * PAID ON A QUOTE THE BUILDING'S OWNER NEVER APPROVED (Bug 165): recorded, never blocked, the
 * owner's answer left as it is, and said in one plain line on the call that records the money.
 * `after` is true when the line about his own limit was just said, so this one follows it. Null
 * when the quote never went to an owner, or the owner approved it. Pure.
 */
export function paidOwnerLine(f: RepairFacts, after: boolean): string | null {
  const o = f.quote?.owner;
  if (!f.quote || !o || o.status === "approved" || !paidSince(f.quote, f.cost)) return null;
  const over = o.limit != null ? `over their ${usd(o.limit)} limit` : "their limit is not on file";
  if (after) return o.status === "declined" ? `${o.name}, the building's owner, declined it.` : `${o.name}, the building's owner, never approved it either (it is ${over}).`;
  return o.status === "declined"
    ? `It is recorded as paid: ${o.name}, the building's owner, declined the ${usd(f.quote.amount)} quote.`
    : `It is recorded as paid: ${o.name}, the building's owner, never approved the ${usd(f.quote.amount)} quote (it is ${over}).`;
}

/**
 * True when the payment on record settles THIS quote: paid, and recorded as paid at or after the
 * quote was. A call-out fee paid last week does not settle the $5,000 quote that came today
 * (found by review, 10-01). A repair paid before `paidAt` was kept goes by when its cost was recorded. Pure.
 */
export function paidSince(q: RepairFacts["quote"] | undefined, cost?: RepairFacts["cost"]): boolean {
  if (!q || !cost?.paid) return false;
  // rule4-ok: a repair paid before paidAt was kept goes by when its cost was recorded, as written above (rule 18: old rows still read)
  const paidAt = cost.paidAt ?? cost.at ?? "";
  if (!q.at || !paidAt) return true;
  // Said in ONE breath ("he quotes $5,000, the $150 call-out is paid") both carry the same moment:
  // the payment settles the quote only when it covers it.
  return paidAt > q.at || (paidAt === q.at && cost.amount != null && cost.amount >= q.amount);
}

/**
 * True while the manager's own yes on the quote is still worth asking for: not approved, not
 * paid since, and not declined by the building's owner. An owner's no stands until a quote at
 * another figure asks them again (Bug 187): the reply said so, and the repairs list, the count
 * and Today still read "WAITING FOR YOUR YES" (found by review, 10-01). He can still say
 * "approve it anyway"; nothing asks him to. Pure.
 */
export function needsHisYes(q: RepairFacts["quote"] | undefined, cost?: RepairFacts["cost"]): boolean {
  return !!q && !q.approved && !paidSince(q, cost) && q.owner?.status !== "declined";
}

/**
 * PAID OVER HIS LIMIT ON A QUOTE HE NEVER APPROVED (Bug 220, the desk's decision 10-01): what he
 * says is recorded and never blocked, the quote's approved flag stays false, and he is told so in
 * one plain line. Null when it does not apply, and when his limit could not be read. Pure.
 */
export function paidUnapprovedLine(f: RepairFacts, limit: number | null, limitUnknown: boolean, own = true): string | null {
  if (!f.quote || f.quote.approved || !paidSince(f.quote, f.cost) || limitUnknown) return null;
  // No limit set: every quote needed his yes, so a paid quote never approved is said, with no figure made up.
  if (limit == null) return `It is recorded as paid, and the ${usd(f.quote.amount)} quote was never approved.`;
  const named = own ? `your ${usd(limit)} limit` : `the standard ${usd(limit)} limit`;
  // Paid with no figure on it (an invoice attached, the amount never said): the quote is the figure there is.
  const paidAmount = f.cost!.amount;
  if (!(paidAmount != null && paidAmount > 0)) {
    return f.quote.amount > limit ? `It is recorded as paid, with no cost figure on it: the ${usd(f.quote.amount)} quote is over ${named} and was never approved.` : null;
  }
  if (!(paidAmount > limit)) return null;
  return `It is recorded as paid: ${usd(paidAmount)} is over ${named}, and the ${usd(f.quote.amount)} quote was never approved.`;
}


/**
 * The server's standard limit: a quote over it waits for the owner's yes. REPAIR_APPROVAL_USD, ONLY when it is
 * set. NO NUMBER IN CODE (the tester's #3675, the desk 10-14): a made-up $500 was read to him as "your $500
 * limit" when he had set none. Null is "no limit set": every quote waits for his yes.
 */
export const approvalLimit = (): number | null => {
  const raw = (process.env.REPAIR_APPROVAL_USD ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

import { moneySaid as usd } from "../../entities/display";
export { usd };
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** "Thursday, October 8"; with its year when that is not this year ("Friday, October 1, 2027"), so a day read into next year is seen. */
export const sayDay = (iso: string, tz: string) => {
  const thisYear = new Date().toLocaleDateString("en-CA", { timeZone: safeZone(tz) }).slice(0, 4);
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...(iso.slice(0, 4) !== thisYear ? { year: "numeric" } : {}), timeZone: "UTC" });
};
export const todayIn = (tz: string) => new Date().toLocaleDateString("en-CA", { timeZone: safeZone(tz) });

/** Dollars in Claude's typed amount: "$1,850", "1850.50", "1.2k". A format; null when it is no amount. */
export function dollarsOf(raw: string): number | null {
  const m = /^\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m)?$/i.exec(raw.trim());
  if (!m) return null;
  // parse-only: a typed amount with commas, k or m
  const n = Number(m[1].replace(/,/g, "")) * (m[2]?.toLowerCase() === "k" ? 1_000 : m[2]?.toLowerCase() === "m" ? 1_000_000 : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}


export const where = (r: Pick<RepairRecord, "propertyLabel" | "unit">) => `${r.propertyLabel}${r.unit ? `, ${unitWords(r.unit)}` : ""}`;

export const DAY_MS = 86_400_000;
export const daysOpen = (r: { createdAt: Date | null }, now: number) => (r.createdAt ? Math.floor((now - new Date(r.createdAt).getTime()) / DAY_MS) : null);

/** What stands on one open repair: how long it has been open, who has it, the day, the quote, the cost, what the vendor said. Pure. */
function repairBits(r: RepairRecord, f: RepairFacts, nowMs: number): string[] {
  const age = daysOpen(r, nowMs);
  return [
    `${repairStatusWords(r)}${age != null && r.status !== "done" ? `, open ${age} day${age === 1 ? "" : "s"}` : ""}`,
    f.vendorName ? `${f.vendorName} has it` : "",
    f.scheduledFor ? `scheduled for ${sayDay(f.scheduledFor, "")}` : "",
    f.finishBy ? `to be finished by ${sayDay(f.finishBy, "")}` : "",
    f.ownerApproval ? `the building's owner ${f.ownerApproval.status} it` : "",
    f.budget ? `budget ${usd(f.budget.amount)}` : "",
    // A DONE REPAIR WAITS ON NOTHING (the desk, 10-16): its quote is said as a figure, never as waiting for a yes.
    f.quote && r.status === "done" ? `quote ${usd(f.quote.amount)}${f.quote.approved ? ", approved" : ""}` : "",
    f.quote && r.status !== "done" ? `quote ${usd(f.quote.amount)}${f.quote.approved ? ", approved" : paidSince(f.quote, f.cost) ? ", never approved" : needsHisYes(f.quote, f.cost) ? ", WAITING FOR YOUR YES" : ""}${f.quote.owner ? (f.quote.owner.status === "waiting" ? (ownerStillAsked(f.quote, f.cost) ? `, WAITING FOR ${f.quote.owner.name.toUpperCase()}'S APPROVAL (${f.quote.owner.limit != null ? `over their ${usd(f.quote.owner.limit)}` : "their limit not on file"})` : `, never approved by ${f.quote.owner.name}`) : `, ${f.quote.owner.name} ${f.quote.owner.status}`) : ""}` : "",
    f.cost?.amount ? `c${costWords(f.cost).slice(1)}` : "",
    f.photos?.length ? `${f.photos.length} photo${f.photos.length === 1 ? "" : "s"}` : "",
    // What the vendor last said on his page: it does not close the repair, the manager does.
    ((): string => {
      const last = [...(f.vendorPage?.events ?? [])].reverse().find((e) => e.what === "done" || e.what === "on_my_way");
      return last ? (last.what === "done" ? "the vendor says it is done" : "the vendor is on the way") : "";
    })(),
  ].filter(Boolean);
}

/** One open repair as a line: where, what, how long, who has it, the day, the quote, what waits. Pure. */
export function repairLine(r: RepairRecord, f: RepairFacts, nowMs: number, id?: number): string {
  const bits = repairBits(r, f, nowMs);
  return `- ${id != null ? `#${id} ` : ""}${where(r)}: ${r.issue}${r.urgency === "emergency" ? " (URGENT)" : ""}: ${bits.join("; ")}.${r.reported ? ` Reported by ${r.tenant ? `${r.tenant}${loggedByOwner(r) ? `, ${cameInWords(r)}` : ""}` : r.from || (loggedByOwner(r) ? "you" : "a tenant")}: "${r.reported}"${r.corrected ? `; corrected to "${r.corrected}"` : ""}` : ""}`;
}

/**
 * A REPAIR'S ROW ON TODAY, AS ONE PLAIN LINE (Bug 230). The row's detail was the stored record
 * itself, its labelled lines and our own ids. The record is ours to read; what he reads is what is
 * wrong, where, for whom, and what it waits on, in the words the repairs list already uses. Pure.
 */
export function repairTodayLine(r: RepairRecord, f: RepairFacts, nowMs: number): string {
  // The tenant's name as he knows it.
  const tenant = (r.tenant ?? "").trim();
  // The unit as it was written ("Suite 100" is not "unit Suite 100").
  const place = `${r.propertyLabel}${r.unit ? `, ${unitWords(r.unit)}` : ""}`;
  const what = `${r.issue.charAt(0).toUpperCase()}${r.issue.slice(1)} at ${place}${tenant ? `, for ${tenant}` : ""}${r.urgency === "emergency" ? " (urgent)" : ""}`;
  // How long it has been open, said once ("open, open 0 days" is the list's own shorthand).
  const [first, ...rest] = repairBits(r, f, nowMs);
  const stands = first.startsWith("open, ") ? first.slice("open, ".length) : first;
  return `${what}: ${[stands, ...rest].join("; ")}.`;
}

/** "Oct 14": a paid day as stored (YYYY-MM-DD), short. */
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * A repair's cost as stored, figures first (the tester's #3682): "Cost $1,380, paid Oct 14, borne by the owner,
 * not the tenants". Who bears it is said only when it is on file (nnn typed true or false). Pure.
 */
export function costWords(c: NonNullable<RepairFacts["cost"]>): string {
  const paid = c.paid ? `, paid${c.paidOn ? ` ${shortDay(c.paidOn)}` : ""}` : ", not paid";
  const bears = c.nnn === true ? ", borne by the tenants (NNN)" : c.nnn === false ? ", borne by the owner, not the tenants" : "";
  return `Cost ${c.amount != null ? usd(c.amount) : "not on file"}${paid}${bears}`;
}

/** What repairs cost, per building, for the year: the total, what is paid, what the tenants bear. Pure. */
export function costsByBuilding(rows: Array<{ r: RepairRecord; f: RepairFacts }>, year: number, tz: string): string[] {
  const by = new Map<string, { jobs: number; total: number; paid: number; nnn: number }>();
  // The year a cost belongs to is the business's own: December 31 evening is still that year.
  const yearOf = (iso: string) => Number(new Date(iso).toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 4));
  for (const { r, f } of rows) {
    if (!f.cost?.amount || yearOf(f.cost.at) !== year) continue;
    const b = by.get(r.propertyLabel) ?? { jobs: 0, total: 0, paid: 0, nnn: 0 };
    b.jobs++; b.total += f.cost.amount;
    if (f.cost.paid) b.paid += f.cost.amount;
    if (f.cost.nnn) b.nnn += f.cost.amount;
    by.set(r.propertyLabel, b);
  }
  return Array.from(by, ([label, b]) => `- ${label}: ${usd(b.total)} across ${b.jobs} repair${b.jobs === 1 ? "" : "s"}; ${usd(b.paid)} paid, ${usd(b.total - b.paid)} not paid; ${usd(b.nnn)} is the tenants' to bear (NNN).`);
}

/** The year's stored costs added up, and the repairs done that year with no cost on file (named, never guessed). Pure. */
export function yearCostTotal(rows: Array<{ r: RepairRecord; f: RepairFacts }>, year: number, tz: string): { sum: number; count: number; notCounted: string[] } {
  const yearOf = (d: string | Date) => Number(new Date(d).toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 4));
  let sum = 0; let count = 0; const notCounted: string[] = [];
  for (const { r, f } of rows) {
    if (f.cost?.amount && yearOf(f.cost.at) === year) { sum += f.cost.amount; count++; continue; }
    if (!f.cost?.amount && r.status === "done" && r.createdAt && yearOf(r.createdAt) === year) notCounted.push(`${theIssue(r.issue)} at ${r.propertyLabel}`);
  }
  return { sum: Math.round(sum * 100) / 100, count, notCounted };
}

// ── Repeat jobs ──────────────────────────────────────────────────────────────────

/**
 * A REPEAT JOB, AS ITS ROW HOLDS IT (G3.5 R5: entities/repeatJob.ts, `repeatJobRecords`): `id` and `version` are the row's
 * own (the tick claims a due job on the version read), `taskId` the job's #id on his list; `next` is its nextOn.
 */
export type RepeatJob = { id: number; version: number; taskId: number; businessId: number; what: string; propertyId: number; propertyLabel: string; trade?: RepairTrade; everyDays: number; next: string;
  /**
   * In calendar months, the same day each time (the tester's #3677, 10-14: "every 3 months starting October 15" was every 90
   * days, next Jan 13). `anchorDay` is the day of the month it falls on; a month without it takes its last day. With these,
   * everyDays is kept only for rows read by older code.
   */
  everyMonths?: number; anchorDay?: number };

/** The next day N calendar months on, on the anchor day or the month's last when it has fewer days. "YYYY-MM-DD". Pure. */
export function addMonths(iso: string, months: number, anchorDay: number): string {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + months;
  const year = y + Math.floor(m / 12), month = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(anchorDay, last)).padStart(2, "0")}`;
}

/** How often, said: "every 3 months" or "every 90 days". Pure. */
export const everySaid = (j: Pick<RepeatJob, "everyDays" | "everyMonths">): string =>
  j.everyMonths ? `every ${j.everyMonths === 1 ? "month" : `${j.everyMonths} months`}` : `every ${j.everyDays} days`;

/** A repeat job's row read through its store, as the job. Pure. */
export function jobOf(businessId: number, p: Projection): RepeatJob {
  const f = p.facts;
  return {
    id: p.id, version: Number(/* rule4-ok: the record's own version for its write check, never said */ p.bookkeeping.version ?? 0), taskId: Number(f.taskId), businessId,
    what: String(f.what ?? ""), propertyId: Number(f.propertyId), propertyLabel: String(f.propertyLabel ?? ""),
    ...(f.trade ? { trade: f.trade as RepairTrade } : {}),
    everyDays: Number(f.everyDays), next: String(f.nextOn ?? ""),
    ...(f.everyMonths != null ? { everyMonths: Number(f.everyMonths), anchorDay: Number(f.anchorDay) } : {}),
  };
}

/**
 * The repeat jobs on file that still come round (their task not closed, merged or removed), from the contract's own search
 * (`filter`: e.g. { nextOnMax: "2026-10-17" } for the ones due). A failed read is thrown, never taken as none (G8, 10-17).
 */
export async function repeatJobs(businessId: number, filter: Record<string, unknown> = {}): Promise<RepeatJob[]> {
  const { REPEAT_JOB_STORE } = await import("./entities");
  const found = await REPEAT_JOB_STORE.find(businessId, filter);
  if (!Array.isArray(found)) throw new Error(found.refused);
  const jobs = found.map((p) => jobOf(businessId, p));
  const byId = new Map((await tasksByIds(businessId, jobs.map((j) => j.taskId))).map((t) => [t.id, t] as const));
  return jobs.filter((j) => { const t = byId.get(j.taskId); return !!t && !t.removedAt && t.status !== "done" && t.status !== "merged" && t.status !== "cancelled"; });
}

/** The job's next day moved on, only on the version read: one tick claims it, never two (the job's store guards it). */
async function claimRepeat(j: RepeatJob, next: string): Promise<boolean> {
  const { REPEAT_JOB_STORE } = await import("./entities");
  const w = await REPEAT_JOB_STORE.update(j.businessId, j.id, { nextOn: next }, { expectVersion: j.version, op: "moved_on" });
  return w.ok;
}

/**
 * The repeat jobs due today or before: each opens ONE repair on the list and moves its next
 * day on by its interval (past days are skipped, not opened one by one). Returns how many it
 * opened. The module calls it hourly; never throws.
 */
export async function openDueRepeats(
  jobs: RepeatJob[],
  /** Today, or today for one business (each in its own time zone). */
  today: string | ((businessId: number) => Promise<string> | string),
  write: { insertRepair: typeof insertRepairTask; claim: (j: RepeatJob, next: string) => Promise<boolean> } = { insertRepair: insertRepairTask, claim: claimRepeat },
): Promise<number> {
  let opened = 0;
  for (const j of jobs) {
    // One job that fails does not stop the rest, and never leaves its day unmoved with a repair opened.
    try {
      const day = typeof today === "string" ? today : await today(j.businessId);
      if (j.next > day) continue;
      let next = j.next;
      while (next <= day) next = j.everyMonths ? addMonths(next, j.everyMonths, j.anchorDay ?? Number(next.slice(8, 10))) : isoDay(new Date(new Date(`${next}T12:00:00Z`).getTime() + j.everyDays * DAY_MS));
      // THE DAY IS MOVED AND THE REPAIR OPENED IN ONE TRANSACTION (G3.5): the claim on the version read first, so two
      // ticks at once open one repair; a repair that cannot be opened leaves the day where it was, for the next tick.
      const did = await inOneTransaction(j.businessId, async () => {
        if (!(await write.claim(j, next))) return false;
        await write.insertRepair(j.businessId, { title: repairTitle(j.what, j.propertyLabel), description: "", priority: null, instructions: null }, {
          propertyId: j.propertyId, propertyLabel: j.propertyLabel, unit: null, tenancyId: null, tenantName: null, fromPhone: null,
          via: "repeat_job", reportedWhen: null, trade: j.trade ?? null, urgency: "routine", issue: j.what,
          tenantWords: `Repeat job, ${everySaid(j)}: ${j.what}`,
        });
        return true;
      });
      if (did) opened++;
    } catch (e) {
      console.error(`[repairs] repeat job ${j.taskId}:`, (e as Error)?.message);
    }
  }
  return opened;
}

let lastRepeatTick = 0;
/**
 * From the module's own timer, once an hour: every repeat job due today, across accounts, opened
 * as a repair. Each account's due jobs are found by the job contract's own search (nextOn on or
 * before its today); never throws.
 */
export async function repeatTick(now = Date.now()): Promise<number> {
  if (now - lastRepeatTick < 60 * 60_000) return 0;
  lastRepeatTick = now;
  try {
    const db = await getDb();
    if (!db) return 0;
    const { repeatJobRecords } = await import("../../../drizzle/schema");
    // The accounts that keep a repeat job (the one read across accounts; each account's jobs are read in its own scope).
    const accounts = await db.selectDistinct({ businessId: repeatJobRecords.businessId }).from(repeatJobRecords);
    // Each business's own today: a job in another time zone opens on its day, not Pacific's.
    const { zoneOf } = await import("./zone");
    let opened = 0;
    for (const { businessId } of accounts) {
      try {
        const today = new Date(now).toLocaleDateString("en-CA", { timeZone: await zoneOf(businessId) });
        opened += await openDueRepeats(await repeatJobs(businessId, { nextOnMax: today }), today);
      } catch (e) {
        console.error(`[repairs] repeat tick biz=${businessId}:`, (e as Error)?.message);
      }
    }
    if (opened) console.log(`[repairs] opened ${opened} repeat job${opened === 1 ? "" : "s"} due today`);
    return opened;
  } catch (e) {
    console.error("[repairs] repeat tick:", (e as Error)?.message);
    return 0;
  }
}

/**
 * The repairs whose quote waits for the owner's yes, as the gap it is: counted from the rows,
 * each named, with the move that closes it. Null when none waits. For the cross-book reader.
 */
export async function quotesWaitingGap(businessId: number): Promise<{ key: string; priority: "blocked"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string; pressTool?: string } } | null> {
  const rows = (await repairTaskRows(businessId))
    .map(({ task, row, held }) => ({ id: row.id, r: repairOf(task, row, held), f: factsOf(row) }))
    .filter((x) => x.r.status !== "done" && needsHisYes(x.f.quote, x.f.cost));
  if (!rows.length) return null;
  const names = rows.map((x) => `${theIssue(x.r.issue)} at ${x.r.propertyLabel} (${usd(x.f.quote!.amount)})`);
  return {
    key: "repair-quote-waiting", priority: "blocked", count: rows.length, names,
    said: `${rows.length} repair quote${rows.length === 1 ? " waits" : "s wait"} for your yes: ${names.join("; ")}.`,
    // The button reads them out: approving spending is his to say with the figure in front of him.
    next: { tool: "change_record", say: forClaude(`change_record {"kind":"repair","op":"update","targetId":${rows[0].id},"patch":{"approveQuote":true}} approves the quote for ${names[0].split(" (")[0]}, on his yes.`), press: "Which repair quotes are waiting for my yes?", label: "Quotes waiting", pressTool: "query_records" },
  };
}
