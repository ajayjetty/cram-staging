/**
 * THE EMAIL THAT CARRIES A DOCUMENT AND HIS YES THAT SENDS WHAT IS HELD, AS CAPABILITIES (step 4's first group, 10-18). The
 * documents themselves are made by fill_document (fillDocument.ts, step 5 of the owner's order 10-21); the flyer is every
 * business's (capabilities/horizontal.ts make_flyer). Each calls the work it always did (emailWork.ts, approveSend.ts), inside
 * the trade's rules (call.ts). Every record is named by its #id (ref).
 */
import { z } from "zod";
import { defineCapability, ref } from "../../../capabilities/define";
import { flag } from "../../../argFlag";
import { PARTY_ROLES } from "../entities/vocabularies";
import { brokerageRun } from "./call";
import { DOCUMENT_KINDS } from "../documentKinds";

const EMAIL_DOCUMENT = defineCapability({
  name: "email_document",
  label: "Preparing the email",
  module: "realestate",
  catalog: "Use when the owner wants a document emailed to someone on a deal.",
  input: {
    dealId: ref("deal?"),
    documentId: ref("document?"),
    fileId: ref("upload?"),
    toContactId: ref("contact?"),
    toRole: z.enum(PARTY_ROLES).optional(),
    document: z.enum(Object.keys(DOCUMENT_KINDS) as [string, ...string[]]).optional(),
    to: z.string().optional(),
    note: z.string().optional(),
  },
  tier: "outbound",
  why: "Written and held; nothing leaves until the owner says send it",
  approval: "prepares",
  // THE EMAIL AREA'S SEND FOR A FILED DOCUMENT, ON THE ONE PATH (DECISIONS 1cb; IMPACT-2.6: a held send, heldSends kind document); a
  // letter is refused to email_letter inside execEmailDocument (emailWork.ts), its one place.
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../emailWork")).execEmailDocument(biz, input as never, ctx.said)),
});

const APPROVE_SEND = defineCapability({
  name: "approve_send",
  label: "Sending what you approved",
  module: "realestate",
  catalog: "Use when the owner says yes to a message held for their approval.",
  input: {
    heldId: ref("task?"),
  },
  tier: "outbound",
  why: "It IS the owner's yes to a held draft; its own handler gates what fires",
  approval: "releases",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../approveSend")).execApproveSend(biz, input, ctx.said)),
});

/** What the web form makes: an opinion of value, an owner statement, a memorandum, a survey from a file, a lease from an application. */

/** The documents group, in catalog order. */
export const DOCUMENT_CAPABILITIES = [EMAIL_DOCUMENT, APPROVE_SEND];
