/**
 * CLIENT REACTIONS COME BACK (New feature 39; Next Phase - Planning Phase/
 * PLAN-new-feature-39-client-reactions.md).
 *
 * On his published page the client taps "I like it" or "Not for us" under a property, with a
 * note if he wants. It is kept on the page's own record (no migration), shown on the broker's
 * view of the page, put on the broker's To read list against the page, in the feed, and on the
 * phone. Nothing is sent to the client, and nothing he writes is read as an instruction: it is
 * quoted to the broker, cut to 500 characters.
 *
 * The same trust as the share link: anyone holding the link can answer, as with any link a
 * broker emails. Only a published client page takes an answer; a held one, or any other
 * document, refuses. At most 20 answers an hour from one address.
 */
import type { Express, Request, Response } from "express";
import { getDeliverableBySlug, insertFeedItem, updateDeliverable } from "../../db";
import { valuesOf } from "./documentValues";
import { sendPush } from "../../push";
import { addReview } from "../../reviewQueue";
import { agentTypeFor } from "../../../shared/workOwners";
import { isDocSlug } from "./docSlug";
import type { ClientPageSections, Reaction } from "./clientPage";
import { namePossessive } from "../../../shared/possessive";
import { backgroundWriteFailed } from "../../notRead";

export const NOTE_MAX = 500;
const PER_HOUR = 20;
const hits = new Map<string, number[]>();

/** True when this address may answer now; records the answer when it may. */
export function reactionAllowed(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60 * 60_000);
  if (recent.length >= PER_HOUR) { hits.set(ip, recent); return false; }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

/** What the client sent, read strictly: a real property, like or pass, a short plain note. */
export function readReaction(body: unknown, places: Array<{ address: string }>, now = new Date()): Reaction | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const i = Number(b.i);
  if (!Number.isInteger(i) || i < 0 || i >= places.length) return null;
  const reaction = b.reaction === "like" ? "like" : b.reaction === "pass" ? "pass" : null;
  if (!reaction) return null;
  const clean = (v: unknown, max: number) => {
    const t = String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max); // parse-only: whitespace tidy
    return t || null;
  };
  return { i, address: places[i].address, reaction, note: clean(b.note, NOTE_MAX), name: clean(b.name, 80), at: now.toISOString() };
}

/** The line the broker reads. The client's words are quoted, never followed. */
export function reactionLine(client: string, r: Reaction): string {
  return `${r.name ?? client} ${r.reaction === "like" ? "likes" : "passed on"} ${r.address}${r.note ? `: "${r.note}"` : ""}`;
}

export function registerClientReactionRoutes(app: Express) {
  app.post("/d/:slug/react", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      if (!isDocSlug(slug)) return void res.status(404).json({ ok: false });
      const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() || req.ip || "unknown";
      if (!reactionAllowed(ip)) return void res.status(429).json({ ok: false });
      const doc = await getDeliverableBySlug(slug);
      if (!doc || doc.kind !== "client_page" || doc.status !== "ready" || !doc.sections) return void res.status(404).json({ ok: false });
      const s = doc.sections as ClientPageSections;
      // The places the page shows and the client it names, from its own typed rows (documentValues.ts).
      const own = await valuesOf(doc.businessId, doc.id, ["pageRows", "clientPage"]);
      const client = own.clientPage?.client ?? "";
      const r = readReaction(req.body, own.pageRows ?? []);
      if (!r) return void res.status(400).json({ ok: false });

      // Every reaction kept on the page as it renders (rule 5, 10-19: only the last 500 were kept, older ones dropped);
      // each is its own typed review row too (client_feedback, below), which is where his lists read it.
      await updateDeliverable(doc.businessId, doc.id, { sections: { ...s, reactions: [...(s.reactions ?? []), r] } });
      const line = reactionLine(client, r);
      await addReview({
        businessId: doc.businessId, kind: "client_feedback",
        title: `${r.reaction === "like" ? "Liked" : "Passed"} · ${r.address}`.slice(0, 240),
        summary: `${line}. From ${namePossessive(client)} page.`,
        subjectType: "deliverable", subjectId: doc.id,
        reaction: r.reaction, propertyAddress: r.address, comment: r.note, fromName: r.name,
      }).catch((e) => backgroundWriteFailed("the review list line for a client reaction (the reaction is kept on the page)", e));
      // On the shortlist too (feature 1, 0185): the page's search, the listing by its #id, kept on the row of the shortlist that showed it,
      // so the next shortlist reads it. A page made from no search, or a place with no listing, has no row to keep it on.
      const listingId = Number((own.pageRows ?? [])[r.i]?.listingId);
      if (doc.searchId != null && Number.isInteger(listingId) && listingId > 0) {
        await (await import("./rankingKept")).keepReaction(doc.businessId, doc.searchId, { listingId, reaction: r.reaction, note: r.note, via: "page" })
          .catch((e) => backgroundWriteFailed("the client's reaction on their shortlist (it is kept on the page)", e));
      }
      await insertFeedItem({
        businessId: doc.businessId, feedType: "task_update", agentType: agentTypeFor("owner_review"),
        content: `${r.reaction === "like" ? "👍" : "👎"} ${line}.`,
        metadata: { link: `/d/${slug}`, cta: "Open the page", deliverableId: doc.id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      void sendPush(doc.businessId, { title: `${client} ${r.reaction === "like" ? "likes a property" : "passed on a property"}`, body: line.slice(0, 140), data: { tab: "today" } }).catch((e) => backgroundWriteFailed("the phone notification", e));
      console.log(`[clientReactions] biz=${doc.businessId} page=${doc.id} ${r.reaction} #${r.i}`);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error("[clientReactions]", (e as Error)?.message);
      res.status(500).json({ ok: false });
    }
  });
}
