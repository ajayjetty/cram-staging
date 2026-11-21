import { geoQueriesOf } from "../geoQueriesStore";
import { TRPCError } from "@trpc/server";
import { logDone } from "../today";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { completeBlockedSend } from "../missions";
import { invokeLLM } from "../_core/llm";
import { REVIEW_REQUEST_STORE } from "../entities/horizontal/reviewStores";
import {
  getBusinessByUserId,
  getCustomersByBusinessId,
  getReviewRequestsByBusinessId,
  insertFeedItem,
  insertActivityLog,
} from "../db";
import { appointmentRows } from "../appointmentBook";
import { isSendGridConfigured, personalizeEmail, personalizeVisit, emailBrandFromBusiness, EMAIL_CANNOT_GO } from "../sendgrid";
import { sendToContacts, type Recipient } from "../sendDoor";
import { ENV } from "../_core/env";
import { completePlayForAction } from "../businessContext";
import { reviewKeywordPhrase } from "../geoOptimizations";
import { reviewPageUrl } from "../reviewLinks";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { backgroundWriteFailed } from "../notRead";

const PLATFORM_URLS: Record<string, string> = {
  google: "https://search.google.com/local/writereview",
  yelp: "https://www.yelp.com/writeareview",
  healthgrades: "https://www.healthgrades.com",
  avvo: "https://www.avvo.com",
  zillow: "https://www.zillow.com/reviews/write",
  facebook: "https://www.facebook.com",
  tripadvisor: "https://www.tripadvisor.com",
};

/**
 * The review-request email, composed ONCE for the whole send.
 *
 * Carries a single `{customer_name}` token rather than a baked-in name, the house
 * convention (see CLAUDE.md), and what lets one body serve every recipient.
 * `[REVIEW_LINK]` stays a placeholder so the caller substitutes the right URL.
 *
 * A failed call throws its own error, and an empty reply says so; no stand-in letter goes out
 * (the owner, 10-05).
 */
export async function composeReviewRequestBody(
  biz: { id: number; name: string; industry: string },
  platform: string,
  customMessage?: string,
): Promise<string> {
  // A SUGGESTION, never a script. Handing a customer words to copy produces reviews that
  // read like we wrote them, which is obvious to anyone reading and against every review
  // platform's terms.
  const phrase = reviewKeywordPhrase(await geoQueriesOf(biz.id));
  const keywordHint = phrase
    ? `If it fits naturally, invite them to say what they came to you FOR, e.g. a line like "if you have a second, mention what you were looking for when you found us". Customers who do that often write something close to "${phrase}", which is what AI search engines quote. NEVER supply that phrase to them, never ask them to include specific words, and never suggest what rating to give.\n`
    : "";
  // Row 88: the email refers to THEIR visit, not "your experience". The literal token
  // becomes "your teeth-cleaning visit" per recipient (personalizeVisit) from the service on
  // their last appointment, a fact we hold, not words for the review.
  const visitHint = `Refer to the customer's recent visit ONCE with the literal token {visit}, e.g. "Thanks for coming in, we hope {visit} went well." Write the token exactly, it is replaced per customer.\n`;
  const aiResp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      {
        role: "system",
        content: `You are writing a friendly, short review request email on behalf of ${biz.name}.
Write a warm, genuine email asking the customer to leave a review on ${platform}.
Keep it under 150 words. Include the review link placeholder [REVIEW_LINK].
Address the customer as {customer_name}, write that token literally, exactly once, where their first name belongs. Never invent a name.
Do NOT use generic filler phrases. Be specific to the business type: ${biz.industry}.
${keywordHint}${visitHint}${customMessage ? `Additional context from the business owner: ${customMessage}` : ""}`,
      },
      { role: "user", content: "Write the email." },
    ],
  });
  const body = String(aiResp.choices[0]?.message?.content ?? "").trim();
  if (!body) throw new Error("The review request was not written: the AI returned no text.");
  return body;
}

/** Each customer's most recent past appointment's service, for `personalizeVisit`. */
export async function lastServiceByCustomer(businessId: number, now = Date.now()): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const appts = (await appointmentRows(businessId)) as Array<{ customerId?: number | null; service?: string | null; startsAt: Date | string; status?: string }>;
  for (const a of appts) {
    if (a.customerId == null || !a.service?.trim() || a.status === "cancelled" || a.status === "no_show") continue;
    if (new Date(a.startsAt).getTime() > now) continue;
    out.set(a.customerId, a.service.trim()); // ordered by startsAt asc → the last write is the latest
  }
  return out;
}

/**
 * ONE REQUEST KEPT AS IT WENT (G3.9): through the request's store, checked against its contract and logged; the email
 * service's id for it kept as the row's bookkeeping (its opens and clicks find it by that). A refusal throws its words.
 */
async function keepRequest(businessId: number, customer: { id: number; name: string | null; email: string | null }, platform: string, reviewUrl: string, status: "sent" | "failed", messageId?: string | null): Promise<void> {
  const w = await REVIEW_REQUEST_STORE.create(businessId, {
    contactId: customer.id, ...(customer.name?.trim() ? { name: customer.name.trim() } : {}), email: customer.email!, platform, reviewUrl, status,
  }, { op: "ask", ...(messageId ? { columns: { sendgridMessageId: messageId } } : {}) });
  if (!w.ok) throw new Error(`The review request to ${customer.name ?? "a customer"} was not kept: ${w.refused}`);
}

export const reviewRequestsRouter = router({
  // ─── Customers ────────────────────────────────────────────────────────────
  // The contacts are listed, added, imported, changed and taken off by the Contacts router (retention.ts: listContacts,
  // addContact, importContacts, updateContact, deleteContact, mergeContacts), the one set of contact doors (G3.4); every
  // screen, web and phone, calls those.

  // ─── Review Requests ──────────────────────────────────────────────────────
  listRequests: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getReviewRequestsByBusinessId(biz.id);
  }),

  /**
   * The email that will actually go out, composed once.
   *
   * ⚠️ This is the fix for a trust problem AND a bug at the same time.
   *
   * The confirmation modal listed eight real customers by name and offered a "Send 8
   * requests" button, and showed the owner nothing about what those eight people would
   * receive. Asked to send mail under his own name to his own regulars, sight unseen, a
   * sensible owner presses Cancel, and never presses it again.
   *
   * He could not be shown it because it did not exist yet: the body was generated INSIDE
   * the per-recipient loop, so eight recipients meant eight model calls producing eight
   * different letters. That also contradicts the house rule (see CLAUDE.md): generators
   * emit ONE body carrying a single `{customer_name}` token, and `personalizeEmail` merges
   * the real first name per recipient.
   *
   * So it is composed once here, shown, and the approved text is handed back to the send -
   * which means what the owner read is precisely what leaves the building.
   */
  previewEmail: protectedProcedure
    .input(z.object({
      platform: z.enum(["google", "yelp", "healthgrades", "avvo", "zillow", "facebook", "tripadvisor"]).default("google"),
      customMessage: z.string().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const body = await composeReviewRequestBody(biz, input.platform, input.customMessage);
      return { subject: `How was your experience with ${biz.name}?`, body };
    }),

  sendReviewRequest: protectedProcedure
    .input(z.object({
      customerIds: z.array(z.number()).min(1),
      platforms: z.array(z.enum(["google", "yelp", "healthgrades", "avvo", "zillow", "facebook", "tripadvisor"])).min(1),
      customMessage: z.string().optional(),
      /** The body the owner READ and approved. Sent verbatim, personalised per recipient. */
      approvedBody: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (!isSendGridConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${EMAIL_CANNOT_GO}. Nothing went out.` });

      const allCustomers = await getCustomersByBusinessId(biz.id);
      // Only opted-in customers with an email, never send to someone who opted out.
      const targets = allCustomers.filter(c => input.customerIds.includes(c.id) && c.email && c.optInEmail); // parse-only: a list of ids

      if (targets.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No opted-in customers with email addresses found (opted-out contacts are skipped)." });
      }

      let sent = 0;
      let failed = 0;

      // ⚠️ Composed ONCE, outside the loop.
      //
      // This used to run inside the per-recipient loop: eight customers meant eight model
      // calls and eight different letters, none of which the owner had seen. The body the
      // owner approved in the modal is used verbatim; without one it is composed exactly
      // the way the preview composes it.
      const bodyTemplate = input.approvedBody?.trim()
        || await composeReviewRequestBody(biz as any, input.platforms[0], input.customMessage);

      // Route the customer through the friction-free review page (which HELPS them
      // write it, then sends happy ones to Google) instead of straight to the
      // platform. The platform URL is still stored on the record for reference.
      // Each email names the customer's last visit: unread, the send stops here and nothing goes out.
      const visits = await lastServiceByCustomer(biz.id);
      const byId = new Map(targets.map((c) => [c.id, c] as const));
      for (const platform of input.platforms) {
        const reviewUrl = PLATFORM_URLS[platform] ?? "#";
        // Our review page, told which site this request is for (New feature 26).
        const assistUrl = reviewPageUrl(biz.id, platform);
        const bodyOf = (r: Recipient) => personalizeVisit(personalizeEmail(bodyTemplate.replace("[REVIEW_LINK]", assistUrl), r.name), r.contactId != null ? visits.get(r.contactId) : undefined);
        // THE ONE SEND DOOR (sendDoor.ts), on his press of Send: whoever asked not to be emailed is left out there, read
        // through the contact's store, whoever is on this list.
        const r = await sendToContacts(biz, {
          approval: { by: "pressed", userId: ctx.user.id }, channel: "email",
          to: targets.map((c) => ({ to: c.email!, name: c.name, contactId: c.id })),
          compose: {
            subject: `How was your experience with ${biz.name}?`,
            // say-ok: an email to a customer: how to stop them
            text: (rcp) => bodyOf(rcp) + `\n\nTo unsubscribe, reply with STOP.`,
            // say-ok: an email to a customer
            html: (rcp) => bodyOf(rcp).replace(/\n/g, "<br>") + `<br><br><a href="${assistUrl}" style="background:#4f46e5;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">Leave a Review</a><br><br><small style="color:#888">To unsubscribe, reply with STOP.</small>`, // parse-only: newlines to HTML line breaks
            plain: true,
          },
        });
        if (r.refused || r.notConfigured) {
          // Nothing of this one went: said, unless an earlier site's requests went.
          if (sent === 0 && failed === 0) throw new TRPCError({ code: r.notRead ? "INTERNAL_SERVER_ERROR" : r.notConfigured ? "PRECONDITION_FAILED" : "BAD_REQUEST", message: r.refused ?? `${EMAIL_CANNOT_GO}. Nothing went out.` });
          break;
        }
        // sendEmail resolves with {success:false} on failure instead of throwing: each try is kept as it went (the
        // silent-success bug, #4). One the same words already reached is not kept again.
        for (const t of r.tries) {
          const customer = t.contactId != null ? byId.get(t.contactId) : undefined;
          if (!customer || t.skipped) continue;
          if (!t.success) {
            console.error(`[ReviewRequest] Send failed to contact #${customer.id}: ${t.error}`);
            await keepRequest(biz.id, customer, platform, reviewUrl, "failed");
            failed++;
            continue;
          }
          await keepRequest(biz.id, customer, platform, reviewUrl, "sent", t.messageId);
          sent++;
        }
      }

      // Record the send in the crew feed (attributed to Reputation) + activity log,
      // so a completed review-request send is visible like every other agent action.
      if (sent > 0) {
        const platformLabel = input.platforms.length === 1
          ? input.platforms[0].charAt(0).toUpperCase() + input.platforms[0].slice(1)
          : `${input.platforms.length} platforms`;
        const custCount = targets.length;
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: "reputation",
          content: `⭐ Sent ${platformLabel} review requests to ${custCount} customer${custCount !== 1 ? "s" : ""}${failed ? ` (${failed} failed)` : ""}.`,
          metadata: { link: "/review-requests", cta: "View requests", platforms: input.platforms, sent, failed },
        }).catch((e) => backgroundWriteFailed("the note to his feed", e));
        await insertActivityLog({
          businessId: biz.id, actorType: "ai", actorId: ctx.user.id,
          action: "review_requests_sent", details: `Sent ${sent} review request${sent !== 1 ? "s" : ""} across ${input.platforms.join(", ")}`,
        }).catch((e) => backgroundWriteFailed("the activity log line (review_requests_sent)", e));
        // A real send advances the matching "reviewRequests" Game Plan play.
        await completePlayForAction(biz.id, "send_review_requests");
        await logDone(biz.id, { what: `Asked ${sent} customer${sent !== 1 ? "s" : ""} for a ${platformLabel} review`, who: "crew", kind: "send" });
      }

      // ⚠️ …and it finishes the goal step that was waiting on it.
      //
      // A run ends with one move blocked on "Waiting for you to approve the send". The owner
      // presses Send, the emails go, and until now the goal stayed at 4 of 5 for ever, still
      // claiming to be waiting for an approval it had already been given. Nothing closed,
      // nothing said what came next.
      let goalFinished: { title: string; done: number; total: number } | null = null;
      if (sent > 0) {
        const state = await completeBlockedSend(
          biz.id,
          `Sent to ${sent} customer${sent === 1 ? "" : "s"} after you approved it.`,
        ).catch((e) => backgroundWriteFailed("closing the goal step that waited on this send", e));
        if (state) {
          goalFinished = {
            title: state.mission.title,
            done: state.doneCount,
            total: state.totalCount,
          };
        }
      }

      return { sent, failed, goalFinished };
    }),

  // "They left one": his word, through the request's store, on this business's request only (another's is not on file).
  markCompleted: protectedProcedure
    .input(z.object({ requestId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const w = await REVIEW_REQUEST_STORE.update(biz.id, input.requestId, { status: "completed" }, { domain: true, op: "answered" });
      if (!w.ok) throw new TRPCError({ code: w.missing ? "NOT_FOUND" : "BAD_REQUEST", message: w.missing ? "That request is no longer on file." : w.refused });
      return { success: true };
    }),
});
