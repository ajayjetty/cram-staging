/**
 * ONE KEYWORD AND MESSAGE PLAN FOR EVERYTHING (New feature 21). The keyword map keyword research
 * builds (goalActions/keywords.ts: the business's own services and areas, every service by area
 * phrase, the questions the AI engines are asked) plus one message, the line every piece should
 * carry, set only in the owner's own words. The block below goes into the writers of campaigns
 * and posts, as it already shapes the blog, the on-page rewrite and the answer pages, so what
 * goes out uses the same phrases and the same message. Nothing publishes or sends from here.
 *
 * KEPT TYPED (0045; was one JSON column): when the map was built, its services, its areas, the questions the engines are
 * asked and the message are columns of the business (keywordMapAt, keywordServices, keywordAreas, keywordAskedOfEngines,
 * keywordMessage); each target phrase is a row of keywordPhrases, in order. A phrase dropped, or a map built again, marks
 * the rows it replaces (removedAt); nothing is deleted (rule 5).
 */
import { and, eq, isNull, min, max } from "drizzle-orm";
import { ACCOUNT, KEYWORD_PHRASE } from "./entities/horizontal/business";
import { rowsOf } from "./entities/store";
import { businesses, keywordPhrases } from "../drizzle/schema";
import { getDb } from "./db";
import { inOneTransaction, currentTransaction } from "./tenant";
import type { KeywordMap } from "./goalActions/keywords";
import { forClaude } from "./whichOne";
import { couldNotRead } from "./notRead";

export type Plan = KeywordMap & { message?: string | null };

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
async function dbOf(): Promise<Db> {
  const d = (currentTransaction() as Db | undefined) ?? (await getDb());
  if (!d) throw new Error("Database not available");
  return d;
}

/** The phrases on file, in order, with their row ids. */
async function phraseRows(businessId: number) {
  const rows = await rowsOf<typeof keywordPhrases.$inferSelect>(KEYWORD_PHRASE, businessId);
  return rows.sort((a, b) => a.position - b.position);
}

/** THE KEYWORD MAP ON FILE, from its typed columns and rows; null when none was built. A read that fails throws. */
export async function keywordMapOf(businessId: number): Promise<Plan | null> {
  const b = await ACCOUNT.first(businessId);
  const phrases = await phraseRows(businessId);
  if (!b || (!b.keywordMapAt && !phrases.length)) return null;
  return {
    generatedAt: b.keywordMapAt ? new Date(b.keywordMapAt).toISOString() : "",
    services: b.keywordServices ?? [], areas: b.keywordAreas ?? [], askedOfEngines: b.keywordAskedOfEngines ?? [],
    phrases: phrases.map((p) => ({ service: p.service, area: p.area, phrase: p.phrase })),
    message: b.keywordMessage,
  };
}

/** A NEW KEYWORD MAP KEPT (keyword research): its parts in their columns, its phrases as new rows (the old ones marked). */
export async function saveKeywordMap(businessId: number, map: KeywordMap): Promise<void> {
  await inOneTransaction(businessId, async () => {
    const db = await dbOf();
    await db.update(businesses).set({ keywordMapAt: new Date(map.generatedAt), keywordServices: map.services, keywordAreas: map.areas, keywordAskedOfEngines: map.askedOfEngines })
      .where(eq(businesses.id, businessId));
    await db.update(keywordPhrases).set({ removedAt: new Date() }).where(and(eq(keywordPhrases.businessId, businessId), isNull(keywordPhrases.removedAt)));
    const [{ top }] = await db.select({ top: max(keywordPhrases.position) }).from(keywordPhrases).where(eq(keywordPhrases.businessId, businessId));
    const start = (top ?? -1) + 1;
    if (map.phrases.length) await db.insert(keywordPhrases).values(map.phrases.map((p, i) => ({ businessId, position: start + i, service: p.service, area: p.area, phrase: p.phrase })));
  });
}

/** The plan as one short block for a writer's prompt; "" when there is no plan. A read that fails throws. */
export async function keywordPlanBlockFor(businessId: number): Promise<string> {
  return keywordPlanBlock(await keywordMapOf(businessId));
}

/** The plan as one short block for a writer's prompt; "" when there is no plan. Pure. */
export function keywordPlanBlock(plan: Plan | null): string {
  if (!plan) return "";
  const phrases = plan.phrases.map((p) => p.phrase).filter(Boolean);
  const asked = plan.askedOfEngines ?? [];
  if (!phrases.length && !plan.message) return "";
  return [
    "THE BUSINESS'S KEYWORD AND MESSAGE PLAN (its own words; the same plan shapes everything it puts out):",
    ...(phrases.length ? [`- Phrases: ${phrases.join("; ")}. Use ONE where it fits naturally; never stuff, never a phrase not listed.`] : []),
    ...(asked.length ? [`- What people ask AI search about it: ${asked.join("; ")}.`] : []),
    ...(plan.message ? [`- The message, carried in spirit (not necessarily verbatim): ${plan.message}`] : []),
  ].join("\n");
}

export type KeywordPlanArgs = { message?: string; add?: string[] | string; drop?: Array<number | string> | number | string };

/** Show the plan, or set its message, add a phrase the owner said, or drop phrases by #. */
export async function execKeywordPlan(biz: { id: number }, args: KeywordPlanArgs = {}, said = ""): Promise<string> {
  let plan: Plan | null;
  try { plan = await keywordMapOf(biz.id); } catch (e) {
    console.error(`[keywordPlan] biz=${biz.id}: the plan could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your keyword plan");
  }
  if (!plan) return `There is no keyword plan yet. Nothing was changed.\n\n${forClaude("keyword_research makes one from his own services and areas; then keyword_plan with message sets the message.")}`;
  const changes: string[] = [];
  const next: Plan = { ...plan, phrases: [...plan.phrases] };

  const message = (args.message ?? "").trim();
  if (message) {
    next.message = message;
    changes.push(`the message is now "${message}"`);
  }
  const adds = (Array.isArray(args.add) ? args.add : args.add ? [args.add] : []).map((a) => String(a).trim()).filter(Boolean);
  for (const phrase of adds) {
    if (next.phrases.some((p) => p.phrase.toLowerCase() === phrase.toLowerCase())) continue;
    next.phrases.unshift({ service: phrase, area: null, phrase });
    changes.push(`"${phrase}" added`);
  }
  const drops = (Array.isArray(args.drop) ? args.drop : args.drop != null ? [args.drop] : [])
    // parse-only: our own "#n" id form
    .map((d) => Number(String(d).trim().replace(/^#/, ""))).filter((n) => Number.isInteger(n) && n > 0);
  if (drops.length) {
    const gone = drops.filter((n) => n <= plan.phrases.length).map((n) => plan.phrases[n - 1].phrase);
    if (!gone.length) return `There is no phrase ${drops.map((n) => `#${n}`).join(", ")} on the plan. Nothing was changed.`;
    // parse-only: drops the phrases chosen by number, by exact stored value
    next.phrases = next.phrases.filter((p) => !gone.includes(p.phrase));
    changes.push(`dropped ${gone.map((g) => `"${g}"`).join(", ")}`);
  }
  if (changes.length) await inOneTransaction(biz.id, async () => {
    const db = await dbOf();
    if (message) await db.update(businesses).set({ keywordMessage: message }).where(eq(businesses.id, biz.id));
    // A phrase he added goes first, as the plan reads it; a phrase dropped is marked, never deleted.
    const rows = await phraseRows(biz.id);
    const added = next.phrases.filter((p) => !rows.some((r) => r.phrase === p.phrase));
    if (added.length) {
      const [{ low }] = await db.select({ low: min(keywordPhrases.position) }).from(keywordPhrases).where(eq(keywordPhrases.businessId, biz.id));
      const first = (low ?? 0) - added.length;
      await db.insert(keywordPhrases).values(added.map((p, i) => ({ businessId: biz.id, position: first + i, service: p.service, area: p.area, phrase: p.phrase })));
    }
    // parse-only: membership in a typed list of our own stored phrases
    const gone = rows.filter((r) => !next.phrases.some((p) => p.phrase === r.phrase));
    for (const r of gone) await db.update(keywordPhrases).set({ removedAt: new Date() }).where(and(eq(keywordPhrases.businessId, biz.id), eq(keywordPhrases.id, r.id)));
  });
  const shown = changes.length ? next : plan;
  return [
    changes.length ? `Keyword plan updated: ${changes.join("; ")}.` : "**Your keyword and message plan:**",
    ...shown.phrases.map((p, i) => `- #${i + 1} ${p.phrase}`),
    ...(shown.askedOfEngines?.length ? [`What people ask AI search about you: ${shown.askedOfEngines.join("; ")}.`] : []),
    shown.message ? `The message: ${shown.message}` : `No message yet.\n\n${forClaude("keyword_plan with message, in his words, sets the line every campaign and post carries.")}`,
  ].join("\n");
}
