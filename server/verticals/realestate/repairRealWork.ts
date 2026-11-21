/**
 * A REPAIR'S MESSAGES AND ITS VENDOR'S PAGE: REAL WORK, KEPT AS IT WAS, TAKING THE REPAIR BY ITS RECORD (the repair tools
 * rebuilt on the descriptions, 10-18; capabilities since step 4). The repair's capabilities (through entities/repairOps.ts) call
 * these by the repair record found by its #id, never by words:
 *  - the vendor dispatch and the "we're on it" text to the tenant, both HELD for his yes (moved from tenantOpsWork.ts);
 *  - a held dispatch drafted again when the repair is corrected;
 *  - the text to the tenant when the repair is scheduled, and when it is done, each HELD (moved from repairFlow.ts);
 *  - the vendor's private page for one job (vendorJob.ts makes it; nothing is sent).
 * Each is reached by its capability (capabilities/propertyManagement.ts: dispatch_repair, vendor_link, repair_tenant_text).
 *
 * NOTHING HERE SENDS. A held message goes only on his yes (approveSend.ts), through the product's own paths.
 */
import { randomUUID } from "node:crypto";
import { backgroundWriteFailed } from "../../notRead";
import { zoneOf } from "./zone";
import { getCustomersByBusinessId, insertFeedItem } from "../../db";
import { agentTypeFor } from "../../../shared/workOwners";
import { appendToRepair, repairWords, type RepairRecord } from "./tenantOps";
import { factsOf, repairTaskRow, saveRepair, setRepairStatus } from "./repairStore";
import type { RepairTrade } from "./entities/vocabularies";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { heldRowsOf, holdOnTask, markResolved } from "./heldSendStore";
import { unitWords } from "./repairTenant";
import { forClaude } from "../../whichOne";
import { theIssue } from "./repairWords";
import { sayDay, where } from "./repairRules";

type Biz = { id: number; name: string };

/** A contact as a vendor is read: who, how to reach them, their tags. */
export type VendorContact = { id: number; name: string; email: string | null; phone: string | null; notes?: string | null; tags?: unknown };

/** A contact's tags, each whole, in lower case (his own tags, compared whole to a typed trade). Pure. */
const tagsOf = (c: VendorContact) => (Array.isArray(c.tags) ? (c.tags as unknown[]) : []).map((x) => String(x).trim().toLowerCase());

/** The vendors for a trade: his contacts tagged with it, else those tagged vendor. Pure. */
export function vendorsTagged(contacts: VendorContact[], category: RepairTrade | null): VendorContact[] {
  // parse-only: a contact's tags against the typed trade, whole
  const trade = category ? contacts.filter((c) => tagsOf(c).includes(category)) : [];
  // parse-only: a contact's tags, whole
  return trade.length ? trade : contacts.filter((c) => tagsOf(c).includes("vendor"));
}

/**
 * THE VENDOR HE NAMED (dispatch_repair with vendor): matched to his contacts as every person named is (personMatch.ts: their
 * number or email on file decides, else their whole name; several of the name, or one with another number or email, is
 * asked about); nobody of that name is saved to his contacts through the contact contract, tagged with the trade given or
 * the repair's own (with neither, as a vendor only, never a trade made up). No name given: none, and his vendors are listed.
 */
async function vendorFromArgs(businessId: number, contacts: VendorContact[], args: { vendor?: string; vendorPhone?: string; vendorEmail?: string; samePerson?: boolean }, category: RepairTrade | null, said: string): Promise<{ vendor: VendorContact | null; note: string } | { ask: string }> {
  const name = (args.vendor ?? "").trim();
  if (!name) return { vendor: null, note: "" };
  const { personOf } = await import("../../personMatch");
  const phone = (args.vendorPhone ?? "").trim(), email = (args.vendorEmail ?? "").trim();
  const who = await personOf(businessId, { name, ...(phone ? { phone } : {}), ...(email ? { email } : {}), ...(args.samePerson != null ? { samePerson: args.samePerson } : {}) }, said,
    { again: "dispatch_repair again", idField: "vendorId", tags: [category ?? "vendor"] });
  if ("ask" in who) return { ask: `${who.ask.split("Nothing was changed.").join("Nothing is drafted.")}` };
  const on = contacts.find((c) => c.id === who.id);
  if (!who.made && on) return { vendor: on, note: "" };
  const vendor: VendorContact = on ?? { id: who.id, name: who.name, phone: phone || null, email: email || null, tags: [category ?? "vendor"] };
  return { vendor, note: who.made ? (category ? `Saved ${name} to your contacts (#${who.id}), tagged ${category}.` : `Saved ${name} to your contacts (#${who.id}), tagged vendor: no trade was given for this repair.`) : "" };
}

/** The vendor's message and the tenant's "we're on it", both held. Pure. */
function buildDispatchDrafts(bizName: string, vendor: VendorContact, repair: RepairRecord): { vendor: HeldDraft | null; tenantAck: HeldDraft | null; whyNoVendorDraft?: string } {
  const at = where(repair);
  const urgent = repair.urgency === "emergency";
  const vendorChannel: "sms" | "email" | null = vendor.phone ? "sms" : vendor.email ? "email" : null;
  const vendorDraft: HeldDraft | null = vendorChannel ? {
    id: randomUUID(), kind: "dispatch_vendor",
    title: `Dispatch ${vendor.name}: ${repair.issue} at ${repair.propertyLabel}`,
    description: `${vendorChannel === "sms" ? "Text" : "Email"} ${vendor.name} ${theIssue(repair.issue)} at ${at} and ask them to schedule it.`,
    channel: vendorChannel, to: vendorChannel === "sms" ? (vendor.phone as string) : (vendor.email as string),
    body: `Hi ${vendor.name}, this is ${bizName}. We have a${urgent ? "n urgent" : ""} repair at ${at}: ${repairWords(repair)}. Could you take a look and let us know when you can come by?`,
    recipients: [{ id: vendor.id, name: vendor.name, email: vendor.email ?? "", ...(vendor.phone ? { phone: vendor.phone } : {}) }],
    held: true,
  } : null;
  const tenantAck: HeldDraft | null = repair.from ? {
    id: randomUUID(), kind: "tenant_ack",
    title: `Reply to the tenant: ${repair.issue} at ${repair.propertyLabel}`,
    description: `Text the tenant who reported ${theIssue(repair.issue)} that it is being handled.`,
    channel: "sms", to: repair.from,
    body: `Hi, this is ${bizName}. We got your message about ${theIssue(repair.issue)} at ${at}. We're on it, and someone will reach out to schedule the repair${urgent ? " as soon as possible" : ""}.`,
    recipients: [{ id: 0, name: "the tenant who reported it", email: "", phone: repair.from }],
    held: true,
  } : null;
  return { vendor: vendorDraft, tenantAck, ...(vendorDraft ? {} : { whyNoVendorDraft: `${vendor.name} has no phone or email on file, so there is nothing to draft to.` }) };
}

/**
 * THE DISPATCH (dispatch_repair): the vendor by contact #id, or named with a number or an email (saved to his
 * contacts, tagged with the trade); the vendor's message with the job's page in it and the tenant's "we're on it", both
 * HELD for his yes; the repair marked dispatched. With no vendor given, the vendors tagged for the trade are listed with
 * their #ids and nothing is drafted.
 */
export async function dispatchWork(biz: Biz, repair: RepairRecord, args: { vendorId?: number; vendor?: string; vendorPhone?: string; vendorEmail?: string; samePerson?: boolean; trade?: RepairTrade }, repairId: number, said = ""): Promise<string> {
  if (repair.status === "done") return `${theIssue(repair.issue)} at ${repair.propertyLabel} is marked done. Nothing is drafted.`;
  const category = args.trade ?? (repair.tradeUnsaid ? null : repair.category);
  const contacts = (await getCustomersByBusinessId(biz.id)) as VendorContact[];
  let vendor = args.vendorId != null ? contacts.find((c) => c.id === args.vendorId) ?? null : null;
  if (args.vendorId != null && !vendor) return `There is no contact #${args.vendorId}. Nothing is drafted.`;
  let savedNote = "";
  if (!vendor) {
    const given = await vendorFromArgs(biz.id, contacts, args, category, said);
    if ("ask" in given) return given.ask;
    if (given.vendor) { vendor = given.vendor; savedNote = given.note; }
  }
  if (!vendor) {
    const likely = vendorsTagged(contacts, category).filter((c) => c.id != null);
    if (likely.length) return [`Who goes for ${theIssue(repair.issue)} at ${repair.propertyLabel}? Nothing is drafted yet:`, ...likely.map((c) => `- #${c.id} ${c.name}${c.phone ? `, ${c.phone}` : c.email ? `, ${c.email}` : ""}`), "", forClaude(`dispatch_repair with repairId ${repairId} and vendorId (the one he picks) drafts it; if he did not say which, ask him.`)].join("\n");
    const reachable = contacts.filter((c) => c.id != null && [c.phone, c.email].some(Boolean));
    return [
      category ? `None of your contacts is tagged ${category} or vendor, so I have not picked anyone. Nothing is drafted yet.` : `No trade was given for this repair and none of your contacts is tagged vendor, so I have not picked anyone. Nothing is drafted yet.`,
      ...(reachable.length ? [`The contacts on file. If one is plainly the ${category ?? "right"} vendor by its name, pass its vendorId; if none is, ask the owner who they use:`, ...reachable.map((c) => `- #${c.id} ${c.name}${c.phone ? `, ${c.phone}` : c.email ? `, ${c.email}` : ""}`)] : [`There is no contact with a number or an email on file. Ask the owner who they use (name and number or email).`]),
      forClaude(`when he names the vendor with a number or an email, dispatch_repair with repairId ${repairId}, vendor (the name) and vendorPhone or vendorEmail saves the contact and drafts it in one call.`),
    ].join("\n");
  }
  const { vendor: vendorDraft, tenantAck, whyNoVendorDraft } = buildDispatchDrafts(biz.name, vendor, repair);
  if (!vendorDraft) return `${whyNoVendorDraft} Give me a number or an email for ${vendor.name} and I'll draft it.`;
  // The vendor's own page for this job goes in the message; a failure throws before anything is held.
  const page = await (await import("./vendorJob")).ensureVendorPage(biz.id, repair.taskId, vendor.id);
  if (page) vendorDraft.body += ` The job, and where to update us: ${page.url}`;
  const drafts = [vendorDraft, ...(tenantAck ? [tenantAck] : [])];
  await holdOnTask(biz.id, repair.taskId, drafts, heldDraftsBlock(drafts, "Dispatch drafted", await zoneOf(biz.id)));
  await setRepairStatus(biz.id, repair.taskId, "dispatched");
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `📨 Drafted the dispatch to ${vendor.name} for ${theIssue(repair.issue)} at ${repair.propertyLabel}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: repair.taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return [
    ...(savedNote ? [savedNote, ""] : []),
    `Drafted the dispatch for ${theIssue(repair.issue)} at ${repair.propertyLabel}${repair.unit ? `, ${unitWords(repair.unit)}` : ""}${repair.urgency === "emergency" ? " (urgent)" : ""}, held for your yes.`,
    "",
    `**To ${vendor.name}** (${vendorDraft.channel === "sms" ? `text ${vendorDraft.to}` : vendorDraft.to}):`,
    `"${vendorDraft.body}"`,
    ...(tenantAck ? ["", `**To the tenant who reported it** (text ${tenantAck.to}):`, `"${tenantAck.body}"`] : ["", "No message to the tenant is drafted: there is no number for them on this repair."]),
    "",
    `Nothing has been sent. ${tenantAck ? "Both are" : "It is"} held with the repair on your list. ${tenantAck ? "They wait" : "It waits"} for your yes, here in chat or under Waiting for you on Today.`,
  ].join("\n");
}

/**
 * A HELD DISPATCH DRAFTED AGAIN AFTER A CORRECTION: every vendor message on this repair not yet sent, and the tenant's held
 * with it, retired (superseded, never sent), and drafted again from the repair as it now reads, to the same vendor by the
 * same channel, held. Null when nothing of a dispatch waits.
 */
export async function redraftHeldDispatch(biz: Biz, repair: RepairRecord): Promise<{ vendor: HeldDraft; tenantAck: HeldDraft | null } | null> {
  const waiting = await heldRowsOf(biz.id, { taskIds: [repair.taskId], status: ["held"] });
  const byRound = new Map<string, HeldDraft[]>();
  for (const r of waiting) byRound.set(r.round, [...(byRound.get(r.round) ?? []), r.draft]);
  const dispatchRounds = Array.from(byRound.values()).filter((b) => b.some((d) => d.kind === "dispatch_vendor"));
  if (!dispatchRounds.length) return null;
  const retired = dispatchRounds.flat().filter((d) => d.kind === "dispatch_vendor" || d.kind === "tenant_ack");
  const last = dispatchRounds[dispatchRounds.length - 1];
  const old = [...last].reverse().find((d) => d.kind === "dispatch_vendor")!;
  const r = old.recipients[0];
  const vendor: VendorContact = { id: r?.id ?? 0, name: r?.name || old.to, phone: old.channel === "sms" ? old.to : null, email: old.channel === "email" ? old.to : null };
  const built = buildDispatchDrafts(biz.name, vendor, repair);
  if (!built.vendor) return null;
  const page = vendor.id ? await (await import("./vendorJob")).ensureVendorPage(biz.id, repair.taskId, vendor.id) : null;
  if (page) built.vendor.body += ` The job, and where to update us: ${page.url}`;
  const tenantAck = last.some((d) => d.kind === "tenant_ack") ? built.tenantAck : null;
  await markResolved(biz.id, retired.map((d) => d.id), "superseded");
  await appendToRepair(biz.id, repair.taskId, "Withdrawn, not sent: the repair was corrected, so it is drafted again below.");
  const again = [built.vendor, ...(tenantAck ? [tenantAck] : [])];
  await holdOnTask(biz.id, repair.taskId, again, heldDraftsBlock(again, "Dispatch drafted again after a correction", await zoneOf(biz.id)));
  return { vendor: built.vendor, tenantAck };
}

/** A held text to the tenant who reported it, or null when there is no number to text. Pure. */
export function tenantDraft(repair: RepairRecord, body: string, what: string, afterClose = false): HeldDraft | null {
  if (!repair.from) return null;
  return {
    ...(afterClose ? { afterClose: true } : {}),
    id: randomUUID(), kind: "tenant_ack",
    title: `Tell the tenant: ${what}, ${theIssue(repair.issue)} at ${repair.propertyLabel}`,
    description: `Text the tenant who reported ${theIssue(repair.issue)} that it is ${what}.`,
    channel: "sms", to: repair.from, body,
    recipients: [{ id: 0, name: "the tenant who reported it", email: "", phone: repair.from }],
    held: true,
  };
}

/** The message to the tenant when a repair is closed: drafted once, held. Null when there is nobody to text or it was drafted. */
export async function draftDoneMessage(biz: Biz, repair: RepairRecord): Promise<HeldDraft | null> {
  const hit = await repairTaskRow(biz.id, repair.taskId);
  if (!hit) return null;
  const facts = factsOf(hit.row);
  if (facts.told?.done) return null;
  const d = tenantDraft(repair, `Hi, this is ${biz.name}. The ${repair.issue} at ${where(repair)} has been taken care of. If anything is still not right, reply here and we will look again.`, "done", true);
  if (!d) return null;
  // Written only on the version read: a vendor's invoice saved in between is not erased, two closes draft one message.
  const w = await saveRepair(biz.id, hit.row, { ...facts, told: { ...facts.told, done: new Date().toISOString() } }, { op: "told" });
  if (!w.ok) return null;
  await holdOnTask(biz.id, repair.taskId, [d], heldDraftsBlock([d], "Message to the tenant drafted", await zoneOf(biz.id)));
  return d;
}

/**
 * The message to the tenant for the day the repair is scheduled for (kept on the repair by its op update), drafted once for
 * that day and held; a day moved after one was drafted gets a new one ("is now scheduled for"). The day it was drafted for
 * is kept on the repair's facts. Null when there is nobody to text, no day, or one was drafted for this day already.
 */
export async function draftScheduledMessage(biz: Biz & { timezone?: string | null }, repair: RepairRecord): Promise<HeldDraft | null> {
  const hit = await repairTaskRow(biz.id, repair.taskId);
  if (!hit) return null;
  const facts = factsOf(hit.row);
  const day = facts.scheduledFor;
  if (!day || facts.told?.scheduledFor === day) return null;
  const movedDay = !!facts.told?.scheduled;
  const tz = biz.timezone || await zoneOf(biz.id);
  const d = tenantDraft(repair, `Hi, this is ${biz.name}. The ${repair.issue} at ${where(repair)} is ${movedDay ? "now " : ""}scheduled for ${sayDay(day, tz)}${facts.vendorName ? ` with ${facts.vendorName}` : ""}. We will let you know when it is done.`, "scheduled");
  if (!d) return null;
  // Written only on the version read: a vendor's update saved in between is not erased, two calls draft one message.
  const w = await saveRepair(biz.id, hit.row, { ...facts, told: { ...facts.told, scheduled: new Date().toISOString(), scheduledFor: day } }, { op: "told" });
  if (!w.ok) return null;
  await holdOnTask(biz.id, repair.taskId, [d], heldDraftsBlock([d], "Message to the tenant drafted", await zoneOf(biz.id)));
  return d;
}

/** THE VENDOR'S PAGE for one open repair (vendor_link): made once, its link returned. Nothing is sent. */
export async function vendorLinkWork(biz: { id: number }, repair: RepairRecord): Promise<string> {
  if (repair.status === "done") return `${theIssue(repair.issue)} at ${repair.propertyLabel} is marked done, so no vendor page is made for it.`;
  const page = await (await import("./vendorJob")).ensureVendorPage(biz.id, repair.taskId);
  if (!page) return "I could not make the page just now. Try again in a moment.";
  return [
    `The vendor's page for ${theIssue(repair.issue)} at ${repair.propertyLabel}: ${page.url}`,
    `It shows the address, the problem, the photos and who to call, and the vendor can press on my way, done, add a photo or add an invoice. Each update lands on the repair and reaches you. No login; anyone holding the link can open it, so send it only to the vendor. Nothing was sent.`,
  ].join("\n");
}
