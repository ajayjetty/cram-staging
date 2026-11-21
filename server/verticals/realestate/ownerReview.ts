/**
 * The owner's review, a property owner reads the document and answers, without an account.
 *
 * The broker's words: the owner should "review rather than populate". So the broker sends
 * one link, the owner reads the document on the page it opens, and approves it or says what
 * to change. The answer lands in the broker's To read list, against the document.
 *
 * WHY A SIGNED LINK AND NOT A STORED TOKEN
 *
 * The token is an HMAC of the document's slug, so nothing new is stored and no migration
 * touches the shared database. It is DIFFERENT from the share link on purpose: a buyer
 * who was sent the flyer can read it, but cannot approve it on the owner's behalf. Anyone
 * holding the owner link can answer, which is the same trust a broker places in an email.
 *
 * Nothing is sent from here. The broker copies the link and sends it themselves, because a
 * message to a third party is band 3 and this feature does not need to hold that door.
 */
import { backgroundWriteFailed } from "../../notRead";
import { documentLink } from "../../../shared/newDocument";
import type { Express, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ENV } from "../../_core/env";
import { getBusinessById, getDeliverableBySlug, insertFeedItem } from "../../db";
import { addReview } from "../../reviewQueue";
import { agentTypeFor } from "../../../shared/workOwners";
import { isDocSlug } from "./docSlug";
import { linkSecret } from "../../_core/settings";

export const ownerToken = (slug: string): string =>
  createHmac("sha256", linkSecret(ENV.jwtSecret)).update(`owner-review:${slug}`).digest("base64url").slice(0, 32);

export const ownerReviewPath = (slug: string) => `/d/${slug}/review/${ownerToken(slug)}`;

export function tokenMatches(slug: string, token: string): boolean {
  const want = Buffer.from(ownerToken(slug));
  const got = Buffer.from(String(token ?? ""));
  return want.length === got.length && timingSafeEqual(want, got);
}

export type OwnerDecision = "approve" | "changes";

/** What the broker reads on the To read card. Their words, not a status code. */
export function ownerAnswerLine(decision: OwnerDecision, name: string | null, comment: string | null): string {
  const who = name?.trim() || "The owner";
  const head = decision === "approve" ? `${who} approved it.` : `${who} asked for changes.`;
  return comment?.trim() ? `${head} “${comment.trim()}”` : head;
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)); // parse-only: HTML escaping

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f4f4f2;color:#1c1c1a}
.bar{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #e3e3df;padding:12px 16px}
.wrap{max-width:980px;margin:0 auto}
h1{font-size:17px;margin:0 0 2px;font-weight:600}.sub{font-size:13px;color:#6b6b66;margin:0}
.doc{max-width:980px;margin:16px auto;padding:0 16px}
iframe{width:100%;height:70vh;border:1px solid #e3e3df;border-radius:10px;background:#fff}
form{max-width:980px;margin:0 auto 32px;padding:0 16px;display:grid;gap:10px}
label{font-size:13px;color:#4a4a45}
input,textarea{width:100%;font:inherit;font-size:14px;padding:9px 10px;border:1px solid #d6d6d0;border-radius:8px;background:#fff}
textarea{min-height:90px;resize:vertical}
.row{display:flex;gap:8px;flex-wrap:wrap}
button{font:inherit;font-size:14px;padding:10px 16px;border-radius:8px;border:1px solid #1c1c1a;cursor:pointer}
.yes{background:#1c1c1a;color:#fff}.no{background:#fff;color:#1c1c1a}
.done{max-width:560px;margin:15vh auto;padding:0 16px;text-align:center}
a{color:inherit}
</style></head><body>${body}</body></html>`;
}

async function load(req: Request) {
  const slug = String(req.params.slug ?? "");
  const token = String(req.params.token ?? "");
  if (!isDocSlug(slug) || !tokenMatches(slug, token)) return null;
  const doc = await getDeliverableBySlug(slug);
  if (!doc || doc.status !== "ready") return null;
  return doc;
}

const gone = (res: Response) =>
  res.status(404).type("html").send(page("Not available", `<div class="done"><h1>This link isn't available.</h1><p class="sub">Ask your broker to send it again.</p></div>`));

export function registerOwnerReviewRoutes(app: Express): void {
  app.get("/d/:slug/review/:token", async (req: Request, res: Response) => {
    try {
      const doc = await load(req);
      if (!doc) return gone(res);
      const biz = await getBusinessById(doc.businessId);
      const from = biz?.name ? `From ${esc(biz.name)}` : "From your broker";
      res.status(200).type("html").send(page(doc.title, `
<div class="bar"><div class="wrap"><h1>${esc(doc.title)}</h1><p class="sub">${from} · please read it and tell them if it's right</p></div></div>
<div class="doc"><iframe src="/d/${esc(doc.slug)}" title="${esc(doc.title)}"></iframe>
<p class="sub" style="margin-top:6px"><a href="/d/${esc(doc.slug)}" target="_blank" rel="noopener">Open it full screen</a></p></div>
<form method="post">
  <label for="name">Your name</label><input id="name" name="name" maxlength="120" autocomplete="name">
  <label for="comment">Anything to change? (optional)</label><textarea id="comment" name="comment" maxlength="2000"></textarea>
  <div class="row"><button class="yes" name="decision" value="approve">Approve</button><button class="no" name="decision" value="changes">Request changes</button></div>
</form>`));
    } catch (e) {
      console.error("[owner-review]", (e as Error)?.message);
      res.status(500).type("html").send(page("Error", `<div class="done"><h1>Something went wrong.</h1></div>`));
    }
  });

  app.post("/d/:slug/review/:token", async (req: Request, res: Response) => {
    try {
      const doc = await load(req);
      if (!doc) return gone(res);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decision: OwnerDecision = body.decision === "approve" ? "approve" : "changes";
      const name = String(body.name ?? "").trim().slice(0, 120) || null;
      const comment = String(body.comment ?? "").trim().slice(0, 2000) || null;
      if (decision === "changes" && !comment) {
        // say-ok: the title of a page the building's owner reads in a browser
        return res.status(400).type("html").send(page("Say what to change", `<div class="done"><h1>What should change?</h1><p class="sub">Go back and write a line in the box, so your broker knows what to fix.</p><p><a href="">Back</a></p></div>`));
      }

      const line = ownerAnswerLine(decision, name, comment);
      await addReview({
        businessId: doc.businessId,
        kind: "client_feedback",
        title: `${decision === "approve" ? "Approved" : "Changes asked"} · ${doc.title}`,
        summary: line,
        subjectType: "deliverable",
        subjectId: doc.id,
        decision, fromName: name, comment,
      });
      await insertFeedItem({
        businessId: doc.businessId, feedType: "task_update", agentType: agentTypeFor("owner_review"),
        content: `${decision === "approve" ? "✅" : "✏️"} ${line.replace(/\.$/, "")}: ${doc.title}.`, // parse-only: trailing punctuation
        metadata: { link: documentLink(doc.id), cta: "Open the document", deliverableId: doc.id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

      res.status(200).type("html").send(page("Thank you", `<div class="done"><h1>${decision === "approve" ? "Approved. Thank you." : "Sent. Thank you."}</h1><p class="sub">Your broker has your answer.</p></div>`));
    } catch (e) {
      console.error("[owner-review]", (e as Error)?.message);
      res.status(500).type("html").send(page("Error", `<div class="done"><h1>Something went wrong.</h1><p class="sub">Your answer was not saved. Please try again.</p></div>`));
    }
  });
}
