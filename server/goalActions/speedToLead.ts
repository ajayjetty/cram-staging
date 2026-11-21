/**
 * Speed-to-lead, catalog row 93 ("instant response to web inquiries").
 *
 * THE GAP THIS CLOSES. A landing-page form submission wrote a `leads` row and a feed
 * receipt, and stopped there. Vic (server/vicSales.ts) drafts follow-ups from the
 * `customers` table, and a form lead never became a customer row, so the one person who
 * had just asked to be contacted was the one Vic never wrote to.
 *
 * TWO HALVES.
 *  1. `mirrorLeadToCrm`, called by the form handler itself the moment a lead lands, so
 *     the contact row exists (source `landing_page`) before the owner has even seen the
 *     receipt. Vic's next tick (≤ 60 s) drafts the reply. That is the "instant" part, and
 *     it does not depend on this goal step ever running.
 *  2. `execSpeedToLead`, the goal step: reconciles any older form leads the bridge
 *     predates, runs Vic for this business right now instead of waiting for its turn in
 *     the round-robin, and reports who got a draft, who is unreachable, and where the
 *     drafts wait.
 *
 * ⚠️ Nothing is sent. Every reply is an awaiting_approval task; the send is the owner's
 * click, exactly as before. Unique (business, email/phone) indexes make a repeat visitor a
 * no-op, a returning customer keeps their original source and history.
 */
import { backgroundWriteFailed } from "../notRead";
import { getCustomersByBusinessId, getLeadsByBusinessId, getTasksByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { addContact } from "../contacts";
import { addTurnCard } from "../_core/turnPayload";
import { LEAD_SOURCES, VIC_LIMITS, recentlyContacted, runVicForBusiness, vicDisabled } from "../vicSales";
import type { ListCard } from "../../shared/cards";
import { sameLine } from "../phoneFormat";
import { enquiredAgain, removedSinceEnquiry } from "../removedContact";
import { ENV } from "../_core/env";

export type LeadRow = {
  id: number; source: string; micrositeId?: number | null;
  name?: string | null; email?: string | null; phone?: string | null; message?: string | null;
  createdAt: Date | string;
};

/** Form sources the bridge carries into the CRM. `audit_tool` is a prospect of the audit
 *  page, not a customer inquiry, so it stays out. */
export const BRIDGED_LEAD_SOURCES = new Set(["landing_page", "web_assistant"]);


/** The one write both halves share. Returns "created" | "exists" | "unreachable". */
export async function mirrorLeadToCrm(
  businessId: number,
  lead: { name?: string | null; email?: string | null; phone?: string | null; message?: string | null },
  pageTitle?: string | null,
  /** When the enquiry was made: now for a form that has just come in; its own time for one read again later. */
  at: Date | string = new Date(),
): Promise<"created" | "exists" | "unreachable"> {
  const email = lead.email?.trim().toLowerCase() || null;
  const phone = lead.phone?.trim() || null;
  if (!email && !phone) return "unreachable";
  // Someone he took off his list who enquires again, by the same name and the same email or
  // number, is that contact, back with its history (Bug 263; server/removedContact.ts).
  // Only for an enquiry made AFTER he took them off: one read again from before it brings nobody back.
  // Both look-ups guard the insert: a failed one throws, so nobody he took off his list is added back.
  if (await enquiredAgain(businessId, { name: lead.name, email, phone }, at)) return "exists";
  // And an enquiry from before he took them off is one he has dealt with: it adds nobody.
  if (await removedSinceEnquiry(businessId, { email, phone }, at)) return "exists";
  try {
    await addContact(businessId, {
      name: lead.name?.trim() || "Website inquiry",
      email, phone,
      notes: [lead.message?.trim(), pageTitle ? `Via the page "${pageTitle}".` : ""].filter(Boolean).join(" ") || "Filled in a form on a hosted page.",
    }, { source: "landing_page" });
    return "created";
  } catch {
    // The unique index fired: they are already a contact. That is the dedupe, not an error.
    return "exists";
  }
}

/** Pure: the leads the reconcile pass considers, form leads inside Vic's fresh window. */
export function freshFormLeads(leads: LeadRow[], now = Date.now()): LeadRow[] {
  const cutoff = now - VIC_LIMITS.freshLeadHours * 3_600_000;
  return leads
    .filter((l) => BRIDGED_LEAD_SOURCES.has(l.source) && new Date(l.createdAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export type LeadOutcome = { name: string; when: Date | string; status: "draft waiting" | "already drafted" | "no email or phone" | "over today's cap" | "Vic is off" | "reached in the last 30 days" };

/** Pure: the card. Exported for tests. */
export function speedToLeadCard(outcomes: LeadOutcome[], draftedNow: number, vicOff: boolean): { card: ListCard; result: string } {
  const n = outcomes.length;
  const waiting = outcomes.filter((o) => o.status === "draft waiting" || o.status === "already drafted").length;
  const title = vicOff
    ? `${n} web inquir${n === 1 ? "y" : "ies"} in the last ${VIC_LIMITS.freshLeadHours / 24} days: Vic is switched off, so no reply was drafted`
    : n
      ? `${waiting} of ${n} web inquir${n === 1 ? "y has" : "ies have"} a reply drafted${draftedNow ? ` (${draftedNow} just now)` : ""}`
      : `No web inquiries in the last ${VIC_LIMITS.freshLeadHours / 24} days`;
  const card: ListCard = {
    kind: "list",
    title,
    subtitle: n
      ? "every form on your hosted pages now lands in Contacts the moment it is filled in, and Vic drafts the reply on the next tick"
      : "from now on, every form on your hosted pages lands in Contacts the moment it is filled in, and Vic drafts the reply within a minute",
    rows: outcomes.map((o) => ({
      name: o.name,
      meta: new Date(o.when).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      right: o.status,
      tone: (o.status === "draft waiting" ? "good" : o.status === "already drafted" || o.status === "reached in the last 30 days" ? "plain" : "warn") as "good" | "plain" | "warn",
    })),
    total: n,
    rightLabel: "reply",
    actions: waiting ? [{ label: "Show me the drafts", prompt: "Show me the follow-up drafts waiting for my approval." }] : [],
    note: "Nothing is sent by itself, each reply waits in the Task Queue for your approval, and your click is the send.",
    agent: "sales",
  };
  // The closing line must match what happened: the orchestrator's summary paraphrases this
  // text, and a generic "drafts wait in the Task Queue" under a run that drafted nothing
  // came out as "they're in the Task Queue for you to approve", a draft that did not exist.
  const closing = vicOff
    ? "Vic is switched off (VIC_DISABLED), so no reply was drafted."
    : waiting
      ? `${waiting} draft${waiting === 1 ? " waits" : "s wait"} in the Task Queue; nothing is sent without your approval.`
      : n
        ? "No reply was drafted this run, the reasons are per lead above. Nothing is waiting in the Task Queue from this step."
        : "";
  const result = [
    title + ".",
    ...outcomes.map((o) => `• ${o.name}: ${o.status}`),
    card.subtitle ?? "",
    closing,
  ].filter(Boolean).join("\n");
  return { card, result };
}

const vicLeadTasks = (tasks: Array<{ payload?: unknown; createdAt?: Date | string | null }>) =>
  tasks.filter((t) => (t.payload as { vicOutreach?: boolean; kind?: string } | null)?.vicOutreach && (t.payload as { kind?: string }).kind === "lead");

export async function execSpeedToLead(biz: { id: number; name: string; industry?: string | null; phone?: string | null }, userId: number): Promise<string> {
  const now = Date.now();
  const leads = freshFormLeads((await getLeadsByBusinessId(biz.id)) as unknown as LeadRow[], now);

  // 1. Reconcile: any fresh form lead that predates the bridge becomes a contact now.
  const mirrored = new Map<number, "created" | "exists" | "unreachable">();
  for (const l of leads) mirrored.set(l.id, await mirrorLeadToCrm(biz.id, l, undefined, l.createdAt));

  // 2. Vic, right now, for this business, inside its usual daily cap.
  const before = vicLeadTasks(await getTasksByBusinessId(biz.id));
  const vicOff = vicDisabled();
  if (!vicOff) {
    try { await runVicForBusiness(biz, now); } catch (e: unknown) { console.error("[speedToLead] vic:", (e as Error)?.message); }
  }
  const after = vicLeadTasks(await getTasksByBusinessId(biz.id));
  const draftedNow = Math.max(0, after.length - before.length);

  // 3. Who got what. A draft is matched to a lead by the contact row's email/phone.
  const customers = (await getCustomersByBusinessId(biz.id)) as Array<{ id: number; email?: string | null; phone?: string | null }>;
  const draftedCustomerIds = new Set(after.map((t) => (t.payload as { customerId?: number }).customerId));
  // Vic's 30-day per-customer cooldown covers win-backs too: a contact who got any note
  // recently is skipped by design, and the card should say that rather than "over the cap".
  const cooled = recentlyContacted(await getTasksByBusinessId(biz.id), now);
  const outcomes: LeadOutcome[] = leads.map((l) => {
    const name = l.name?.trim() || l.email || l.phone || "Website inquiry";
    if (mirrored.get(l.id) === "unreachable") return { name, when: l.createdAt, status: "no email or phone" };
    if (vicOff) return { name, when: l.createdAt, status: "Vic is off" };
    const email = l.email?.trim().toLowerCase();
    const c = customers.find((x) => (email && x.email === email) || (l.phone && sameLine(x.phone, l.phone, ENV.twilioPhoneNumber)));
    if (c && draftedCustomerIds.has(c.id)) {
      const fresh = after.slice(before.length).some((t) => (t.payload as { customerId?: number }).customerId === c.id);
      return { name, when: l.createdAt, status: fresh ? "draft waiting" : "already drafted" };
    }
    if (c && cooled.has(c.id)) return { name, when: l.createdAt, status: "reached in the last 30 days" };
    return { name, when: l.createdAt, status: "over today's cap" };
  });

  const { card, result } = speedToLeadCard(outcomes, draftedNow, vicOff);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "sales" as never,
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/task-queue", cta: "Review drafts" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "speed_to_lead_run",
    details: `Speed-to-lead: ${leads.length} fresh form leads, ${Array.from(mirrored.values()).filter((v) => v === "created").length} added to Contacts, ${draftedNow} drafts just now`,
  }).catch((e) => backgroundWriteFailed("the activity log line (speed_to_lead_run)", e));
  return result;
}

