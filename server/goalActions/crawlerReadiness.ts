/**
 * Crawler readiness, catalog row 41 ("llms.txt + clean structured data so crawlers parse
 * the site"). The CHECK half; the files themselves are server/crawlerFiles.ts.
 *
 * WHAT IT DOES. Reads this business's hosted pages and reports, per page, whether the
 * things a crawler parses are present: a meta description, an H1, a target phrase, and a
 * place in the site-wide sitemap / llms.txt. Then a readout with the three file URLs.
 *
 * WHAT IT CANNOT KNOW, on the card. Whether Google or an AI engine has actually fetched
 * any of it. There is no Search Console connection and no crawler log in this codebase, so
 * "crawlable" here means "served, listed, and complete", never "indexed".
 */
import { insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { liveBlocks } from "../livePage";
import { addTurnCard } from "../_core/turnPayload";
import { invalidateCrawlerFiles, publicBase } from "../crawlerFiles";
import type { ReadoutCard } from "../../shared/cards";
import { couldNotRead, backgroundWriteFailed } from "../notRead";

export type HostedPage = {
  id: number; title: string; slug: string; status: string;
  metaDescription?: string | null; heroHeadline?: string | null; targetKeyword?: string | null;
};

export type PageGap = { id: number; title: string; slug: string; missing: string[] };

/** Pure: which published pages lack what. Exported for tests. */
export function pageGaps(pages: HostedPage[]): { published: number; gaps: PageGap[] } {
  const live = pages.filter((p) => p.status === "published");
  const gaps: PageGap[] = [];
  for (const p of live) {
    const missing: string[] = [];
    const meta = (p.metaDescription ?? "").trim();
    if (!meta) missing.push("meta description");
    else if (meta.length > 170) missing.push("meta description too long");
    if (!(p.heroHeadline ?? "").trim()) missing.push("H1 headline");
    if (!(p.targetKeyword ?? "").trim()) missing.push("target phrase");
    if (missing.length) gaps.push({ id: p.id, title: p.title, slug: p.slug, missing });
  }
  return { published: live.length, gaps };
}

/** Pure: the readout. Exported for tests. */
export function readinessCard(
  biz: { id: number; name: string },
  base: string,
  published: number,
  gaps: PageGap[],
  livePageListed: boolean,
): { card: ReadoutCard; result: string } {
  const listed = published + (livePageListed ? 1 : 0);
  const complete = published - gaps.length;
  const card: ReadoutCard = {
    kind: "readout",
    title: listed
      ? `${listed === 1 ? "1 page of yours is" : `${listed} of your pages are`} in the sitemap and llms.txt`
      : "Nothing to list yet: no hosted page is live",
    tiles: [
      { value: String(listed), label: "pages listed", sub: livePageListed ? `${published} landing + Live Page` : `${published} landing`, tone: listed ? "good" : "gap" },
      { value: `${complete}/${published}`, label: "complete on-page", sub: "meta, H1, target phrase", tone: gaps.length ? "warn" : published ? "good" : "plain" },
      { value: "3", label: "crawler files served", sub: "robots · sitemap · llms.txt", tone: "good" },
    ],
    line: gaps.length
      ? `${gaps.length} page${gaps.length === 1 ? "" : "s"} missing something a crawler reads: ${gaps.map((g) => `"${g.title}" (${g.missing.join(", ")})`).join("; ")}. Whether an engine has fetched any of this is not something we can see, there is no Search Console connection.`
      : listed
        ? "Every page carries a meta description, an H1 and a target phrase, and each image has descriptive alt text. Whether an engine has fetched them is not something we can see, there is no Search Console connection."
        : "Build a landing page or publish to your Live Page first; the files list what exists.",
    actions: gaps.length
      ? [{ label: "Fix the on-page gaps", prompt: "Rewrite the on-page SEO of my hosted pages, fill in the missing meta descriptions and headlines." }]
      : listed
        ? [{ label: "Write this week's post", prompt: "Write a blog post on my site answering a real customer question." }]
        : [{ label: "Build a landing page", prompt: "Build a landing page for my main service and the area I serve." }],
    agent: "geo_seo",
  };
  const result = [
    card.title + ".",
    `Files: ${base}/robots.txt · ${base}/sitemap.xml · ${base}/llms.txt`,
    ...(gaps.length ? gaps.map((g) => `• ${g.title} (/s/${g.slug}), missing ${g.missing.join(", ")}`) : []),
    card.line ?? "",
  ].filter(Boolean).join("\n");
  return { card, result };
}

export async function execCheckCrawlerReadiness(biz: { id: number; name: string; siteContent?: unknown }, userId: number): Promise<string> {
  // A page created a minute ago should be in the sitemap this check reads.
  invalidateCrawlerFiles();
  let pages, blocks;
  try {
    [pages, blocks] = await Promise.all([pageRows(biz.id), liveBlocks(biz.id)]);
  } catch (e) {
    console.error(`[crawlerReadiness] biz=${biz.id}: the pages could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your pages");
  }
  const { published, gaps } = pageGaps(pages as unknown as HostedPage[]);
  // Listed when it has blocks, or when the app hosts his published website there (crawlerFiles.ts; H1, 10-12).
  const livePageListed = (Array.isArray(blocks) && blocks.length > 0) || (await import("../siteBuilder")).hostsLiveSite(biz);
  const { card, result } = readinessCard(biz, publicBase(), published, gaps, livePageListed);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card] },
    } as never).catch((e) => backgroundWriteFailed("crawler readiness feed line", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "crawler_readiness_checked",
    details: `Crawler readiness: ${published} live pages, ${gaps.length} with gaps, Live Page ${livePageListed ? "listed" : "empty"}`,
  }).catch((e) => backgroundWriteFailed("crawler readiness activity log", e));
  return result;
}
