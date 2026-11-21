/**
 * THE BROKERAGE'S PROPERTY MANAGEMENT, AS CAPABILITIES (step 4, 10-19): the real work around his tenants, his buildings,
 * their repairs, his vacancies, his leads and the listings he takes on. Records (a tenancy, a repair, a prospect, a lead, a
 * listing's list) are changed by their kinds' own ops (change_record); what MAKES something for him to read, or HOLDS a
 * message for his yes, is here, each declared once and calling the work it always did, inside the trade's rules (call.ts):
 *   tenants      remind_late_rent (his late notice on his own form is its onForm), renewal_offer (his renewal offer on his
 *                own form; the old record_renewal's onForm), draft_rent_link, text_tenant
 *   notices      tenant_notice
 *   buildings    lease_terms, import_appfolio, ask_listing_owner (the old listing_intake's
 *                held email to the owner)
 *   repairs      dispatch_repair, vendor_link (the vendor's page), repair_tenant_text (the texts on a scheduled or a done
 *                repair, held by the old update_repair and close_repair)
 *   leasing      draft_prospect_message (with the showing's confirmation, held by the old book_showing: the same job, a
 *                held message to a prospect)
 *
 * Every record is named by its #id (ref); a word for a tenant, a building or a form only narrowed the lists before, so it is
 * not taken. Nothing here sends: every message is held, and approve_send is what sends.
 */
import { z } from "zod";
import { factSlot } from "../../../entities/factSlot";
import { defineControls } from "../../../entities/controls";
import { CONTACT } from "../../../entities/horizontal/contact";
import { RENT_PAY_LINK } from "../entities/tenancy";
import { DATE_PAIR } from "../../../entities/datePrecision";
import { choice, defineCapability, factOf as tieFact, ref } from "../../../capabilities/define";
import { flag } from "../../../argFlag";
import { NOTICE_KINDS } from "../noticeKinds";
import { LATE_RENT_KINDS, REPAIR_TRADES } from "../entities/vocabularies";
import { LEASE_TERMS_HELD_WORDS } from "../heldWords";
import { brokerageRun } from "./call";

/** A day Claude works out from his words, YYYY-MM-DD (the work reads it as a day and says one that is not). */
const DAY = z.string().trim();
/** His form's blanks as he read them: {"<blank as his form writes it>": "<field, or leaveBlank>"}, kept on the form. */
const BLANKS = z.record(z.string(), z.string()).optional().describe("{\"<each blank as his form writes it, once he has read it>\":\"<field, or leaveBlank>\"}");
const READS_RIGHT = z.array(z.string()).optional().describe("Blanks, as the form writes them, whose line reads right as it is");

// ── Tenants ─────────────────────────────────────────────────────────────────────────────────────────────────────

const REMIND_LATE_RENT = defineCapability({
  name: "remind_late_rent",
  label: "Preparing the reminder",
  module: "realestate",
  catalog: "Use when the owner wants a late tenant messaged, or a late rent notice on his form.",
  input: {
    tenancyId: ref("tenancy?"),
    message: z.string().optional(),
    kind: choice(LATE_RENT_KINDS),
    legalWeight: flag.optional(),
    plan: z.array(z.object({ amount: z.number().positive(), by: DAY })).optional(),
    onForm: flag.optional(),
    payBy: DAY.optional(),
    leaseDated: DAY.optional(),
    templateId: ref("template?"),
    uploadId: ref("upload?"),
    blanks: BLANKS,
    readsRight: READS_RIGHT,
  },
  tier: "outbound",
  why: "Drafts a message to a tenant and HOLDS it. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../tenancyBook")).execRemindLateRent(biz, input, ctx.said)),
});

/** renewal_offer's own controls, from the registry's tool controls (entities/controls.ts). */
const RENEWAL_OFFER_CONTROLS = defineControls("renewal_offer", {
  newEnd: { label: "new end", type: "text", describe: "The new term's end, as he said it." },
  newEndOn: { label: "new end day", type: "day", describe: "The new term's end day, YYYY-MM-DD." },
  newRent: { label: "new rent", type: "text", describe: "The new rent, as he said it." },
  message: { label: "message", type: "words", describe: "A message to the tenant, in his words." },
  respondBy: { label: "respond by", type: "day", describe: "The day the tenant answers by, YYYY-MM-DD." },
  leaseDated: { label: "lease dated", type: "day", describe: "The lease's date, YYYY-MM-DD." },
  blanks: { label: "his form's blanks", type: "map", describe: "Each blank as his form writes it, to the field that fills it, or leaveBlank." },
  readsRight: { label: "reads right", type: "text", describe: "A blank, as the form writes it, whose line reads right as it is." },
});

const RENEWAL_OFFER = defineCapability({
  name: "renewal_offer",
  label: "Preparing the renewal offer",
  module: "realestate",
  catalog: "Use when the owner wants a lease renewal offered on his own form.",
  input: {
    tenancyId: ref("tenancy?"),
    newEnd: factSlot(RENEWAL_OFFER_CONTROLS, "newEnd", "optional", undefined, { untold: true }),
    newEndOn: factSlot(RENEWAL_OFFER_CONTROLS, "newEndOn", "optional", undefined, { untold: true }),
    newRent: factSlot(RENEWAL_OFFER_CONTROLS, "newRent", "optional", undefined, { untold: true }),
    message: factSlot(RENEWAL_OFFER_CONTROLS, "message", "optional", undefined, { untold: true }),
    respondBy: factSlot(RENEWAL_OFFER_CONTROLS, "respondBy", "optional", undefined, { untold: true }),
    leaseDated: factSlot(RENEWAL_OFFER_CONTROLS, "leaseDated", "optional", undefined, { untold: true }),
    templateId: ref("template?"),
    uploadId: ref("upload?"),
    blanks: factSlot(RENEWAL_OFFER_CONTROLS, "blanks", "optional", undefined, { untold: true }),
    readsRight: factSlot(RENEWAL_OFFER_CONTROLS, "readsRight", "list", undefined, { untold: true }).optional(),
  },
  tier: "outbound",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../tenancyBook")).execRenewalOfferOnForm(biz, input, ctx.said)),
});

/** draft_rent_link's own controls, from the registry's tool controls (entities/controls.ts): what the text asks for, as he says it. */
const DRAFT_RENT_LINK_CONTROLS = defineControls("draft_rent_link", {
  amount: { label: "amount", type: "number", positive: true, describe: "The amount due, in dollars." },
  month: { label: "month", type: "text", describe: "The month it is for, as he says it." },
  unit: { label: "unit", type: "text", describe: "The unit it is for, as the lease writes it." },
});

const DRAFT_RENT_LINK = defineCapability({
  name: "draft_rent_link",
  label: "Preparing the rent link",
  module: "realestate",
  catalog: "Use when the owner wants a tenant sent a rent link.",
  input: {
    propertyId: ref("property?"),
    contactId: ref("contact?"),
    amount: factSlot(DRAFT_RENT_LINK_CONTROLS, "amount", "optional", undefined, { untold: true }),
    month: factSlot(DRAFT_RENT_LINK_CONTROLS, "month", "optional", undefined, { untold: true }),
    unit: factSlot(DRAFT_RENT_LINK_CONTROLS, "unit", "optional", undefined, { untold: true }),
    url: factSlot(RENT_PAY_LINK, "url", "optional", undefined, { untold: true }),
    phone: factSlot(CONTACT, "phone", "optional"),
  },
  tier: "outbound",
  why: "Drafts the tenant's payment text and HOLDS it. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../rentLinkWork")).execDraftRentLink(biz, input, ctx.said)),
});

const TEXT_TENANT = defineCapability({
  name: "text_tenant",
  label: "Preparing the text to your tenant",
  module: "realestate",
  catalog: "Use when the owner wants a text sent to a tenant, in their words.",
  input: {
    propertyId: ref("property?"),
    unit: z.string().optional(),
    contactId: ref("contact?"),
    phone: tieFact("contact", "phone", z.string().optional()),
    message: z.string().optional(),
  },
  tier: "outbound",
  why: "Drafts a text to a tenant in the owner's words and HOLDS it. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../tenantTextWork")).execTextTenant(biz, input, ctx.said)),
});

// ── Notices ─────────────────────────────────────────────────────────────────────────────────────────────────────

const TENANT_NOTICE = defineCapability({
  name: "tenant_notice",
  label: "Preparing the notice",
  module: "realestate",
  catalog: "Use when the owner wants a notice sent to a tenant on his form.",
  input: {
    tenancyId: ref("tenancy?"),
    kind: choice(NOTICE_KINDS),
    newRent: z.string().optional(),
    effectiveOn: DAY.optional(),
    entryOn: z.string().optional(),
    reason: z.string().optional(),
    payBy: DAY.optional(),
    // THE MOVE-OUT AS HE SAID IT (2.11a; the owner's month rule FIX3): a day, or a month, a season, a year as its first day with that
    // precision (datePrecision.ts DATE_PAIR), tied to the tenancy's own fact, whose description is generated from it (2.11).
    moveOutOn: tieFact("tenancy", "moveOutOn", z.object(DATE_PAIR).optional()),
    message: z.string().optional(),
    templateId: ref("template?"),
    uploadId: ref("upload?"),
    leaseDated: DAY.optional(),
    blanks: BLANKS,
    readsRight: READS_RIGHT,
    documentId: ref("document?"),
  },
  tier: "outbound",
  why: "His form filled from the tenancy and the lease; the email to the tenant is HELD. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../tenantNotice")).execTenantNotice(biz, input, ctx.said)),
});

// ── Buildings ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A term as the lease writes it: its value, the lease's exact words, the page. */
const QUOTED = {
  value: z.string().describe("as written"),
  quote: z.string().describe("the lease's exact words (or his own, for terms he says with no file)"),
  page: z.number().int().positive().optional(),
};

const LEASE_TERMS = defineCapability({
  name: "lease_terms",
  label: "Reading the lease",
  module: "realestate",
  catalog: "Use when the owner gives a signed lease or asks what a lease says.",
  input: {
    tenancyId: ref("tenancy?"),
    propertyId: ref("property?"),
    uploadId: ref("upload?"),
    amendment: flag.optional(),
    signed: flag.optional(),
    dealId: ref("deal?"),
    start: z.object({ ...QUOTED, on: DAY.optional() }).optional(),
    end: z.object({ ...QUOTED, on: DAY.optional() }).optional(),
    rentSteps: z.array(z.object({
      from: z.string(),
      fromOn: DAY.optional(),
      value: z.string().optional(),
      quote: z.string(), page: z.number().int().positive().optional(),
      amount: z.number().positive().optional(),
      per: z.enum(["month", "year"]).optional(),
      yearlyRisePct: z.number().positive().optional(),
      replaces: z.array(z.string()).optional(),
    })).optional(),
    options: z.array(z.object({
      kind: z.enum(["renew", "expand", "terminate", "purchase", "other"]),
      noticeDays: z.number().int().positive().optional(),
      noticeBy: DAY.optional(),
      value: z.string().optional(),
      quote: z.string(), page: z.number().int().positive().optional(),
    })).optional(),
    nnn: z.object({ ...QUOTED, cap: z.string().optional() }).optional(),
    deposit: z.object(QUOTED).optional(),
    insurance: z.object({ ...QUOTED, renewBy: DAY.optional() }).optional(),
    repairs: z.array(z.object({ item: z.string(), who: z.enum(["landlord", "tenant"]), quote: z.string(), page: z.number().int().positive().optional() })).optional(),
    premises: z.object({ value: z.string().optional(), quote: z.string(), sf: z.number().positive().optional(), page: z.number().int().positive().optional() }).optional(),
  },
  tier: "draft",
  why: "Keeps the terms read from his own tenant's lease and puts its dates on his Today; nothing leaves",
  heldWords: LEASE_TERMS_HELD_WORDS,
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../leaseTerms")).execLeaseTerms(biz, input, ctx.said)),
});

const IMPORT_APPFOLIO = defineCapability({
  name: "import_appfolio",
  label: "Reading your AppFolio export",
  module: "realestate",
  catalog: "Use when the owner wants an AppFolio export read in.",
  input: {
    fileId: ref("upload?"),
    columns: z.object({
      property: z.string().optional(), unit: z.string().optional(), tenant: z.string().optional(), rent: z.string().optional(),
      leaseFrom: z.string().optional(), leaseTo: z.string().optional(), status: z.string().optional(),
    }).optional(),
    skipRows: z.array(z.number().int().positive()).optional(),
    vacantRows: z.array(z.number().int().positive()).optional(),
    groupRows: z.array(z.number().int().positive()).optional(),
    buildings: z.array(z.object({
      as: z.string(),
      name: z.string().optional(), address: z.string(), city: z.string().optional(), zip: z.string().optional(), kind: z.string().optional(),
      propertyId: ref("property?"),
    })).optional(),
  },
  tier: "record",
  why: "Reads the owner's own export into their own records; nothing leaves",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../propertyWork")).execImportAppfolio(biz, input)),
});

const ASK_LISTING_OWNER = defineCapability({
  name: "ask_listing_owner",
  label: "Preparing the email to the owner",
  module: "realestate",
  catalog: "Use when the owner wants a listing's owner asked for what they still have to hand over.",
  input: {
    intakeId: ref("intake"),
    toContactId: ref("contact?"),
    message: z.string().optional(),
  },
  tier: "outbound",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../entities/intakeDoor")).askListingOwner(biz.id, input.intakeId!, input.message ?? "", ctx.said, input.toContactId)),
});

// ── Repairs ─────────────────────────────────────────────────────────────────────────────────────────────────────

const DISPATCH_REPAIR = defineCapability({
  name: "dispatch_repair",
  label: "Sending a vendor",
  module: "realestate",
  catalog: "Use when the owner wants a vendor sent.",
  input: {
    repairId: ref("repair"),
    vendorId: ref("contact?"),
    vendor: z.string().trim().min(1).max(120).optional(),
    vendorPhone: z.string().trim().min(1).max(40).optional(),
    vendorEmail: z.string().trim().min(3).max(320).optional(),
    samePerson: z.boolean().optional(),
    trade: choice(REPAIR_TRADES),
  },
  tier: "outbound",
  why: "Drafts the vendor text and HOLDS it. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { repairId, ...args } = input;
    return (await import("../entities/repairOps")).dispatchRepair(biz.id, repairId!, args, ctx.said);
  }),
});

const VENDOR_LINK = defineCapability({
  name: "vendor_link",
  label: "Getting the vendor's link",
  module: "realestate",
  catalog: "Use when the owner wants the vendor's link.",
  input: {
    repairId: ref("repair"),
  },
  tier: "draft",
  why: "Makes the private page for one repair and gives the link; nothing is sent",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../entities/repairOps")).repairVendorPage(biz.id, input.repairId!)),
});

const REPAIR_TENANT_TEXT = defineCapability({
  name: "repair_tenant_text",
  label: "Preparing the text to your tenant",
  module: "realestate",
  catalog: "Use when the tenant who reported a repair should be told the day it is scheduled, or that it is done.",
  input: {
    repairId: ref("repair"),
    about: z.enum(["scheduled", "done"]),
  },
  tier: "outbound",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../entities/repairOps")).tellTenantOfRepair(biz.id, input.repairId!, input.about)),
});

// ── Leasing ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** draft_prospect_message's own controls, from the registry's tool controls (entities/controls.ts). */
const DRAFT_PROSPECT_MESSAGE_CONTROLS = defineControls("draft_prospect_message", {
  kind: { label: "message kind", type: "choice", choices: ["follow_up", "reminder", "thanks", "confirmation"], describe: "What the message is: follow_up, reminder, thanks or confirmation." },
  message: { label: "message", type: "words", trim: true, minLength: 1, describe: "The message in his words, when he gave it." },
  subject: { label: "subject", type: "text", trim: true, minLength: 1, describe: "The email's subject, when he gave one." },
});

const DRAFT_PROSPECT_MESSAGE = defineCapability({
  name: "draft_prospect_message",
  label: "Drafting the message",
  module: "realestate",
  catalog: "Use when the owner wants a message to a prospect drafted, or a booked showing confirmed.",
  input: {
    prospectId: ref("leasingProspect"),
    kind: factSlot(DRAFT_PROSPECT_MESSAGE_CONTROLS, "kind", "one", undefined, { untold: true }),
    message: factSlot(DRAFT_PROSPECT_MESSAGE_CONTROLS, "message", "optional", undefined, { untold: true }),
    subject: factSlot(DRAFT_PROSPECT_MESSAGE_CONTROLS, "subject", "optional", undefined, { untold: true }),
  },
  tier: "outbound",
  why: "Drafts a message to a prospect and HOLDS it. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../entities/leasingOps")).draftProspectMessage(biz.id, input.prospectId!, { kind: input.kind, message: input.message, subject: input.subject })),
});

// ── Leads ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The property management group, in catalog order. */
export const PROPERTY_MANAGEMENT_CAPABILITIES = [
  REMIND_LATE_RENT, RENEWAL_OFFER, DRAFT_RENT_LINK, TEXT_TENANT,
  TENANT_NOTICE,
  LEASE_TERMS, IMPORT_APPFOLIO, ASK_LISTING_OWNER,
  DISPATCH_REPAIR, VENDOR_LINK, REPAIR_TENANT_TEXT,
  DRAFT_PROSPECT_MESSAGE,
];
