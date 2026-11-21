import { invokeLLM } from "./_core/llm";
import { DEFAULT_LAPSE_DAYS } from "./segments";
import { withBusinessScope } from "./tenant";
import { ENV } from "./_core/env";
import { withUsage } from "./_core/usageScope";
import {
  getActiveBusinesses,
  getCustomersByBusinessId,
  getLeadsByBusinessId,
  getTasksByBusinessId,
  insertAiTask,
  insertContactEvent,
  insertFeedItem,
  updateAiTaskStatus,
} from "./db";
import { sendToContacts } from "./sendDoor";
import { senderFor } from "./sendingDomain";
import { sameLine } from "./phoneFormat";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { backgroundWriteFailed } from "./notRead";

// Vic, Sales & Win-back. Two jobs, both DRAFT-first:
//
//  SPEED-TO-LEAD: a fresh lead (Sam's chat, the receptionist) gets a personalized
//  follow-up drafted within the next scheduler pass, while the lead is still warm.
//  WIN-BACK: a regular who stopped coming gets a "we miss you" drafted, at a slow,
//  respectful trickle.
//
// NOTHING SENDS BY ITSELF. Every draft is an aiTask awaiting_approval, signed
// "sales" (= Vic on the Team page). The owner approves in the Task Queue; approval
// executes the send via the existing email/SMS primitives and logs a contactEvent.
// Kill switch: VIC_DISABLED=1. Caps keep the pace human: a few businesses per tick,
// a few drafts per business per day, one outreach per customer per 30 days.

export const VIC_LIMITS = {
  /** Businesses processed per scheduler tick. */
  businessesPerTick: 3,
  /** Win-back drafts (tasks) Vic may create per business per UTC day, the slow trickle. */
  draftsPerDay: 3,
  /** A lead is "fresh" this many hours after landing. */
  freshLeadHours: 72,
  /** No repeat outreach to the same customer within this many days. */
  cooldownDays: 30,
  /** A regular counts as lapsed after this many days without a visit. */
  lapsedAfterDays: 60,
} as const;

/** Where leads come from. Deliberately narrow: imported lists are NOT leads.
 *  `landing_page` is a microsite form submission, mirrored into the CRM by
 *  server/goalActions/speedToLead.ts, before that bridge, form leads lived only in
 *  the `leads` table and Vic never saw them. */
export const LEAD_SOURCES = ["sam_chat", "receptionist", "landing_page"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export function vicDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VIC_DISABLED === "1";
}

// ─── Candidate selection (pure) ─────────────────────────────────────────────────

type CustomerRow = {
  id: number;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  persona?: string | null;
  notes?: string | null;
  optInSms?: boolean | null;
  optInEmail?: boolean | null;
  lastVisitDate?: string | Date | null;
  totalVisits?: number | null;
  createdAt?: string | Date | null;
};

const t = (v: string | Date | null | undefined): number => {
  if (!v) return 0;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

/** email preferred (richer message), else SMS; null = unreachable. */
export function vicChannelFor(c: CustomerRow): "email" | "sms" | null {
  if (c.email && c.optInEmail !== false) return "email";
  if (c.phone && c.optInSms !== false) return "sms";
  return null;
}

/** Fresh leads: recent, from a lead source, reachable. Newest first. */
export function findFreshLeads(customers: CustomerRow[], now = Date.now()): CustomerRow[] {
  const cutoff = now - VIC_LIMITS.freshLeadHours * 60 * 60 * 1000;
  return customers
    .filter(c =>
      // parse-only: membership in a typed list of ids, keys or enum values
      LEAD_SOURCES.includes((c.source ?? "") as any) &&
      t(c.createdAt) >= cutoff &&
      vicChannelFor(c) !== null,
    )
    .sort((a, b) => t(b.createdAt) - t(a.createdAt));
}

/** Form sources that count as an inquiry (`audit_tool` is a prospect of the audit page, not a customer). */
export const FORM_LEAD_SOURCES = new Set(["landing_page", "web_assistant"]);

type LeadRowLike = { source: string; email?: string | null; phone?: string | null; createdAt?: string | Date | null; message?: string | null };

/**
 * Fresh form inquiries from people who are ALREADY contacts, matched by email/phone, whatever
 * their source. The bridge in server/goalActions/speedToLead.ts turns a NEW form lead into a
 * `landing_page` contact that `findFreshLeads` catches; a returning customer's submission hits
 * the unique index instead and would otherwise get no reply at all (verified live: a form
 * from an address already on the list drafted nothing). Newest first; a contact appears once.
 */
export function formLeadContacts(leads: LeadRowLike[], customers: CustomerRow[], now = Date.now()): CustomerRow[] {
  const cutoff = now - VIC_LIMITS.freshLeadHours * 60 * 60 * 1000;
  const fresh = leads
    // Sam files complaints in Captured Leads too, so the owner sees them. A sales follow-up
    // to somebody who just reported an injury is the one message Vic must never draft.
    // parse-only: our own stamp on a lead Sam filed ("Sam · Complaint")
    .filter((l) => !/^Sam · Complaint/.test(l.message ?? ""))
    .filter((l) => FORM_LEAD_SOURCES.has(l.source) && t(l.createdAt) >= cutoff)
    .sort((a, b) => t(b.createdAt) - t(a.createdAt));
  const out: CustomerRow[] = [];
  const seen = new Set<number>();
  for (const l of fresh) {
    const email = l.email?.trim().toLowerCase() || null;
    const phone = l.phone?.trim() || null;
    const c = customers.find((x) => (email && x.email?.toLowerCase() === email) || (phone && sameLine(x.phone, phone, ENV.twilioPhoneNumber)));
    if (!c || seen.has(c.id) || vicChannelFor(c) === null) continue;
    seen.add(c.id);
    // The inquiry's own words are what the draft should answer.
    // parse-only: our own stamp on a microsite registration
    out.push(l.message && !/^registered via microsite/i.test(l.message) ? { ...c, notes: l.message } : c);
  }
  return out;
}

/** Lapsed regulars: real customers (2+ visits, or flagged lapsed/lost) gone quiet. */
export function findLapsedCustomers(customers: CustomerRow[], now = Date.now(), /** His lapse window (Settings). */ lapseDays = DEFAULT_LAPSE_DAYS): CustomerRow[] {
  // LAPSED, ONE RULE (the test lane on night #26: a win-back was drafted by a fourth rule, 60 days and two visits, his
  // own label ignored): marked lapsed or lost by him; else past his lapse window with a visit (segments.ts isLapsed).
  const cutoff = now - lapseDays * DAY_MS;
  return customers
    .filter(c => {
      if (vicChannelFor(c) === null) return false;
      if (c.persona) return c.persona === "lapsed" || c.persona === "lost";
      const lastSeen = t(c.lastVisitDate);
      return lastSeen > 0 && lastSeen < cutoff;
    })
    .sort((a, b) => t(a.lastVisitDate) - t(b.lastVisitDate));
}

// ─── The draft (LLM) ────────────────────────────────────────────────────────────


export function buildVicDraftPrompt(
  biz: { name?: string | null; industry?: string | null; phone?: string | null },
  customer: CustomerRow,
  kind: "lead" | "winback",
  channel: "email" | "sms",
): string {
  const who = customer.name || "there";
  const context = kind === "lead"
    ? `They reached out to the business recently${customer.notes ? `, their request: "${customer.notes}"` : ""}. Follow up warmly, confirm we got their message, and invite one concrete next step.`
    : `They used to be a regular (${customer.totalVisits != null ? `${customer.totalVisits} visits` : "visits not on file"}) but haven't been back in a while. Write a genuine "we miss you", no guilt, no fake urgency.`;

  return `You write short outreach for ${biz.name ?? "a local business"}${biz.industry ? ` (${biz.industry})` : ""}, in the owner's warm, plain voice.

Customer: ${who}. ${context}

RULES:
1. Sound like a human owner, not a marketing team. No hype words, no exclamation spam.
2. Do not invent discounts, prices, dates, or claims. If an incentive would help, leave a placeholder like [add offer if you want].
3. ${channel === "sms" ? "SMS: max 320 characters, no subject." : "Email: subject under 50 characters, body under 120 words."}
4. Do not use em-dashes.
5. End with an easy reply prompt (a question they can answer in one line).

Respond with ONLY a JSON object, no code fences:
{"subject": ${channel === "sms" ? '""' : '"<subject>"'}, "body": "<the message>"}`;
}

export interface VicDraft {
  subject: string;
  body: string;
}

export function parseVicDraft(raw: string): VicDraft | null {
  if (!raw || typeof raw !== "string") return null;
  // parse-only: the JSON fence around a model's JSON
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const obj = JSON.parse(text.slice(start, end + 1));
    const body = typeof obj.body === "string" && obj.body.trim() ? obj.body.trim() : null;
    if (!body) return null;
    // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13).
    const subject = typeof obj.subject === "string" ? obj.subject.trim() : "";
    return { subject, body };
  } catch {
    return null;
  }
}

// ─── The tick ───────────────────────────────────────────────────────────────────

type VicTaskPayload = {
  vicOutreach: true;
  kind: "lead" | "winback";
  customerId: number;
  customerName: string;
  channel: "email" | "sms";
  to: string;
  subject: string;
  body: string;
};

/** Customers Vic already drafted for recently (any task status, a rejection is
 *  also a signal the owner didn't want it; don't nag). */
export function recentlyContacted(tasks: Array<{ payload?: unknown; createdAt?: string | Date | null }>, now = Date.now()): Set<number> {
  const cutoff = now - VIC_LIMITS.cooldownDays * DAY_MS;
  const out = new Set<number>();
  for (const task of tasks) {
    const p = task.payload as VicTaskPayload | null | undefined;
    if (p && (p as any).vicOutreach && typeof p.customerId === "number" && t(task.createdAt) >= cutoff) {
      out.add(p.customerId);
    }
  }
  return out;
}

export function draftsToday(tasks: Array<{ payload?: unknown; createdAt?: string | Date | null }>, now = Date.now(), kind?: "lead" | "winback"): number {
  const dayStart = new Date(now).setUTCHours(0, 0, 0, 0);
  return tasks.filter(task => {
    const p = task.payload as any;
    return p?.vicOutreach && t(task.createdAt) >= dayStart && (!kind || p.kind === kind);
  }).length;
}

let cursor = 0;

/** One bounded pass: a few businesses, a few drafts each, all awaiting approval. */
export async function runVicTick(now = Date.now()): Promise<void> {
  if (vicDisabled()) return;
  const businesses = await getActiveBusinesses();
  if (!businesses.length) return;

  const start = cursor % businesses.length;
  const slice = [] as typeof businesses;
  for (let i = 0; i < Math.min(VIC_LIMITS.businessesPerTick, businesses.length); i++) {
    slice.push(businesses[(start + i) % businesses.length]);
  }
  cursor = (start + slice.length) % Math.max(businesses.length, 1);

  for (const biz of slice) await withBusinessScope(biz.id, async () => {
    try {
      await runVicForBusiness(biz, now);
    } catch (e: any) {
      // Out of credit is the same answer for every business on this pass. Asking again
      // for the next one only repeats the refusal, so the pass ends here.
      if (e?.outOfCredit) {
        console.error(`[vicSales] provider out of credit; stopping this pass at business ${biz.id}`);
        return;
      }
      console.error(`[vicSales] business ${biz.id}:`, e?.message);
    }
  });
}

/** One business's pass, also called on demand by the speed-to-lead goal step, so a fresh
 *  form lead gets its draft NOW rather than on whichever tick reaches this business. The
 *  same caps apply either way. */
export async function runVicForBusiness(
  biz: { id: number; name?: string | null; industry?: string | null; phone?: string | null },
  now: number,
): Promise<void> {
  return withUsage({ businessId: biz.id, feature: "sales_followup" }, () => runVicForBusinessCounted(biz, now));
}

async function runVicForBusinessCounted(
  biz: { id: number; name?: string | null; industry?: string | null; phone?: string | null },
  now: number,
): Promise<void> {
  const tasks = await getTasksByBusinessId(biz.id);
  // Every fresh lead is drafted (no daily cap: a lead past its fresh window was dropped); win-backs the slow trickle.
  const budgets = {
    lead: Number.POSITIVE_INFINITY,
    winback: VIC_LIMITS.draftsPerDay - draftsToday(tasks, now, "winback"),
  };
  if (budgets.lead <= 0 && budgets.winback <= 0) return;

  const customers = (await getCustomersByBusinessId(biz.id)) as CustomerRow[];
  const done = recentlyContacted(tasks, now);

  // Leads first, speed matters there; one win-back fills any remaining slot. A fresh form
  // inquiry from someone already on the list counts as a lead too (formLeadContacts).
  const leadRows = (await getLeadsByBusinessId(biz.id)) as LeadRowLike[];
  const seenLead = new Set<number>();
  const leads = [...findFreshLeads(customers, now), ...formLeadContacts(leadRows, customers, now)]
    .filter(c => !done.has(c.id))
    .filter(c => (seenLead.has(c.id) ? false : (seenLead.add(c.id), true)));
  const lapsed = findLapsedCustomers(customers, now, (biz as { winbackLapseDays?: number | null }).winbackLapseDays ?? DEFAULT_LAPSE_DAYS).filter(c => !done.has(c.id));
  const queue: Array<{ c: CustomerRow; kind: "lead" | "winback" }> = [
    ...leads.map(c => ({ c, kind: "lead" as const })),
    ...lapsed.slice(0, 1).map(c => ({ c, kind: "winback" as const })),
  ];

  for (const { c, kind } of queue) {
    if (budgets[kind] <= 0) continue;
    const channel = vicChannelFor(c);
    if (!channel) continue;

    const prompt = buildVicDraftPrompt(biz, c, kind, channel);
    const res = await invokeLLM({ factsOnly: true,
      messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: prompt }],
    } as any);
    const raw = (res as any)?.choices?.[0]?.message?.content ?? "";
    const draft = parseVicDraft(typeof raw === "string" ? raw : "");
    // Not drafted is not done: the customer stays off `done`, so the next run drafts them again.
    if (!draft) { console.warn(`[vicSales] biz ${biz.id}: the ${kind} draft for customer ${c.id} came back unreadable; drafted again on the next run`); continue; }

    const payload: VicTaskPayload = {
      vicOutreach: true, kind, customerId: c.id, customerName: c.name || "Customer",
      channel, to: (channel === "email" ? c.email : c.phone)!,
      subject: draft.subject, body: draft.body,
    };
    const kindLabel = kind === "lead" ? "New lead follow-up" : "Win-back";
    await insertAiTask({
      businessId: biz.id,
      agentType: "sales",
      title: `${kindLabel}: ${payload.customerName}`,
      description: `${channel.toUpperCase()} draft, approve to send.\n\n${draft.subject ? `Subject: ${draft.subject}\n` : ""}${draft.body}`,
      status: "awaiting_approval",
      priority: kind === "lead" ? "high" : "medium",
      payload,
    } as any);
    await insertFeedItem({
      businessId: biz.id,
      feedType: "task_update",
      agentType: "sales",
      content: kind === "lead"
        ? `🤝 Vic drafted a follow-up for new lead ${payload.customerName}, approve it in the Task Queue and it goes out.`
        : `🤝 Vic drafted a win-back note for ${payload.customerName} (been a while since their last visit). Approve to send.`,
      metadata: { link: "/task-queue", cta: "Review draft", vic: kind },
    } as any).catch(e => console.error("[vicSales] feed receipt failed:", e?.message));
    budgets[kind]--;
  }
}

// ─── Approval → send (called from tasks.approve) ────────────────────────────────

/** True when this task is Vic's; the approve mutation calls this after flipping
 *  status. The send is THE gated action, it only ever runs from owner approval. */
export function isVicTask(payload: unknown): payload is VicTaskPayload {
  return !!payload && typeof payload === "object" && (payload as any).vicOutreach === true
    && typeof (payload as any).to === "string" && typeof (payload as any).body === "string";
}

export async function executeVicTask(
  taskId: number,
  businessId: number,
  payload: VicTaskPayload,
  bizName?: string | null,
): Promise<{ sent: boolean; error?: string }> {
  // Send as the business when its domain is verified, a follow-up that arrives
  // from us instead of from their firm is worth very little to them.
  const sender = payload.channel === "email" ? await senderFor(businessId, bizName) : null;
  // THE ONE SEND DOOR (sendDoor.ts), on his approval of this task: a customer who asked not to be contacted is left out.
  const out = await sendToContacts({ id: businessId, name: bizName ?? "" }, {
    approval: { by: "held_yes", stepId: taskId }, channel: payload.channel === "email" ? "email" : "sms",
    to: [{ to: payload.to, name: payload.customerName, contactId: payload.customerId ?? null }],
    compose: { subject: payload.subject || `A note from ${bizName ?? "us"}`, text: () => payload.body, plain: true },
    ...(sender?.replyTo ? { replyTo: sender.replyTo } : {}),
    ...(sender ? { from: { email: sender.fromEmail, name: sender.fromName ?? bizName ?? undefined } } : {}),
  });
  const tried = out.tries[0];
  const result = { success: !!tried?.success, error: out.refused ?? tried?.error ?? (out.notConfigured ? "it cannot be sent just now, for a reason on our side" : undefined) };

  if (!result.success) {
    await updateAiTaskStatus(taskId, "escalated", undefined, `Send failed: ${result.error ?? "unknown"}`);
    await insertFeedItem({
      businessId,
      feedType: "task_update",
      agentType: "sales",
      content: `⚠️ Vic couldn't send the ${payload.channel} to ${payload.customerName} (${result.error ?? "send failed"}). The draft is safe, flagged for a human.`,
      metadata: { link: "/task-queue" },
    } as any).catch((e) => backgroundWriteFailed("Vic send failed feed line", e));
    return { sent: false, error: result.error };
  }

  await updateAiTaskStatus(taskId, "completed");
  await insertContactEvent({
    businessId,
    customerId: payload.customerId,
    eventType: "sent",
  } as any).catch((e) => backgroundWriteFailed("Vic sent contact event", e));
  await insertFeedItem({
    businessId,
    feedType: "task_update",
    agentType: "sales",
    content: `✅ Vic sent your ${payload.kind === "lead" ? "follow-up" : "win-back note"} to ${payload.customerName} by ${payload.channel === "email" ? "email" : "text"}.`,
    metadata: { link: "/contacts", cta: "See contact" },
  } as any).catch((e) => backgroundWriteFailed("Vic sent feed line", e));
  return { sent: true };
}
