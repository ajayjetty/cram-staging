/**
 * Turning a goal the owner typed into the steps that reach it.
 *
 * WHY THIS EXISTS
 *
 * `createGoal` accepted a title with no moves and wrote ONE placeholder step named after
 * the goal itself, so "rank my website in seo more" became a goal whose only step was
 * "rank my website in seo more", 0/1 done. The comment there said the planner would seed
 * the plan on the goal's first turn; nothing ever did. Every owner-created goal was a
 * one-step stub with no plan behind it, which is what made the Goals section look like it
 * had lost its step-wise thinking.
 *
 * A goal is a destination. Steps are how you get there, and they have to be different from
 * the destination or the plan says nothing.
 *
 * A failed call, or an answer that is not a real plan, is thrown as the direct error (the
 * owner, 10-05): no stand-in step is written in its place.
 */
import { invokeLLM } from "./_core/llm";
import { buildBusinessContext, extractJsonObject, industryLabel } from "./businessContext";

export type GoalStep = { title: string; detail?: string };

/** Fewer than this is not a plan; the range is what the model is asked for, and every step it gives is kept. */
export const MIN_STEPS = 3;
export const MAX_STEPS = 6;

type BizLike = {
  name: string;
  industry: string;
  vertical?: string | null;
  address?: string | null;
};

export async function planStepsForGoal(biz: BizLike, goalTitle: string): Promise<GoalStep[]> {
  const title = (goalTitle ?? "").trim();
  if (!title) throw new Error("Planning the goal's steps failed: the goal has no title.");

  const trade = String(biz.vertical ?? "").trim() || industryLabel(biz.industry);
  const prompt = `${buildBusinessContext(biz as never)}

The owner has set themselves this goal, in their own words:

  "${title}"

Break it into the ${MIN_STEPS}-${MAX_STEPS} steps that actually reach it, in the order they should happen.

Rules:
- A step is a CONCRETE piece of work, not a restatement of the goal. "${title}" must NOT appear as a step.
- Order them: the thing that unblocks the others comes first.
- Write them for a ${trade} owner, in plain words they would use, naming their own business and area where it helps.
- Each step needs a short title (under 60 characters) and one sentence saying what doing it involves.
- No timeframes, no budgets, no numbers you cannot know.

Return STRICT JSON only:
{"steps":[{"title":"...","detail":"..."}]}`;

  const resp = await invokeLLM({
    messages: [
      {
        role: "system",
        content:
          "You break a business goal into the concrete steps that reach it. Each step is work someone can start on Monday, never a restatement of the goal. Output STRICT JSON only.",
      },
      { role: "user", content: prompt },
    ],
  });
  const text = (resp.choices?.[0]?.message?.content as string) ?? "";
  const steps = parseGoalSteps(text, title);
  if (!steps.length) throw new Error(`Planning the goal's steps failed: the answer had fewer than ${MIN_STEPS} usable steps.`);
  return steps;
}

/**
 * Parse and vet a planned set of steps. Exported so the rules are testable without a call.
 *
 * Returns [] rather than a partial plan when the answer is unusable: two vague half-steps
 * would look like a plan while being worth less than one, so the caller says it failed.
 */
export function parseGoalSteps(text: string, goalTitle: string): GoalStep[] {
  const obj = extractJsonObject(text) as { steps?: unknown } | null;
  const raw = Array.isArray(obj?.steps) ? obj!.steps : [];
  const goal = norm(goalTitle);

  const out: GoalStep[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const s = item as Record<string, unknown>;
    // parse-only: collapses whitespace in a step title
    const t = String(s.title ?? "").trim().replace(/\s+/g, " ");
    if (!t) continue;
    // A step that merely echoes the goal is the exact bug this module exists to fix.
    const key = norm(t);
    if (!key || key === goal || seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: t,
      // parse-only: collapses whitespace in a step detail
      detail: String(s.detail ?? "").trim().replace(/\s+/g, " ") || undefined,
    });
  }
  return out.length >= MIN_STEPS ? out : [];
}

// parse-only: case and punctuation folded only to drop exact duplicate step titles
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
