/**
 * AFTER THE CLOSE: A CLIENT'S KEY DATES AND THE FOLLOW-UP (New feature 67).
 *
 * For a client he represented (the tenant, the buyer, the landlord or the seller on a deal he
 * closed as won), not only a tenant in a building he manages: a check-in on a schedule, a
 * review asked for at the right moment, a referral asked for later, and the client's own lease
 * dates (read with New feature 72's reader, kept here) brought up ahead of time.
 *
 *   kept as        its own typed row (followUpRecords, contract entities/followUpRecord.ts, G3.5),
 *                  carried on his list by ONE task, "Follow-up: <client>". Every write goes
 *                  through its store with the task, in one transaction, on the version read.
 *                  Ticking the task done ends the plan.
 *   on each day    the module's own timer opens a reminder on Today, which rings like any other.
 *                  A check-in moves on by its interval; the review and referral asks come once.
 *   its ops       set up, changed and stopped on its description (entities/followUpOps.ts).
 *   nothing sent   a reminder names the sentence that does it ("ask Brightwater Ceramics for a
 *                  Google review"): the review request with its pop-up, or the email held for his
 *                  yes. The follow-up itself writes to nobody.
 */
import { sameValue } from "../../../shared/sameValue";
import { followUpRecords } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { inOneTransaction } from "../../tenant";
import { leaseRecordsOf, writeLeaseRecord, type LeaseRecord } from "./leaseRecordStore";
import { RefusedWrite } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { createTask, tasksByIds, writeTask } from "../../taskStore";
import { dealValues, forValues } from "../../taskTies";
import { CLIENT_ROLE, getProperty, partiesWithNames } from "./deals";
import { nullsStated } from "../../entities/stated";


export const FOLLOW_UP_PREFIX = "Follow-up: ";
/** With no timing said: check in every six months; the review ask two weeks after the close, the referral ask three months after. */
export const DEFAULTS = { everyDays: 182, reviewAfter: 14, referralAfter: 90 } as const;
const DAY_MS = 86_400_000;

export type FollowUpPlan = {
  dealId: number; dealTitle: string; client: string; contactId: number | null;
  /** The building, or the deal's name when it has none: "4810 Arbor Pkwy". */
  place: string;
  /** Null: no check-ins (a plan made only to keep a client's lease dates). */
  everyDays: number | null;
  nextCheckIn: string | null;
  reviewOn: string | null; reviewOpened?: boolean;
  referralOn: string | null; referralOpened?: boolean;
  /** The client's lease, read with lease_terms (leaseTerms.ts keeps it here): its own typed rows (leaseRecordStore.ts; step 6). */
  lease?: LeaseRecord;
};
/**
 * A plan's place: its task (the #id, title and status on his list) and its own row (the #id and the version a write is
 * made on), with the plan as read, so a write changes only what moved.
 */
export type PlanTask = { id: number; title: string; status: string; businessId: number; recordId: number; version: number; was: FollowUpPlan };

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoDay(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS);
export const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export const sayEvery = (days: number) => days % 365 === 0 ? (days === 365 ? "year" : `${days / 365} years`)
  : days === 182 ? "6 months" : days % 91 === 0 ? (days === 91 ? "quarter" : `${days / 91} quarters`)
    : days % 30 === 0 ? (days === 30 ? "month" : `${days / 30} months`) : days % 7 === 0 ? (days === 7 ? "week" : `${days / 7} weeks`) : `${days} days`;

/** One line for his Tasks: what comes next. Pure. */
export function followUpLine(p: FollowUpPlan): string {
  const parts = [
    p.everyDays && p.nextCheckIn ? `next check-in ${sayDay(p.nextCheckIn)} (every ${sayEvery(p.everyDays)})` : "",
    p.reviewOn && !p.reviewOpened ? `review ask ${sayDay(p.reviewOn)}` : "",
    p.referralOn && !p.referralOpened ? `referral ask ${sayDay(p.referralOn)}` : "",
    p.lease ? "lease dates kept" : "",
  ].filter(Boolean);
  return `Follow-up for ${p.client}: ${parts.join("; ") || "nothing left to come"}. Tick it done to end it.`;
}

/**
 * What is due today or before: the reminders to open and the plan after them. A check-in moves on
 * by its interval (past days skipped, not opened one by one); a review or referral ask is opened
 * once. Pure.
 */
export function dueNow(p: FollowUpPlan, today: string): { open: Array<{ title: string; description: string }>; next: FollowUpPlan } {
  const open: Array<{ title: string; description: string }> = [];
  const next = { ...p };
  if (p.everyDays && p.nextCheckIn && p.nextCheckIn <= today) {
    open.push({ title: `Check in with ${p.client} (${p.place})`, description: `Your check-in every ${sayEvery(p.everyDays)} since the close of ${p.dealTitle}.` });
    let n = p.nextCheckIn;
    while (n <= today) n = addDays(n, p.everyDays);
    next.nextCheckIn = n;
  }
  if (p.reviewOn && !p.reviewOpened && p.reviewOn <= today) {
    // say-ok: a reminder task he reads himself (Today card, his reminder email and push), not tool text
    open.push({ title: `Ask ${p.client} for a review`, description: `Say "ask ${p.client} for a Google review" and the request is shown to you before it goes.` });
    next.reviewOpened = true;
  }
  if (p.referralOn && !p.referralOpened && p.referralOn <= today) {
    // say-ok: a reminder task he reads himself (Today card, his reminder email and push), not tool text
    open.push({ title: `Ask ${p.client} for a referral`, description: `Say "email ${p.client} asking who else could use my help" and the email is held for your yes.` });
    next.referralOpened = true;
  }
  return { open, next };
}

const store = async () => (await import("./entities")).FOLLOW_UP_STORE;

/** A plan from its row's typed facts, with the client's lease as read from its own rows. Pure. */
export function planFrom(p: Projection, lease: LeaseRecord | null = null): FollowUpPlan {
  const f = p.facts;
  const plan: FollowUpPlan = {
    dealId: Number(f.dealId), dealTitle: String(f.dealTitle ?? ""), client: String(f.client ?? ""), contactId: (f.contactId as number | null) ?? null,
    place: String(f.place ?? ""), everyDays: (f.everyDays as number | null) ?? null, nextCheckIn: (f.nextCheckIn as string | null) ?? null,
    reviewOn: (f.reviewOn as string | null) ?? null, referralOn: (f.referralOn as string | null) ?? null,
  };
  if (f.reviewOpened != null) plan.reviewOpened = f.reviewOpened === true;
  if (f.referralOpened != null) plan.referralOpened = f.referralOpened === true;
  if (lease) plan.lease = lease;
  return plan;
}

/**
 * THE FOLLOW-UPS OF ONE BUSINESS, READ THROUGH THEIR STORE (G3.5), newest first, each with its task; `running`: only those
 * whose task is still open. A plan whose task was taken off his list is on no list. `filter`: the contract's own typed
 * search (its deal, its contact...). A read that fails throws.
 */
export async function followUpsOf(businessId: number, opts: { running?: boolean; filter?: Record<string, unknown> } = {}): Promise<Array<{ task: PlanTask; plan: FollowUpPlan }>> {
  const found = await (await store()).find(businessId, opts.filter ?? {});
  if (!Array.isArray(found)) throw new Error(found.refused);
  if (!found.length) return [];
  const tasks = new Map((await tasksByIds(businessId, found.map((p) => Number(p.facts.taskId)))).map((t) => [t.id, t] as const));
  const leases = await leaseRecordsOf(businessId, "followUp", found.map((p) => p.id));
  const out: Array<{ task: PlanTask; plan: FollowUpPlan }> = [];
  for (const p of found) {
    const t = tasks.get(Number(p.facts.taskId));
    if (!t || t.removedAt || (opts.running && t.status === "done")) continue;
    const plan = planFrom(p, leases.get(p.id) ?? null);
    out.push({ task: { id: t.id, title: t.title, status: t.status, businessId, recordId: p.id, version: Number(/* rule4-ok: the record's own version for its write check, never said */ p.bookkeeping.version ?? 0), was: plan }, plan });
  }
  return out;
}

/** The plan rows still running, for one business or all of them (the timer: each business that has one). */
async function planRows(businessId?: number): Promise<Array<{ task: PlanTask; plan: FollowUpPlan }>> {
  if (businessId != null) return followUpsOf(businessId, { running: true });
  const db = await getDb();
  if (!db) return [];
  // The one read across businesses (the timer has no session): which businesses keep a plan; each is then read through
  // the store in its own business.
  const ids = (await db.selectDistinct({ businessId: followUpRecords.businessId }).from(followUpRecords)).map((r) => r.businessId);
  const out: Array<{ task: PlanTask; plan: FollowUpPlan }> = [];
  for (const id of ids) out.push(...await followUpsOf(id, { running: true }));
  return out;
}

/**
 * The running plan of one deal, if there is one: the plan for that contact on it when a contact is
 * given (a deal can have one for its client and one for the tenant he named; Flow 2, 10-05), else
 * the deal's first. Searched by the contract's own deal filter.
 */
export async function planForDeal(businessId: number, dealId: number, contactId?: number | null): Promise<{ task: PlanTask; plan: FollowUpPlan } | null> {
  for (const r of await followUpsOf(businessId, { running: true, filter: { dealId: [dealId] } })) {
    if (contactId === undefined || r.plan.contactId === contactId) return r;
  }
  return null;
}

/** Who the client is on a deal, and where: the party in the client's role. */
export async function clientOf(businessId: number, deal: { id: number; kind: string; title: string; propertyId: number | null }): Promise<{ client: string; contactId: number | null; place: string } | null> {
  const role = CLIENT_ROLE[deal.kind];
  const parties = (await partiesWithNames(businessId, deal.id)) as Array<{ role: string; name: string | null; contactId: number | null; isPrimary?: boolean | null }>;
  const mine = parties.filter((p) => p.role === role && p.name).sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary));
  if (!role || !mine.length) return null;
  const property = deal.propertyId ? (await getProperty(businessId, deal.propertyId)) as { address?: string | null } | null : null;
  // The client record, the company when there is one (deals.ts clientRecordOf, L155); a follow-up goes to its person. Joint clients with no
  // company (two people holding one lease) are said together, as before.
  const rec = await (await import("./deals")).clientRecordOf(businessId, deal);
  if (rec?.isCompany) return { client: rec.name, contactId: rec.personId ?? rec.contactId, place: property?.address || deal.title };
  // Its person by the one rule (documentRecords.ts clientOfDeal): several with none named go to nobody by guess.
  return { client: mine.map((p) => p.name!).join(" and "), contactId: (await (await import("./documentRecords")).clientOfDeal(businessId, deal.id)).contactId, place: property?.address || deal.title };
}

/** The plan's next day: the soonest of its next check-in and the asks not yet come up; null when nothing is left to come. Pure. */
export function nextDay(p: FollowUpPlan): string | null {
  const days = [p.everyDays ? p.nextCheckIn : null, !p.reviewOpened ? p.reviewOn : null, !p.referralOpened ? p.referralOn : null].filter((d): d is string => !!d).sort();
  return days[0] ?? null;
}

/**
 * THE PLAN'S DUE DAY ON ITS ROW (Flow 2, 10-06: the dates were only inside the plan, and the row
 * had none, so it never stood on its day on Today). The row's due column is the plan's next day,
 * at the hour a kept date is put on (leaseTerms.ts). The row itself never rings: its reminders do
 * (followUpTick), so it is marked as already rung, the scheduler's own mark.
 */
async function setDue(businessId: number, taskId: number, plan: FollowUpPlan): Promise<void> {
  const next = nextDay(plan);
  await writeTask(businessId, taskId, { dueAt: next ? new Date(`${next}T16:00:00Z`) : null, remindedAt: new Date() }, { op: "due" });
}

/** A plan's facts as its store takes them: each by its contract field, a value not there as null. Pure. */
function factsOf(p: FollowUpPlan): Record<string, unknown> {
  return {
    dealTitle: p.dealTitle, client: p.client, contactId: p.contactId ?? null, place: p.place, everyDays: p.everyDays ?? null,
    nextCheckIn: p.nextCheckIn ?? null, reviewOn: p.reviewOn ?? null, reviewOpened: p.reviewOpened ?? null,
    referralOn: p.referralOn ?? null, referralOpened: p.referralOpened ?? null,
  };
}

/**
 * WRITE THE PLAN, THROUGH ITS STORE (G3.5): a new plan's task and its row made together; a running one changed only where
 * it moved, on the version read (false when another write came first: nothing written, the caller says so), its title
 * following the client or the place it is made from, its due day on its task. One transaction: all of it or none of it.
 * A refusal of the contract is thrown (RefusedWrite).
 */
export async function savePlan(businessId: number, plan: FollowUpPlan, existing?: PlanTask | null): Promise<boolean> {
  const s = await store();
  const title = `${FOLLOW_UP_PREFIX}${plan.client} (${plan.place})`.slice(0, 512);
  return inOneTransaction(businessId, async () => {
    if (existing) {
      const was = factsOf(existing.was);
      const next = factsOf(plan);
      const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => !sameValue(was[k] ?? null, v ?? null)));
      // The plan's own door: the asks that came up and the lease as read are written here and by the timer and lease_terms.
      // The client's lease as read is its own typed rows (step 6): written in this transaction when it moved, what it was on
      // the line (undoState, op lease_terms), so its undo (entities/index.ts) puts it back.
      const leaseMoved = !sameValue(existing.was.lease ?? null, plan.lease ?? null);
      const w = await s.update(businessId, existing.recordId, patch, { clear: nullsStated(patch), domain: true, expectVersion: existing.version, op: leaseMoved ? "lease_terms" : "follow_up", ...(leaseMoved ? { undoState: { lease: existing.was.lease ?? null } } : {}) });
      if (!w.ok) { if (w.stale || w.missing) return false; throw new RefusedWrite(w.refused); }
      if (leaseMoved) await writeLeaseRecord(businessId, "followUp", existing.recordId, plan.lease ?? null);
      // The title is what he reads and may rename: set again only when the client or the place it is made from changed.
      if (existing.was.client !== plan.client || existing.was.place !== plan.place) await writeTask(businessId, existing.id, { title }, { op: "rename" });
      await setDue(businessId, existing.id, plan);
      return true;
    }
    const task = await createTask(businessId, {
      title, description: "After the close: the check-ins, the review and referral asks, and the client's lease dates. Tick it done to end it.",
      status: "pending", recordKind: "followUp", ...dealValues({ id: plan.dealId, title: plan.dealTitle }),
      ...(plan.contactId != null ? forValues({ id: plan.contactId, name: plan.client }) : {}),
    });
    const facts = Object.fromEntries(Object.entries({ ...factsOf(plan), taskId: task.id, dealId: plan.dealId }).filter(([, v]) => v !== null));
    const w = await s.create(businessId, facts, { op: "set_up" });
    if (!w.ok) throw new RefusedWrite(w.refused);
    if (plan.lease) await writeLeaseRecord(businessId, "followUp", w.id, plan.lease);
    // The row itself never rings: its reminders do (followUpTick), so it is marked as already rung, the scheduler's own mark.
    if (nextDay(plan)) await setDue(businessId, task.id, plan);
    return true;
  });
}

let lastTick = 0;
/**
 * From the module's own timer: every follow-up with something due today, across accounts, opens
 * its reminders on Today. The plan's next days are written first, and the reminders only if that
 * write went through, so two ticks never open the same reminder twice. Never throws.
 */
export async function followUpTick(now = Date.now(), zoneOf?: (businessId: number) => Promise<string>): Promise<number> {
  if (now - lastTick < 60 * 60_000) return 0;
  lastTick = now;
  let opened = 0;
  try {
    const zone = zoneOf ?? (await import("./zone")).zoneOf;
    for (const { task: t, plan: p } of await planRows()) {
      try {
        const today = new Date(now).toLocaleDateString("en-CA", { timeZone: await zone(t.businessId) });
        const { open, next } = dueNow(p, today);
        if (!open.length) continue;
        // The plan's next days and its reminders, as one change: the plan written on the version read first (a second
        // tick that read the same plan is refused as stale), so two ticks never open the same reminder twice.
        const made = await inOneTransaction(t.businessId, async () => {
          if (!(await savePlan(t.businessId, next, t))) return 0;
          for (const r of open) {
            await createTask(t.businessId, { title: r.title.slice(0, 512), description: r.description, status: "pending", reminder: true, dueAt: new Date(now) });
          }
          return open.length;
        });
        opened += made;
      } catch (e) {
        console.error(`[follow-up] plan ${t.id}:`, (e as Error)?.message);
      }
    }
    if (opened) console.log(`[follow-up] opened ${opened} follow-up reminder${opened === 1 ? "" : "s"}`);
  } catch (e) {
    console.error("[follow-up] tick:", (e as Error)?.message);
  }
  return opened;
}


