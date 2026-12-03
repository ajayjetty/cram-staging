/**
 * WHICH OPEN DEALS ARE LIKELY TO CLOSE (server/dealScoring.ts). Learned from this account's own finished deals, each read as it
 * stood two weeks in, and judged on the newest ones first. With too little history or no real signal, it says so and scores none.
 * No model call; reads only.
 */
import { defineCapability, type Capability } from "../../../capabilities/define";
import { printedResult } from "../../../records/renderRecords";
import { brokerageRun } from "./call";

const SCORE_DEALS = defineCapability({
  name: "score_deals", label: "Scoring your open deals", module: "realestate", tier: "record", reads: "his records", insideOnly: true, why: "Reading changes nothing",
  catalog: "Use when the owner asks which deals are likely to close, or which to work on first.",
  input: {},
  run: async (ctx) => brokerageRun(ctx, {}, async () => {
    const { scoreDeals } = await import("../../../dealScoring");
    const out = scoreDeals(await (await import("../dealScoringData")).dealHistories(ctx.biz.id));
    const e = out.evidence;
    const how = `Learned from ${e.learnedFrom} finished deal(s), each as it stood ${e.snapshotDays} days after it opened, and checked on the ${e.judgedOn} newest${e.auc != null ? `: it ranked a won deal above a lost one ${Math.round(e.auc * 100)}% of the time (50% is a coin)` : ""}.`;
    if (!out.ok) return printedResult("score_deals", [`No deal is scored. ${out.why}`, how].join("\n"), [], "owner_and_claude");
    const lines = out.scored.map((s) => `- ${s.title} (#${s.id}): ${Math.round(s.chance * 100)}% likely to close${s.drivers.length ? `; ${s.drivers.join(", ")}` : ""}`);
    return printedResult("score_deals", [`${out.scored.length} open deal(s), most likely to close first:`, ...lines, how, "A chance, not a promise: it uses only what was on file at the time, never anything filled in after a deal ended."].join("\n"), out.scored.map((s) => s.id), "owner_and_claude");
  }),
});

export const DEAL_SCORE_CAPABILITIES: Capability[] = [SCORE_DEALS];
