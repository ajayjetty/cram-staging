/**
 * The missed-inquiry digest, catalog rows 97 ("missed-inquiry daily digest") and 99 ("win
 * the callback"), one engine, on a daily job.
 *
 * WHAT WE ADOPTED, AND WHAT WE ADDED. The industry number that matters: a lead answered
 * inside five minutes converts ~8× better than one answered at thirty, and the average
 * business misses two calls in three. Every missed-call tool therefore ships the same
 * thing, a list. A list is where every competitor stops, and it is the least useful part,
 * because the owner still has to read six rows and decide which one is worth a call back.
 *
 * So this digest does two things a list does not:
 *
 *  1. **It knows whether the business was OPEN.** `businesses.hours` is now a maintained
 *     fact (the owner edits it by voice, server/hoursEdit.ts), so `isOpenAt` splits the
 *     day into two different problems with two different fixes: a call missed while OPEN is
 *     a staffing gap the receptionist should have caught; a call at 9pm is an after-hours
 *     capture that only needs a morning callback. That distinction IS catalog row 99, and
 *     no amount of list-making produces it without real hours.
 *  2. **It ranks by how long each has waited**, and a call missed while open above one after
 *     hours. What the caller wanted is read by Claude from the summaries in the result; no code
 *     reads those words (rule 14, 10-16: the word lists that scored intent and dropped "settled"
 *     calls are gone).
 *
 * ⚠️ Every row is a real record: a `callLogs` row, a `leads` row, or one of Vic's drafts
 * (`aiTasks` with `payload.vicOutreach`). Nothing is inferred about a person, and the one
 * button hands the list to the ordinary drafting path, which still stops at approval.
 */
import { printedResult } from "../records/renderRecords";
import { backgroundWriteFailed } from "../notRead";
import { getBusinessById, getCallLogsByBusinessId, getLeadsByBusinessId, getTasksByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { addTurnCard } from "../_core/turnPayload";
import { isOpenAt } from "../hoursEdit";
import type { ListCard } from "../../shared/cards";

export type InquiryBiz = { id: number; name: string; openingHours?: string[]; timezone?: string | null };

export type CallRow = { id: number; callerName?: string | null; callerPhone?: string | null; summary?: string | null; actionTaken?: string | null; createdAt: Date | string };
export type LeadRow = { id: number; name?: string | null; email?: string | null; phone?: string | null; message?: string | null; source?: string | null; createdAt: Date | string };
export type DraftRow = { payload?: unknown; status?: string; createdAt: Date | string };

export type Inquiry = {
  kind: "call" | "form" | "chat";
  who: string;
  what: string;
  atMs: number;
  /** True when the business's own hours say it was shut, null when no hours are on file. */
  afterHours: boolean | null;
  /** Higher first: a point for every full day it has waited, and one for coming in while open. */
  score: number;
  hasDraft: boolean;
  contact?: string;
};

const t = (d: Date | string): number => new Date(d).getTime();
const HOUR = 3_600_000;

/**
 * Pure: every call and form/chat lead of the window, longest waiting first. Exported for tests.
 * Whether one was settled or junk is in its words, which Claude reads; code does not.
 */
export function openInquiries(input: {
  calls: CallRow[];
  leads: LeadRow[];
  drafts: DraftRow[];
  hours?: unknown;
  tz?: string | null;
  windowHours?: number;
  now?: number;
}): Inquiry[] {
  const now = input.now ?? Date.now();
  const since = now - (input.windowHours ?? 24) * HOUR;
  const draftedFor = new Set<number>();
  for (const d of input.drafts) {
    const p = d.payload as { vicOutreach?: boolean; customerId?: number; leadId?: number } | null;
    if (p?.vicOutreach && typeof p.customerId === "number") draftedFor.add(p.customerId);
  }
  const out: Inquiry[] = [];

  for (const c of input.calls) {
    const at = t(c.createdAt);
    if (!Number.isFinite(at) || at < since || at > now) continue;
    const afterHours = isOpenAt(input.hours, new Date(at), input.tz) === null ? null : !isOpenAt(input.hours, new Date(at), input.tz);
    out.push({
      kind: "call",
      who: (c.callerName ?? "").trim() || c.callerPhone || "Unknown caller",
      // The call's summary and the action taken, each as itself; none on file is said (BUILD-1031 rule 4), never "took a message".
      what: [c.summary?.trim(), c.actionTaken?.trim() ? `action taken: ${c.actionTaken.trim()}` : ""].filter(Boolean).join("; ") || "no summary on file",
      atMs: at,
      afterHours,
      score: Math.floor((now - at) / (24 * HOUR)) + (afterHours ? 0 : 1), // missed while OPEN is worse
      hasDraft: false,
      contact: c.callerPhone ?? undefined,
    });
  }

  for (const l of input.leads) {
    const at = t(l.createdAt);
    if (!Number.isFinite(at) || at < since || at > now) continue;
    const afterHours = isOpenAt(input.hours, new Date(at), input.tz) === null ? null : !isOpenAt(input.hours, new Date(at), input.tz);
    out.push({
      // parse-only: our own stored source code (sam_chat, web_assistant), not his words
      kind: (l.source ?? "").includes("chat") || (l.source ?? "") === "web_assistant" ? "chat" : "form",
      who: (l.name ?? "").trim() || l.email || l.phone || "Someone",
      what: (l.message ?? "").trim() || "left their details",
      atMs: at,
      afterHours,
      score: Math.floor((now - at) / (24 * HOUR)) + 1, // a form lead asked to be contacted
      hasDraft: false,
      contact: l.email ?? l.phone ?? undefined, // rule4-ok: the same lead's own email, else their own phone
    });
  }

  return out.sort((a, b) => b.score - a.score || b.atMs - a.atMs);
}

const ago = (ms: number, now: number): string => {
  const h = Math.floor((now - ms) / HOUR);
  if (h < 1) return "just now";
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
};

/** Pure: the digest card and the step result. Exported for tests. */
export function digestCard(biz: { name: string }, rows: Inquiry[], opts: { windowHours: number; hoursKnown: boolean; now?: number }): { card: ListCard; result: string } {
  const now = opts.now ?? Date.now();
  const openMissed = rows.filter((r) => r.afterHours === false).length;
  const afterHours = rows.filter((r) => r.afterHours === true).length;
  const label = opts.windowHours <= 24 ? "yesterday" : `the last ${Math.round(opts.windowHours / 24)} days`;
  const oldest = rows.length ? rows.reduce((a, b) => (a.atMs < b.atMs ? a : b)) : null;

  const subtitleParts: string[] = [];
  if (opts.hoursKnown && openMissed) subtitleParts.push(`${openMissed} came in while you were open`);
  if (opts.hoursKnown && afterHours) subtitleParts.push(`${afterHours} after hours`);
  if (!opts.hoursKnown) subtitleParts.push("add your opening hours and I can tell you which of these you were open for");
  if (oldest) subtitleParts.push(`oldest waiting ${ago(oldest.atMs, now)}`);

  const card: ListCard = {
    kind: "list",
    title: rows.length
      ? `${rows.length} inquir${rows.length === 1 ? "y" : "ies"} came in ${label}`
      : `No calls or form leads came in ${label}`,
    subtitle: rows.length
      ? subtitleParts.join(" · ")
      : undefined,
    rows: rows.map((r) => ({
      name: `${r.who}${r.kind === "call" ? "" : r.kind === "chat" ? " · chat" : " · web form"}`,
      meta: r.what,
      right: `${ago(r.atMs, now)}${r.afterHours === true ? " · after hours" : ""}`,
      tone: r.afterHours === false ? "gap" : "plain",
    })),
    total: rows.length,
    rightLabel: "waiting",
    actions: rows.length
      ? [{
          label: `Draft replies to the top ${Math.min(3, rows.length)}`,
          prompt: `Draft a follow-up reply for each of these people who contacted us and haven't heard back: ${rows.slice(0, 3).map((r) => `${r.who} (${r.what})`).join("; ")}.`,
        }]
      : [],
    note: rows.length ? "Replies are drafts, nothing sends until you approve them." : undefined,
    agent: "receptionist",
  };

  const result = [
    card.title + ".",
    ...(card.subtitle ? [card.subtitle] : []),
    ...rows.map((r) => `• ${r.who}: ${r.what} (${ago(r.atMs, now)}${r.afterHours === true ? ", after hours" : ""})`),
  ].join("\n");
  return { card, result };
}

export async function execMissedInquiryDigest(biz: InquiryBiz, userId: number, args?: { windowHours?: number }): Promise<string> {
  const windowHours = Math.max(1, args?.windowHours ?? 24);
  const [calls, leads, drafts, full] = await Promise.all([
    getCallLogsByBusinessId(biz.id),
    getLeadsByBusinessId(biz.id),
    getTasksByBusinessId(biz.id),
    biz.openingHours === undefined ? getBusinessById(biz.id) : Promise.resolve(null),
  ]);
  const hours = biz.openingHours ?? full?.openingHours ?? [];
  const tz = biz.timezone ?? (full as { timezone?: string | null } | null)?.timezone;
  const rows = openInquiries({
    calls: calls as CallRow[], leads: leads as LeadRow[], drafts: drafts as DraftRow[],
    hours, tz, windowHours,
  });
  const { card, result } = digestCard(biz, rows, { windowHours, hoursKnown: Array.isArray(hours) && hours.length > 0 });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "receptionist",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/task-queue", cta: "Open the queue" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "missed_inquiry_digest",
    details: `Missed-inquiry digest: ${rows.length} open over ${windowHours}h`,
  }).catch((e) => backgroundWriteFailed("the activity log line (missed_inquiry_digest)", e));
  // The digest is printed by code (plan 11-03, 2.3); the result carries the same lines as data.
  return printedResult("missed_inquiries", result, [], "owner_and_claude");
}
