/**
 * WHICH OPEN DEALS ARE LIKELY TO CLOSE (server/dealScoring.ts). Learned from this account's own finished deals, each read as it
 * stood two weeks in, and judged on the newest ones first. With too little history or no real signal, it says so and scores none.
 * No model call; reads only.
 */
import { defineCapability, type Capability } from "../../../capabilities/define";
import { printedResult } from "../../../records/renderRecords";
import { labelJudgment } from "../../../_core/judgmentLabels";
import { brokerageRun } from "./call";

const SCORE_DEALS = defineCapability({
  name: "score_deals", label: "Scoring your open deals", module: "realestate", tier: "record", reads: "his records", insideOnly: true, why: "Reading changes nothing",
  catalog: "Use when the owner asks for a deal's chance of closing: which deals are likely or most likely to close, or to score, rank, order or prioritize open deals by that chance, or which deal to work on first. A list or count of deals is query_records; a chance or a ranking of deals is this tool.",
  input: {},
  run: async (ctx) => brokerageRun(ctx, {}, async () => {
    const { scoreDeals } = await import("../../../dealScoring");
    const out = scoreDeals(await (await import("../dealScoringData")).dealHistories(ctx.biz.id));
    const e = out.evidence;
    const how = `Learned from ${e.learnedFrom} finished deal(s), each as it stood ${e.snapshotDays} days after it opened, and checked on the ${e.judgedOn} newest${e.auc != null ? `: it ranked a won deal above a lost one ${Math.round(e.auc * 100)}% of the time (50% is a coin)` : ""}.`;
    // Nothing scored is a typed "none" the reply may state (judgmentLabels.ts), as query_records and match say theirs.
    if (!out.ok) { labelJudgment("none", "deal", [], ["deal", "deals", "finished deal", "finished deals", "closed deal", "closed deals"]); return printedResult("score_deals", [`No deal is scored. ${out.why}`, how].join("\n"), [], "owner_and_claude"); }
    const lines = out.scored.map((s) => `- ${s.title} (#${s.id}): ${Math.round(s.chance * 100)}% likely to close${s.drivers.length ? `; ${s.drivers.join(", ")}` : ""}`);
    return printedResult("score_deals", [`${out.scored.length} open deal(s), most likely to close first:`, ...lines, how, "A chance, not a promise: it uses only what was on file at the time, never anything filled in after a deal ended."].join("\n"), out.scored.map((s) => s.id), "owner_and_claude");
  }),
});

const SCORE_LEADS = defineCapability({
  name: "score_leads", label: "Scoring your leads", module: "realestate", tier: "record", reads: "his records", insideOnly: true, why: "Reading changes nothing",
  catalog: "Use when the owner asks for a lead's chance of becoming a deal: which leads or contacts are likely or most likely to become deals, or to score, rank, order or prioritize leads by that chance, or who to follow up first. A list or count of leads is query_records; a chance or a ranking of leads is this tool.",
  input: {},
  run: async (ctx) => brokerageRun(ctx, {}, async () => {
    const { scoreLeads } = await import("../../../leadScoring");
    const out = scoreLeads(await (await import("../leadScoringData")).leadHistories(ctx.biz.id));
    const e = out.evidence;
    const how = `Learned from ${e.learnedFrom} lead(s) whose outcome is known (on a deal within 60 days of being added, or not), each as it stood ${e.snapshotDays} days after it was added, and checked on the ${e.judgedOn} newest${e.auc != null ? `: it ranked a lead that became a deal above one that did not ${Math.round(e.auc * 100)}% of the time (50% is a coin)` : ""}.`;
    if (!out.ok) { labelJudgment("none", "lead", [], ["lead", "leads"]); return printedResult("score_leads", [`No lead is scored. ${out.why}`, how].join("\n"), [], "owner_and_claude"); }
    const lines = out.scored.map((s) => `- ${s.title} (#${s.id}): ${Math.round(s.chance * 100)}% likely to become a deal${s.drivers.length ? `; ${s.drivers.join(", ")}` : ""}`);
    return printedResult("score_leads", [`${out.scored.length} open lead(s), most likely first:`, ...lines, how, "A chance, not a promise: it uses only what was on file at the time, never anything filled in after a lead became a deal."].join("\n"), out.scored.map((s) => s.id), "owner_and_claude");
  }),
});

export const DEAL_SCORE_CAPABILITIES: Capability[] = [SCORE_DEALS, SCORE_LEADS];
