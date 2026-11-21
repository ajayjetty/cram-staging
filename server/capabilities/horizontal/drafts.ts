/**
 * DRAFT AND ACT, THE TWO TOOLS OF THE ONE WAY OF WORKING (the owner's spec 10-22, HORIZONTAL-ONE-WAY). With query_sql (read_sql),
 * they replace the one-kind tools: Claude reads his records, writes the content itself, and the app keeps, renders and, on his yes
 * only, acts.
 *   - draft {kind, content, record_links[], data_bindings[]}: saves a versioned draft (server/drafts.ts). Never sends, posts or
 *     publishes. A page's figures are bound to his records and read from them every time it opens.
 *   - act {draft_id, action}: send, post, publish or schedule a draft; held for his yes like every send (band 3), run on it, and
 *     logged (server/draftAct.ts).
 * Each a job of its area (server/router/jobs.ts TOOL_AREA). Claude decides what to write and when to call them; no word of his is read
 * by code to decide anything.
 */
import { z } from "zod";
import { factSlot } from "../../entities/factSlot";
import { defineCapability, type Capability } from "../define";
import { BINDING_FORMATS, DRAFT, DRAFT_ACTION, DRAFT_ACTIONS, EMAIL_PURPOSES } from "../../entities/horizontal/draft";
import { registerHoldArgs, registerHoldNote, registerHoldRefusal, registerHoldSaved } from "../../holdNotes";

/** The tools' names. */
export const DRAFT_TOOL = "draft";
export const ACT_TOOL = "act";

// No draft carries a document (2.6 C1, DECISIONS 1x): a document goes by its own send (email_letter, email_document), never by a draft.
const LINK_KINDS = ["property", "listing", "contact", "deal", "search", "note"] as const;

const DRAFT_CAPABILITY = defineCapability({
  name: DRAFT_TOOL,
  label: "Writing it",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants a page, post, email, picture or reminder written from his records.",
  input: {
    // The kinds a draft is made as, from the registry (entities/horizontal/draft.ts kind; its notMade values are left out, DECISIONS 1ac, 1ah):
    // no document is written whole as a draft (plan 11-03, item 2.5 commit 5; DECISIONS 1p). Stored ones read as they are (1q).
    kind: DRAFT.createShape.kind,
    title: factSlot(DRAFT, "title", "optional", undefined, { untold: true }),
    content: factSlot(DRAFT, "content", "one", undefined, { untold: true }),
    record_links: z.array(z.object({
      kind: z.enum(LINK_KINDS),
      id: z.number().int().positive(),
    })).optional(),
    data_bindings: z.array(z.object({
      marker: z.string().min(1).max(64),
      view: z.string().min(1),
      row_id: z.number().int().positive(),
      column: z.string().min(1),
      key: z.string().optional(),
      format: z.enum(BINDING_FORMATS),
    })).optional(),
    revises: z.number().int().positive().optional(),
    platform: z.string().optional(),
    picture: z.string().optional(),
    to: z.array(z.object({
      contact_id: z.number().int().positive().optional(),
      email: z.string().optional(),
      name: z.string().optional(),
    })).optional(),
    purpose: factSlot(DRAFT, "purpose", "optional", undefined, { untold: true }),
    review_site: z.string().optional(),
  },
  tier: "draft",
  why: "Written and kept for the owner to read; nothing leaves",
  run: async (ctx, input) => (await import("../../draftTool")).execDraft(ctx, input as never),
});

const ACT_CAPABILITY = defineCapability({
  name: ACT_TOOL,
  label: "Doing it",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner says to send, post, publish or schedule a draft.",
  input: {
    draft_id: factSlot(DRAFT_ACTION, "draftId", "one", undefined, { untold: true }),
    action: factSlot(DRAFT_ACTION, "action", "one", undefined, { untold: true }),
  },
  tier: "outbound", approval: "held",
  why: "What a draft does reaches people outside the firm, so it runs only on the owner's yes",
  heldWords: {
    // What it is, from the draft as it was held (registerHoldArgs below): "An email to Avery Garcia: <subject>".
    title: (a) => String(a.what ?? "").trim() || (String(a.action) === "publish" ? "A page to publish" : String(a.action) === "send" ? "An email to send" : String(a.action) === "post" ? "A post to put up" : "A draft to schedule"),
  },
  run: async (ctx, input) => {
    // The spec's rule: it runs only after his yes (the held step, approved).
    if (!ctx.approved) return { refused: "That runs only on the owner's yes; it is held for it, nothing was done." };
    const { runDraftAction } = await import("../../draftAct");
    const out = await runDraftAction(ctx.biz.id, Number(input.draft_id), String(input.action), { heldTaskId: ctx.heldTaskId, said: ctx.said });
    return "refused" in out ? { refused: out.refused } : out.text;
  },
});

// Before anything is held: whether it can be (the draft his, its newest version, an action its kind has), and what he is shown, whole.
registerHoldRefusal(ACT_TOOL, async (businessId, args) => (await import("../../draftAct")).actRefusal(businessId, Number(args.draft_id), String(args.action ?? "")));
registerHoldNote(ACT_TOOL, async (businessId, args) => {
  const note = await (await import("../../draftAct")).actNote(businessId, Number(args.draft_id), String(args.action ?? ""));
  return typeof args.version === "number" ? `Version ${args.version} (draft #${Number(args.draft_id)}), the newest of its line.\n${note}` : note;
}, { whole: true });

// What the held item is called on Today, settled at the hold from the draft itself, in plain words.
// The draft acted on is the newest version of the line the #id names, settled by code at the hold (Rule 6, BUILD-1031): his yes runs the version
// he is shown, and the held note names it.
registerHoldArgs(ACT_TOOL, async (businessId, args) => {
  const newest = await (await import("../../drafts")).newestDraftOf(businessId, Number(args.draft_id));
  const id = newest?.id ?? Number(args.draft_id);
  return { ...args, draft_id: id, ...(newest ? { version: newest.version } : {}), what: await (await import("../../draftAct")).actTitle(businessId, id, String(args.action ?? "")) };
});
// Held: the draft says so (status held) until its action runs.
registerHoldSaved(ACT_TOOL, async (businessId, args) => { await (await import("../../draftAct")).markHeld(businessId, Number(args.draft_id)); return null; });

export const DRAFT_CAPABILITIES: Capability[] = [DRAFT_CAPABILITY, ACT_CAPABILITY];
