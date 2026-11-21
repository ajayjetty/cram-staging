/**
 * THE LETTER'S TWO STRICT TOOLS (the owner's plan 11-02, step 6; the testing lane's ORDER S6 and S7). Every input required, none
 * nullable, enums where the set is known, so a strict tool shape holds them:
 *
 *   link_form_blanks (S6)  his form's printed blanks, each to its field; what it calls itself; his yes to its map.
 *   fill_letter      (S7)  his letter of intent or purchase offer on a deal: the deal and his form by #id, filled by code alone
 *                          (generate.ts fillLetter). Nothing else of the call reaches the letter.
 *
 * Code checks each link against the form's kind of deal (generate.ts letterBlankFieldsFor, the one rule the fill reads too): a field that
 * kind of deal cannot hold is named back and that blank stays as it was; the rest is saved (plan 11-02 item 2: one field never stops the rest).
 */
import { z } from "zod";
import { defineCapability, type Capability } from "../../../capabilities/define";
import { brokerageAsk, brokerageRun } from "./call";
import { OPTIONAL_BLANK } from "../../../templates/mapping";
import { TERM_KEYS } from "../entities/termsRound";
import { RECORD_BLANK_FIELDS } from "../letterFields";
import { TEMPLATE } from "../entities/template";
import { factSlot } from "../../../entities/factSlot";

export const FILL_LETTER = "fill_letter";
export const LINK_FORM_BLANKS = "link_form_blanks";

/** The letter forms fill_letter fills: a lease letter of intent (a proposal to lease is one), a purchase offer. */
export const LETTER_FORM_KINDS = ["loi_lease", "loi_purchase"] as const;
/** Every field a letter form's blank can be linked to, and "optional" for a blank that prints as written. */
export const BLANK_FIELDS = [OPTIONAL_BLANK, ...Array.from(new Set<string>([...TERM_KEYS, ...RECORD_BLANK_FIELDS]))] as [string, ...string[]];

const FILL_LETTER_CAPABILITY = defineCapability({
  name: FILL_LETTER,
  // It reads the spaces a report's reading writes: it waits for the reading of a report sent with this message (2.7, 1eg-f).
  afterReports: true,
  label: "Drafting the letter",
  module: "realestate",
  catalog: "Use when the owner wants his letter of intent, proposal or purchase offer drafted on a deal.",
  input: {
    dealIds: z.array(z.number().int()),
    contactIds: z.array(z.number().int()),
    templateIds: z.array(z.number().int()),
    uploadIds: z.array(z.number().int()),
    companyIds: z.array(z.number().int()),
    listingIds: z.array(z.number().int()),
    addressedTo: z.array(z.string()),
    additionalTerms: z.array(z.string()),
    clientSide: z.enum(["as_form", "landlord", "tenant"]),
    draftLabel: z.array(z.string()),
  },
  tier: "draft",
  why: "A letter made from his records for him to read first; nothing is sent",
  slow: { card: true },
  askFirst: async (ctx, input) => brokerageAsk(ctx, input, async (biz) => {
    const tpl = input.templateIds.length ? await formKindOf(biz.id, Number(input.templateIds[0])) : null;
    return tpl === "loi_purchase" ? (await import("../buyWork")).offerAskFirst(biz, orderArgs(input)) : (await import("../loiWork")).loiAskFirst(biz, orderArgs(input));
  }),
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const tpl = input.templateIds.length ? await formKindOf(biz.id, Number(input.templateIds[0])) : null;
    return tpl === "loi_purchase" ? (await import("../buyWork")).execDraftPurchaseOffer(biz, orderArgs(input), ctx.said) : (await import("../loiWork")).execDraftLoi(biz, orderArgs(input), ctx.said);
  }),
});

/** The tool's typed lists as the letter's order reads them (loiWork.ts letterOrderOf): each list's one item, or none. Pure. */
function orderArgs(input: { dealIds: number[]; contactIds: number[]; templateIds: number[]; uploadIds: number[]; companyIds: number[]; listingIds: number[]; addressedTo: string[]; additionalTerms: string[]; clientSide: string; draftLabel: string[] }): Record<string, unknown> {
  return {
    ...(input.dealIds.length ? { dealId: input.dealIds[0] } : {}), ...(input.contactIds.length ? { contactId: input.contactIds[0] } : {}),
    ...(input.templateIds.length ? { templateId: input.templateIds[0] } : {}), ...(input.uploadIds.length ? { uploadId: input.uploadIds[0] } : {}),
    ...(input.companyIds.length ? { companyId: input.companyIds[0] } : {}), ...(input.listingIds.length ? { listingId: input.listingIds[0] } : {}),
    ...(input.addressedTo.length ? { addressedTo: input.addressedTo[0] } : {}),
    additionalTerms: input.additionalTerms,
    ...(input.clientSide === "landlord" || input.clientSide === "tenant" ? { clientSide: input.clientSide } : {}),
    ...(input.draftLabel.length ? { draftLabel: input.draftLabel[0] } : {}),
  };
}

/** The stored kind of his form, by #id; null when it is not on file. */
async function formKindOf(businessId: number, templateId: number): Promise<string | null> {
  const { templateRow } = await import("../entities/template");
  return (await templateRow(businessId, templateId))?.kind ?? null;
}

const LINK_FORM_BLANKS_CAPABILITY = defineCapability({
  name: LINK_FORM_BLANKS,
  label: "Linking the form",
  module: "realestate",
  catalog: "Use when his letter form's blanks are linked to what fills them, or he confirms its map.",
  input: {
    templateId: z.number().int().positive(),
    formKind: z.enum(LETTER_FORM_KINDS),
    formTitle: factSlot(TEMPLATE, "formTitle", "one"),
    blanks: z.array(z.strictObject({
      place: z.number().int(),
      field: z.enum(BLANK_FIELDS),
      everyPlace: z.boolean(),
      as: z.enum(["as_on_file", "number", "asTyped"]),
      unit: z.enum(["none", "months", "years"]),
      name: z.array(z.string()),
      fill: z.enum(["deal", "by_hand", "signing"]),
      dateNeeds: z.enum(["none", "day", "month"]),
    })),
    confirmed: z.boolean(),
  },
  tier: "draft",
  why: "His own form's links, kept on the form; nothing is sent",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../formLinks")).linkFormBlanks(biz, input as never, ctx.said)),
});

export const FILL_LETTER_CAPABILITIES: Capability[] = [FILL_LETTER_CAPABILITY, LINK_FORM_BLANKS_CAPABILITY];
