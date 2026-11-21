/**
 * The recall engine, catalog row 116 ("overdue cleanings and check-ups by cadence"), the
 * pilot's single most important tactic and the hardest on the priority list.
 *
 * WHAT WE ADOPTED. A dental recall system is not a reminder list. The practice literature is
 * specific about four things, and all four are here:
 *
 *  1. **A clinical interval per service, not per patient guess.** Six months is the efficient
 *     default for hygiene; other work has its own cadence. So the interval lives on the
 *     business (`businesses.recallDefaultDays`) with a per-service override (a row of
 *     `recallIntervals` each, 0045), and "due" is
 *     measured from the patient's REAL last appointment of that service.
 *  2. **Buckets, because how overdue changes what you say.** Due soon, due now, overdue,
 *     long overdue, and past roughly 18 months the work stops being recall and becomes
 *     reactivation, which is a different message and usually a different person's job. A
 *     single "overdue" list flattens all four into one tone that fits none of them.
 *  3. **The funnel, not the count.** Due → contacted → scheduled is how a practice knows the
 *     system is working. Both later stages are derived from real records here: contacted =
 *     a draft already waiting for this patient, scheduled = they have a future appointment.
 *     A patient who rebooked drops out of the list without anyone ticking anything.
 *  4. **Two-way, with times offered.** The draft names the service and invites a reply with
 *     a day that suits, because "call us to book" converts far worse than "does Tuesday or
 *     Thursday work?".
 *
 * ⚠️ HIPAA-SAFE BY CONSTRUCTION. A recall message may name the APPOINTMENT TYPE the practice
 * itself scheduled ("your hygiene visit") and nothing else. No condition, no treatment plan,
 * no clinical note ever reaches the draft: the only patient text this module reads is
 * `appointments.service`, and the draft is assembled from a template, not written by a model.
 * Nothing sends, every message is an approval-gated draft, exactly like Vic's.
 */
import { namedExactly } from "../resolver";
import { backgroundWriteFailed } from "../notRead";
import { getCustomersByBusinessId, getTasksByBusinessId, insertActivityLog, insertAiTask, insertFeedItem } from "../db";
import { appointmentRows } from "../appointmentBook";
import { addTurnCard } from "../_core/turnPayload";
import type { ListCard } from "../../shared/cards";
import { and, asc, eq, isNull, max } from "drizzle-orm";
import { recallIntervals } from "../../drizzle/schema";
import { getDb } from "../db";
import { ACCOUNT, BUSINESS_STORE, RECALL_INTERVAL_STORE } from "../entities/horizontal/business";
import type { Written } from "../entities/store";

export type RecallBiz = { id: number; name: string; industry?: string | null; vertical?: string | null };

export type ApptLite = { id: number; customerId?: number | null; customerName: string; service?: string | null; startsAt: Date | string; status: string };
export type CustomerLite = { id: number; name: string; email?: string | null; phone?: string | null; optInEmail?: boolean; optInSms?: boolean };

const DAY = 86_400_000;
/** Six months, the interval the evidence settles on for routine recall. */
export const DEFAULT_INTERVAL_DAYS = 182;
/** Past this, it is reactivation, a different message, and it says so. */
export const REACTIVATION_DAYS = 548; // ~18 months

export type ServiceIntervals = { defaultDays?: number; byService?: Record<string, number> };

/** Pure: the interval for a service, from the business's own settings. Exported for tests. */
export function intervalFor(service: string | null | undefined, cfg: unknown): number {
  const c = (cfg && typeof cfg === "object" ? cfg : {}) as ServiceIntervals;
  const key = (service ?? "").trim().toLowerCase();
  if (key && c.byService) {
    for (const [k, v] of Object.entries(c.byService)) {
      if (k.trim().toLowerCase() === key && Number.isFinite(v) && v > 0) return v;
    }
  }
  return Number.isFinite(c.defaultDays) && (c.defaultDays as number) > 0 ? (c.defaultDays as number) : DEFAULT_INTERVAL_DAYS;
}

export type Bucket = "due_soon" | "due" | "overdue" | "long_overdue" | "reactivation";

export function bucketFor(daysOverdue: number, sinceLastDays: number): Bucket {
  if (sinceLastDays >= REACTIVATION_DAYS) return "reactivation";
  if (daysOverdue < 0) return "due_soon";
  if (daysOverdue <= 14) return "due";
  if (daysOverdue <= 90) return "overdue";
  return "long_overdue";
}

export type DuePatient = {
  customerId: number; name: string; service: string;
  lastVisitMs: number; dueMs: number; daysOverdue: number; sinceLastDays: number;
  bucket: Bucket;
  /** They already have a draft waiting, or a future appointment, the funnel's later stages. */
  contacted: boolean; scheduled: boolean;
  reachable: boolean;
};

const ms = (d: Date | string): number => new Date(d).getTime();
const ATTENDED = new Set(["completed", "confirmed", "scheduled"]);

/**
 * Pure: who is due, most overdue first. Exported for tests.
 *
 * `horizonDays` looks slightly ahead so the desk can fill next month's book, not just chase
 * last month's misses, the 72-hour lesson from the reminder ladder applied to recall.
 */
export function whoIsDue(input: {
  appointments: ApptLite[];
  customers: CustomerLite[];
  intervals: unknown;
  contactedIds?: Set<number>;
  horizonDays?: number;
  now?: number;
}): DuePatient[] {
  const now = input.now ?? Date.now();
  const horizon = input.horizonDays ?? 30;
  const byId = new Map(input.customers.map((c) => [c.id, c] as const));
  // Last PAST visit per (customer, service), and whether they have a FUTURE one booked.
  const last = new Map<string, ApptLite>();
  const futureByCustomer = new Set<number>();
  for (const a of input.appointments) {
    if (a.customerId == null) continue;
    const t = ms(a.startsAt);
    if (!Number.isFinite(t)) continue;
    if (t > now) {
      if (ATTENDED.has(a.status)) futureByCustomer.add(a.customerId);
      continue;
    }
    if (a.status !== "completed" && a.status !== "confirmed") continue;
    const service = (a.service ?? "").trim() || "visit";
    const key = `${a.customerId}::${service.toLowerCase()}`;
    const prev = last.get(key);
    if (!prev || ms(prev.startsAt) < t) last.set(key, { ...a, service });
  }

  const out: DuePatient[] = [];
  last.forEach((a) => {
    const c = byId.get(a.customerId!);
    if (!c) return;
    const service = a.service!;
    const interval = intervalFor(service, input.intervals);
    const lastMs = ms(a.startsAt);
    const dueMs = lastMs + interval * DAY;
    const daysOverdue = Math.floor((now - dueMs) / DAY);
    if (daysOverdue < -horizon) return; // not due for a while yet
    const sinceLastDays = Math.floor((now - lastMs) / DAY);
    out.push({
      customerId: c.id, name: c.name, service,
      lastVisitMs: lastMs, dueMs, daysOverdue, sinceLastDays,
      bucket: bucketFor(daysOverdue, sinceLastDays),
      contacted: input.contactedIds?.has(c.id) ?? false,
      scheduled: futureByCustomer.has(c.id),
      reachable: !!((c.email && c.optInEmail !== false) || (c.phone && c.optInSms !== false)),
    });
  });
  return out.sort((a, b) => b.daysOverdue - a.daysOverdue);
}

/**
 * Pure: the recall message. A template, not a model, the only patient-specific words are
 * the name and the appointment type the practice itself booked. Exported for tests.
 */
export function recallMessage(bizName: string, p: DuePatient, now = Date.now()): string {
  const first = p.name.trim().split(/\s+/)[0] || "there";
  // resolver-ok: a service word said for display, our own vocabulary
  const service = p.service.toLowerCase() === "visit" ? "next visit" : p.service.toLowerCase();
  const months = Math.round(p.sinceLastDays / 30);
  if (p.bucket === "reactivation") {
    // say-ok: words to a customer, the recall message
    return `Hi ${first}. It's been a while since your last ${service} with ${bizName}, and we'd love to see you again. If you'd like to come back in, reply with a day that suits and we'll find you a time.`;
  }
  if (p.bucket === "due_soon") {
    // say-ok: words to a customer, the recall message
    return `Hi ${first}, your ${service} at ${bizName} is due in the next few weeks. Reply with a day that works and we'll get you booked before the diary fills up.`;
  }
  return `Hi ${first}. You're due for your ${service} at ${bizName}${months >= 2 ? ` (it's been about ${months} months)` : ""}. Would earlier or later in the week suit you better? Reply and we'll book it in.`;
}

/** Pure: the card and the step result. Exported for tests. */
export function recallCard(
  biz: { name: string },
  due: DuePatient[],
  opts: { drafted: number; intervalDays: number; now?: number },
): { card: ListCard; result: string } {
  const now = opts.now ?? Date.now();
  const actionable = due.filter((p) => !p.scheduled);
  const counts = {
    due: actionable.filter((p) => p.bucket === "due" || p.bucket === "due_soon").length,
    overdue: actionable.filter((p) => p.bucket === "overdue" || p.bucket === "long_overdue").length,
    reactivation: actionable.filter((p) => p.bucket === "reactivation").length,
    scheduled: due.filter((p) => p.scheduled).length,
    contacted: actionable.filter((p) => p.contacted).length,
  };
  const fmt = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  const card: ListCard = {
    kind: "list",
    title: actionable.length
      ? `${actionable.length} patient${actionable.length === 1 ? " is" : "s are"} due back: ${counts.overdue} already overdue`
      : due.length
        ? `Everyone due has rebooked: ${counts.scheduled} appointment${counts.scheduled === 1 ? "" : "s"} already in the diary`
        : `Nobody is due for a recall right now`,
    subtitle: actionable.length
      ? `measured from each patient's own last visit at a ${Math.round(opts.intervalDays / 30)}-month interval · ${counts.contacted} already have a message waiting${counts.reactivation ? ` · ${counts.reactivation} gone over 18 months, worth a fresh invitation rather than a reminder` : ""}`
      : due.length
        ? "measured from each patient's own last visit"
        : "Nobody is counted as due until your services have an interval and a few appointments are complete.",
    rows: actionable.map((p) => ({
      name: p.name,
      meta: `${p.service} · last in ${fmt(p.lastVisitMs)}`,
      right: p.daysOverdue < 0
        ? `due ${fmt(p.dueMs)}`
        : `${p.daysOverdue} day${p.daysOverdue === 1 ? "" : "s"} overdue`,
      tone: p.bucket === "reactivation" || p.bucket === "long_overdue" ? "warn" : p.daysOverdue > 0 ? "gap" : "plain",
    })),
    total: actionable.length,
    rightLabel: "against their own cadence",
    actions: opts.drafted
      ? [{ label: `Review the ${opts.drafted} reminder${opts.drafted === 1 ? "" : "s"}`, prompt: "Show me the recall reminders waiting for my approval." }]
      : actionable.length
        ? [{ label: "Draft the reminders", prompt: "Draft recall reminders for the patients who are due back." }]
        : [],
    note: opts.drafted
      ? "Each one names the appointment type and nothing else about the patient. Nothing sends until you approve it."
      : actionable.filter((p) => !p.reachable).length
        ? `${actionable.filter((p) => !p.reachable).length} of these have no contact details we can use.`
        : undefined,
    agent: "receptionist",
  };

  const result = [
    card.title + ".",
    card.subtitle ?? "",
    ...actionable.map((p) => `• ${p.name}: ${p.service}, last in ${fmt(p.lastVisitMs)}, ${p.daysOverdue < 0 ? `due ${fmt(p.dueMs)}` : `${p.daysOverdue} days overdue`}`),
    counts.scheduled ? `${counts.scheduled} already rebooked and dropped off the list.` : "",
  ].filter(Boolean).join("\n");
  return { card, result };
}

/** Said when the appointments, the contacts or what is already waiting could not be read: nothing is drafted. */
export const RECALL_NOT_READ = "Your appointments, contacts or list could not be read just now, so who is due for a recall could not be worked out. Nothing was drafted.";

export async function execRecallEngine(biz: RecallBiz, userId: number): Promise<string> {
  // A READ THAT FAILS IS NEVER "NOBODY IS DUE" (the build lane's next ten, 10-10; the desk's rule: a check that cannot
  // be made stops the write and says what could not be read). Read softly, failed appointments or contacts answered
  // that nobody was due, and a failed read of what is already waiting drafted a second recall for someone who had one.
  let appts: Awaited<ReturnType<typeof appointmentRows>>;
  let customers: Awaited<ReturnType<typeof getCustomersByBusinessId>>;
  let tasks: Awaited<ReturnType<typeof getTasksByBusinessId>>;
  let intervals: ServiceIntervals;
  try {
    [appts, customers, tasks, intervals] = await Promise.all([
      appointmentRows(biz.id),
      getCustomersByBusinessId(biz.id),
      getTasksByBusinessId(biz.id),
      intervalsOf(biz.id),
    ]);
  } catch (e) {
    console.error(`[recall] biz=${biz.id}: a read for the recall could not be made: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return RECALL_NOT_READ;
  }
  const now = Date.now();
  // Already waiting on the owner, recall or Vic, either way do not write a second.
  const contactedIds = new Set<number>();
  for (const t of tasks as Array<{ status?: string; payload?: unknown }>) {
    if (t.status !== "pending" && t.status !== "in_progress") continue;
    const p = t.payload as { customerId?: number } | null;
    if (typeof p?.customerId === "number") contactedIds.add(p.customerId);
  }

  const due = whoIsDue({
    appointments: appts as ApptLite[], customers: customers as CustomerLite[],
    intervals, contactedIds, now,
  });

  // Draft for the ones who need one: not rebooked, not already waiting, reachable.
  const toDraft = due.filter((p) => !p.scheduled && !p.contacted && p.reachable);
  let drafted = 0;
  for (const p of toDraft) {
    try {
      await insertAiTask({
        businessId: biz.id, agentType: "receptionist" as never,
        title: `Recall: ${p.name} is due for their ${p.service}`,
        description: recallMessage(biz.name, p, now),
        status: "pending" as never,
        priority: (p.bucket === "long_overdue" || p.bucket === "reactivation" ? "high" : "medium") as never,
        payload: { recall: true, customerId: p.customerId, service: p.service, bucket: p.bucket, daysOverdue: p.daysOverdue } as never,
      } as never);
      drafted++;
    } catch (e) {
      console.error("[recall] draft failed:", (e as Error)?.message);
    }
  }

  const { card, result } = recallCard(biz, due, { drafted, intervalDays: intervalFor(null, intervals), now });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "receptionist",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/task-queue", cta: "Review the reminders" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "recall_engine_ran",
    details: `Recall: ${due.filter((p) => !p.scheduled).length} due, ${drafted} drafted, ${due.filter((p) => p.scheduled).length} already rebooked`,
  }).catch((e) => backgroundWriteFailed("the activity log line (recall_engine_ran)", e));
  return result;
}

// ── Capturing the interval (the one input this engine needs) ───────────────────
//
// The engine reads `businesses.recallDefaultDays` and the rows of `recallIntervals` (0045; they were one JSON column) and
// falls back to six months. Nothing could
// WRITE it, which made the per-service override a promise the product could not keep, a
// practice that recalls implants yearly and hygiene twice a year had no way to say so. The
// owner says it in words; Claude reads them and types the cadence and the service on
// the business door's op recall (`every`, `unit`, `service`). No code reads his
// sentence for a cadence or a service name (the hardcoding audit, 10-05). A cadence it cannot
// use returns null and the owner is asked again, rather than a guessed clinical interval.

const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30.44, year: 365 };

/**
 * The cadence Claude typed, as days: {"recallEvery":6,"recallUnit":"month","recallService":"hygiene"}
 * is { service: "hygiene", days: 183 }; with no service it is the default for everything.
 * Forgiving about shape (parse-only): the number as 6 or "6", the unit as "month", "months",
 * "Month" or "mo". Null when there is no usable number and unit, or the span is over five years.
 */
export function intervalFrom(args: { every?: unknown; unit?: unknown; service?: unknown }): { service: string | null; days: number } | null {
  const n = typeof args.every === "number" ? args.every : parseFloat(String(args.every ?? ""));
  // parse-only: the typed unit Claude passed, coerced to its enum
  const u = String(args.unit ?? "").trim().toLowerCase().replace(/s$/, "");
  const unit = u === "d" ? "day" : u === "w" || u === "wk" ? "week" : u === "mo" || u === "m" ? "month" : u === "y" || u === "yr" ? "year" : u;
  if (!Number.isFinite(n) || n <= 0 || !(unit in UNIT_DAYS)) return null;
  const days = Math.round(n * UNIT_DAYS[unit]);
  if (days < 1 || days > 1825) return null;
  const service = typeof args.service === "string" && args.service.trim() ? args.service.trim().slice(0, 80) : null;
  return { service, days };
}

/**
 * THE RECALL INTERVALS ON FILE (0045): the default days (businesses.recallDefaultDays) and each service's own (its row of
 * recallIntervals, in order), as the engine and the read-back take them. A read that fails throws.
 */
export async function intervalsOf(businessId: number): Promise<ServiceIntervals> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const biz = await ACCOUNT.first(businessId);
  const rows = await db.select({ service: recallIntervals.service, days: recallIntervals.days }).from(recallIntervals)
    .where(and(eq(recallIntervals.businessId, businessId), isNull(recallIntervals.removedAt))).orderBy(asc(recallIntervals.position));
  return {
    ...(biz?.recallDefaultDays != null ? { defaultDays: biz.recallDefaultDays } : {}),
    ...(rows.length ? { byService: Object.fromEntries(rows.map((r) => [r.service, r.days])) } : {}),
  };
}

/**
 * ONE INTERVAL SET (the business door's op recall): the default through the business's store, a service's through its own
 * row (the same service, whatever its case, moves its own row; a new one is added after the others), each one line on the
 * record of changes, undone like any change. Every other service is left alone.
 */
export async function setRecallInterval(businessId: number, change: { service: string | null; days: number }, ctx: { said?: string } = {}): Promise<Written> {
  if (!change.service) return BUSINESS_STORE.update(businessId, businessId, { recallDefaultDays: change.days }, { domain: true, op: "recall", ...(ctx.said ? { said: ctx.said } : {}) });
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: recallIntervals.id, service: recallIntervals.service }).from(recallIntervals)
    .where(and(eq(recallIntervals.businessId, businessId), isNull(recallIntervals.removedAt)));
  // Case-insensitive, so "Hygiene" does not become a second service beside "hygiene".
  const same = namedExactly(rows, (r) => r.service, change.service!)[0];
  if (same) return RECALL_INTERVAL_STORE.update(businessId, same.id, { days: change.days }, { domain: true, op: "recall", ...(ctx.said ? { said: ctx.said } : {}) });
  const [{ top }] = await db.select({ top: max(recallIntervals.position) }).from(recallIntervals).where(eq(recallIntervals.businessId, businessId));
  return RECALL_INTERVAL_STORE.create(businessId, { service: change.service, days: change.days, position: (top ?? -1) + 1 }, ctx.said ? { said: ctx.said } : {});
}

/** "every 6 months (hygiene every 4 months)", the config as the owner reads it back. */
export function describeIntervals(cfg: unknown): string {
  const c = (cfg && typeof cfg === "object" ? cfg : {}) as ServiceIntervals;
  const months = (d: number) => (d >= 28 ? `${Math.round(d / 30.44)} month${Math.round(d / 30.44) === 1 ? "" : "s"}` : `${d} days`);
  const base = `every ${months(c.defaultDays ?? DEFAULT_INTERVAL_DAYS)}`;
  const per = Object.entries(c.byService ?? {}).map(([k, v]) => `${k} every ${months(v)}`);
  return per.length ? `${base} (${per.join(", ")})` : base;
}
