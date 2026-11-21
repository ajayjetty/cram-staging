/**
 * Refresh old pages, catalog row 22 ("update dates, prices, photos quarterly"), a list
 * card, on a quarterly job.
 *
 * WHAT IT DOES. An AUDIT, not a rewrite. It reads every hosted page (microsites + their
 * `details` facts) and states, for each live page, how many days since it was last changed and
 * any date it states that has passed. Which ones need a refresh is Claude's to judge from those
 * facts (step 6, the owner's order 10-21: no age rule of ours decides it). Nothing on a live page changes.
 *
 * WHY NOT REGENERATE. `microsites.regenerate` replaces a page's prose from its facts, and
 * the facts (`details`) are the owner's, a quarterly job that silently rewrote live copy
 * is exactly the kind of thing the backlog's honesty rule forbids. The regenerate button
 * exists on the page itself; this step points at the pages that need it.
 */
import { backgroundWriteFailed } from "../notRead";
import { insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { addTurnCard } from "../_core/turnPayload";
import type { ListCard } from "../../shared/cards";

export type PageRow = {
  id: number; title: string; slug: string; status: string;
  updatedAt?: Date | string | null; publishedAt?: Date | string | null; createdAt: Date | string;
  /** The page's own days, typed (its contract's startDate / endDate, YYYY-MM-DD). */
  startDate?: string | null; endDate?: string | null;
};

const DAY = 86_400_000;

const ms = (d: Date | string | null | undefined): number | null => {
  if (!d) return null;
  const t = new Date(d).getTime();
  return isNaN(t) ? null : t;
};

/** The days a page's facts state: its own typed days. Pure. */
const factDates = (p: PageRow): string[] => [p.startDate, p.endDate].filter((v): v is string => typeof v === "string" && !!v);

export type StalePage = { id: number; title: string; slug: string; ageDays: number; reasons: string[] };

/** Pure: every published page with how many days since it was last changed and the dates it states that have passed. Exported for tests. */
export function stalePages(pages: PageRow[], now = Date.now()): StalePage[] {
  const today = new Date(now).toISOString().slice(0, 10);
  const out: StalePage[] = [];
  for (const p of pages) {
    if (p.status !== "published") continue;
    const touched = ms(p.updatedAt) ?? ms(p.publishedAt) ?? ms(p.createdAt) ?? now;
    const ageDays = Math.floor((now - touched) / DAY);
    const reasons: string[] = [`last changed ${ageDays} day${ageDays === 1 ? "" : "s"} ago`];
    const past = factDates(p).filter((d) => d < today);
    if (past.length) reasons.push(`mentions ${past.join(" and ")}, already past`);
    out.push({ id: p.id, title: p.title, slug: p.slug, ageDays, reasons });
  }
  return out.sort((a, b) => b.ageDays - a.ageDays);
}

/** Pure: the list card and the step result. Exported for tests. */
export function stalePagesCard(stale: StalePage[], published: number): { card: ListCard; result: string } {
  const card: ListCard = {
    kind: "list",
    title: `Your ${published} live page${published === 1 ? "" : "s"}: when each was last changed`,
    subtitle: "the oldest first, with any date a page states that has passed",
    // parse-only: our own reason text ("already past") picks the tone
    rows: stale.map((p) => ({ name: p.title, meta: `/s/${p.slug}`, right: p.reasons.join(" · "), tone: p.reasons.some((r) => r.includes("past")) ? "warn" : "plain" })),
    total: stale.length,
    rightLabel: "why",
    actions: [],
    note: stale.length ? "Nothing on a live page changes until you edit it, the facts are yours. Open a page from the Web Assistant to update its dates or prices, then Regenerate its copy." : undefined,
    agent: "geo_seo",
  };
  const result = [
    card.title + ".",
    ...stale.map((p) => `• ${p.title} (/s/${p.slug}): ${p.reasons.join("; ")}`),
  ].join("\n");
  return { card, result };
}

export async function execRefreshStalePages(biz: { id: number; name: string }, userId: number): Promise<string> {
  const pages = (await pageRows(biz.id)) as unknown as PageRow[];
  const published = pages.filter((p) => p.status === "published").length;
  const stale = stalePages(pages);
  const { card, result } = stalePagesCard(stale, published);
  // In a turn the card rides on Claude's reply; outside one it is on Today, never in his chat (Bug 394).
  if (!addTurnCard(card)) await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
    content: result, metadata: { kind: "crew_answer", cards: [card], link: "/web-assistant", cta: "Open pages" },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "stale_pages_audited",
    details: `Page refresh audit: ${published} live pages read`,
  }).catch((e) => backgroundWriteFailed("the activity log line (stale_pages_audited)", e));
  return result;
}
