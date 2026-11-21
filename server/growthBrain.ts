/**
 * The growth loop's BRAIN, ranking.
 *
 * The loop is: goals → strategy → prioritized opportunities → tasks → analytics →
 * loop back. This module owns the "prioritized" and "loop back" parts: given the
 * business's goals, its Game Plan, an analytics snapshot, and what PAST
 * opportunities actually produced, it scores each open opportunity so the owner's
 * home page leads with the thing most worth doing.
 *
 * Two layers, deliberately:
 *
 *  1. `heuristicScore`, a pure, deterministic baseline. No network, no LLM, fully
 *     unit-tested. It encodes the one thing we know for certain without a model:
 *     an unanswered 1-star review outranks a nice-to-have landing page tweak, and
 *     an opportunity covering 40 people outranks the identical one covering 2.
 *  2. `rankOpportunities`, an LLM pass that ADJUSTS the baseline using context a
 *     lookup table can't have (this owner's stated goals, their active plays, what
 *     worked last month). It FAILS OPEN: any error, timeout, or malformed reply and
 *     we keep the heuristic order. The brain can never take the page down.
 *
 * Following the classifier pattern already in routers.ts (`classifyDomainFit` et al.):
 * `invokeLLM`, no `response_format`, `extractJsonObject`, tiny `maxTokens`, fail open.
 */
import { invokeLLM } from "./_core/llm";
import { extractJsonObject } from "./businessContext";

// ─── Feature flags ───────────────────────────────────────────────────────────
// ⚠️ Read straight from process.env rather than server/_core/env.ts on purpose:
// env.ts was owned by another workstream while this landed. These belong in ENV
// (as `growthLoop` / `growthBrain`) once that file is free, behaviour is identical,
// it's just the read site that should move.
//
//   GROWTH_LOOP=on   master switch. Persists opportunities, ranks them, and runs the
//                    scheduler steps. OFF (the default) = today's exact behaviour:
//                    opportunities are derived on read, nothing is written, nothing
//                    is ranked, the scheduler tick is unchanged.
//   GROWTH_BRAIN=off opt OUT of just the LLM ranking pass while keeping persistence.
//                    Scores then come from the deterministic heuristic alone. Useful
//                    for keeping token spend at zero while the rest of the loop runs.
export function growthLoopEnabled(): boolean {
  return (process.env.GROWTH_LOOP ?? "off").toLowerCase() === "on";
}
export function growthBrainEnabled(): boolean {
  return growthLoopEnabled() && (process.env.GROWTH_BRAIN ?? "on").toLowerCase() !== "off";
}

// ─── Deterministic baseline ──────────────────────────────────────────────────

/**
 * Base urgency per opportunity type, 0-100. This is a judgement call about the
 * business, not a technical constant: it says an unhappy customer waiting on a
 * reply beats a draft waiting to be sent, which beats a page waiting to be tidied.
 */
export const TYPE_BASE_SCORE: Record<string, number> = {
  review_reply: 95, // an unhappy review with no answer, reputation damage accruing right now
  review_reply_approve: 80, // the crew already wrote it; one click ships it
  send_campaign: 70,
  followup_opened: 66, // they read it and didn't act — warmest audience there is
  win_back: 60,
  approve_posts: 55,
  followup_unopened: 50,
  microsite_publish: 45,
  play: 40, // a Game Plan play the owner hasn't started
  microsite_review: 34,
  offer_live: 22, // already running; surfaced for awareness, not action
  campaign_scheduled: 20,
  // Was 15, dead last, below every awareness item. A live partnership is the one thing
  // on this list reaching an audience the business doesn't already own, so burying it
  // was backwards. Still below `play` (40), which is work not yet started.
  partnership_active: 35,
};

const DEFAULT_BASE = 30;

/** Score floor/ceiling, keeps every path (heuristic and LLM) in one comparable range. */
export const SCORE_MIN = 0;
export const SCORE_MAX = 100;
export const clampScore = (n: number): number =>
  Math.max(SCORE_MIN, Math.min(SCORE_MAX, Math.round(Number.isFinite(n) ? n : 0)));

export type ScorableOpportunity = {
  type: string;
  /** How many underlying rows it covers (reviews, contacts, drafts…). */
  count?: number;
  /** Age in days of the underlying situation, when known. */
  ageDays?: number;
  state?: string;
};

/**
 * Deterministic score for one opportunity. Pure, same input, same output, no I/O.
 *
 * base(type) + reach bonus + age bonus, clamped. The bonuses are logarithmic so a
 * big list beats a small one without a 200-contact campaign burying every review.
 */
export function heuristicScore(o: ScorableOpportunity): number {
  const base = TYPE_BASE_SCORE[o.type] ?? DEFAULT_BASE;
  // Reach: 1 → +0, 5 → +7, 25 → +14, 100 → +20. Saturates deliberately.
  const count = Math.max(1, Math.floor(o.count ?? 1));
  const reach = Math.min(20, Math.round(Math.log2(count) * 3));
  // Age: something that has been waiting a week is more urgent than today's item,
  // but only up to a point, after ~3 weeks it stops climbing rather than pinning
  // stale work to the top of the page forever.
  const age = Math.min(10, Math.round((o.ageDays ?? 0) / 2));
  // Already-running work is informational; never let it outrank a real decision.
  const inMotionPenalty = o.state === "in_progress" ? 15 : 0;
  return clampScore(base + reach + age - inMotionPenalty);
}

// ─── LLM ranking pass ────────────────────────────────────────────────────────

export type RankableOpportunity = ScorableOpportunity & {
  sourceKey: string;
  title: string;
  goalKey?: string | null;
  tool?: string | null;
  value?: string | null;
};

export type RankContext = {
  businessName: string;
  /** The owner's goals, in their own vocabulary (see server/verticals.ts). */
  goals: string[];
  /** One-paragraph Game Plan overview, when the business has one. */
  strategySummary?: string | null;
  /** Open plays, title + tool. */
  plays: Array<{ title: string; tool?: string | null; status?: string | null }>;
  /** Analytics snapshot (already formatted for a prompt), when available. */
  analytics?: string | null;
  /** What previous opportunities actually produced, the learning signal. */
  outcomes: Array<{ type: string; title: string; outcome: string }>;
};

export type Ranking = { score: number; reason: string };

/**
 * Ask the model to re-rank the open opportunities against this business's goals,
 * plan and history. Returns a map keyed by `sourceKey`.
 *
 * A failed call or an answer with no rankings THROWS its direct error (the owner, 10-05):
 * nothing is scored, and no coded order stands in as if the ranking had worked. Unknown
 * keys and non-numeric scores are left out; out-of-range scores are clamped.
 */
export async function rankOpportunities(
  ctx: RankContext,
  opportunities: RankableOpportunity[],
): Promise<Map<string, Ranking>> {
  const out = new Map<string, Ranking>();
  if (!growthBrainEnabled() || opportunities.length === 0) return out;

  // Every opportunity is ranked, highest baseline first; none is left on its baseline unread.
  const slice = [...opportunities]
    .sort((a, b) => heuristicScore(b) - heuristicScore(a));

  {
    const lines = slice.map(
      (o, i) =>
        `${i + 1}. key=${o.sourceKey} | type=${o.type} | "${o.title}"` +
        `${o.goalKey ? ` | serves goal: ${o.goalKey}` : ""}` +
        `${o.count && o.count > 1 ? ` | covers ${o.count}` : ""}` +
        ` | baseline ${heuristicScore(o)}`,
    );
    const history = ctx.outcomes.length
      ? ctx.outcomes.map((o) => `  - ${o.type}: "${o.title}" → ${o.outcome}`).join("\n")
      : "  (nothing has been completed through the loop yet)";
    const playLines = ctx.plays.length
      ? ctx.plays.map((p) => `  - ${p.title}${p.tool ? ` [${p.tool}]` : ""}${p.status ? ` (${p.status})` : ""}`).join("\n")
      : "  (no active plan)";

    const resp = await invokeLLM({
      messages: [
        {
          role: "system",
          // say-ok: an instruction to the model, not words to him
          content: `You prioritise work for "${ctx.businessName}", a business. You are given the opportunities its crew found, each with a baseline urgency score (0-100).

Re-score each one from 0-100 for how much it is worth doing NEXT, judging by:
- the owner's stated GOALS (weight these heavily, an opportunity that directly serves a stated goal should beat one that doesn't),
- the active plan,
- what past work actually produced (repeat what worked; de-prioritise what didn't),
- how many people or how much money it plausibly moves.

Stay close to the baseline unless you have a concrete reason from the context above; move a score by more than 25 points only when the goals or history clearly justify it. Anything that looks like an unhappy customer waiting on a response stays near the top.

For each, also give a REASON: at most 12 words, plain English, addressed to the owner, saying why it ranks there. No jargon, no restating the title.

Reply with ONLY this JSON, nothing else:
{"rankings":[{"key":"<the key given>","score":<0-100>,"reason":"<short reason>"}]}`,
        },
        {
          role: "user",
          content: `GOALS: ${ctx.goals.length ? ctx.goals.join(", ") : "(none set)"}
PLAN: ${ctx.strategySummary ? ctx.strategySummary : "(none)"}
ACTIVE PLAYS:
${playLines}
${ctx.analytics ? `\nCURRENT NUMBERS:\n${ctx.analytics}\n` : ""}
WHAT PAST WORK PRODUCED:
${history}

OPPORTUNITIES TO RANK:
${lines.join("\n")}`,
        },
      ],
      // Every item × {key, score, 12-word reason}; no output ceiling. 700 was too tight: a real account
      // with 15 opportunities truncated the JSON array mid-object, so extractJsonObject
      // returned nothing and every reason silently came back empty while the heuristic
      // scores still looked fine, the failure was invisible from the page.
    });

    const msg = resp.choices[0]?.message as { content?: string; reasoning?: string } | undefined;
    const raw = msg?.content ?? "";
    const obj = extractJsonObject(raw);
    const rankings = obj?.rankings;
    if (!Array.isArray(rankings)) {
      throw new Error(
        `The opportunities were not ranked: ` +
        (raw.trim()
          ? `the AI's answer held no rankings (${raw.trim().slice(0, 200)}).`
          : `the AI returned no text (stop reason: ${(resp.choices[0] as { finish_reason?: string | null } | undefined)?.finish_reason ?? "none"}).`),
      );
    }

    const known = new Set(slice.map((o) => o.sourceKey));
    for (const r of rankings) {
      const row = r as { key?: unknown; score?: unknown; reason?: unknown };
      const key = typeof row.key === "string" ? row.key.trim() : "";
      // Only accept keys we actually asked about, a hallucinated key must not
      // create or mis-score a row.
      if (!key || !known.has(key)) continue;
      const score = typeof row.score === "number" ? clampScore(row.score) : null;
      if (score === null) continue;
      const reason = typeof row.reason === "string" ? row.reason.trim() : "";
      out.set(key, { score, reason });
    }
  }
  return out;
}

/**
 * Merge LLM rankings over the heuristic baseline. Anything the brain didn't score
 * (or scored invalidly) keeps its deterministic score, so the result is always a
 * complete, comparable set.
 */
export function applyRankings(
  opportunities: RankableOpportunity[],
  rankings: Map<string, Ranking>,
): Array<{ sourceKey: string; score: number; reason: string | null }> {
  return opportunities.map((o) => {
    const r = rankings.get(o.sourceKey);
    return {
      sourceKey: o.sourceKey,
      score: r ? r.score : heuristicScore(o),
      reason: r?.reason ? r.reason : null,
    };
  });
}
