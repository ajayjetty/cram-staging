/**
 * JUST LISTED, JUST LEASED (the owner, 10-24, website item 2). One post per event of his: "just listed" when a listing of his goes on his
 * site (deals.onSiteAt set the first time), "just leased" (or "just sold") when a listing of his is won. Written by code from typed facts
 * only: the address, the suite, the size and the kind of space. Never the asking, a term, the client's name or anything said in a round.
 *
 * Each post is a draft page of his blog (a post, pages.ts makePage) whose publish is held for his yes (holdPagePublish); beside it, the
 * same words are offered as a Google profile post (when his profile is connected: the held gbpPost task, gbp.ts executeGbpTask on his yes)
 * and as a social post (when an account is connected: a post draft, its act post held). Nothing goes public without his yes.
 *
 * ONCE PER EVENT (0165): the post carries its event (microsites.madeFromKind, madeFromId), one index allows one per event; an event
 * already posted makes nothing, said. A "just leased" post is made only when the deal is won (closeDeal), never before.
 */
import { optionalRead } from "../../notRead";
import { and, eq, gte } from "drizzle-orm";
import { aiTasks, businesses, deals, microsites, properties } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { ENV } from "../../_core/env";
import { suiteSaid } from "./deals";

type ListingEvent = "just_listed" | "just_leased";

type Facts = { id: number; kind: string; suite: string | null; spaceSf: number | null; spaceType: string | null; address: string | null; city: string | null; state: string | null; closedAt: Date | null };

/** The words of the post, from typed facts only. Pure. */
function eventWords(e: ListingEvent, f: Facts): { title: string; body: string; summary: string } | null {
  if (!f.address) return null;
  const where = [f.address, suiteSaid(f.suite), [f.city, f.state].filter(Boolean).join(", ")].filter(Boolean).join(", ");
  const size = f.spaceSf ? `${Math.round(f.spaceSf).toLocaleString("en-US")} SF` : "";
  const what = [size, f.spaceType ?? ""].filter(Boolean).join(" ");
  const sale = f.kind === "listing_sale";
  const word = e === "just_listed" ? "Just listed" : sale ? "Just sold" : "Just leased";
  const title = `${word}: ${what ? `${what} at ` : ""}${where}`;
  const month = f.closedAt ? new Date(f.closedAt).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const body = e === "just_listed"
    ? `Now available ${sale ? "for sale" : "for lease"}: ${what ? `${what}${f.spaceType ? " space" : ""} ` : "a space "}at ${where}.`
    : `${sale ? "Sold" : "Leased"}${month ? ` in ${month}` : ""}: ${what ? `${what}${f.spaceType ? " space" : ""} ` : "the space "}at ${where}.`;
  return { title, body, summary: `${title}.` };
}

/**
 * WHETHER THE EVENT STILL STANDS (the owner, 10-24: "at publish, a just-leased or just-listed post re-checks its deal"), from the deal's
 * typed state: "just listed" while the listing is on his site (his yes on it and still in play, sitePages.ts notForSite); "just leased"
 * while the deal is won. Null when it stands; else why not, in his words. Read by heldSteps.ts withdrawIfStale (the trade's hook).
 */
export async function eventStands(businessId: number, kind: string, dealId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [d] = await db.select({ kind: deals.kind, outcome: deals.outcome, onSiteAt: deals.onSiteAt, archivedAt: deals.archivedAt, deletedAt: deals.deletedAt,
    offMarketOn: deals.offMarketOn, spaceGoneOn: deals.spaceGoneOn, suite: deals.suite, address: properties.address, title: deals.title })
    .from(deals).leftJoin(properties, and(eq(properties.id, deals.propertyId), eq(properties.businessId, deals.businessId)))
    .where(and(eq(deals.businessId, businessId), eq(deals.id, dealId))).limit(1);
  const where = d ? [d.address ?? d.title, suiteSaid(d.suite)].filter(Boolean).join(", ") : `listing #${dealId}`;
  if (!d) return `Not posted: ${where} is no longer on file.`;
  if (kind === "just_leased") return d.outcome === "won" ? null : `Not posted: the win on ${where} was undone.`;
  if (kind === "just_listed") {
    if (!d.onSiteAt) return `Not posted: ${where} is off your website.`;
    const { notForSite } = await import("./sitePages");
    const why = notForSite(d);
    return why ? `Not posted: ${where} is no longer on your website (${why}).` : null;
  }
  return null;
}

/**
 * WHAT WAS WITHDRAWN FROM WAITING FOR YOU, SAID (the owner, 10-24): every item made from this deal still waiting is re-checked now
 * (heldSteps.ts withdrawStaleFor), then the items withdrawn since `since` are read back from their rows and said in one line; "" when none.
 */
export async function withdrawnLine(businessId: number, dealId: number, since: Date): Promise<string> {
  await (await import("../../heldSteps")).withdrawStaleFor(businessId, dealId);
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ title: aiTasks.title, why: aiTasks.resolvedNote }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.madeFromId, dealId), gte(aiTasks.withdrawnAt, since)));
  const withdrawn = rows.length ? `Withdrawn from Waiting for you: ${rows.length} ${rows.length === 1 ? "item" : "items"} made from it (${rows[0].why?.replace(/^Not posted: /, "").replace(/\.$/, "") ?? "its event no longer stands"}).` : ""; // parse-only: our own reason's lead words and full stop
  // A POST ALREADY PUBLIC WHOSE EVENT NO LONGER STANDS (the owner, 10-24): said, with the offer to take it down; nothing is taken down
  // without his word.
  const live = await db.select({ id: microsites.id, title: microsites.title, slug: microsites.slug, kind: microsites.madeFromKind }).from(microsites)
    .where(and(eq(microsites.businessId, businessId), eq(microsites.madeFromId, dealId), eq(microsites.status, "published")));
  const stale: string[] = [];
  for (const p of live) if (p.kind && (await eventStands(businessId, p.kind, dealId))) stale.push(`"${p.title}" (${(ENV.appUrl || "").replace(/\/+$/, "")}/s/${p.slug})`); // parse-only: trailing slashes on a URL
  const offer = stale.length ? `${stale.length === 1 ? "This post is" : "These posts are"} still public: ${stale.join(", ")}. Say take it down to take ${stale.length === 1 ? "it" : "them"} off your blog.` : "";
  return [withdrawn, offer].filter(Boolean).join(" ");
}

/**
 * The post of one event, drafted and held, with its Google profile and social offers held beside it; or why none was made. Returns
 * the line he reads. A failure to offer the Google or social post is said and never undoes the page's draft.
 */
export async function postForEvent(businessId: number, dealId: number, e: ListingEvent, said: string): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [had] = await db.select({ id: microsites.id, title: microsites.title }).from(microsites)
    .where(and(eq(microsites.businessId, businessId), eq(microsites.madeFromKind, e), eq(microsites.madeFromId, dealId))).limit(1);
  if (had) return `The ${e === "just_listed" ? "just listed" : "just leased"} post for it was made before ("${had.title}"); no second one.`;
  const [f] = await db.select({ id: deals.id, kind: deals.kind, suite: deals.suite, spaceSf: deals.spaceSf, spaceType: deals.spaceType, closedAt: deals.closedAt,
    address: properties.address, city: properties.city, state: properties.state })
    .from(deals).leftJoin(properties, and(eq(properties.id, deals.propertyId), eq(properties.businessId, deals.businessId)))
    .where(and(eq(deals.businessId, businessId), eq(deals.id, dealId))).limit(1);
  const words = f ? eventWords(e, f as Facts) : null;
  if (!words) return "No post was drafted: the listing has no building address on file.";
  const { makePage, holdPagePublish } = await import("../../pages");
  const { slugOf, spaceUrlFor, spacesUrlFor, siteListings } = await import("./sitePages");
  const page = await makePage(businessId, {
    templateType: "post", title: words.title, slugBase: slugOf([e === "just_listed" ? "just listed" : f!.kind === "listing_sale" ? "just sold" : "just leased", f!.address, suiteSaid(f!.suite), f!.city].filter(Boolean).join(" ")), metaDescription: words.summary, heroHeadline: words.title,
    sections: [{ type: "rich_text", heading: e === "just_listed" ? "Now available" : "Leased", body: words.body }], dealId, status: "draft",
  }, { said, columns: { madeFromKind: e, madeFromId: dealId } });
  const held = await holdPagePublish(businessId, { id: page.id, title: words.title, slug: page.slug }, said);
  // EACH HELD ITEM CARRIES ITS EVENT (0166): at his yes, and after every write of the deal, it is withdrawn if the event no longer stands.
  const { markHeldEvent } = await import("../../heldSteps");
  if (held != null) await markHeldEvent(businessId, held, e, dealId);
  const base = (ENV.appUrl || "").replace(/\/+$/, ""); // parse-only: trailing slashes on a URL
  const [onSite] = e === "just_listed" ? await siteListings(businessId, dealId) : [];
  const link = onSite ? await spaceUrlFor(base, businessId, onSite) : await spacesUrlFor(base, businessId);
  const also: string[] = [];
  // The Google profile post, the same words, held (gbp.ts executeGbpTask runs on his yes), when his profile is connected.
  const [b] = await db.select({ loc: businesses.gmbLocationId, at: businesses.gmbConnectedAt }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (b?.loc && b.at) {
    try {
      const { insertAiTask } = await import("../../db");
      await insertAiTask({ businessId, agentType: "reputation" as never, title: `Google profile post: ${words.title}`, description: words.summary, status: "pending" as never, priority: "medium" as never, madeFromKind: e, madeFromId: dealId,
        payload: { gbpPost: true, summary: words.summary, ctaType: "LEARN_MORE", ctaUrl: link, topicType: "STANDARD", from: `the ${e === "just_listed" ? "just listed" : "just leased"} post` } as never } as never);
      also.push("a Google profile post");
    } catch (x) { console.error(`[listingPosts] biz=${businessId} deal ${dealId}: the Google post was not offered: ${(x as Error)?.message ?? x}`); also.push("(the Google profile post could not be offered just now)"); }
  }
  // The social post, the same words, held as a post draft's act post, on the first account he connected.
  const { getSocialConnections } = await import("../../db");
  const accounts = ((await getSocialConnections(businessId).catch((e) => { optionalRead("the connected social accounts", e); also.push("(the social post could not be offered just now)"); return []; })) as Array<{ platform: string }>).map((c) => c.platform).filter((p) => p !== "linkedin");
  if (accounts.length) {
    try {
      const { saveDraft } = await import("../../drafts");
      const saved = await saveDraft(businessId, { kind: "post", platform: accounts[0], content: `${words.summary} ${link}` }, { said, reads: [words.body, link] });
      if ("refused" in saved) throw new Error(saved.refused);
      const { holdArgsFor, holdNoteFor, holdSavedFor } = await import("../../holdNotes");
      const { saveHeldStep } = await import("../../heldSteps");
      const args = await holdArgsFor("act", businessId, { draft_id: saved.draft.id, action: "post" }, said);
      const note = await holdNoteFor("act", businessId, args, said);
      const id = await saveHeldStep(businessId, { tool: "act", args, said, why: "A post appears in public under the business's name, so it goes only on the owner's yes", shown: note });
      if (id != null) { await holdSavedFor("act", businessId, args, id); await markHeldEvent(businessId, id, e, dealId); }
      const { platformName } = await import("../../entities/horizontal/pageViews");
      also.push(`a ${platformName(accounts[0])} post`);
    } catch (x) { console.error(`[listingPosts] biz=${businessId} deal ${dealId}: the social post was not offered: ${(x as Error)?.message ?? x}`); also.push("(the social post could not be offered just now)"); }
  }
  return `Drafted for your blog: "${words.title}"${held != null ? ", waiting for your yes" : " (kept as a draft; it could not be put under Waiting for you)"}.`
    + (also.length ? ` Also waiting for your yes: ${also.join(" and ")}.` : "");
}
