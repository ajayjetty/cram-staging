/**
 * FIND A DOCUMENT BY WHOSE IT IS (the owner's BUILD-1031, W2: "find the property survey we prepared for <client>" searched titles, and
 * every survey was titled "Availability Survey"). The model passes the client (contact #id) or the client's search (#id), and the kind and
 * the day when he said them; code reads the documents by their stored links (documentViews.ts documentIdsOf: the document's search, deal,
 * client and put_on links), never by a title's words. One call, the shelf's own rows and links; no model call; reads only.
 */
import { printedResult } from "../../../records/renderRecords";
import { z } from "zod";
import { defineCapability, type Capability } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { KIND_IDS } from "../documentKinds";

const FIND_DOCUMENT = defineCapability({
  name: "find_document", label: "Finding the document", module: "realestate",
  tier: "record", reads: "his records", insideOnly: true, why: "Reading changes nothing",
  catalog: "Use when the owner asks for a client's document (a survey, a letter, a page).",
  input: {
    clientId: z.number().int().positive().optional(),
    searchId: z.number().int().positive().optional(),
    kind: z.enum(KIND_IDS as [string, ...string[]]).optional(),
    madeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  },
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    if (input.clientId == null && input.searchId == null) return JSON.stringify({ refused: ["clientId or searchId: neither given; nothing was read"] });
    const { DOCUMENT_VIEWS } = await import("../entities/documentViews");
    const args = { ...(input.searchId != null ? { searchId: input.searchId } : { clientId: input.clientId }), ...(input.kind ? { paper: input.kind } : {}), ...(input.madeOn ? { madeOn: input.madeOn } : {}) };
    const out = await DOCUMENT_VIEWS.shelf.run(biz.id, null, args, { tz: biz.timezone } as never);
    return printedResult("document", (out as { text: string }).text, [], "owner_and_claude");
  }),
});

export const FIND_DOCUMENT_CAPABILITIES: Capability[] = [FIND_DOCUMENT];
