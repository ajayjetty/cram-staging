/**
 * WHAT MAY BE DONE TO A REPAIR, A REPEAT JOB AND HIS REPAIR APPROVAL LIMIT, DECLARED ON THEIR DESCRIPTIONS (the repair tools
 * rebuilt on the descriptions, 10-18). Each op is an OpSpec with its own behaviour (`run`), run by change_record on the
 * record found by its #id (none for an op that makes one), the patch checked by the op's typed form first. Every write goes
 * through the record's own store (repairStore.ts composes the repair's with its task), logged there once, all of one call in
 * one change set.
 *
 * Messages to a vendor or a tenant and the vendor's page are real work kept as it was (repairRealWork.ts), each its own
 * capability since step 4 (capabilities/propertyManagement.ts: dispatch_repair, vendor_link, repair_tenant_text), handed
 * the repair by its #id through the functions at the end of this file. Nothing here sends.
 */
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { formBut, neededFields, saidFields } from "../../../entities/saidFields";
import { writtenSaid } from "../../../entities/writtenSaid";
import { PERSON, personOf, type Person } from "../../../personMatch";
import { unitKey } from "../units";
import { getBusinessById, getBusinessDocumentRows, getCustomersByBusinessId, insertFeedItem } from "../../../db";
import { createTask, writeTask, completeTask, taskById } from "../../../taskStore";
import { inOneTransaction } from "../../../tenant";
import { contactsRead, logContactsNotRead } from "../../../contactsRead";
import { agentTypeFor } from "../../../../shared/workOwners";
import { namePossessive } from "../../../../shared/possessive";
import { backgroundWriteFailed } from "../../../notRead";
import { forClaude } from "../../../whichOne";
import { REPAIR } from "./repair";
import { REPEAT_JOB } from "./repeatJob";
import type { RepairTrade } from "./vocabularies";
import { stampIn, zoneOf } from "../zone";
import { appendToRepair, cameInWords, repairOf, repairTitle, type RepairRecord } from "../tenantOps";
import { factsOf, insertRepairTask, repairTaskRow, repairTaskRows, saveRepair, setRepairStatus, type RepairFacts, type RepairRow } from "../repairStore";
import { approvalLimitFor, MAX_LIMIT, saveRepairLimit } from "../repairLimit";
import { readOwnerFile } from "../ownerStore";
import { standingTenancies } from "../tenancyStore";
import { contactOf, unitWords, type ContactRow } from "../repairTenant";
import { theIssue } from "../repairWords";
import {
  addMonths, approvalLimit, costWords, everySaid, needsHisYes, ownerStillAsked, paidOwnerLine, paidSince, paidUnapprovedLine,
  sayDay, todayIn, usd, where,
} from "../repairRules";
import { dispatchWork, draftDoneMessage, draftScheduledMessage, redraftHeldDispatch, vendorLinkWork, vendorsTagged, type VendorContact } from "../repairRealWork";
import { safeZone } from "../../../timezone";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });
type Biz = { id: number; name: string; timezone: string };

async function bizOf(businessId: number): Promise<Biz> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; timezone?: string | null } | undefined;
  if (!b) refuse("Your account could not be read just now. Nothing was changed.");
  return { id: b!.id, name: b!.name, timezone: safeZone(b!.timezone) };
}

/** The repair row found by its #id, with its task and where it stands; refused when it is gone. */
async function repairHere(businessId: number, row: RecordRow | null): Promise<{ repair: RepairRecord; row: RepairRow; task: { id: number; title: string } }> {
  const hit = row ? await repairTaskRow(businessId, Number(row.fields.taskId)) : null;
  if (!hit) refuse("That repair is not on file. Nothing was changed.");
  return { repair: repairOf(hit!.task, hit!.row, hit!.held), row: hit!.row, task: hit!.task };
}

/** The repair as the doors hand it out, read again after a write. */
async function repairRowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const { REPAIR_STORE } = await import("./index");
  const p = await REPAIR_STORE.get(businessId, id);
  return p ? rowOfProjection(REPAIR, p) : fallback;
}

/** The op's words as the doors' Applied: the repair before and after, the fields that moved. */
async function appliedOn(businessId: number, before: RecordRow, fields: string[], said: string): Promise<Applied> {
  const after = await repairRowNow(businessId, before.id, before);
  return { before, after, changed: fields.map((f) => ({ field: f, before: String(before.fields[f] ?? ""), after: String(after.fields[f] ?? "") })), said };
}

/**
 * WHO GOES, for THIS job: his contacts tagged with the trade, or with vendor, each with its #id; none is picked, none made
 * up. With no trade given none is assumed. Pure.
 */
function whoGoes(repairId: number, category: RepairTrade | null, contacts: VendorContact[]): string[] {
  const row = (c: VendorContact) => `- #${c.id} ${c.name}${c.phone ? `, ${c.phone}` : c.email ? `, ${c.email}` : ""}`;
  const next = forClaude(`dispatch_repair with repairId ${repairId} and vendorId (the one he picks) drafts the dispatch for him to read, held for his yes; with his vendor named with a number or an email, dispatch_repair with vendor and vendorPhone or vendorEmail. If he did not say who, ask him.`);
  const tagged = vendorsTagged(contacts, category).filter((c) => c.id != null);
  if (tagged.length) return [`Who goes? ${category ? `Your contacts tagged ${category} or vendor` : "No trade was given, so none is assumed. Your contacts tagged vendor"}:`, ...tagged.map(row), "Nothing is drafted or sent yet.", "", next];
  return [`Who goes? None of your contacts is tagged ${category ?? "vendor"}${category ? " or vendor" : ""}, so I have not picked anyone, and I will not make one up. Who do you use? Nothing is drafted until a vendor is named.`, "", next];
}

// ── A repair logged from his words ───────────────────────────────────────────────

/** The facts a repair he logs takes: the repair's create form (its contract), but what the log works out from the file. */
const SET_BY_LOG = {
  taskId: "the repair's task is made with it",
  propertyLabel: "the building's address as it is on file",
  tenantName: "the tenant's name as it is on file (tenancyId)",
  fromPhone: "the tenant's number as it is on their contact",
};
const R = REPAIR as unknown as EntityContract;
const LOG_FIELDS = formBut(R.createShape, SET_BY_LOG);
/** What he said of a repair he logs, fact by fact (provenance, every fact but its links): one passed and not stated, or guessed, is asked back, not kept. */
const LOG_SAID = saidFields(R, LOG_FIELDS);
const LOG_PROVENANCE = provenanceForm([[R, LOG_SAID]]);
const LOG_FORM = {
  another: z.boolean().optional().describe("true ONLY when he says this is another repair, not the open one of the same trade at the same building and unit that was named back to him."),
  ...LOG_PROVENANCE.shape,
};
/** How a repair he logs came in: never the app's own ways (a tenant's text, a repeat job, a unit's turn). */
const APP_OWN_VIAS = ["tenant_text", "repeat_job", "turn"];

/**
 * A REPAIR HE TELLS US ABOUT (op log): for a tenant by their #id (the building and their unit are the file's), or nobody's
 * at a building by its #id. Writes the same rows a texted request writes: a task on his list and the repair's typed row,
 * both or neither. Nothing is sent; who could go is listed from his contacts' tags, never made up.
 */
async function logRepair(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { PROPERTY_STORE, REPAIR_STORE } = await import("./index");
  // Only the facts he said are kept; what the repair cannot be logged without, guessed or not said, is asked first.
  const { patch, asked } = gateSaid(LOG_PROVENANCE, rawPatch, neededFields(R, LOG_SAID), "change_record op update on the repair with that fact, and the fact named in stated, keeps it.");
  const via = typeof patch.via === "string" ? patch.via : null;
  if (via && APP_OWN_VIAS.indexOf(via) >= 0) refuse(`${via.split("_").join(" ")} is how the app itself opens a repair, not how one reaches you. Say how it came in: call, email, in_person, text, voicemail, building or other. Nothing was logged.`);
  const tenancyId = typeof patch.tenancyId === "number" ? patch.tenancyId : null;
  const propertyId = typeof patch.propertyId === "number" ? patch.propertyId : null;
  if (tenancyId == null && propertyId == null) refuse(`Whose repair, or at which building? Nothing was logged.\n\n${forClaude("pass tenancyId (the tenant's #id) or, for a repair that is nobody's (a lobby, a roof, an empty unit), propertyId (the building's #id).")}`);
  const notes: string[] = [];
  let building: { id: number; address: string };
  let tenant: { id: number; name: string; unit: string | null; phone: string | null } | null = null;
  let contacts: ContactRow[] = [];
  try { contacts = await contactsRead<ContactRow>(businessId); } catch (e) { logContactsNotRead("log a repair", businessId, e); }
  if (tenancyId != null) {
    const standing = await standingTenancies(businessId);
    const t = [...standing.current, ...standing.future].find((x) => x.id === tenancyId);
    if (!t) refuse(`There is no tenant #${tenancyId} in place or about to move in. Nothing was logged.`);
    const p = await PROPERTY_STORE.get(businessId, t!.propertyId);
    if (!p) refuse(`${namePossessive(t!.tenantName)} building is no longer on file, so I cannot say where the repair is. Nothing was logged.`);
    building = { id: p!.id, address: String(p!.facts.address ?? p!.label) };
    tenant = { id: t!.id, name: t!.tenantName, unit: t!.unit ?? null, phone: contactOf(t!, contacts)?.phone?.trim() || null };
    if (typeof patch.unit === "string" && patch.unit.trim() && patch.unit.trim() !== (t!.unit ?? "")) notes.push(`On file ${t!.tenantName} is in ${t!.unit ? unitWords(t!.unit) : "no unit"}, not ${patch.unit.trim()}; the repair is logged where the file has them.`);
    if (propertyId != null && propertyId !== t!.propertyId) notes.push(`On file ${t!.tenantName} is at ${building.address}, not building #${propertyId}; the repair is logged where the file has them.`);
  } else {
    const p = await PROPERTY_STORE.get(businessId, propertyId!);
    if (!p) refuse(`There is no building #${propertyId}. Nothing was logged.`);
    building = { id: p!.id, address: String(p!.facts.address ?? p!.label) };
  }
  const urgency = typeof patch.urgency === "string" ? (patch.urgency as "emergency" | "routine") : null;
  const trade = (patch.trade as RepairTrade | undefined) ?? null;
  const issue = String(patch.issue).trim();
  const unit = tenant ? tenant.unit : typeof patch.unit === "string" && patch.unit.trim() ? patch.unit.trim() : null;
  // THE SAME REPAIR TWICE (typed, never by its words): one still open at this building and unit, of the same trade, is asked
  // about before a second is logged; he says it is another (another) and it is.
  if (rawPatch.another !== true) {
    const same = (await repairTaskRows(businessId, { propertyId: [building.id] })).map(({ task, row, held }) => ({ r: repairOf(task, row, held), row }))
      .filter(({ r, row }) => r.status !== "done" && unitKey(row.unit) === unitKey(unit) && (row.trade ?? null) === trade);
    if (same.length) refuse([`${same.length === 1 ? "A repair" : `${same.length} repairs`} of ${trade ? `the ${trade} trade` : "no trade"} ${same.length === 1 ? "is" : "are"} already open at ${building.address}${unit ? `, ${unitWords(unit)}` : ""}. Is this the same one? Nothing was logged.`,
      ...same.map(({ r, row }) => `- #${row.id} ${theIssue(r.issue)}, ${r.status}`), "",
      forClaude(`the same repair: op update on its #id records what he said now. Another one: op log again with another true.`)].join("\n"));
  }
  const details = typeof patch.details === "string" && patch.details.trim() ? patch.details : issue;
  const taskId = await insertRepairTask(businessId, { title: repairTitle(issue, building.address), description: "", priority: urgency === "emergency" ? "high" : null, instructions: null }, {
    propertyId: building.id, propertyLabel: building.address, unit, tenancyId: tenant?.id ?? null, tenantName: tenant?.name ?? null, fromPhone: tenant?.phone ?? null,
    via: via as never, reportedWhen: typeof patch.reportedWhen === "string" ? patch.reportedWhen : null, trade, urgency, issue, tenantWords: details,
  });
  const place = `${building.address}${unit ? `, ${unitWords(unit)}` : ""}`;
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `🔧 ${urgency === "emergency" ? "URGENT repair" : "Repair"} at ${place}, logged from what you said${tenant ? ` for ${tenant.name}` : ""}: "${details}"`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId },
  } as never).catch((e) => backgroundWriteFailed("repair logged feed line", e));
  const found = await REPAIR_STORE.find(businessId, { taskId: [taskId] });
  const made = Array.isArray(found) ? found[0] : undefined;
  if (!made) refuse("The repair could not be read back just now.");
  const after = rowOfProjection(REPAIR, made!);
  // WHAT IS ON FILE (rule 5): the repair as its store read it back after the write, never what was sent.
  const k = made!.facts as Record<string, unknown>;
  const keptUnit = typeof k.unit === "string" && k.unit.trim() ? k.unit : null;
  // rule4-ok: the place said in a line: its kept label, else the building's address; a line's words
  const keptPlace = `${String(k.propertyLabel ?? building.address)}${keptUnit ? `, ${unitWords(keptUnit)}` : ""}`;
  const cameIn = cameInWords({ via: k.via as never, unit: keptUnit });
  const said = [
    `Logged the repair: ${String(k.issue ?? "")} at ${keptPlace}${typeof k.tenantName === "string" && k.tenantName ? `, for ${k.tenantName}` : ", with no tenant on it"} (#${after.id}). ${[...(typeof k.trade === "string" ? [k.trade] : []), k.urgency === "emergency" ? "URGENT" : k.urgency === "routine" ? "routine" : "how urgent not said", `it came in ${cameIn}`, ...(typeof k.reportedWhen === "string" && k.reportedWhen ? [`reported ${k.reportedWhen}`] : [])].join(", ")}. It is open on your repair list.`,
    ...notes,
    tenant
      ? tenant.phone ? `${namePossessive(tenant.name)} number on file is ${tenant.phone}: a message to them is drafted to it and held for your yes, never sent by itself.` : `No phone number is on file for ${tenant.name}, so no message to them can be drafted yet. Give me their number (it goes on their contact) and the messages for this repair will be drafted to it.`
      : "No tenant is on this repair, so no message to a tenant is drafted for it.",
    "",
    ...whoGoes(after.id, trade, contacts as VendorContact[]),
    ...(asked ? ["", asked] : []),
  ].join("\n");
  return { before: EMPTY(after.label), after, changed: Object.keys(patch).filter((f) => REPAIR.fields[f]).map((f) => ({ field: f, after: String(after.fields[f] ?? "") })), said };
}

// ── What he says of a repair after it is logged ──────────────────────────────────

const UPDATE_FORM = {
  // The photos are rows of their own on the repair (repairFiles, step 6), no fact of its row: taken here, by their file #ids.
  photoFileIds: z.array(z.number().int().positive().describe("A photo's file #id.")).min(1).optional().describe("The file #ids of photos he sent."),
  vendor: PERSON.optional().describe("Who has it, named here and not given by vendorId: matched to his contacts by their email or number, else by their whole name (several, or one with another email or number, are asked about), or made a new contact."),
  limit: z.number().min(0).max(MAX_LIMIT).optional().describe("His own repair approval limit in dollars, when he sets it in the same breath as a quote (\"ask me over $2,000\"): set first; a quote recorded with it waits for his yes this once, as the limit was changed a moment ago."),
  approveQuote: z.boolean().optional().describe("true when he says yes to the quote."),
  ownerApproved: z.boolean().optional().describe("true or false when he says the building's owner approved or declined it, with or without a quote."),
};

/** The building's owner whose limit a quote is judged by, when the building has an owner with a limit on file. Throws when it cannot be read. */
async function ownerLimitOf(businessId: number, propertyId: number): Promise<{ contactId: number; name: string; limit: number } | null> {
  const { PROPERTY_STORE } = await import("./index");
  const p = await PROPERTY_STORE.get(businessId, propertyId);
  const ownerId = p?.facts.ownerContactId as number | null | undefined;
  if (ownerId == null) return null;
  const file = await readOwnerFile(businessId, ownerId);
  if (file.approvalOver == null) return null;
  const c = ((await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string }>).find((x) => x.id === ownerId);
  return c ? { contactId: c.id, name: c.name, limit: file.approvalOver } : null;
}

/**
 * WHAT HE SAID OF A REPAIR, RECORDED (op update; and the money said with a close): the repair itself corrected (what it is,
 * how urgent, the trade, how it came in, the unit, the tenant, when reported), who has it, the day (a held text to the
 * tenant for it), the quote judged by his limit and the building owner's, his yes, the owner's answer, a budget, the day
 * it must be done by, the cost, paid and its day, who bears it, and his photos and invoice by their file #ids. One change
 * through the repair's store, on the version read. Returns the lines to say and the repair as it now reads.
 */
async function recordOnRepair(biz: Biz, here: { repair: RepairRecord; row: RepairRow; task: { id: number } }, patch: Patch, said: string): Promise<{ lines: string[]; moved: string[] }> {
  const { repair, row, task } = here;
  const tz = biz.timezone;
  const facts: RepairFacts = factsOf(row);
  const now = new Date().toISOString();
  const did: string[] = [];
  const leftOut: string[] = [];
  const also: Record<string, unknown> = {};
  const moved: string[] = [];
  let retitled: string | null = null;
  let urgencyNow: "emergency" | "routine" | null = null;

  const issue = typeof patch.issue === "string" ? patch.issue.trim() : "";
  if (issue && issue !== repair.issue) {
    retitled = repairTitle(issue, repair.propertyLabel);
    did.push(`the repair now reads "${issue}" (it read "${repair.issue}")`);
    also.issue = issue; also.correctedIssue = issue;
    repair.issue = issue; repair.corrected = issue;
  }
  if (typeof patch.urgency === "string" && patch.urgency !== repair.urgency) {
    urgencyNow = patch.urgency as "emergency" | "routine";
    did.push(urgencyNow === "emergency" ? "marked an emergency" : "no longer marked an emergency");
    also.urgency = urgencyNow; repair.urgency = urgencyNow;
  }
  if (typeof patch.trade === "string" && patch.trade !== row.trade) { did.push(`the trade is now ${patch.trade} (it was ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ row.trade ?? "trade not on file"})`); also.trade = patch.trade; }
  if (typeof patch.via === "string" && patch.via !== row.via) {
    if (APP_OWN_VIAS.indexOf(patch.via) >= 0) leftOut.push(`how it came in (${patch.via.split("_").join(" ")} is the app's own)`);
    else { did.push(`it came in ${cameInWords({ via: patch.via as never, unit: repair.unit })} (it said ${cameInWords(repair)})`); also.via = patch.via; }
  }
  if (typeof patch.reportedWhen === "string" && patch.reportedWhen.trim() && patch.reportedWhen.trim() !== (row.reportedWhen ?? "")) { did.push(`reported ${patch.reportedWhen.trim()}`); also.reportedWhen = patch.reportedWhen.trim(); }

  // The tenant, by #id, in this building: their name and their number on file follow, their unit unless he gave one.
  const tenancyId = typeof patch.tenancyId === "number" ? patch.tenancyId : null;
  if (tenancyId != null && tenancyId !== row.tenancyId) {
    const { TENANCY_STORE } = await import("./index");
    const t = await TENANCY_STORE.get(biz.id, tenancyId);
    if (!t) leftOut.push(`the tenant (no tenant #${tenancyId} on file)`);
    else if (t.facts.propertyId !== row.propertyId) leftOut.push(`the tenant (${t.label} is at another building; a repair there is another repair)`);
    else {
      also.tenancyId = tenancyId; also.tenantName = t.label;
      if (typeof patch.unit !== "string" && t.facts.unit) also.unit = t.facts.unit;
      if (row.via !== "tenant_text") {
        let contacts: ContactRow[] | null = null;
        try { contacts = await contactsRead<ContactRow>(biz.id); } catch (e) { logContactsNotRead("record on a repair", biz.id, e); }
        const phone = contacts ? contactOf({ customerId: (t.facts.tenantContactId as number | null) ?? null, tenantName: t.label }, contacts)?.phone?.trim() || null : row.fromPhone;
        also.fromPhone = phone; repair.from = phone ?? "";
      }
      did.push(`it is for ${t.label} now${row.tenantName ? ` (it was ${row.tenantName})` : ""}`);
      repair.tenancyId = tenancyId; repair.tenant = t.label;
    }
  }
  if (typeof patch.unit === "string" && patch.unit.trim() && patch.unit.trim() !== (row.unit ?? "")) also.unit = patch.unit.trim();
  if (also.unit !== undefined && also.unit !== row.unit) { did.push(`${unitWords(String(also.unit))} now${row.unit ? ` (it was ${unitWords(row.unit)})` : ""}`); repair.unit = String(also.unit); }

  let vendorMade: { id: number; name: string } | null = null;
  if (typeof patch.vendorId !== "number" && patch.vendor && typeof patch.vendor === "object") {
    const v = await personOf(biz.id, patch.vendor as Person, said, { again: "op update again", idField: "vendorId", ...(row.trade ? { tags: [row.trade] } : { tags: ["vendor"] }) });
    if ("ask" in v) refuse(v.ask);
    const who = v as { id: number; name: string; made: boolean };
    facts.vendorId = who.id; facts.vendorName = who.name; did.push(`${who.name} has it${who.made ? ` (added to your contacts, #${who.id})` : ""}`);
    if (who.made) vendorMade = { id: who.id, name: who.name };
  }
  if (typeof patch.vendorId === "number") {
    let contacts: Array<{ id: number; name: string }> | null = null;
    try { contacts = await contactsRead<{ id: number; name: string }>(biz.id); } catch (e) { logContactsNotRead("record on a repair", biz.id, e); }
    const v = contacts?.find((c) => c.id === patch.vendorId);
    if (v) { facts.vendorId = v.id; facts.vendorName = v.name; did.push(`${v.name} has it`); }
    else leftOut.push(contacts ? "the vendor (no contact with that id)" : "the vendor (your contacts could not be read just now)");
  }

  // The day it is scheduled for. The text telling the tenant is its own capability (repair_tenant_text, about scheduled),
  // drafted for THIS day once and held; a day changed after one was drafted gets a new one.
  const day = typeof patch.scheduledFor === "string" ? patch.scheduledFor : "";
  const tellOfDay = !!day && facts.told?.scheduledFor !== day && !!repair.from;
  if (day) {
    facts.scheduledFor = day;
    did.push(`scheduled for ${sayDay(day, tz)}`);
  }

  // The quote, judged by his limit and the building owner's: approved as recorded only within both, never on a limit
  // changed a moment ago in words, never on a limit that could not be read.
  // His limit said in the same breath: set first, so the quote is judged as the old rule judged it (a limit just changed in
  // words lets no quote through until it has stood a moment).
  if (typeof patch.limit === "number") {
    await saveRepairLimit(biz.id, patch.limit, "said", new Date(), said);
    did.push(`your repair approval limit is now ${usd(patch.limit)}`);
  }
  const { limit, own: ownSet, fresh, unknown } = await approvalLimitFor(biz.id, approvalLimit());
  const limitName = limit == null ? "" : ownSet ? `your ${usd(limit)} limit` : `the standard ${usd(limit)} limit`;
  let noLimitFact = false;
  let quoteDidAt: number | null = null;
  let approveDidAt: number | null = null;
  const quote = typeof patch.quote === "number" ? patch.quote : null;
  if (quote != null && !(facts.quote && Math.abs(facts.quote.amount - quote) < 0.005)) {
    const within = limit != null && quote <= limit;
    let ownerUnread = false;
    const owner = repair.propertyId ? await ownerLimitOf(biz.id, repair.propertyId).catch((e: unknown) => {
      ownerUnread = true;
      console.error(`[repair update] biz=${biz.id}: the building owner's limit could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    }) : null;
    const approved = within && !fresh && !unknown && !ownerUnread;
    facts.quote = { amount: quote, approved, at: now, ...(approved ? { approvedAt: now } : {}) };
    if (owner && quote > owner.limit) facts.quote.owner = { contactId: owner.contactId, name: owner.name, limit: owner.limit, status: "waiting" };
    quoteDidAt = did.length;
    const ownerToo = facts.quote.owner ? `, and it is over ${namePossessive(owner!.name)} ${usd(owner!.limit)} limit, so it waits for ${namePossessive(owner!.name)} approval too` : "";
    const ownerUnreadToo = ownerUnread && !(within && !fresh && !unknown) ? "; whether it is also over the building owner's limit could not be read just now" : "";
    if (limit == null && !unknown) noLimitFact = true;
    did.push(approved
      ? facts.quote.owner ? `quote ${usd(quote)}, within ${limitName} but over ${namePossessive(owner!.name)} ${usd(owner!.limit)} limit: it waits for ${namePossessive(owner!.name)} approval` : `quote ${usd(quote)}, within ${limitName}, so it is approved`
      : unknown ? `quote ${usd(quote)}, and I could not read your limit just now, so it waits for your yes${ownerToo}${ownerUnreadToo}`
        : limit == null ? `quote ${usd(quote)}: you have set no approval limit, so it waits for your yes${ownerToo}${ownerUnreadToo}`
          : `quote ${usd(quote)}, ${within && fresh ? `within ${limitName}, but that limit was changed a moment ago in words, so` : within ? `within ${limitName}, but the building owner's limit could not be read just now, so` : `over ${limitName}:`} it waits for your yes${ownerToo}${ownerUnreadToo}`);
  }

  // The building owner's answer by his word: on the quote while it waits on them, else on the repair itself.
  if (typeof patch.ownerApproved === "boolean") {
    const yes = patch.ownerApproved;
    const o = facts.quote?.owner;
    if (!o) { facts.ownerApproval = { status: yes ? "approved" : "declined", at: now }; did.push(`the building's owner ${yes ? "approved" : "declined"} it`); }
    else if (o.status !== "waiting") leftOut.push(`the owner's answer (${o.name} already ${o.status} it${o.by === "page" ? " on their own page" : ""}; a new quote asks them again)`);
    else { facts.quote = { ...facts.quote!, owner: { contactId: o.contactId, name: o.name, limit: o.limit, status: yes ? "approved" : "declined", at: now, by: "manager" } }; did.push(`${o.name} ${yes ? "approved" : "declined"} the ${usd(facts.quote.amount)} quote`); }
  }
  if (patch.approveQuote === true) {
    if (!facts.quote) leftOut.push("the approval (no quote is on this repair)");
    else if (!facts.quote.approved) {
      facts.quote = { ...facts.quote, approved: true, approvedAt: now };
      const o = facts.quote.owner;
      approveDidAt = did.length;
      did.push(o && o.status !== "approved" ? `the ${usd(facts.quote.amount)} quote has your yes; ${o.status === "declined" ? `${o.name} declined it, so it does not go ahead` : `it still waits for ${namePossessive(o.name)} approval`}` : `the ${usd(facts.quote.amount)} quote is approved`);
    }
  }
  if (typeof patch.budget === "number") { facts.budget = { amount: patch.budget, at: now }; did.push(`budget ${usd(patch.budget)}`); }
  if (typeof patch.finishBy === "string" && patch.finishBy) { facts.finishBy = patch.finishBy; did.push(`to be finished by ${sayDay(patch.finishBy, tz)}`); }

  const cost = typeof patch.cost === "number" ? patch.cost : null;
  if (cost != null) { facts.cost = { ...facts.cost, amount: cost, at: now, ...(facts.cost?.paid && !facts.cost.paidAt ? { paidAt: facts.cost.at } : {}) }; did.push(`cost ${usd(cost)}`); }
  // Paid, and the day: the day he gave (paidOn), or today when he gave none.
  const paidOn = typeof patch.paidOn === "string" && patch.paidOn ? patch.paidOn : null;
  const paid = patch.paid === true || paidOn != null ? { day: paidOn ?? todayIn(tz) } : null;
  if (paid) {
    if (!facts.cost) leftOut.push("paid (no cost is on this repair yet)");
    else { facts.cost = { ...facts.cost, paid: true, paidOn: paid.day, paidAt: now }; did.push(`paid ${sayDay(paid.day, tz)}`); }
  }
  // Paid since the quote: nobody is still waited for, so the quote's lines do not say it waits.
  if (facts.quote && paidSince(facts.quote, facts.cost)) {
    const o = facts.quote.owner;
    if (quoteDidAt != null && (!facts.quote.approved || (o && o.status !== "approved"))) did[quoteDidAt] = `quote ${usd(facts.quote.amount)}`;
    if (approveDidAt != null && o && o.status !== "approved") did[approveDidAt] = `the ${usd(facts.quote.amount)} quote has your yes; ${o.name}, the building's owner, ${o.status === "declined" ? "declined it" : "never approved it"}`;
  }
  if (typeof patch.nnn === "boolean") {
    if (!facts.cost) leftOut.push("who bears it (no cost is on this repair)");
    else { facts.cost = { ...facts.cost, nnn: patch.nnn }; did.push(patch.nnn ? "the tenants bear it (NNN)" : "not the tenants' to bear"); }
  }

  // His files by their #ids, only his own.
  const photoIds = Array.isArray(patch.photoFileIds) ? (patch.photoFileIds as number[]) : [];
  const invoice = typeof patch.invoiceFileId === "number" ? patch.invoiceFileId : null;
  const fileIds = [...photoIds, ...(invoice != null ? [invoice] : [])];
  if (fileIds.length) {
    const mine = new Set(((await getBusinessDocumentRows(biz.id)) as Array<{ id: number }>).map((d) => d.id));
    const photos = photoIds.filter((n) => mine.has(n));
    if (photos.length) { facts.photos = Array.from(new Set([...(facts.photos ?? []), ...photos])); did.push(`${photos.length} photo${photos.length === 1 ? "" : "s"} attached`); }
    if (invoice != null && mine.has(invoice)) { facts.cost = { ...(facts.cost ?? { amount: 0, at: now }), invoiceFileId: invoice }; did.push("the invoice attached"); }
    const strangers = fileIds.filter((n) => !mine.has(n));
    if (strangers.length) leftOut.push(`file ${strangers.join(", ")} (not one of your files)`);
  }

  if (!did.length) return { lines: [`Nothing was changed on the repair at ${where(repair)} (${repair.issue.trim()}).${leftOut.length ? ` I left out ${leftOut.join("; ")}.` : ""}`], moved };
  // One change through the repair's store, only if it is still as it was read (the vendor's and the owner's pages write it too).
  const w = await saveRepair(biz.id, row, facts, { op: "update", said, also });
  if (!w.ok) refuse(w.stale ? `The ${repair.issue} at ${repair.propertyLabel} was changed by someone else at the same moment (the vendor's page or the owner's), so nothing was recorded. Say it again.` : w.refused);
  if (w.ok) moved.push(...w.changed);
  if (retitled) await writeTask(biz.id, task.id, { title: retitled }, { op: "rename", said });
  if (urgencyNow) await writeTask(biz.id, task.id, { priority: urgencyNow === "emergency" ? "high" : null }, { op: "priority", said });
  await appendToRepair(biz.id, task.id, `${stampIn(tz, new Date(now))}: ${did.join("; ")}.`);
  const redrafted = retitled || urgencyNow ? await redraftHeldDispatch(biz, repair) : null;
  // WHAT IS ON FILE NOW (rule 5): the repair read back through its store after the write, never the facts worked out here
  // from what was sent; each field the write changed by its label and the value it holds now (writtenSaid), its files by
  // their rows, his limit as its store holds it.
  const backRow = (await repairTaskRow(biz.id, task.id))?.row ?? row;
  const kept = factsOf(backRow);
  const keptLimit = typeof patch.limit === "number" ? (await approvalLimitFor(biz.id, approvalLimit())).limit : null;
  const newPhotos = (kept.photos ?? []).filter((id) => (factsOf(row).photos ?? []).indexOf(id) < 0).length;
  const recorded = [
    ...(w.ok ? writtenSaid(REPAIR as unknown as EntityContract, w) : []),
    ...(keptLimit != null ? [`your repair approval limit ${usd(keptLimit)}`] : []),
    ...(newPhotos ? [`${newPhotos} photo${newPhotos === 1 ? "" : "s"} attached`] : []),
    ...(invoice != null && kept.cost?.invoiceFileId === invoice ? ["the invoice attached"] : []),
    ...(vendorMade ? [`${vendorMade.name} added to your contacts (#${vendorMade.id})`] : []),
  ];
  const moneySaid = cost != null || !!paid;
  const paidOver = moneySaid ? paidUnapprovedLine(kept, limit, unknown, ownSet) : null;
  const paidOwner = moneySaid ? paidOwnerLine(kept, !!paidOver) : null;
  const lines = [
    // rule4-ok: the issue as it stands: his correction when he made one, else as first said; the words now
    `Recorded on the repair at ${where(repair)} (${String(backRow.correctedIssue ?? backRow.issue ?? repair.issue).trim()}), on file now: ${recorded.join("; ") || "nothing new"}.`,
    ...(paidOver ? [paidOver] : []),
    ...(paidOwner ? [paidOwner] : []),
    ...(kept.quote?.owner?.status === "declined" && !paidSince(kept.quote, kept.cost)
      ? [`${kept.quote.owner.name} declined the ${usd(kept.quote.amount)} quote, so it does not go ahead. A quote at another figure asks them again; nothing has been told to the vendor.`]
      : kept.quote && needsHisYes(kept.quote, kept.cost)
        ? [kept.quote.owner && kept.quote.owner.status !== "approved" ? `It needs your yes and ${namePossessive(kept.quote.owner.name)}; nothing has been told to the vendor.` : `It needs your yes; nothing has been told to the vendor.\n\n${forClaude(`op update on this repair with approveQuote true lets it go ahead, on his yes.`)}`]
        : kept.quote?.owner && ownerStillAsked(kept.quote, kept.cost)
          ? [`It waits for ${kept.quote.owner.name}: their page shows it. Nothing has been told to the vendor.\n\n${forClaude(`op update on this repair with ownerApproved true or false records their answer when he gives it.`)}`]
          : []),
    ...(redrafted ? ["", `The dispatch held for ${redrafted.vendor.recipients[0]?.name ?? redrafted.vendor.to} said the old words, so it is drafted again with the correction, still held:`,
      `**To ${redrafted.vendor.recipients[0]?.name ?? redrafted.vendor.to}** (${redrafted.vendor.channel === "sms" ? `text ${redrafted.vendor.to}` : redrafted.vendor.to}):`, `"${redrafted.vendor.body}"`,
      ...(redrafted.tenantAck ? [`**To the tenant who reported it** (text ${redrafted.tenantAck.to}):`, `"${redrafted.tenantAck.body}"`] : []),
      // say-ok: held send waiting for his yes (outbound protection)
      `Nothing has been sent. Say "send it" when you want it to go.`] : []),
    ...(day && !repair.from ? ["There is no number for the tenant on this repair, so no message to them can be drafted."] : []),
    ...(tellOfDay ? ["", forClaude(`repair_tenant_text with repairId ${row.id} and about "scheduled" drafts the text telling the tenant the day, held for his yes.`)] : []),
    ...(leftOut.length ? [`I left out ${leftOut.join("; ")}.`] : []),
    ...(noLimitFact ? ["", forClaude("He has set no repair approval limit, so every quote waits for his yes. He can set one (change_record kind repairLimit op set) if he wants small quotes to go ahead; mention that once, in your own words.")] : []),
  ];
  return { lines, moved };
}

async function updateRepair(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const here = await repairHere(businessId, row);
  const out = await recordOnRepair(biz, here, patch, ctx.reason);
  return appliedOn(businessId, row!, out.moved, out.lines.join("\n"));
}

// ── Closing a repair ─────────────────────────────────────────────────────────────

/**
 * A REPAIR DONE (op close): the money he says with it recorded first (the same rules as op update), then marked done, the
 * tasks tied to it closed, a held text to the tenant that it is done. A done repair is not closed twice.
 */
async function closeRepair(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const here = await repairHere(businessId, row);
  const { repair } = here;
  if (repair.status === "done") refuse(`${theIssue(repair.issue)} at ${repair.propertyLabel} is already marked done. Nothing was changed.`);
  const money = Object.keys(patch).length ? await recordOnRepair(biz, here, patch, ctx.reason) : null;
  await setRepairStatus(businessId, repair.taskId, "done");
  const { closeTiedTasks, closedLine } = await import("../../../taskTies");
  const closedTasks = closedLine(await closeTiedTasks(businessId, "repair", repair.taskId, `the repair "${repair.issue}" was marked done`));
  // dash-ok: a record block starts with this mark; heldSend and brokerCheck split blocks on it
  await appendToRepair(businessId, repair.taskId, `Marked done by the owner in chat, ${stampIn(await zoneOf(businessId))}.`);
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `✅ Marked ${theIssue(repair.issue)} at ${repair.propertyLabel} done.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: repair.taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const left = (await repairTaskRows(businessId)).map(({ task, row: r, held }) => repairOf(task, r, held)).filter((r) => r.status !== "done" && r.taskId !== repair.taskId);
  // The text telling the tenant it is done is its own capability (repair_tenant_text, about done), drafted once and held.
  const told = repair.from && !factsOf(here.row).told?.done ? `\n\n${forClaude(`repair_tenant_text with repairId ${row!.id} and about "done" drafts the text telling the tenant it is done, held for his yes.`)}` : "";
  const now = factsOf((await repairTaskRow(businessId, repair.taskId))?.row ?? here.row).cost;
  const said = `${money ? `${money.lines.join("\n")}\n` : ""}${now && now.amount != null && now.amount > 0 ? `${costWords(now)}. ` : ""}Marked ${theIssue(repair.issue)} at ${repair.propertyLabel} done.${closedTasks ? ` ${closedTasks}` : ""}${left.length ? ` Still open: ${left.map((r) => `${theIssue(r.issue)} at ${r.propertyLabel}`).join("; ")}.` : " Nothing else is open at your properties."}${told}`;
  return appliedOn(businessId, row!, money?.moved ?? [], said);
}

// ── Real work, each its own capability (step 4): the dispatch, the vendor's page, the tenant told ─────────────

/** The repair a capability names by its #id, as the doors hand it out; refused (RefusedWrite) when it is not on file. */
async function repairById(businessId: number, repairId: number): Promise<RecordRow> {
  const { REPAIR_STORE } = await import("./index");
  const p = await REPAIR_STORE.get(businessId, repairId);
  if (!p) refuse(`There is no repair #${repairId}. Nothing is drafted.`);
  return rowOfProjection(REPAIR, p!);
}

/** A capability's run on one repair: the refusal of a record not on file said as its words, nothing done. */
async function onRepair(businessId: number, repairId: number, work: (row: RecordRow) => Promise<string>): Promise<string> {
  try { return await work(await repairById(businessId, repairId)); }
  catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
}

/** The dispatch of one repair (dispatch_repair): the vendor's message and the tenant's "we're on it", both HELD. */
export async function dispatchRepair(businessId: number, repairId: number, args: { vendorId?: number; vendor?: string; vendorPhone?: string; vendorEmail?: string; samePerson?: boolean; trade?: RepairTrade }, said: string): Promise<string> {
  return onRepair(businessId, repairId, async (row) => {
    const biz = await bizOf(businessId);
    const { repair } = await repairHere(businessId, row);
    // A repair he logged has the tenant's number as it is on file now.
    const withPhone = await (await import("../repairTenant")).withTenantPhone(businessId, repair);
    return dispatchWork(biz, withPhone, args, row.id, said);
  });
}

/** The vendor's private page for one repair (vendor_link): made once, its link returned, nothing sent. */
export async function repairVendorPage(businessId: number, repairId: number): Promise<string> {
  return onRepair(businessId, repairId, async (row) => vendorLinkWork({ id: businessId }, (await repairHere(businessId, row)).repair));
}

/**
 * THE TENANT TOLD (repair_tenant_text): the day it is scheduled for, or that it is done, texted to the tenant who reported
 * it, HELD for his yes; drafted once for each (the day it was drafted for, and done, are kept on the repair).
 */
export async function tellTenantOfRepair(businessId: number, repairId: number, about: "scheduled" | "done"): Promise<string> {
  return onRepair(businessId, repairId, async (row) => {
    const biz = await bizOf(businessId);
    const { repair, row: r } = await repairHere(businessId, row);
    const facts = factsOf(r);
    const whatOf = `${theIssue(repair.issue)} at ${repair.propertyLabel}`;
    if (!repair.from) return `There is no number for the tenant on ${whatOf}, so no message was drafted.`;
    if (about === "scheduled" && !facts.scheduledFor) return `${whatOf} has no day it is scheduled for on file, so no message was drafted.`;
    if (about === "done" && repair.status !== "done") return `${whatOf} is not marked done, so no message was drafted.`;
    const d = about === "scheduled" ? await draftScheduledMessage(biz, repair) : await draftDoneMessage(biz, repair);
    if (!d) return `The message telling the tenant ${about === "scheduled" ? `the day of ${whatOf} was drafted already for that day` : `${whatOf} is done was drafted already`}. Nothing new was drafted.`;
    // say-ok: held send waiting for his yes (outbound protection)
    return `**To the tenant who reported it** (text ${d.to}), held:\n"${d.body}"\nNothing has been sent. It waits for your yes, here in chat or under Waiting for you on Today.`;
  });
}

export const REPAIR_OPS: Record<string, OpSpec> = {
  log: {
    effect: "internal", creates: true, fields: LOG_FIELDS, form: LOG_FORM, notOnCard: ["stated", "inferred", "another"],
    describe: "log a repair he tells you about (a tenant called, emailed or told him; or nobody's: a lobby, a roof, an empty unit): the tenant by tenancyId (their building and unit are the file's), or the building by propertyId for one that is nobody's; issue in a few of his words, details as told, trade only when said or plain, urgency, how it came in; stated names each fact he said (one not named is asked back, not kept); one open of the same trade at the same building and unit is asked about first (another true logs a second); nothing is sent, and who could go is listed from his contacts",
    example: { say: "Lee Dental in suite 103 says their air conditioning stopped this morning", patch: { tenancyId: 14, issue: "air conditioning not working", details: "their air conditioning stopped working", trade: "hvac", urgency: "routine", via: "call", reportedWhen: "this morning", stated: ["issue", "details", "trade", "urgency", "via", "reportedWhen"] } },
    run: (biz, _row, patch, ctx) => logRepair(biz, patch, ctx),
  },
  update: {
    effect: "internal", correction: true, form: UPDATE_FORM,
    describe: "record what he says of a repair after it is logged: what it is corrected, urgency, trade, how it came in, unit, tenant, who has it (vendorId, or vendor: the person named), the day it is scheduled (the text telling the tenant is repair_tenant_text), the vendor's quote (judged by his limit and the building owner's; limit sets his own limit in the same call), approveQuote, ownerApproved, a budget, finishBy, the cost, paid and paidOn, nnn (the tenants bear it), photos and the invoice by their file #ids; a cost for a repair already done goes on it too",
    example: { say: "the plumber quoted $1,850 for the Alder leak, he is coming Thursday", patch: { quote: 1850, scheduledFor: "2026-10-22" } },
    run: updateRepair,
  },
  close: {
    effect: "internal", correction: true, patchOptional: true,
    describe: "mark it done, with what he says of it with that (the cost, paid and its day, who bears it; any fact of op update); the text telling the tenant it is done is repair_tenant_text",
    example: { say: "the lock is fixed, it cost $760, paid today, the owner bears it", patch: { cost: 760, paid: true, nnn: false } },
    run: closeRepair,
  },
};

// ── A repeat job ─────────────────────────────────────────────────────────────────

/** A repeat job's display title starts so (the title is never read). */
const REPEAT_TITLE_PREFIX = "Repeat job: ";
const DAY_MS = 86_400_000;

/** What he said of a repeat job, fact by fact (provenance): one passed and not stated, or guessed, is asked back, not kept. */
const RJ = REPEAT_JOB as unknown as EntityContract;
/** The facts a repeat job takes: its create form (its contract), but what the set-up works out. */
const SET_BY_SET_UP = {
  taskId: "the job's task is made with it",
  propertyLabel: "the building's address as it is on file",
  anchorDay: "the day of the month of the first day",
  nextOn: "the first day is startOn (else one interval from today); then the tick moves it on",
};
const REPEAT_FIELDS = formBut(RJ.createShape, SET_BY_SET_UP);
const REPEAT_SAID = saidFields(RJ, REPEAT_FIELDS);
const REPEAT_PROVENANCE = provenanceForm([[RJ, REPEAT_SAID]]);
const REPEAT_FORM = {
  everyMonths: z.number().int().min(1).max(120).optional().describe("When he says months or a year: 3 for every 3 months, 12 for every year; the same day of the month each time."),
  everyDays: z.number().int().min(1).max(3650).optional().describe("When he says days or weeks: 14 for every 2 weeks."),
  startOn: (REPEAT_JOB.createSchema.shape as Record<string, z.ZodTypeAny>).nextOn.optional().describe("The first day, YYYY-MM-DD, when he gives one; else one interval from today."),
  ...REPEAT_PROVENANCE.shape,
};

/**
 * A JOB THAT COMES ROUND ON A SCHEDULE (op set_up on a repeat job): the building by its #id, the job in his words, the
 * trade when said, how often (months on the same day, or days), the first day. Its task and its row are made together. On
 * its day the hourly tick opens it as a repair and moves the next day on.
 */
async function setUpRepeat(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { PROPERTY_STORE, REPEAT_JOB_STORE } = await import("./index");
  const { patch, asked } = gateSaid(REPEAT_PROVENANCE, rawPatch, neededFields(RJ, REPEAT_SAID), "change_record op set_up again with that fact named in stated keeps it.");
  const what = String(patch.what).trim();
  const propertyId = inputId(patch.propertyId, "propertyId");
  const p = await PROPERTY_STORE.get(businessId, propertyId);
  if (!p) refuse(`There is no building #${propertyId}. Nothing was set up.`);
  const address = String(p!.facts.address ?? p!.label);
  const everyMonths = typeof patch.everyMonths === "number" ? patch.everyMonths : undefined;
  const everyDays = everyMonths ? everyMonths * 30 : typeof patch.everyDays === "number" ? patch.everyDays : undefined;
  if (!everyDays) refuse(`How often is ${what}? Nothing was set up.${asked ? `\n\n${asked}` : ""}\n\n${forClaude("pass everyMonths when he says months or a year, everyDays when he says days or weeks.")}`);
  if (patch.everyMonths != null && patch.everyDays != null) refuse(`Every ${patch.everyMonths} months or every ${patch.everyDays} days? Say one. Nothing was set up.`);
  const tz = await zoneOf(businessId);
  const todayIso = todayInZone(tz);
  const next = typeof patch.startOn === "string" ? patch.startOn
    : everyMonths ? addMonths(todayIso, everyMonths, Number(todayIso.slice(8, 10)))
      : new Date(Date.now() + everyDays! * DAY_MS).toLocaleDateString("en-CA", { timeZone: tz });
  const anchorDay = everyMonths ? Number(next.slice(8, 10)) : undefined;
  const trade = typeof patch.trade === "string" ? patch.trade : undefined;
  const made = await inOneTransaction(businessId, async () => {
    const task = await createTask(businessId, {
      title: `${REPEAT_TITLE_PREFIX}${what} at ${address}`,
      description: `E${everySaid({ everyDays: everyDays!, everyMonths }).slice(1)}. Opened as a repair on its day, then the next day is moved on. Ending this repeat job ends it.`,
      status: "pending", recordKind: "repeatJob", propertyId,
    }, { said: ctx.reason });
    const w = await REPEAT_JOB_STORE.create(businessId, {
      taskId: task.id, what, propertyId, propertyLabel: address, ...(trade ? { trade } : {}),
      everyDays, nextOn: next, ...(everyMonths ? { everyMonths, anchorDay } : {}),
    }, { op: "set_up", said: ctx.reason });
    if (!w.ok) throw new RefusedWrite(w.refused);
    return w.after;
  });
  const after = rowOfProjection(REPEAT_JOB, made);
  // WHAT IS ON FILE (rule 5): the job as its store wrote it, never what was sent.
  const k = made.facts as Record<string, unknown>;
  const kMonths = typeof k.everyMonths === "number" ? k.everyMonths : undefined;
  const kAnchor = typeof k.anchorDay === "number" ? k.anchorDay : undefined;
  const kNext = String(k.nextOn);
  const said = `Set up: ${String(k.what)} at ${String(k.propertyLabel)}, ${everySaid({ everyDays: Number(k.everyDays), everyMonths: kMonths })}, first on ${sayDay(kNext, tz)}${kMonths && kAnchor ? `, then ${sayDay(addMonths(kNext, kMonths, kAnchor), tz)}` : ""}${kAnchor && kAnchor > 28 ? ` (a month with no ${kAnchor}th takes its last day)` : ""} (repeat job #${after.id}). On that day it goes on your repair list as an open repair.${asked ? `\n\n${asked}` : ""}`;
  return { before: EMPTY(after.label), after, changed: ["what", "everyDays", "nextOn"].map((f) => ({ field: f, after: String(after.fields[f] ?? "") })), said };
}

/** A repeat job ended (op end): its task closed, so it never comes round again; repairs it already opened stay. */
async function endRepeat(businessId: number, row: RecordRow | null, _patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  if (!row) refuse("Which repeat job? Nothing was changed.");
  const taskId = Number(row!.fields.taskId);
  const task = await taskById(businessId, taskId);
  if (!task || task.status === "done") refuse(`${String(row!.fields.what)} at ${String(row!.fields.propertyLabel)} has already ended. Nothing was changed.`);
  await completeTask(businessId, taskId, "owner", { trade: true });
  return { before: row!, after: row!, changed: [], said: `Stopped the repeat job: ${String(row!.fields.what)} at ${String(row!.fields.propertyLabel)}. It will not come round again. Repairs it already opened stay on your list.` };
}

export const REPEAT_JOB_OPS: Record<string, OpSpec> = {
  set_up: {
    effect: "internal", creates: true, fields: REPEAT_FIELDS, form: REPEAT_FORM, notOnCard: ["stated", "inferred"],
    describe: "a job that comes round on a schedule at a building (propertyId): what (his words), trade when said, everyMonths or everyDays, startOn; on its day it goes on the repair list as an open repair",
    example: { say: "change the filters at 2200 Alder every 3 months starting October 15", patch: { propertyId: 9, what: "change the filters", everyMonths: 3, startOn: "2026-10-15", stated: ["what", "everyMonths"] } },
    run: (biz, _row, patch, ctx) => setUpRepeat(biz, patch, ctx),
  },
  end: {
    effect: "internal", soft: true,
    describe: "end a repeat job: it stops coming round; the repairs it opened stay",
    example: { say: "stop the filter job at Alder" },
    run: endRepeat,
  },
};

// ── His repair approval limit ────────────────────────────────────────────────────

/** His own limit set (op set) or cleared back to the standard (op standard), said with what it does now. */
async function setLimit(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx, back: boolean): Promise<Applied> {
  if (!row || row.id !== businessId) refuse("That is not your account's limit. Nothing was changed.");
  const standard = approvalLimit();
  const after = "Quotes already recorded are as they were; for the next ten minutes a new quote waits for your yes whatever its size.";
  if (back) {
    await saveRepairLimit(businessId, null, "said", new Date(), ctx.reason);
    return { before: row!, after: row!, changed: [{ field: "limit", before: String(row!.fields.limit ?? ""), after: "" }],
      said: standard == null ? "Your own repair approval limit is cleared. No limit is set now, so every quote waits for your yes. Quotes already recorded are as they were." : `Your repair approval limit is back to the standard, ${usd(standard)}: a quote over it waits for your yes. ${after}` };
  }
  const n = Number(patch.limit);
  await saveRepairLimit(businessId, n, "said", new Date(), ctx.reason);
  return { before: row!, after: row!, changed: [{ field: "limit", before: String(row!.fields.limit ?? ""), after: String(n) }],
    said: n === 0 ? "Your repair approval limit is now $0: every quote waits for your yes. Quotes already recorded are as they were." : `Your repair approval limit is now ${usd(n)}: a quote over it waits for your yes. ${after}` };
}

export const REPAIR_LIMIT_OPS: Record<string, OpSpec> = {
  set: {
    effect: "internal", form: { limit: z.number().min(0).max(MAX_LIMIT).describe("His own limit in dollars: a quote over it waits for his yes (0: every quote waits).") },
    describe: "his own repair approval limit (targetId his account's #id): a quote over it waits for his yes",
    example: { say: "ask me before any repair over $2,000", patch: { limit: 2000 } },
    run: (biz, row, patch, ctx) => setLimit(biz, row, patch, ctx, false),
  },
  standard: {
    effect: "internal",
    describe: "his repair approval limit back to the standard (his own cleared)",
    example: { say: "go back to the standard repair limit" },
    run: (biz, row, patch, ctx) => setLimit(biz, row, patch, ctx, true),
  },
};

/** For the repair's door: whose task an id is, when the id passed is a repair's task and not the repair. */
export async function repairOfTask(businessId: number, id: number): Promise<string | null> {
  const hit = await repairTaskRow(businessId, id);
  return hit ? `[For you, not the owner: #${id} is the task on his list that carries repair #${hit.row.id} (${theIssue(hit.row.issue)} at ${hit.row.propertyLabel}). Pass #${hit.row.id} as targetId.]` : null;
}

