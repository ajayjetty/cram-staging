/**
 * The weekly learning pass, the Brain's loop closer (PLAN-brain.md, B4).
 *
 * Once a week per business: look at WHAT SHIPPED (campaigns sent, posts published)
 * next to WHAT THE SIGNALS DID (week-over-week channel deltas), distill ONE honest
 * "what worked / what didn't" note, and remember it. The notes are injected into
 * every prompt via businessContext, so the strategist, the composer, and the goal
 * brain plan next week knowing what last week actually did.
 *
 * Honesty rules:
 *   - Nothing shipped AND nothing moved → nothing to learn → no LLM call, no note.
 *   - The model may answer NONE ("the evidence doesn't support a lesson"), that
 *     is a valid, saved-nothing outcome, not a failure.
 *   - The prompt reads the newest notes; the owner sees each one land as an Ivy feed
 *     item, so this never becomes an invisible database habit.
 *
 * KEPT TYPED (0045; was one JSON column): each week is a row of businessLearnings (its day, its note; none for a quiet
 * week), only ever added to. The business row carries them, oldest first (businessRow.ts weeklyLearnings).
 */
import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import { invokeLLM } from "./_core/llm";
import { outputForm } from "./_core/outputForms";
import {
  getActiveBusinesses,
  getBusinessById,
  getCampaignsByBusinessId,
  getChannelSignalsSince,
  getDb,
  getSocialPostsByBusiness,
  insertFeedItem,
} from "./db";
import { eq, max } from "drizzle-orm";
import { businessLearnings } from "../drizzle/schema";
import { summarizeSignals, type WeekDelta } from "./signals";

export const LEARNING_LIMITS = {
  businessesPerTick: 2,
  /** A business learns at most once per this many days. */
  minGapDays: 6,
} as const;

export function learningDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LEARNING_DISABLED === "1";
}

const DAY_MS = 86_400_000;

export type LearningNote = { day: string; note: string };

/**
 * The business's learning rows (oldest first) as notes, as the list was kept before 0045: every real note, then the newest
 * row even when it is a quiet week's (note "", it only moves the clock). Every note is kept, whole. Pure.
 */
export function learningNotes(rows: ReadonlyArray<{ day: string; note: string | null }>): LearningNote[] {
  const all = rows.map(x => ({ day: String(x.day).slice(0, 10), note: x.note ? x.note.trim() : "" })).filter(x => x.day);
  const last = all[all.length - 1];
  return [...all.slice(0, -1).filter(n => n.note), ...(last ? [last] : [])];
}

/** The prompt block. Empty when there is nothing learned yet. */
export function learningsContext(notes: LearningNote[]): string {
  const real = notes.filter(n => n.note);
  if (real.length === 0) return "";
  const lines = real.map(n => `• (${n.day}) ${n.note}`);
  return `WHAT RECENTLY WORKED (weekly learnings from this business's own results, let these shape new plans):\n${lines.join("\n")}`;
}

// ─── Evidence ───────────────────────────────────────────────────────────────────

type CampaignLike = { title?: string | null; campaignType?: string | null; status: string; sentAt?: Date | string | null; updatedAt?: Date | string | null };
type PostLike = { platform?: string | null; status: string; postedAt?: Date | string | null; content?: string | null };

/** What shipped + what moved, as plain text for the distiller. Null = nothing to learn. */
export function buildLearningEvidence(
  campaigns: CampaignLike[],
  posts: PostLike[],
  deltas: WeekDelta[],
  now = new Date(),
): string | null {
  const cutoff = now.getTime() - 7 * DAY_MS;
  const recent = (d: Date | string | null | undefined) => {
    if (!d) return false;
    const t = new Date(d).getTime();
    return Number.isFinite(t) && t >= cutoff && t <= now.getTime();
  };

  const shippedCampaigns = campaigns.filter(c => c.status === "sent" && recent(c.sentAt ?? c.updatedAt));
  const shippedPosts = posts.filter(p => p.status === "posted" && recent(p.postedAt));
  const movers = deltas.filter(d => d.deltaPct !== null || d.thisWeek > 0);

  if (shippedCampaigns.length === 0 && shippedPosts.length === 0 && movers.length === 0) return null;

  const lines: string[] = [];
  if (shippedCampaigns.length) {
    lines.push("Shipped this week:");
    for (const c of shippedCampaigns) {
      lines.push(`- ${c.campaignType ? c.campaignType : "campaign (type not on file)" /* Rule 4 */}: "${c.title ?? "untitled"}"`);
    }
  }
  if (shippedPosts.length) {
    if (!lines.length) lines.push("Shipped this week:");
    for (const p of shippedPosts) {
      lines.push(`- ${p.platform ?? "social"} post: "${(p.content ?? "").split("\n")[0]}"`);
    }
  }
  if (movers.length) {
    lines.push("Channel numbers, week over week:");
    for (const d of movers) {
      const delta = d.deltaPct === null ? "new" : `${d.deltaPct >= 0 ? "+" : ""}${d.deltaPct}%`;
      lines.push(`- ${d.channel} ${d.metric}: ${d.thisWeek} (${delta})`);
    }
  }
  return lines.join("\n");
}

// ─── Distillation ───────────────────────────────────────────────────────────────

/** The lesson's form, held to by Claude's structured output. */
const WEEKLY_LESSON_FORM = outputForm({
  name: "weekly_lesson",
  strict: true,
  schema: {
    type: "object",
    properties: { lesson: { type: ["string", "null"], description: "The one lesson, a single sentence under 30 words; null when the evidence supports none." } },
    required: ["lesson"],
    additionalProperties: false,
  },
});

export async function distillLearning(bizName: string, evidence: string): Promise<string | null> {
  const res = await invokeLLM({
    messages: [{
      role: "user",
      content: `You are the analyst for ${bizName}, a business. Below is what their crew shipped this week and what their channel numbers did.

${evidence}

Distill ONE lesson for next week's planning, as a single sentence under 30 words. It must be defensible from the evidence, connect what shipped to what moved only when the connection is plausible, and prefer "X coincided with Y" over claiming causation. If the evidence doesn't support any lesson, set lesson to null.

Reply as JSON: {"lesson": "<the single sentence, no quotes, no preamble>"} or {"lesson": null}.`,
    }],
    response_format: { type: "json_schema", json_schema: WEEKLY_LESSON_FORM },
  } as any);
  const raw = (((res as any)?.choices?.[0]?.message?.content ?? "") as string).trim();
  let lesson: unknown = null;
  try { lesson = (JSON.parse(raw) as { lesson?: unknown }).lesson; } catch { return null; }
  const note = typeof lesson === "string" ? lesson.trim() : "";
  if (!note || note.length > 240) return null;
  return note;
}

// ─── The tick ───────────────────────────────────────────────────────────────────

let cursor = 0;

export async function runLearningTick(now = new Date()): Promise<void> {
  if (learningDisabled()) return;
  const businesses = await getActiveBusinesses();
  if (!businesses.length) return;

  const due = businesses.filter(b => {
    const notes = learningNotes(b.weeklyLearnings);
    const last = notes.length ? new Date(notes[notes.length - 1].day).getTime() : 0;
    return now.getTime() - last > LEARNING_LIMITS.minGapDays * DAY_MS;
  });
  if (!due.length) return;

  const start = cursor % due.length;
  const slice = due.slice(start, start + LEARNING_LIMITS.businessesPerTick);
  cursor = (start + slice.length) % Math.max(due.length, 1);

  for (const b of slice) await withBusinessScope(b.id, async () => {
    try {
      await learnForBusiness(b.id, now);
    } catch (e: any) {
      console.error(`[learning] business ${b.id}:`, e?.message);
    }
  });
}

export async function learnForBusiness(businessId: number, now = new Date()): Promise<void> {
  const biz = await getBusinessById(businessId);
  if (!biz) return;

  const [campaigns, posts, signalRows] = await Promise.all([
    getCampaignsByBusinessId(businessId),
    getSocialPostsByBusiness(businessId),
    getChannelSignalsSince(businessId, new Date(now.getTime() - 14 * DAY_MS).toISOString().slice(0, 10)),
  ]);
  const evidence = buildLearningEvidence(campaigns as any, posts as any, summarizeSignals(signalRows as any, now), now);
  if (!evidence) {
    // A quiet week still advances the clock, "nothing shipped" is this week's answer.
    await stampLearning(biz, { day: now.toISOString().slice(0, 10), note: "" }, false);
    return;
  }

  const note = await distillLearning(biz.name, evidence);
  if (!note) {
    await stampLearning(biz, { day: now.toISOString().slice(0, 10), note: "" }, false);
    return;
  }

  await stampLearning(biz, { day: now.toISOString().slice(0, 10), note }, true);
  await insertFeedItem({
    businessId,
    feedType: "task_update",
    agentType: "analyst",
    content: `🧠 This week's learning: ${note}`,
    metadata: { source: "learning" },
  } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
}

/** Adds the week's row (its note none for a quiet-week stamp, which only moves the clock). Nothing is removed. */
async function stampLearning(
  biz: { id: number },
  entry: LearningNote,
  keepNote: boolean,
): Promise<void> {
  try {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const [{ top }] = await db.select({ top: max(businessLearnings.position) }).from(businessLearnings).where(eq(businessLearnings.businessId, biz.id));
    await db.insert(businessLearnings).values({ businessId: biz.id, position: (top ?? -1) + 1, day: entry.day, note: keepNote && entry.note ? entry.note : null });
  } catch (e) {
    backgroundWriteFailed("keeping the weekly learning note", e);
  }
}
