/**
 * Live Page setup, catalog row 3 ("the living page"), told honestly.
 *
 * The page already exists for every business (server/livePagePublic.ts renders /p/:id from
 * blocks the owner publishes by talking). What a business with its own website needs is
 * the ONE thing we cannot do for them: paste the embed snippet into their site, once. After
 * that every block they publish by chat appears inside it. So this step's output is the
 * before/after, "not embedded" → "snippet ready", with the snippet as a copy button and
 * the public link, signed by Theo's web desk. The row used to promise injection into their
 * site; the backlog reworded it to what is true.
 */
import { backgroundWriteFailed } from "../notRead";
import { ENV } from "../_core/env";
import { getLivePage } from "../livePage";
import { insertActivityLog, insertFeedItem } from "../db";
import { addTurnCard } from "../_core/turnPayload";
import type { DiffCard } from "../../shared/cards";
import { forClaude } from "../whichOne";

export type LivePageBiz = { id: number; name: string; website?: string | null };

export async function livePageUrls(businessId: number): Promise<{ publicUrl: string; embedUrl: string; snippet: string }> {
  const base = String(ENV.appUrl ?? "").replace(/\/$/, ""); // parse-only: a URL's trailing slash
  // His site's home address (0174: /<siteSlug>, sitePublic.ts), never his account number.
  const publicUrl = await (await import("../sitePublic")).siteHomeUrlOf(businessId, base);
  const embedUrl = `${base}/embed/page/${businessId}`;
  const snippet = `<iframe src="${embedUrl}" style="width:100%;max-width:680px;height:420px;border:0" loading="lazy" title="Live page"></iframe>`;
  return { publicUrl, embedUrl, snippet };
}

/** Pure: the card and the step result. Exported for tests. */
export function livePageCard(biz: LivePageBiz, blocks: number, urls: Awaited<ReturnType<typeof livePageUrls>>): { card: DiffCard; result: string } {
  const card: DiffCard = {
    kind: "diff",
    title: `Your Live Page is up: ${blocks ? `${blocks} block${blocks === 1 ? "" : "s"} on it` : "nothing published on it yet"}`,
    changes: [
      { field: "Public page", after: urls.publicUrl },
      { field: "Your site", before: biz.website ? "not embedded" : "no website on file", after: biz.website ? "paste the snippet once; every block you publish by chat appears inside it" : "link to the public page from your listing and social profiles" },
      { field: "Publishing", after: "by chat in the Assistant; your words go live as written" },
    ],
    links: [{ label: "Open the page", url: urls.publicUrl }, { label: "Web Assistant", link: "/web-assistant" }],
    copyBlock: { label: "Copy the embed snippet", text: urls.snippet },
    actions: blocks ? [] : [{ label: "Publish a first block", prompt: "Put this on my page: we're open. Say hello and book a session." }],
    agent: "web_assistant",
  };
  const result = [
    `Your Live Page is live at ${urls.publicUrl}${blocks ? ` with ${blocks} block${blocks === 1 ? "" : "s"}` : ", with nothing published yet"}.${biz.website ? " Paste the embed snippet into your site once and every block you publish by chat shows up there." : ""}`,
    ``,
    `• Public page: ${urls.publicUrl}`,
    `• Embed: ${urls.embedUrl} (snippet on the card)`,
    "",
    forClaude("publish_to_site adds a block to the Live Page, his words as written."),
  ].join("\n");
  return { card, result };
}

export async function execCreateLivePage(biz: LivePageBiz, userId: number): Promise<string> {
  const blocks = await getLivePage(biz.id);
  const urls = await livePageUrls(biz.id);
  const { card, result } = livePageCard(biz, blocks.length, urls);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "web_assistant",
      content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/web-assistant", cta: "Open" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "live_page_setup", details: `${urls.publicUrl} · ${blocks.length} block(s)`,
  }).catch((e) => backgroundWriteFailed("the activity log line (live_page_setup)", e));
  return result;
}
