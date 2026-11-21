/**
 * THE CLIENT AND DEAL QUESTIONS, EACH ONE CALL TO ONE CODE ANSWER (B6 with F4, the owner's build-1030: code computes every fact; the model
 * picks the workflow and passes the typed ids). Each is the only path for its question:
 *  - catch_up {contactId}: catch me up on a client (clientSummary.ts catchUp: people with roles, requirements, deals with stage and rounds,
 *    documents, tasks, emails waiting, risks; empty sections said "none");
 *  - client_handoff {contactId}: a handoff on a client, the same summary (clientSummary.ts handoff);
 *  - holding_up {dealId}: what is holding up a deal (dealViews.ts holdingUpDeal);
 *  - open_letter {dealId}: the deal's newest letter, opened with its card, said when older than the deal's terms (loiWork.ts execSendLoi).
 * No model call; reads only.
 */
import { printedResult } from "../../../records/renderRecords";
import { defineCapability, ref, type Capability } from "../../../capabilities/define";
import { brokerageRun } from "./call";

const contactId = ref("contact");
const dealId = ref("deal");
const read = { tier: "record" as const, reads: "his records", insideOnly: true as const, why: "Reading changes nothing" };

const CATCH_UP = defineCapability({
  name: "catch_up", label: "Catching you up", module: "realestate", ...read,
  catalog: "Use when the owner asks to be caught up on a client.",
  input: { contactId },
  run: async (ctx, input) => brokerageRun(ctx, input, async () => {
    const s = await (await import("../clientSummary")).catchUp(ctx.biz.id, { contactId: Number(input.contactId) });
    return s ? printedResult("client_summary", s.text, [Number(input.contactId)], "owner_and_claude") : "That client is not on file.";
  }),
});

const CLIENT_HANDOFF = defineCapability({
  name: "client_handoff", label: "Writing the handoff", module: "realestate", ...read,
  catalog: "Use when the owner wants a handoff on a client.",
  input: { contactId },
  run: async (ctx, input) => brokerageRun(ctx, input, async () => {
    const s = await (await import("../clientSummary")).handoff(ctx.biz.id, { contactId: Number(input.contactId) });
    return s ? printedResult("client_summary", s.text, [Number(input.contactId)], "owner_and_claude") : "That client is not on file.";
  }),
});

const HOLDING_UP = defineCapability({
  name: "holding_up", label: "Checking what is holding it up", module: "realestate", ...read,
  catalog: "Use when the owner asks what is holding up a deal.",
  input: { dealId },
  run: async (ctx, input) => brokerageRun(ctx, input, async () => {
    const out = await (await import("../entities/dealViews")).holdingUpDeal(ctx.biz.id, { dealId: Number(input.dealId) });
    return out ? printedResult("holding_up", [`**${out.title}**`, ...out.lines].join("\n"), [Number(input.dealId)], "owner_and_claude") : "That deal is not on file.";
  }),
});

/**
 * THE ONE LETTER OPENER (plan 11-02 step 6; the testing lane's ORDER row 7: open_letter is the one opener, with open_loi's out-of-date check
 * and its label; open_loi is removed). The newest letter on the deal, opened with its card in one tap, saying when it is older than the
 * deal's terms (by the rounds read now or the letter's own out-of-date mark, labeled out_of_date) and what is still blank.
 */
const OPEN_LETTER = defineCapability({
  name: "open_letter", label: "Opening the letter", module: "realestate", ...read,
  catalog: "Use when the owner wants to see a deal's letter already drafted, or asks where it stands.",
  input: { dealId },
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../loiWork")).execSendLoi(biz, ctx.said, { dealId: Number(input.dealId) })),
});

export const CLIENT_WORK_CAPABILITIES: Capability[] = [CATCH_UP, CLIENT_HANDOFF, HOLDING_UP, OPEN_LETTER];
