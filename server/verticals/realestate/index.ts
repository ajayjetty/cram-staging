/**
 * Real estate, as one object.
 *
 * This is the only file outside this folder that anything shared may import, and it is
 * imported by exactly one thing: server/verticals/registry.ts. Everything the product
 * needs from this trade is reachable through here, so adding the next trade is a line in
 * the registry rather than eleven edits scattered through shared code.
 *
 * Built entirely from what the broker described on the call. Nothing here was imagined.
 */
import { registerUploadWorkbookRoute } from "./uploadWorkbookRoute";
import { dealOpenWhere } from "./entities/deal";
import { optionalRead } from "../../notRead";
import { setDocumentKindWords } from "../../entities/horizontal/documentKindWords";
import { pluralFor, wordFor } from "./documentKinds";
import { registerSitePageRoutes } from "./sitePages";
import { dayIn } from "./leaseDay";
import { hasLetterTerms } from "../../../shared/dealWords";
import { lettersToFill } from "./loiWork";
import { REAL_ESTATE_DOORS } from "./records";
import type { VerticalModule } from "../types";
import { REAL_ESTATE } from "./package";
import { REAL_ESTATE_FILE_KINDS } from "./fileKinds";
import { importInstruction } from "./importInstruction";
import { dealsRouter } from "./router";
import { deliverablesRouter } from "./deliverablesRouter";
import { templatesRouter } from "./templatesRouter";
import { registerDeliverableRoutes } from "./public";
import { claimAttachment } from "./attachment";
import { REAL_ESTATE_CHECKED, realEstateGaps } from "./gaps";
import { realEstateRecent } from "./recent";
import { heldWork, returnWorkToOwner } from "./teamHolders";
import { intakeLine, type Intake } from "./listingIntake";
import { realEstateFocus } from "./focus";
import { applicationFromFields, describeApplication } from "./application";
import { leadName, leadTodayLine } from "./leadRules";
import { leadEndedOnToday } from "./entities/leadOps";
import { leadByTask, leadRows, type OpenLead } from "./leadStore";
import { exchangesByTask, exchangeTodayLine, type Exchange } from "./exchangeRules";
import { REAL_ESTATE_FLOWS } from "./flows";
import { followUpLine, followUpTick, followUpsOf, type FollowUpPlan } from "./followUpRules";
import { execMakeFlyer, execMakeFlyerFromFile } from "./flyerWork";
import { geocodeTick } from "./listingCoords";
import { stillTicker } from "../../_core/tickerLease";
import { repairTodayLine, repeatTick } from "./repairRules";
import { registerVendorJobRoutes } from "./vendorJob";
import { registerOwnerPageRoutes } from "./owners";
import { isRequirementSubjectKey } from "./clientSearch";
import { realEstateRecordLines } from "./recordLines";
import { listingsAboutFilesSent } from "./listingsTable";
import { afterCommit } from "../../tenant";
import { describeNewExport } from "./marketWork";
import { fireHeldById, skipHeldById } from "./approveSend";
import { heldRecords } from "./heldRecords";
import { handleTenantText, repairOf } from "./tenantOps";
import { repairRowsFor, type RepairRow } from "./repairStore";
import { byTask, heldRowsOf, waitingOf, type HeldRow } from "./heldSendStore";
import { appointmentMessagesHook } from "./appointmentHold";
import { brochureFacts, describeBrochure } from "./brochureRead";
import { registerInboundSmsHandler } from "../../twilioInbound";
import { forClaude } from "../../whichOne";
import { keptNoteIds } from "./tenantOps";
import { REAL_ESTATE_DESCRIBED, REAL_ESTATE_ENTITIES } from "./entities";
import { BROKER_CHECK_LISTING } from "./entities/brokerCheckListing";
import { REAL_ESTATE_CAPABILITIES, REAL_ESTATE_WIDENS } from "./capabilities";
import { REAL_ESTATE_SHEETS } from "./answersSheet";
import { dealOpen } from "./entities/deal";


/**
 * A lead row's name, from its task's typed ties (never its title, which he may rename; never JSON): the person it is for,
 * else the deal it is on (G3.5: the lead's task carries both, by #id with the name then).
 */
const leadNameOf = (task: object): string => {
  const t = task as { contactName?: string | null; dealTitle?: string | null };
  // rule4-ok: a task's name in a line: its contact's, else its deal's; a line's words
  return t.contactName || t.dealTitle || "This";
};

/**
 * This trade's routers, as a typed literal.
 *
 * Kept separate from the module object because tRPC's end-to-end types are structural:
 * the moment these are spread through a `Record<string, AnyRouter>` the client stops
 * seeing `trpc.deals` and every screen loses its types. The registry composes these
 * statically for that reason, which costs nothing and keeps the one touchpoint.
 */

/** A building of this business by its #id, read through its contract as the buildings' list reads it (none taken off), as the
 *  list's row; undefined when it is not on the list (the whole-account reads, 10-23: never the whole list to find one). */
async function buildingOnList(businessId: number, id: number): Promise<{ id: number; address?: string | null; name?: string | null } | undefined> {
  const { eq } = await import("drizzle-orm");
  const { properties } = await import("../../../drizzle/schema");
  const { rowsOf } = await import("../../entities/store");
  const { PROPERTY } = await import("./entities");
  return (await rowsOf<{ id: number; address?: string | null; name?: string | null }>(PROPERTY, businessId, {}, { where: [eq(properties.id, id)] })).find((p) => p.id === id);
}

/** A tenancy of this business by its #id, said as he reads it (the tenant with their unit, and the building; the realtor's
 *  #3551), for a task on it or waiting on its rent. Null when there is none. The tenancy and its building each read by #id through
 *  their contracts (the whole-account reads, 10-23: never every tenancy and every building). */
async function tenancyOfTask(businessId: number, tenancyId: number): Promise<{ id: number; on: string; propertyId: number | null } | null> {
  const { eq } = await import("drizzle-orm");
  const { tenancies, properties } = await import("../../../drizzle/schema");
  const { tenancyRows } = await import("./tenancyStore");
  const { rowsOf } = await import("../../entities/store");
  const { PROPERTY } = await import("./entities");
  const leases = (await tenancyRows(businessId, {}, { where: [eq(tenancies.id, tenancyId)] })) as Array<{ id: number; tenantName: string; unit: string | null; propertyId: number | null }>;
  const t = leases.find((x) => x.id === tenancyId);
  if (!t) return null;
  const places = t.propertyId == null ? [] : await rowsOf<{ id: number; address: string }>(PROPERTY, businessId, {}, { where: [eq(properties.id, t.propertyId)] });
  const where = places.find((p) => p.id === t.propertyId)?.address ?? null;
  const { sayUnit } = await import("./units");
  return { id: t.id, on: [`${t.tenantName}${t.unit ? ` (${sayUnit(t.unit)})` : ""}`, where].filter(Boolean).join(", "), propertyId: t.propertyId ?? null };
}

export const REAL_ESTATE_ROUTERS = {
  deals: dealsRouter,
  deliverables: deliverablesRouter,
  templates: templatesRouter,
};

// A document's kind in this trade's words on every card (entities/horizontal/documentKindWords.ts).
setDocumentKindWords(wordFor, pluralFor);

/** The document kinds that go attached as their PDF (public.ts surveyPdfForSend makes each). */
const REAL_ESTATE_PDF_KINDS: readonly string[] = ["loi", "form", "packet", "availability_survey"];

export const REAL_ESTATE_MODULE: VerticalModule = {
  id: "realestate",
  // The listing and the building, each one contract (entities/; entity contracts, 10-17).
  // The team member is horizontal (every business's kind, records/team.ts); a brokerage's entry stands over it (entities/teamDoor.ts).
  entities: [...REAL_ESTATE_ENTITIES],
  // A broker check's listings, a child of its task (step 6, 10-19; entities/brokerCheckListing.ts).
  described: [...REAL_ESTATE_DESCRIBED, BROKER_CHECK_LISTING],
  // Its real work, each declared once (capabilities/; step 4, 10-18), and what it adds to the horizontal flyer.
  capabilities: REAL_ESTATE_CAPABILITIES,
  widens: REAL_ESTATE_WIDENS,
  // Its suites and buildings in the schema sheet for query_sql (answersSheet.ts; migration 0097).
  answerSheets: REAL_ESTATE_SHEETS,
  // A client search is one of this trade's records, not a remembered fact: shared recall
  // leaves it to the search reader, so the card and the paragraph can never disagree.
  ownsNote: isRequirementSubjectKey,
  // Every open client search, in front of the model every turn, so "for him" and "back to
  // Ravi" resolve from the record and no detail already on file is ever asked for again.
  recordLines: realEstateRecordLines,
  aboutFilesSent: listingsAboutFilesSent,
  beingRead: async (businessId, uploadIds) => (await import("./marketReportReader")).beingReadForChat(businessId, uploadIds),
  // What this trade adds to each turn and its own record names and files (G3.15b: shared code no longer imports them).
  brainFacts: {
    openCount: async (businessId) => (await import("./brainFacts")).openRepairCount(businessId),
  },
  recordName: async (businessId, kind, id) => (await import("./brainFacts")).tradeRecordName(businessId, kind, id),
  headingRowFor: async (businessId, documentId) => (await import("./brainFacts")).headingRowOf(businessId, documentId),
  // A report whose rows are stored is answered from its rows (reportRows.ts).
  // A file whose listings are records of his is answered from them (reportRows.ts), whatever its format.
  inRecords: async (businessId, uploadIds) => (await import("./reportRows")).filesInListings(businessId, uploadIds),
  // What of the files sent was on file already, from the database (L68).
  filesMatched: async (businessId, uploadIds) => (await import("./reportRows")).filesMatched(businessId, uploadIds),
  taskOnDeal: async (businessId, dealId, task, tz) => (await import("./leadRules")).taskAsLeadStep(businessId, dealId, task, tz),
  dealOfTask: async (businessId, dealId) => {
    const d = await (await import("./deals")).getDeal(businessId, dealId);
    return d ? { id: d.id, title: d.title } : null;
  },
  tenancyOfTask: async (businessId, tenancyId) => tenancyOfTask(businessId, tenancyId),
  buildingOfTask: async (businessId, propertyId) => {
    const { PROPERTY_STORE } = await import("./entities");
    const p = await PROPERTY_STORE.get(businessId, propertyId);
    return p && p.facts.removedAt == null ? { id: p.id, address: String(p.facts.address ?? p.label) } : null;
  },
  searchOfTask: async (businessId, searchId) => {
    const { SEARCH_STORE } = await import("./entities");
    const { CONTACT_STORE } = await import("../../entities/horizontal");
    const s = await SEARCH_STORE.get(businessId, searchId);
    if (!s || s.facts.status === "archived") return null;
    const clientContactId = s.facts.clientContactId == null ? null : Number(s.facts.clientContactId);
    const c = clientContactId ? await CONTACT_STORE.get(businessId, clientContactId) : null;
    return { id: s.id, label: String(s.facts.label ?? s.label), clientContactId: c ? c.id : null, clientName: c ? String(c.facts.name ?? c.label) : null, dealId: s.facts.dealId == null ? null : Number(s.facts.dealId) };
  },
  // A DEAL'S OWN CLIENT SEARCH AND CLIENT, FOR A TASK ON IT (plan 11-02, S10): the search the deal is for (searches.dealId), and the deal's
  // client by the party its kind names (documentRecords.ts, the same reads a document on the deal takes).
  // THE CLIENT OF THE DEAL BY THE ONE RULE (documentRecords.ts clientOfDeal; the release gate's K7-2 5b and 5d, 11-02: a deal with three
  // tenants on it gave the task whichever one the party read found first); with none, no client is linked (rule 3: never a guess).
  dealLinksOfTask: async (businessId, dealId) => {
    const { clientOfDeal, documentRecords } = await import("./documentRecords");
    const r = await documentRecords(businessId, { dealId });
    const clientId = (await clientOfDeal(businessId, dealId)).contactId;
    const { CONTACT_STORE } = await import("../../entities/horizontal");
    const c = clientId != null ? await CONTACT_STORE.get(businessId, clientId) : null;
    return { searchId: r.searchId ?? null, clientContactId: c ? c.id : null, clientName: c ? String(c.facts.name ?? c.label) : null };
  },
  taskWaitsOn: async (businessId, kind, id) => {
    if (kind === "repair") {
      const r = (await (await import("./tenantOps")).listRepairRequests(businessId)).find((x) => x.taskId === id);
      if (!r) return { ask: `There is no repair #${id}. Nothing was filed.` };
      if (r.status === "done") return { ask: `The ${r.issue} repair at ${r.propertyLabel} is already done, so there is nothing for a task to wait on. Nothing was filed.` };
      const who = r.tenant ?? null;
      const { sayUnit } = await import("./units");
      // A bare unit is said as the rent tool says it ("unit 3"), never "(3)" (the test lane, 10-12).
      const on = [who ? `${who}${r.unit ? ` (${sayUnit(r.unit)})` : ""}` : r.unit ? sayUnit(r.unit) : null, r.propertyLabel].filter(Boolean).join(", ");
      return { said: `the repair "${r.issue}"`, on, ...(r.propertyId ? { propertyId: r.propertyId } : {}) };
    }
    const t = await tenancyOfTask(businessId, id);
    if (!t) return { ask: `There is no tenant #${id}. Nothing was filed.` };
    return { said: "the rent", on: t.on, tenancyId: t.id, ...(t.propertyId != null ? { propertyId: t.propertyId } : {}) };
  },
  // One broader tool per family on the brain's own path (Improvement 137, row 8).
  recordLabel: "Deal",
  package: REAL_ESTATE,

  // Read when asked, never when this object is made: records.ts and this module import each other through the trade's
  // files, and a value read at load could be the one not made yet (G3.13: the doors' entries went missing in a test run).
  get doors() { return REAL_ESTATE_DOORS; },
  /** Drafts held for the owner's yes (approveSend.ts), for the horizontal sent log. */
  heldSends: async (businessId: number) => {
    // Read strictly: a failed read is handed on, and the shared reader says the waiting list could not be read
    // (verticalModule.ts heldSendsFor). It used to answer "none held" (the desk, 10-10).
    const held = await heldRecords(businessId, true);
    return held.flatMap((h) => h.fire.map((d) => ({
      id: `${h.taskId}:${d.id}`, what: d.title, to: { name: d.recipients[0]?.name ?? d.to, detail: d.to }, at: h.at,
      // say-ok: held send waiting for his yes (outbound protection), on his sent log
      note: `${d.channel === "sms" ? "text" : "email"}; say "send it" and it goes`,
    })));
  },
  fireHeld: async (businessId: number, id: string, by?: number) => {
    const [task, ...rest] = id.split(":");
    return fireHeldById(businessId, Number(task), rest.join(":"), by);
  },
  /** Letters still waiting on the owner's values, for Waiting for you (New feature 32). */
  blanksToFill: (businessId: number) => lettersToFill(businessId),
  // make_flyer is every business's (server/capabilities/horizontal.ts); a brokerage's flyer prints its deal (flyerWork.ts), with
  // the inputs it widens make_flyer by (capabilities/index.ts REAL_ESTATE_WIDENS).
  // Nothing on file that he could mean: designed from his words, as for any business (Bug 371).
  // Which deal: Claude's dealId only (step 5, the owner's order 10-21); never the last turn's deal, never a name.
  // An emailed draft about a document opens that document as it goes (docWork.ts releaseOnSend).
  releaseOnSend: async (businessId, documentId, by, opts) => (await import("./docWork")).releaseOnSend(businessId, documentId, by, opts),
  // A filled form an emailed draft carries goes only with no blank left empty (docWork.ts blanksLeftOnSend, L104).
  blanksLeftOnSend: async (businessId, documentId) => (await import("./docWork")).blanksLeftOnSend(businessId, documentId),
  // A filled letter an emailed draft carries is made again first when out of date (loiWork.ts letterStale, the owner 10-24).
  // Only a listing of his own goes on his site (sitePages.ts notForSite, the one rule; tracker 21-25 W2).
  notOnSiteWhy: async (businessId, dealId) => {
    const deal = await (await import("./deals")).getDeal(businessId, dealId);
    if (!deal) return "that deal is not on file";
    return (await import("./sitePages")).notForSite(deal as never);
  },
  carriedStale: async (businessId, documentId) => (await import("./loiWork")).letterStale(businessId, documentId),
  // A send kept on a document job, held when its document is filed (2.7 G1): the one send path's hold.
  holdSendAfter: async (ctx, send, documentId) => (await import("./emailLetter")).holdSendAfter(ctx, send, documentId),
  // It goes as its PDF (public.ts surveyPdfForSend: a letter or form's own filled Word file, a packet, a survey); another kind as its link.
  pdfKinds: REAL_ESTATE_PDF_KINDS,
  // Every recipient on his own client's side of the document's deal (L172): docWork.ts ownSideOnly.
  ownSideOnly: async (businessId, documentId, contactIds) => (await import("./docWork")).ownSideOnly(businessId, documentId, contactIds),
  documentAttachment: async (businessId, documentId, opts) => {
    const { getDeliverablesByBusinessId } = await import("../../db");
    const doc = (await getDeliverablesByBusinessId(businessId)).find((d) => d.id === documentId) as { kind: string; title: string | null } | undefined;
    if (!doc || REAL_ESTATE_PDF_KINDS.indexOf(doc.kind) < 0) return "link"; // parse-only: membership in a typed list of our own document kinds
    const bytes = await (await import("./public")).surveyPdfForSend(businessId, documentId).catch((e) => optionalRead("surveyPdfForSend (an empty answer is used in its place)", e) ?? null);
    if (!bytes?.length) return null;
    // parse-only: characters a file name cannot hold
    const name = String(doc.title ?? "document").replace(/[\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 120) || "document";
    // A DRAFT TO HIS OWN CLIENT IS STAMPED DRAFT ON EVERY PAGE (L172): its blanks may still be empty; the file says it is a draft.
    if (opts?.draft) return { filename: `DRAFT - ${name}.pdf`, content: await (await import("./docWork")).stampedDraft(bytes) };
    return { filename: `${name}.pdf`, content: bytes };
  },
  // A document is also on the deal, client search and building the records it names tie it to (documentRecords.ts, L38).
  documentRecords: async (businessId, given) => (await import("./documentRecords")).documentRecords(businessId, given),
  // A draft is also on the deal, space, building and client search its links are tied to (documentRecords.ts, F7/10).
  draftRecords: async (businessId, given, rows) => (await import("./documentRecords")).draftRecords(businessId, given, rows),
  makeFlyer: async (biz, args, said) => {
    const id = (args as { dealId?: string }).dealId;
    if (id != null) return execMakeFlyer(biz, { note: args.note, dealId: String(id), mediaIds: args.mediaIds, look: args.look, leaveOff: args.leaveOff }, said);
    // No deal, and the figures of a file on file as Claude read them: printed from the file (the tester's #3574).
    if (args.facts != null) return execMakeFlyerFromFile(biz, { deal: args.about, note: args.note, mediaIds: args.mediaIds, look: args.look, facts: args.facts, leaveOff: args.leaveOff } as never, said);
    return null;
  },
  skipHeld: async (businessId: number, id: string) => {
    const [task, ...rest] = id.split(":");
    return skipHeldById(businessId, Number(task), rest.join(":"));
  },

  routers: REAL_ESTATE_ROUTERS,

  fileKinds: REAL_ESTATE_FILE_KINDS,
  importFileInstruction: importInstruction,

  /**
   * What is MISSING across the whole book (gaps.ts).
   *
   * The seam the cross-book reader uses. Shared code asks every module this question and
   * joins the answers with its own four horizontal ones; it never imports the finder and
   * never learns what a letter of intent is. Everything this trade contributes to
   * "what's waiting on me" goes through this one field.
   */
  // The trade's flows, with a sentence to try each (Improvements 110 and 112; flows.ts).
  flows: REAL_ESTATE_FLOWS,
  // A new chat's "start something new" (Improvement 127): the core flows, each a sentence that begins it.
  starts: [
    { label: "A new client search", say: "I have a new client looking for space" },
    { label: "Take on a listing", say: "I'm taking on a new listing" },
    { label: "Add a building and its tenant", say: "Add a building I manage and its tenant" },
  ],
  // Getting started: the brokerage's three quick wins (New feature 88; activation.ts).
  activation: async (businessId: number) => (await import("./activation")).realEstateWins(businessId),
  // The realtor's core flows, finished (New feature 93): a tenant client to a tour and a deal, a listing to a signing, a building's rent and repairs.
  coreFlows: async (businessId: number) => (await import("./activation")).realEstateCoreFlows(businessId),
  // The rent roll on the Connections screen (New feature 84; connections.ts).
  connections: async (businessId: number) => (await import("./connections")).realEstateConnections(businessId),
  gaps: realEstateGaps,
  gapsChecked: REAL_ESTATE_CHECKED,
  // A REPAIR'S ROW ON TODAY IS ONE PLAIN LINE, AND A ROW THAT ONLY HOLDS A MESSAGE IS NOT A TASK
  // (Bugs 230 and 231). A repair is this trade's record kept on a row: its detail is said as
  // the repairs list says it. Any other row with a message still waiting for his yes (a showing
  // confirmation, a rent reminder, a broker check) exists for that message alone, and is shown
  // once, under what waits for his yes.
  // A lead closes when the client signs or the lead is lost, never by a tick (the test lane's Flow 3, 10-14).
  doneRefused: (task) => task.recordKind === "lead"
    ? `${leadNameOf(task)} is a lead, so it was not ticked off: a lead closes when they sign or it is lost, and its deal with it.\n\n${forClaude(`ask him whether they signed or it is lost; change_record kind lead op record with that step records it.`)}`
    : null,
  // On Today, Done on a lead asks which, and records it through the lead's own op (the desk, 10-14; entities/leadOps.ts).
  doneAsks: (task) => task.recordKind === "lead"
    ? { question: "Did they sign, or is the lead lost?", choices: [{ key: "signed", label: "They signed" }, { key: "lost", label: "It is lost" }] }
    : null,
  doneAnswer: async (biz, task, choice, who) => {
    // The lead its task carries, read through its store by the task's #id (G3.5).
    const lead = await leadByTask(biz.id, task.id);
    if (!lead) return "That lead is no longer on file. Nothing was changed.";
    if (choice !== "signed" && choice !== "lost") return "Nothing was changed.";
    const said = await leadEndedOnToday(biz.id, lead, choice, choice === "signed" ? "They signed (on Today)." : "The lead is lost (on Today).", who);
    // HIS FIRST LINE SAYS WHAT HAPPENED, PLAINLY (the test lane's Flow 3, 10-15: the toast read "**Lead: Thorne Freight
    // (Abel Thorne)**", marks and all, and never said lost). From the lead's row as saved: its step and its task closed.
    const after = await leadByTask(biz.id, task.id);
    if (!(after && after.closed && after.step === choice)) return said;
    let dealUnread = false;
    const deal = choice === "lost" ? await (await import("./deals")).getDeal(biz.id, after.dealId).catch((e: unknown) => {
      console.error(`[lead] biz=${biz.id} deal #${after.dealId} could not be read: ${(e as Error)?.message ?? e}`);
      dealUnread = true;
      return null;
    }) : null;
    const head = choice === "signed" ? `${leadName(after)}: they signed, so the lead is closed.`
      : `${leadName(after)}: the lead is lost${dealUnread ? "; whether its deal is marked lost could not be read just now" : deal?.outcome === "lost" ? ", and its deal is marked lost" : ""}.`;
    return `${head}\n${said}`;
  },
  // The repairs' rows and the held messages' rows, read once for Today's rows (repairStore.ts, heldSendStore.ts): a
  // task is a repair when it has one, and holds a message when a held row is on it.
  todayContext: async (businessId) => ({ repairs: await repairRowsFor(businessId), held: byTask(await heldRowsOf(businessId)), intakes: await (await import("./listingIntake")).intakesByTask(businessId),
    // The leads and the follow-ups, read through their stores once, by their task's #id (G3.5 R1).
    leads: new Map((await leadRows(businessId)).map((l) => [l.taskId, l] as const)), followUps: new Map((await followUpsOf(businessId)).map((r) => [r.task.id, r.plan] as const)),
    // What moved between the parties on each deal, by its task's #id (G3.5 R3).
    exchanges: await exchangesByTask(businessId) }),
  todayRow: (task, nowMs, tz, ctx) => {
    try {
      const c = ctx as { repairs: Map<number, RepairRow>; held: Map<number, HeldRow[]> } | undefined;
      const row = c?.repairs.get(task.id);
      if (row) { const r = repairOf(task, row, c?.held.get(task.id)); return { line: repairTodayLine(r, r.facts, nowMs) }; }
      // A listing's list of what to collect from the owner: one line of what is still missing (New feature 68).
      // A client's follow-up after the close: what comes next (New feature 67).
      if (task.recordKind === "followUp") {
        const plan = (ctx as { followUps?: Map<number, FollowUpPlan> } | undefined)?.followUps?.get(task.id);
        if (plan) return { line: followUpLine(plan) };
      }
      // A lead: its step, the last touch, what is next (New feature 63), from its own rows (G3.5 R1).
      if (task.recordKind === "lead") {
        const lead = (ctx as { leads?: Map<number, OpenLead> } | undefined)?.leads?.get(task.id);
        if (lead) return { line: leadTodayLine(lead, dayIn(tz, new Date(nowMs))) };
      }
      // What someone on a deal still owes (New feature 74).
      // From its own rows (G3.5 R3: read once for Today in todayContext, by its task's id).
      if (task.recordKind === "exchange") {
        const line = exchangeTodayLine((ctx as { exchanges?: Map<number, Exchange> } | undefined)?.exchanges?.get(task.id), dayIn(tz, new Date(nowMs)));
        if (line) return { line };
      }
      // A listing's list, from its own rows (G3.5 R5: read once for Today in todayContext, by its task's id).
      if (task.recordKind === "intake") {
        const intake = (ctx as { intakes?: Map<number, Intake> } | undefined)?.intakes?.get(task.id);
        if (intake) return { line: intakeLine(intake) };
      }
      const waiting = waitingOf(c?.held.get(task.id));
      // An appointment's message whose time has passed can never go: not a task, not waiting (Improvement 70).
      if (waiting.length && waiting.every((d) => d.appointment && Date.parse(d.appointment.startsAt) <= nowMs)) return { over: true };
      return waiting.length ? { heldMessageOnly: true } : null;
    } catch {
      return null;
    }
  },
  // AN APPOINTMENT'S CONFIRMATION AND REMINDERS WAIT FOR HIS YES (Improvement 70), like a
  // showing's. One word changes it back: APPOINTMENT_MESSAGES in appointmentHold.ts.
  appointmentMessages: appointmentMessagesHook,
  // A showing on a vacancy or a deal follows its calendar entry when the calendar moves or marks it (G3.6).
  appointmentFollows: async (businessId, appointmentId, change) => {
    await (await import("./leasingRules")).vacancyShowingsFollow(businessId, appointmentId, change);
    await (await import("./dealShowings")).dealShowingsFollow(businessId, appointmentId, change);
    await (await import("./dealShowings")).tourTasksFollow(businessId, appointmentId, change);
  },
  // WHO A BROKERAGE ASKS FOR A REVIEW (Bug 229): its own clients, never everyone in the book.
  // A client on a deal he closed as won, and the owner of a building he manages. Not a vendor,
  // not the other side's broker, and not a tenant unless he names them himself.
  // A new contact with a tenant's exact name is said with the tenancy's #id, never tied for the name (Bug 280; G3.15).
  // A person tied to a client company is on its open deals as its contact (L132; dealOps.ts companyPeopleOnDeals, the one rule).
  personTied: async (businessId: number, personId: number, companyId: number, said?: string) => {
    const on = await (await import("./entities/dealOps")).companyPeopleOnDeals(businessId, companyId, { onlyPerson: personId, said });
    return on.length ? `They are on the company's open deal${on.length === 1 ? "" : "s"} as its contact now.` : null;
  },
  contactAdded: async (businessId: number, contact: { id: number; name: string }) =>
    (await import("./tenantContact")).linkTenantContact(businessId, contact),
  // A contact taken off the list comes off its deals; a merge moves its deals, tenancies, buildings and owner's page (G3.4).
  contactRemoved: async (businessId: number, contactId: number) => (await import("./contactMoves")).contactRemoved(businessId, contactId),
  contactMerged: async (businessId: number, keepId: number, dropId: number) => (await import("./contactMoves")).contactMerged(businessId, keepId, dropId),
  // Where a contact stands, for the card of an email held to them: each deal they are on and as what, from the rows.
  contactStanding: async (businessId: number, contactId: number) => (await import("./contactStanding")).contactStanding(businessId, contactId),
  contactRoles: async (businessId: number) => (await import("./contactRoles")).contactRoles(businessId),
  // A listing's contact email (0095, typed, an address in lower case) is on file for email_person, on a listing still listed.
  addressOnRecord: async (businessId: number, address: string) => {
    const { getDb } = await import("../../db");
    const { listings } = await import("../../../drizzle/schema");
    const { and, eq, isNull } = await import("drizzle-orm");
    const db = await getDb();
    if (!db) throw new Error("no database");
    return (await db.select({ id: listings.id }).from(listings).where(and(eq(listings.businessId, businessId), isNull(listings.removedAt),
      eq(listings.contactEmail, address.trim().toLowerCase()))).limit(1)).length > 0;
  },
  reviewAudience: async (businessId: number) => {
    const deals = await import("./deals");
    const won = (await deals.listDeals(businessId)).filter((d) => d.outcome === "won");
    const parties = await deals.partiesByDeal(businessId, won.map((d) => d.id));
    const clients = won.flatMap((d) => (parties.get(d.id) ?? []).filter((p) => p.role === deals.CLIENT_ROLE[d.kind]).map((p) => p.contactId));
    const owners = (await deals.listProperties(businessId))
      .filter((p) => (p as { managed?: boolean }).managed && (p as { ownerContactId?: number | null }).ownerContactId != null)
      .map((p) => (p as { ownerContactId: number }).ownerContactId);
    // When each client's deal closed: "recent" is read by these days (the test lane's Flow 6, 10-14).
    const since = won.flatMap((d) => (d.closedAt ? (parties.get(d.id) ?? []).filter((p) => p.role === deals.CLIENT_ROLE[d.kind]).map((p) => ({ id: p.contactId, on: new Date(d.closedAt as never).toISOString() })) : []));
    return { ids: Array.from(new Set([...clients, ...owners])), who: "a client on a deal you closed or the owner of a building you manage", since, recentWho: "clients whose deal closed" };
  },
  // A LETTER NEEDS TERMS (Bug 158, the shape of Bug 76 on the Next card): "Draft the LOI" was
  // offered when the only thing on the deal was its use. For a deal the step names: that deal
  // must have a rate, a size, a term or a price on it (shared/dealWords.ts, hasLetterTerms).
  // With no deal named: kept only when some open deal has, so a ready deal's button is not lost
  // for want of an id, and a book with no terms anywhere offers no letter.
  stepNotReady: async (businessId, step) => {
    // A move-out's step that only his word moves on (Improvement 108). A search's step is not gated
    // on the newest export: which file and which listings are Claude's (the owner, 10-05).
    if (step.on?.type === "moveIn") return (await import("./nextFlow")).moveOutNeeds(businessId, step.on.id);
    // A count or breakdown of his listings runs only on what is read into them (the owner's test of 10-04).
    // A letter's step, by the document its fill_document step makes (typed, step 5).
    if (step.tool !== "fill_letter") return null;
    const terms = await import("./dealTerms");
    if (step.on) {
      if (step.on.type !== "deal") return "it does not say which deal the letter is for";
      // The listing's own asking from its columns first (the listing slice, 10-17): a listing's own deal with its asking has a rate.
      const onDeal = await (await import("./deals")).getDeal(businessId, step.on.id);
      const latest = onDeal ? await (await import("./listingDeals")).shownLatestOf(businessId, onDeal, await terms.latestVersion(businessId, onDeal.id, onDeal.kind)) : await terms.latestVersion(businessId, step.on.id);
      return hasLetterTerms((latest?.terms ?? null) as Record<string, unknown> | null)
        ? null
        : "the deal has no rate, size, term or price yet, so there is nothing to put in a letter";
    }
    const deals = await import("./deals");
    const open = (await deals.listDeals(businessId)).filter((d) => dealOpen(d));
    for (const d of open) {
      const latest = await (await import("./listingDeals")).shownLatestOf(businessId, d, await terms.latestVersion(businessId, d.id, d.kind));
      if (hasLetterTerms((latest?.terms ?? null) as Record<string, unknown> | null)) return null;
    }
    return "no open deal has a rate, size, term or price yet, so there is nothing to put in a letter";
  },
  // What a record is called, for telling whether a next step is of this job (Bug 225): a deal by
  // its title, its building's address and the people on it; a tenant by its name; a building by
  // its address and name.
  recordNames: async (businessId, type, id) => {
    const deals = await import("./deals");
    if (type === "deal") {
      const d = await deals.getDeal(businessId, id);
      if (!d) return null;
      const [property, people] = await Promise.all([deals.propertyOfDeal(businessId, id), deals.partiesWithNames(businessId, id)]);
      // A title is often "Client - Address": each half is a name too.
      const parts = String(d.title ?? "").split(" - ").map((x) => x.trim());
      return [d.title, ...parts, property?.address ?? "", property?.name ?? "", ...people.map((p) => p.name ?? "")].filter((x): x is string => !!x && x.trim().length > 0);
    }
    if (type === "tenant") {
      // In place or with a lease still to start: both are tenants on file (Bug 175).
      const on = await (await import("./tenancyStore")).standingTenancies(businessId);
      const t = [...on.current, ...on.future].find((x) => x.id === id);
      return t ? [t.tenantName] : null;
    }
    if (type === "building") {
      const b = await buildingOnList(businessId, id);
      return b ? [b.address ?? "", b.name ?? ""].filter((x) => x.trim().length > 0) : null;
    }
    return null;
  },
  // A next-step button about a deal since closed, a tenant since gone or a building since
  // removed is not shown (Improvement 46, second version).
  // A RECORD'S SHORT NAME FOR A BUTTON, AND A MESSAGE'S PERSON (the owner 10-25): a deal by its client (the party in its client role; the
  // first put on), a message on a deal to the one person of its client (a person on it, or the one person tied to its client company;
  // several: the client), a letter by its kind and its deal's client. From typed ids only; null leaves the record's own label.
  shortName: async (businessId, type, id, opts) => {
    const deals = await import("./deals");
    const clientOf = async (dealId: number, person: boolean): Promise<string | null> => {
      const d = await deals.getDeal(businessId, dealId);
      if (!d) return null;
      // The client record, the company when there is one (L155): the deal's name in a button, and a letter's client.
      if (!person) { const rec = await deals.clientRecordOf(businessId, d as never); if (rec?.name) return rec.name; }
      const role = (await import("./entities/vocabularies")).CLIENT_ROLE[d.kind as keyof typeof import("./entities/vocabularies").CLIENT_ROLE];
      const parties = (await deals.partiesFor(businessId, d.id)).filter((p) => p.role === role && p.contactId != null);
      if (!parties.length) return null;
      const { CONTACT_STORE } = await import("../../entities/horizontal/index");
      const nameOf = async (cid: number) => String(((await CONTACT_STORE.get(businessId, cid).catch((e) => optionalRead("get (an empty answer is used in its place)", e) ?? null)) as { label?: string } | null)?.label ?? "").trim() || null;
      if (person) {
        const ids = parties.map((p) => Number(p.contactId));
        const people = await deals.companiesAmong(businessId, ids);
        // The people: each client party that is not a company with people tied to it, and each person tied to one that is.
        const personIds = new Set<number>(ids.filter((cid) => !people.has(cid)));
        const { getDb } = await import("../../db");
        const db = await getDb();
        if (db && people.size) {
          const { contactTies } = await import("../../../drizzle/schema");
          const { and: a1, eq: e1, inArray: i1, isNull: n1 } = await import("drizzle-orm");
          // Through the tie's own contract (2.10 B, contact_tie).
          const { CONTACT_TIE } = await import("../../entities/horizontal/contact");
          const { rowsOf } = await import("../../entities/store");
          for (const t of (await rowsOf<typeof contactTies.$inferSelect>(CONTACT_TIE, businessId, {}, { where: [i1(contactTies.tiedContactId, Array.from(people.keys())), e1(contactTies.ofCompany, false), n1(contactTies.removedAt)] })).sort((x, y) => x.id - y.id)) personIds.add(Number(t.customerId));
        }
        if (personIds.size === 1) return nameOf(Array.from(personIds)[0]);
      }
      return nameOf(Number(parties[0].contactId));
    };
    if (type === "deal" || type === "listing") return clientOf(id, !!opts.person);
    if (type === "document") {
      const { allEntities } = await import("../../entities/registry");
      const { storeOf } = await import("../../entities/store");
      const doc = await storeOf((await allEntities()).get("document") as never).get(businessId, id).catch((e) => optionalRead("get (an empty answer is used in its place)", e) ?? null);
      const f = (doc?.facts ?? {}) as { kind?: string | null; dealId?: number | null };
      if (!f.kind) return null;
      const { documentKindWords } = await import("../../entities/horizontal/documentKindWords");
      const client = typeof f.dealId === "number" ? await clientOf(f.dealId, false) : null;
      const w = documentKindWords(String(f.kind));
      const kindSaid = `${w.charAt(0).toLowerCase()}${w.slice(1)}`; // mid-sentence: "the letter of intent"
      return client ? `the ${kindSaid} for ${client}` : `the ${kindSaid}`;
    }
    return null;
  },
  recordOpen: async (businessId, type, id) => {
    if (type === "deal") {
      const deals = await import("./deals");
      const d = await deals.getDeal(businessId, id);
      // A deal whose space went to another deal (spaceGoneAs, set when that one signed) has no next step on it (the owner 10-25: a
      // Kestrel counter offered on a suite already won).
      return !!d && dealOpen(d) && !(d as { spaceGoneAs?: string | null }).spaceGoneAs;
    }
    // A space marked leased or not available (offMarketAs) has no next step on it.
    if (type === "market_listing" || type === "listing") {
      const { MARKET_LISTING_STORE } = await import("./entities");
      const l = await MARKET_LISTING_STORE.get(businessId, id);
      return !!l && l.facts.offMarketAs == null;
    }
    if (type === "tenant") { const on = await (await import("./tenancyStore")).standingTenancies(businessId); return [...on.current, ...on.future].some((t) => t.id === id); }
    if (type === "building") return !!(await buildingOnList(businessId, id));
    return null;
  },
  // What HAPPENED since a moment (recent.ts), the other half of the same question.
  recent: realEstateRecent,
  // The open deals and client searches, each with who has it (New feature 83, teamHolders.ts).
  team: { held: heldWork, personRemoved: returnWorkToOwner },
  // The next step of each record, from its state (nextFlow.ts): the next best action.
  nextSteps: async (businessId, which) => (await import("./nextFlow")).brokerageNextSteps(businessId, which),
  // What we are on, every message: the working memory of the conversation (focus.ts).
  focus: realEstateFocus,
  // The records this turn worked on, for the check of its next steps (workedThisTurn.ts).
  workedThisTurn: async (businessId: number) => (await import("./workedThisTurn")).workedThisTurn(businessId),


  /**
   * An application is the one document acted on the moment it lands, because the owner's
   * next move is always the same: read it, pull out what the decision turns on, and find
   * what is missing. What is deliberately NOT pulled out is part of the answer.
   */
  // An export is described against the ones already on file (New feature 37).
  onDocument: (kind, text, at) => {
    // An export is read into the listings table as it arrives (New feature 43). In the
    // background: the reply describes the file from its own cells either way.
    // EVERY MARKET EXPORT IS READ BY THE ONE READER (the owner's scope, 10-20: "No matter what we upload, Claude takes it ... writes
    // the Python code"): a PDF, a Word file, a spreadsheet or a picture of a page, in the background, every time (the owner, 10-05).
    // STARTED ONCE THE NAME IS ON FILE (afterCommit; 10-19): named in a turn's change set, the read starts after it commits, never
    // on its transaction; at upload, with no transaction, now.
    // A LISTING BROKER'S OWN FLYER IS READ THE SAME WAY (plan item c, the owner 10-24): its suites saved as readings of the kind
    // broker_flyer (sourceTrust.ts), which outrank a report of the same day; its headline still said below.
    // READ MY REPORTS OVERNIGHT (plan item d, readTonight.ts): with his setting on and his hour not come, it waits (its upload's
    // readAfter, kept on its transaction) and the scheduler starts it then; said below. Otherwise it is read now, as before.
    const reads = (kind === "market_export" || kind === "brochure") && at ? at : null;
    const tonight = reads ? import("../../readTonight").then((m) => m.holdForTonight(reads.businessId, reads.documentId)) : Promise.resolve(null);
    if (reads) {
      afterCommit(() => void (async () => {
        if (await tonight.catch((e) => optionalRead("whether this report waits for tonight (it is read now)", e) ?? null)) return;
        await (await import("./marketReportReader")).readReportInBackground(reads.businessId, reads.documentId, reads.fileName);
      })().catch((e) => console.error("[market export] the read could not start:", (e as Error)?.message)));
    }
    // An application is said from Claude's typed reading of it, passed as facts when it named the file (the upload op name):
    // {fields: {applicantName, phone, ...}, onForm: [the set-aside kinds the form asks for]}. No pattern reads the form;
    // with no facts passed (the upload, before Claude has read it) nothing is said here yet.
    const said = kind === "application" ? (at?.facts ? describeApplication(applicationFromFields(at.facts)) : null)
      // The file's rows counted and kept typed first (G3.14c), so what it is says how much of it was read.
      : kind === "market_export" && at ? describeNewExport(at.businessId, at.documentId, at.again)
        // A brochure says which property it is for and its headline figures (Bug 331), as Claude read them.
        : kind === "brochure" ? describeBrochure(brochureFacts(at?.facts, text))
          : null;
    // A Word file that may be one of his forms (Bug 266) is Claude's to say, having read it: no
    // pattern counts its blanks (the audit, 10-05).
    return Promise.all([Promise.resolve(said), tonight.catch((e: unknown) => { console.error("[market export] the overnight wait could not be kept; read now:", (e as Error)?.message); return null; })]).then(([s, t]) => {
      // A market report's listings are read once Claude names it (the reader runs by itself then); nothing is offered here. One read
      // overnight says when.
      return [s, t?.said].filter(Boolean).join("\n") || null;
    });
  },

  // The same report sent again, when no read of it went to its end: it is read now, fresh and whole.
  onSameDocument: async (at) => (await import("./marketReportReader")).readWhenSentAgain(at.businessId, at.documentId),

  // What this trade keeps in the notes store that is no note of his: a client's search (by the key it is filed
  // under). A texting line and a pay link are their own typed rows (textingLines, rentPayLinks; g10c); the old notes
  // they were copied from are kept and left out by id. A tenant's NNN share is its own typed row (nnnEntries, g5-rent).
  ownNote: (n) => isRequirementSubjectKey(n.subjectKey),
  keptNoteIds,

  onAttachment: claimAttachment,

  // His listings on his site (website item 1): their pages for the sitemap, and the link his home page carries.
  sitePages: async (base, businessId) => {
    const { siteListingEntries, spacesUrlFor } = await import("./sitePages");
    const entries = await siteListingEntries(base, businessId);
    return { entries, links: entries.length ? [{ label: "Available spaces", url: await spacesUrlFor(base, businessId) }] : [] };
  },

  // A held "just listed" or "just leased" post re-checks its deal at his yes (listingPosts.ts eventStands).
  heldEventStands: async (businessId, kind, id) => (await import("./listingPosts")).eventStands(businessId, kind, id),
  // A held letter whose deal's terms changed since it was filled (heldPapers.ts).
  heldStepStands: async (businessId, step) => (await import("./heldPapers")).paperStepStands(businessId, step),
  startRead: async (businessId, documentId, fileName) => (await import("./marketReportReader")).startOvernightRead(businessId, documentId, fileName),

  dealPageLinks: async (base, businessId, dealId) => {
    const { siteListings, spaceUrlFor, townUrlFor } = await import("./sitePages");
    const [l] = await siteListings(businessId, dealId);
    return l ? [{ label: "This space", url: await spaceUrlFor(base, businessId, l) }, ...(l.city ? [{ label: `Spaces in ${l.city}`, url: await townUrlFor(base, businessId, l.city) }] : [])] : [];
  },

  // What shared code asks of this trade, each by its typed signature (types.ts TradeHooks).
  hooks: {
    contactCard: async (businessId, contactId, tz) => (await import("./contactCard")).contactCard(businessId, contactId, tz),
    contactTypes: async (businessId) => (await import("./contactCard")).contactTypes(businessId),
    formForReading: async (businessId, id) => (await import("./entities/template")).templateRow(businessId, id),
    searchFieldNames: async (businessId) => (await import("./capabilities/searchTools")).searchFieldEnum(businessId),
    reportsStillReading: async (businessId, documentIds) => (await import("./marketReportReader")).runningReadingsOf(businessId, documentIds),
    letterKinds: async () => Array.from((await import("./documentKinds")).LETTER_KINDS),
    openDealsWhere: () => dealOpenWhere(),
  },
  registerRoutes: (app) => {
    registerUploadWorkbookRoute(app);
    registerDeliverableRoutes(app);
    // His listings on his site, made on the server (website item 1).
    registerSitePageRoutes(app);
    // The vendor's page for one job, no login (New feature 51).
    registerVendorJobRoutes(app);
    // An owner's page: what they own, what came in and went out, what needs them (New feature 56).
    registerOwnerPageRoutes(app);
    // Listings read before they had a point on the map are placed, a few businesses an hour
    // (Improvement 47): free, in the background, never in a turn. Started here, at boot, because
    // shared code does not reach into a trade (verticals/isolation.test.ts).
    // Both timers below are timed jobs like the scheduler's: with more than one server, only the
    // one that holds the scheduler's lease runs them (Improvement 38, step 2). They do not ask
    // for the lease themselves: a server whose scheduler is off must never take it from one
    // whose scheduler is on. With one server, always.
    // WORK A RESTART CUT, REGISTERED AT BOOT (the owner's re-read of SouthPR, 10-20, job 2968): the report batch's watch (no model
    // call) registers how it starts again (jobs.ts startAgainWith) as it loads. A PAID READ NEVER STARTS AGAIN BY ITSELF (the owner,
    // 10-23, L102): the report read and the intake read register nothing, so a read a restart cut is told and he asks again.
    void Promise.all([import("./marketReportReader"), import("./reportBatch"), import("./deliverablesRouter")])
      .catch((e) => console.error("[jobs] the report reads' restart could not be registered:", (e as Error)?.message));
    const ifTicker = async (job: () => Promise<unknown>) => { if (stillTicker()) await job(); };
    const placeListings = () => void ifTicker(geocodeTick).catch((e) => console.error("[listings] geocode tick:", (e as Error)?.message));
    setTimeout(placeListings, 3 * 60_000).unref();
    setInterval(placeListings, 10 * 60_000).unref();
    // Repeat jobs (filters, inspections) due today go on the repair list (New feature 50).
    const openRepeats = () => void ifTicker(repeatTick).catch((e) => console.error("[repairs] repeat tick:", (e as Error)?.message));
    setTimeout(openRepeats, 5 * 60_000).unref();
    setInterval(openRepeats, 15 * 60_000).unref();
    // A client's check-ins and asks after the close come up on Today on their day (New feature 67).
    const followUps = () => void ifTicker(followUpTick).catch((e) => console.error("[follow-up] tick:", (e as Error)?.message));
    setTimeout(followUps, 6 * 60_000).unref();
    setInterval(followUps, 15 * 60_000).unref();
    // The tenant texting line: this module claims inbound SMS whose To number is
    // mapped to one of its properties (tenantOps.ts). The shared webhook at
    // /api/twilio/sms/inbound tries each registered handler and never auto-replies.
    registerInboundSmsHandler(handleTenantText);
  },
};
