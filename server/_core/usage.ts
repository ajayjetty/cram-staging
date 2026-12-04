/**
 * What this server process has spent on models, counted where every call goes through.
 *
 * The test harness ran the account's credit to zero in two days (2026-09-24): three runs
 * of every situation, full passes, a routing set, all on gpt-4o, with no number anywhere
 * saying what a run cost. The chat traces record only the main call's tokens, so judges,
 * the rewrite and embeddings were invisible. Every response is counted here instead, and
 * the harness reads the total before and after a run and stops at its budget.
 *
 * Two readers. The in-process tally answers "what did that run cost" (the eval budget).
 * The `aiUsage` table answers "what does an ACCOUNT cost, and on which feature"
 * (PLAN-cost-per-account.md): one row per call, with the business and the feature taken
 * from the async context (usageScope.ts), written in batches so it never competes for the
 * pooler's fifteen connections. Prices are list prices, marked as estimates; no balance.
 */
import { currentUsage } from "./usageScope";
import { currentTurnId } from "./turnScope";
import { addToTurn } from "./otel";
import { IMAGE_PRICE, PRICES, UNKNOWN_PRICED_AS } from "./models";

type Tally = { calls: number; prompt: number; cached: number; completion: number };
const byModel = new Map<string, Tally>();

/**
 * Dollars per million: [input, reused input, output], for the calls that are not Claude's (the
 * answer-engine probes, pictures, search vectors). A Claude call is priced from Claude's own counts
 * (claudeClient.ts claudeCostUsd, with the reuse charges) and passed in as costUsd.
 */
// The price list itself is with the model names, in the one place they are written (Improvement 39).

const priceOf = (model: string): [number, number, number] => {
  const m = model.toLowerCase();
  const key = Object.keys(PRICES).sort((a, b) => b.length - a.length).find((k) => m.startsWith(k));
  return key ? PRICES[key] : PRICES[UNKNOWN_PRICED_AS];
};
const imagePriceOf = (model: string): number => {
  const m = model.toLowerCase();
  // parse-only: the model id against the price table
  const key = Object.keys(IMAGE_PRICE).find((k) => m.includes(k));
  return key ? IMAGE_PRICE[key] : 0.04;
};

/** What one call cost, in US dollars, at list price. */
export function costOf(model: string, prompt: number, cached: number, completion: number, images = 0, feeUsd = 0): number {
  const [pin, pcached, pout] = priceOf(model);
  const tokens = (Math.max(0, prompt - cached) * pin + cached * pcached + completion * pout) / 1e6;
  return tokens + images * imagePriceOf(model) + feeUsd;
}

type UsageExtra = {
  /** How long the call took, in milliseconds. Every caller says it. */
  ms: number;
  /** Overrides the scope's feature: "geo", "image". */
  feature?: string;
  /** What this one call is for, added after the scope's own: "chat" + "judge.claim". */
  purpose?: string;
  images?: number;
  /** A per-request charge on top of tokens (a web search, a grounding call). */
  feeUsd?: number;
  /** What this call cost, worked out from the vendor's own counts (a Claude call: claudeCostUsd). Wins over the table. */
  costUsd?: number;
};

let spentMicros = 0;
/** What this process has spent on model calls, in dollars. */
export const spentThisProcessUsd = (): number => spentMicros / 1e6;

/**
 * A HARD LIMIT FOR A PAID TEST RUN (MODEL_SPEND_LIMIT_USD; unset for a normal server). A call is refused before it goes
 * once what is spent, plus room for that call (MODEL_SPEND_RESERVE_USD, default 0.10), would pass the limit.
 */
export function spendLimitRefusal(): string | null {
  const limit = Number(process.env.MODEL_SPEND_LIMIT_USD);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const reserve = Number(process.env.MODEL_SPEND_RESERVE_USD);
  const room = Number.isFinite(reserve) && reserve >= 0 && process.env.MODEL_SPEND_RESERVE_USD ? reserve : 0.1;
  return spentThisProcessUsd() + room > limit ? `The spend limit of $${limit.toFixed(2)} for this run is reached ($${spentThisProcessUsd().toFixed(4)} spent), so this model call was not made.` : null;
}

export function recordUsage(model: string | undefined, prompt: number | undefined, cached: number | undefined, completion: number | undefined, extra: UsageExtra): void {
  const key = (model ?? "unknown").trim() || "unknown";
  const t = byModel.get(key) ?? { calls: 0, prompt: 0, cached: 0, completion: 0 };
  t.calls += 1;
  t.prompt += prompt || 0;
  t.cached += cached || 0;
  t.completion += completion || 0;
  byModel.set(key, t);

  const scope = currentUsage();
  const micros = Math.round((typeof extra.costUsd === "number" && Number.isFinite(extra.costUsd) && extra.costUsd >= 0
    ? extra.costUsd + (extra.feeUsd ?? 0)
    : costOf(key, prompt || 0, cached || 0, completion || 0, extra.images ?? 0, extra.feeUsd ?? 0)) * 1e6);
  spentMicros += micros;
  // The chat turn this call ran inside, if any, counts it as its own (Improvement 123).
  addToTurn(micros);
  // Work with its own money cap reads what it has spent (usageScope.ts, spend).
  if (scope.spend) scope.spend.usd += micros / 1e6;
  queueRow({
    businessId: scope.businessId ?? null,
    feature: featureOf(scope, extra),
    model: key.slice(0, 96),
    promptTokens: prompt || 0,
    cachedTokens: cached || 0,
    completionTokens: completion || 0,
    images: extra.images ?? 0,
    costMicros: micros,
    ms: Math.max(0, Math.round(extra.ms)),
    // The chat turn it ran in, so a turn's cost joins to its trace (Phase 4: the column was missing, cost per turn could not be read).
    turnId: currentTurnId(),
  });
}

/**
 * The row's feature: the scope's feature, then what the call is for, most general first:
 * "chat.decide", "chat.judge.claim", "chat.tool.build_website", "chat.tool.build_website.embed".
 * `pnpm usage` groups by it, so each layer of a turn shows its own cost.
 */
export function featureOf(scope: { feature?: string; purpose?: string }, extra: { feature?: string; purpose?: string } = {}): string {
  return [extra.feature ?? scope.feature ?? "other", scope.purpose, extra.purpose].filter(Boolean).join(".").slice(0, 48);
}

// ── The table, written in batches ────────────────────────────────────────────

type UsageRow = {
  businessId: number | null; feature: string; model: string;
  promptTokens: number; cachedTokens: number; completionTokens: number; images: number; costMicros: number; ms: number;
  /** The chat turn's run id, or null outside one. */
  turnId?: string | null;
  /** When the call answered, not when its batch was written (up to five seconds later): a
   *  message's cost is the calls inside its window (server/turnCost.ts, Telemetry 1). */
  createdAt?: Date;
};

const pending: UsageRow[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_MS = 5_000;
const FLUSH_AT = 50;

/** Tests and scripts that never set a database do not write. */
const writes = () => !process.env.VITEST && process.env.NODE_ENV !== "test" && process.env.AI_USAGE_OFF !== "1";

function queueRow(row: UsageRow): void {
  if (!writes()) return;
  pending.push({ ...row, createdAt: row.createdAt ?? new Date() });
  if (pending.length >= FLUSH_AT) void flushUsage();
  else if (!timer) {
    timer = setTimeout(() => { timer = null; void flushUsage(); }, FLUSH_MS);
    timer.unref?.();
  }
}

/** Write what is queued. Never throws: a failed write loses a few rows, never a turn. */
export async function flushUsage(): Promise<void> {
  if (!pending.length) return;
  const rows = pending.splice(0, pending.length);
  try {
    const [{ getDb }, { aiUsage }, { outsideScope }] = await Promise.all([import("../db"), import("../../drizzle/schema"), import("../tenant")]);
    // OUTSIDE ANY ACCOUNT'S SCOPE (the review, 10-01). The queue is the whole process's, and
    // its timer is armed inside whichever request queued first: with the account wall on, the
    // write ran as that account, the wall refused the batch for holding other accounts' rows,
    // and every row in it was lost. Each row carries its own business; this write is ours.
    await outsideScope(async () => {
      const db = await getDb();
      if (!db) return;
      await db.insert(aiUsage).values(rows as never);
    });
  } catch (e: unknown) {
    console.warn(`[usage] ${rows.length} rows not written: ${e instanceof Error ? e.message : "unknown"}`);
  }
}
