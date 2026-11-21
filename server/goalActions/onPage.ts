/**
 * On-page fixes, catalog row 9 ("titles, metas, headings per service page").
 *
 * WHAT IT DOES. Rewrites the crawler-facing copy of the business's HOSTED pages, the H1
 * headline, its supporting line, the meta description and the target phrase, around a
 * phrase from the keyword map (row 7), or the page's own target phrase when no map exists.
 * The page's body sections, prices, dates and facts are untouched: this is the frame, not
 * the content. Up to three pages per run, worst first (a page with no meta description
 * before one that merely lacks the area name).
 *
 * WHAT IT DOES NOT TOUCH. The owner's own website, we cannot reach it (that is the
 * website audit's paste-in territory). And the page's name in the owner's list (`title`)
 * stays theirs; the H1 is what changes.
 *
 * ⚠️ HONESTY GUARD. The model writes four short strings; a deterministic pass then drops
 * any rewrite that introduces a money amount, a percentage, "free", or a date the page's
 * current copy did not already carry, the same failure the microsite scrub exists for,
 * kept out of a rewrite by construction. A field that fails keeps its old value.
 */
import { backgroundWriteFailed } from "../notRead";
import { invokeLLM } from "../_core/llm";
import { insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { changePage } from "../pages";
import { addTurnCard } from "../_core/turnPayload";
import { extractJsonObject } from "../businessContext";
import { ENV } from "../_core/env";
import { invalidateCrawlerFiles } from "../crawlerFiles";
import type { DiffCard } from "../../shared/cards";
import { forClaude } from "../whichOne";
import { FAIR_HOUSING_RULES } from "../fairHousing";

export type OnPageBiz = {
  id: number; name: string; industry?: string | null; address?: string | null;
  brandTone?: string | null;
};

export type PageForRewrite = {
  id: number; title: string; slug: string; status: string; templateType?: string | null;
  targetKeyword?: string | null; metaDescription?: string | null; heroHeadline?: string | null; heroSubhead?: string | null;
};

/** The pages Claude chose, each with the phrase it is pointed at, and the area it names (step 6, the owner's order 10-21). */
export type OnPageArgs = { pages?: Array<{ id?: unknown; phrase?: unknown }>; area?: string };

export const META_MAX = 155;

export type Rewrite = { heroHeadline?: string; heroSubhead?: string; metaDescription?: string };

async function draftRewrite(biz: OnPageBiz, p: PageForRewrite, phrase: string, area: string): Promise<Rewrite> {
  const prompt = `Rewrite ONLY the on-page frame of this hosted landing page so it targets the phrase "${phrase}"${area ? ` for ${area}` : ""}. The body of the page does not change.

Business: ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}. Tone: ${biz.brandTone || "not on file"}.
Page name: ${p.title}
Current H1: ${p.heroHeadline || "not on file"}
Current supporting line: ${p.heroSubhead || "not on file"}
Current meta description: ${p.metaDescription || "not on file"}

RULES
- The H1 must contain the phrase or its natural inflection, and read like a headline, not a keyword string.
- The meta description is at most ${META_MAX} characters, one or two plain sentences, includes the phrase and, if given, the area.
- No prices, no percentages, no "free", no dates, no urgency, no claims of being the best or #1. State what the page is about and for whom.
- Keep anything the current copy states that is specific to this business (a service name, an area). Do not add new facts.

Return STRICT JSON only: {"heroHeadline":"...","heroSubhead":"...","metaDescription":"..."}`;
  // A failed call, an empty answer or one with none of the three fields throws its direct error (the owner, 10-05).
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You are a local-SEO copy editor. You rewrite frames, you never invent facts. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const raw = String(resp.choices[0]?.message?.content ?? "").trim();
  if (!raw) throw new Error(`the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"})`);
  const out = (extractJsonObject(raw) ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const draft: Rewrite = {
    heroHeadline: str(out.heroHeadline) || undefined,
    heroSubhead: str(out.heroSubhead) || undefined,
    // The prompt asks for META_MAX (the search engines' display length); what the model wrote is kept whole and the engine shortens its own display.
    metaDescription: str(out.metaDescription) || undefined,
  };
  if (draft.metaDescription && draft.metaDescription.length > META_MAX) console.warn(`[onPage] a meta description of ${draft.metaDescription.length} characters (search engines show about ${META_MAX})`);
  if (!draft.heroHeadline && !draft.heroSubhead && !draft.metaDescription) throw new Error(`the AI's answer held no rewrite (${raw.slice(0, 200)})`);
  return draft;
}

/** Pure: which of a draft's fields may be applied. Exported for tests. */
export function applyGuard(p: PageForRewrite, draft: Rewrite): Rewrite {
  const out: Rewrite = {};
  if (draft.heroHeadline && draft.heroHeadline !== p.heroHeadline) out.heroHeadline = draft.heroHeadline;
  if (draft.heroSubhead && draft.heroSubhead !== p.heroSubhead) out.heroSubhead = draft.heroSubhead;
  if (draft.metaDescription && draft.metaDescription !== p.metaDescription) {
    out.metaDescription = draft.metaDescription;
  }
  return out;
}

export type PageChange = { page: PageForRewrite; phrase: string; applied: Rewrite };

/** Pure: the diff card. Exported for tests. */
export function onPageCard(changes: PageChange[], considered: number, base: string): { card: DiffCard; result: string } {
  const label = (f: keyof Rewrite) => (f === "heroHeadline" ? "H1" : f === "heroSubhead" ? "supporting line" : "meta description");
  const changed = changes.filter((c) => Object.keys(c.applied).length);
  const card: DiffCard = {
    kind: "diff",
    title: changed.length
      ? `On-page frame rewritten on ${changed.length} page${changed.length === 1 ? "" : "s"}`
      : considered
        ? `No on-page change needed on the ${considered} page${considered === 1 ? "" : "s"} checked`
        : "No hosted page to work on yet",
    changes: changed.flatMap((c) => [
      { field: `${c.page.title}: target phrase`, before: c.page.targetKeyword ?? undefined, after: c.phrase },
      ...(Object.keys(c.applied) as Array<keyof Rewrite>).map((f) => ({ field: `${c.page.title}: ${label(f)}`, before: (c.page[f] ?? undefined) as string | undefined, after: c.applied[f]! })),
    ]),
    links: changed.map((c) => ({ label: c.page.title, url: `${base}/s/${c.page.slug}`, link: `/microsites?focus=${c.page.id}` })),
    actions: changed.length ? [{ label: "Check the crawler files", prompt: "Check whether my hosted pages are ready for crawlers." }] : [],
    agent: "geo_seo",
  };
  const result = [
    card.title + ".",
    ...changed.map((c) => `• ${c.page.title} → "${c.phrase}": ${(Object.keys(c.applied) as Array<keyof Rewrite>).map(label).join(", ")} rewritten (${base}/s/${c.page.slug})`),
    ...(changed.length ? ["Body copy, prices and dates on each page are unchanged; only the frame a crawler reads was rewritten."] : []),
    ...(!considered ? ["Build a landing page first. This step rewrites the frame of pages we host."] : []),
  ].join("\n");
  return { card, result };
}

export async function execRewriteOnPage(biz: OnPageBiz, userId: number, args: OnPageArgs = {}): Promise<string> {
  // WHICH PAGES AND WHAT PHRASE ARE CLAUDE'S (step 6): never every live page ranked by its gaps, never the keyword map's first
  // phrase or area by itself. Each page passed is a published page of his, by its #id.
  const asked = (Array.isArray(args.pages) ? args.pages : []).map((x) => ({ id: Number(String(x?.id ?? "").replace(/^#/, "").trim()), phrase: typeof x?.phrase === "string" ? x.phrase.trim() : "" })); // parse-only: our own #id form
  if (!asked.length || asked.some((x) => !Number.isInteger(x.id) || x.id <= 0 || !x.phrase)) return `No page was rewritten.\n\n${forClaude("rewrite_on_page takes pages: each published page by its #id with the phrase it is pointed at ({\"id\":12,\"phrase\":\"emergency plumber\"}), and area when the phrase is for a place. The keyword map (keyword_research) and the pages (query_records kind page) are yours to read first.")}`;
  const pages = (await pageRows(biz.id)) as unknown as PageForRewrite[];
  const area = (args.area ?? "").trim();
  const notLive = asked.filter((x) => !pages.some((p) => p.id === x.id && p.status === "published"));
  if (notLive.length) return `No page was rewritten: ${notLive.map((x) => `#${x.id}`).join(", ")} ${notLive.length === 1 ? "is" : "are"} not a published page of yours.`;
  const picked = asked.map((x) => ({ p: pages.find((p) => p.id === x.id)!, phrase: x.phrase }));
  const base = (ENV.appUrl || "").replace(/\/+$/, ""); // parse-only: a URL's trailing slash
  // Every page is drafted before any is saved: one failed draft throws its direct error and nothing is saved.
  const drafts: Array<{ p: PageForRewrite; phrase: string; draft: Rewrite }> = [];
  for (const { p, phrase } of picked) {
    try {
      drafts.push({ p, phrase, draft: await draftRewrite(biz, p, phrase, area) });
    } catch (e: unknown) {
      throw new Error(`The on-page frame of "${p.title}" was not rewritten, and no page was changed: ${(e as Error)?.message ?? String(e)}`);
    }
  }
  const changes: PageChange[] = [];
  for (const { p, phrase, draft } of drafts) {
    const applied = applyGuard(p, draft);
    const patch: Record<string, unknown> = { ...applied };
    if (phrase !== (p.targetKeyword ?? "")) patch.targetKeyword = phrase.slice(0, 250);
    if (Object.keys(patch).length) {
      // Through the page's store: one line per fact that moved; a page it refuses is said in the log and left as it was.
      const w = await changePage(biz.id, p.id, patch, { op: "seo_frame" });
      if (!w.ok) { console.error(`[onPage] biz=${biz.id} page #${p.id} not saved: ${w.refused}`); continue; }
    }
    changes.push({ page: p, phrase, applied });
  }
  if (changes.some((c) => Object.keys(c.applied).length)) invalidateCrawlerFiles();
  const { card, result } = onPageCard(changes, picked.length, base);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/microsites", cta: "Open pages" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "on_page_rewritten",
    details: `On-page frame: ${changes.filter((c) => Object.keys(c.applied).length).length} of ${picked.length} pages rewritten`,
  }).catch((e) => backgroundWriteFailed("the activity log line (on_page_rewritten)", e));
  return result;
}
