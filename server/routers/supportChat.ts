import { backgroundWriteFailed } from "../notRead";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, publicPageProcedure, router } from "../_core/trpc";
import { invokeLLM } from "../_core/llm";
import { notifyOwner } from "../_core/notification";
import { ENV } from "../_core/env";
import { withUsage } from "../_core/usageScope";
import { withoutEmDashes } from "../../shared/noDashes";
import { addressOf } from "../_core/rateLimit";
import {
  CHAT_FULL, CHAT_GONE, MAX_EMAIL_CHARS, MAX_MESSAGE_CHARS, MAX_NAME_CHARS, MAX_VISITOR_MESSAGES, NO_MORE_REPLIES, TOO_MANY, VISITOR_CHAT_FEATURE,
  keyOpens, mayHandOff, mayStart, messagesByAddress, modelMayAnswer, nameForSubject, sessionKey, transcriptAsMarkup,
} from "../supportChatGuard";
import {
  claimSupportChatHandoff,
  createSupportChatSession,
  getSupportChatSession,
  getSupportChatMessages,
  insertSupportChatMessage,
  updateSupportChatSession,
  getAllSupportChatSessions,
} from "../db";

/**
 * WHAT THE WEBSITE'S CHAT SAYS THE PRODUCT IS, in INVENTORY.md's own words (section 1). It used
 * to pitch an "AI Receptionist" at "$99/month" on "example.com": the product is never
 * pitched as a receptionist, a missed-call service or a chatbot; the site is example.com; and
 * no price is quoted until the owner says what the site may quote (the desk, 10-01).
 */
// say-ok: an instruction to the website's model, for a visitor
const CRAM_SYSTEM_PROMPT = `You are the assistant on this Cram site. You answer visitors' questions about Cram.

What Cram is: an open-source CRM you talk to. The owner uploads files and says a sentence, and Cram keeps typed records, answers from the stored facts and does the work against that business's own records. Nothing leaves the business (an email, a text, a post, a document to a client) without the owner's yes.

What it does for every business: getting customers, growing customers and managing customer communications. That covers the website and how the business shows up in search and in AI answers, campaigns and offers, reviews and the Google profile, customer records and follow-ups.
For real estate brokerages, its first trade, it also keeps deals on record, drafts letters of intent, ranks market listings against what a client needs, and helps manage properties.

It is not a missed-call service, an AI receptionist or a chatbot. That line is for you: do not recite it or bring those words up, and never describe the product as one. If a visitor asks whether it answers phone calls, say that is a question for the team and offer to connect them.

Price, trials and contract terms: do not quote any. Say "talk to us" and offer to connect the visitor with the team; they can press "Talk to a human".

Be friendly, plain and brief. Say only what is written here. If you are not sure, say so and offer to connect them with the team. Do not use long dashes.`;

/**
 * The model's reply for a visitor, counted under the visitor chat's own feature; the fixed words
 * when the spend cap says it may not answer. A failed call, or one that wrote nothing, is the
 * direct error (the owner, 10-05): no stock greeting stands in for it.
 */
async function visitorReply(messages: Array<{ role: "system" | "user" | "assistant"; content: string }>, repliesSoFar: number): Promise<string> {
  if (!(await modelMayAnswer(repliesSoFar))) return NO_MORE_REPLIES;
  const aiResp = await withUsage({ businessId: null, feature: VISITOR_CHAT_FEATURE }, () => invokeLLM({ factsOnly: true, messages }));
  const text = aiResp.choices[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("The AI reply failed: it wrote nothing.");
  // No long dash in what a visitor reads, whatever the model wrote: the rule is kept by code.
  return withoutEmDashes(text);
}

const NAME = z.string().max(MAX_NAME_CHARS).optional();
const EMAIL = z.string().email().max(MAX_EMAIL_CHARS).optional();
const MESSAGE = z.string().min(1).max(MAX_MESSAGE_CHARS);
/** The session's own key (supportChatGuard.ts). Optional in the form so an old page gets "not found", not a form error. */
const KEY = z.string().max(100).optional();

/** The session a public call may touch: its number AND its key, or nothing. */
async function sessionFor(sessionId: number, key: string | undefined) {
  // The same answer for a wrong key and a number that is not a session: nothing to learn by walking the numbers.
  if (!keyOpens(sessionId, key)) throw new TRPCError({ code: "NOT_FOUND", message: CHAT_GONE });
  const session = await getSupportChatSession(sessionId);
  if (!session) throw new TRPCError({ code: "NOT_FOUND", message: CHAT_GONE });
  return session;
}

export const supportChatRouter = router({
  // ─── Start a new chat session (public) ────────────────────────────────────
  startSession: publicPageProcedure
    .input(z.object({ visitorName: NAME, visitorEmail: EMAIL, initialMessage: MESSAGE }))
    .mutation(async ({ ctx, input }) => {
      if (!mayStart(addressOf(ctx.req))) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: TOO_MANY });
      const session = await createSupportChatSession({
        visitorName: input.visitorName ?? null,
        visitorEmail: input.visitorEmail ?? null,
        status: "active",
      });

      if (!session) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      // Save visitor's first message
      await insertSupportChatMessage({
        sessionId: session.id,
        role: "visitor",
        content: input.initialMessage,
      });

      // A failed answer shows the visitor nothing (the owner, 10-05); our team is told, with the error.
      const answered = await visitorReply([
        { role: "system", content: CRAM_SYSTEM_PROMPT },
        { role: "user", content: input.initialMessage },
      ], 0).then((text) => ({ text, error: "" }), (e) => ({ text: "", error: String(e?.message ?? e).slice(0, 300) }));
      const aiReply = answered.text || null;
      if (aiReply) await insertSupportChatMessage({ sessionId: session.id, role: "ai", content: aiReply });

      notifyOwner({
        title: `New Chat: ${nameForSubject(input.visitorName)}`,
        content: `New visitor chat started.\nFrom: ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ input.visitorName ?? "Anonymous"} (${input.visitorEmail ?? "no email"})\nMessage: ${input.initialMessage}${answered.error ? `\nThe AI could not answer it: ${answered.error}` : ""}`,
      }).catch((e) => backgroundWriteFailed("the note to the staff", e));

      // The key opens this session from here on; its number alone opens nothing (Bug 155).
      return { sessionId: session.id, key: sessionKey(session.id), aiReply };
    }),

  // ─── Send a message in an existing session (public, by the session's key) ──
  sendMessage: publicPageProcedure
    .input(z.object({ sessionId: z.number(), key: KEY, message: MESSAGE, visitorName: NAME, visitorEmail: EMAIL }))
    .mutation(async ({ ctx, input }) => {
      const session = await sessionFor(input.sessionId, input.key);
      if (session.status === "closed") throw new TRPCError({ code: "NOT_FOUND", message: CHAT_GONE });
      if (!messagesByAddress.allow(addressOf(ctx.req))) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: TOO_MANY });
      const history = await getSupportChatMessages(session.id);
      if (history.filter((m) => m.role === "visitor").length >= MAX_VISITOR_MESSAGES) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: CHAT_FULL });

      // Update visitor info if provided
      if ([input.visitorName, input.visitorEmail].some(Boolean)) {
        await updateSupportChatSession(session.id, {
          visitorName: input.visitorName ?? session.visitorName ?? undefined,
          visitorEmail: input.visitorEmail ?? session.visitorEmail ?? undefined,
        });
      }

      // Save visitor message
      await insertSupportChatMessage({
        sessionId: session.id,
        role: "visitor",
        content: input.message,
      });

      // If escalated to human, don't auto-reply
      if (session.status === "escalated") {
        return { aiReply: null, escalated: true };
      }

      // The conversation so far, with the message just saved.
      const contextMessages = [...history, { role: "visitor", content: input.message }].slice(-10).map(m => ({
        role: (m.role === "visitor" ? "user" : "assistant") as "user" | "assistant",
        content: m.content,
      }));

      let aiReply: string | null = null;
      try {
        aiReply = await visitorReply(
          [{ role: "system", content: CRAM_SYSTEM_PROMPT }, ...contextMessages],
          history.filter((m) => m.role === "ai").length,
        );
      } catch (e: any) {
        // The visitor sees nothing; our team is told, with the error.
        notifyOwner({
          title: `A chat went unanswered: ${nameForSubject(session.visitorName)}`,
          content: `The AI could not answer: ${String(e?.message ?? e).slice(0, 300)}\nMessage: ${input.message}`,
        }).catch((e) => backgroundWriteFailed("the note to the staff", e));
      }
      if (aiReply) await insertSupportChatMessage({ sessionId: session.id, role: "ai", content: aiReply });

      return { aiReply, escalated: false };
    }),

  // ─── Get messages for a session (public, by the session's key; the visitor polls this) ─
  getMessages: publicPageProcedure
    .input(z.object({ sessionId: z.number(), key: KEY }))
    .query(async ({ input }) => {
      const session = await sessionFor(input.sessionId, input.key);
      const messages = await getSupportChatMessages(session.id);
      return { messages, status: session.status };
    }),

  // ─── Escalate to human (public, by the session's key) ─────────────────────
  escalateToHuman: publicPageProcedure
    .input(z.object({ sessionId: z.number(), key: KEY, visitorName: NAME, visitorEmail: EMAIL }))
    .mutation(async ({ ctx, input }) => {
      const session = await sessionFor(input.sessionId, input.key);
      // Asked for already: one hand-off, one email. Asking again changes nothing and mails nobody.
      if (session.status === "escalated") return { success: true };
      if (session.status === "closed") throw new TRPCError({ code: "NOT_FOUND", message: CHAT_GONE });
      if (!mayHandOff(addressOf(ctx.req))) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: TOO_MANY });

      // ONE call wins the change from active to escalated, and only that call mails: calls sent
      // together used to all read "active" and all mail the transcript.
      if (!(await claimSupportChatHandoff(session.id))) return { success: true };
      if ([input.visitorName, input.visitorEmail].some(Boolean)) {
        await updateSupportChatSession(session.id, {
          visitorName: input.visitorName ?? session.visitorName ?? undefined,
          visitorEmail: input.visitorEmail ?? session.visitorEmail ?? undefined,
        });
      }

      await insertSupportChatMessage({
        sessionId: session.id,
        role: "ai",
        content: "I've connected you with a member of our team. They'll be with you shortly! In the meantime, feel free to leave your email so we can follow up.",
      });

      const visitorName = input.visitorName ?? session.visitorName ?? "Anonymous";
      const visitorEmail = input.visitorEmail ?? session.visitorEmail ?? "";

      // Email the handoff to whoever is on support duty. No admin dashboard is
      // staffed yet, so this is the actual alert (the AgentInbox page exists but
      // isn't watched). Recipient is env-configurable (SUPPORT_ESCALATION_EMAIL),
      // falling back to the SendGrid from-address so it's never silently dropped.
      const to = ENV.supportEscalationEmail || ENV.sendgridFromEmail;
      if (to) {
        const history = await getSupportChatMessages(session.id);
        const transcript = history
          .map((m) => `${m.role === "visitor" ? "Visitor" : m.role === "agent" ? "Team" : "Cram AI"}: ${m.content}`)
          .join("\n");
        const text =
          `A website visitor clicked "Talk to a human" in the support chat.\n\n` +
          `Name:  ${visitorName}\n` +
          `Email: ${visitorEmail || "not provided"}\n` +
          `Session: #${session.id}\n\n` +
          `Reply directly to this email to reach the visitor${visitorEmail ? "" : " (no email provided; they may leave one in the chat)"}.\n\n` +
          `Conversation so far:\n${transcript}`;
        // Our own mail, by the one door (sendDoor.ts sendOwnMail team_escalation reads this same setting, DECISIONS 1dj).
        await (await import("../sendDoor")).sendOwnMail({ kind: "team_escalation" }, {
          subject: `Support handoff: ${nameForSubject(visitorName)} wants a human`,
          text,
          // The visitor's own words, escaped: text alone is turned into live markup by the
          // sender, and a stranger's link or image would have been live in our inbox.
          html: transcriptAsMarkup(text),
          fromName: "Cram Support",
          replyTo: visitorEmail || undefined,
        }).catch((e) => console.error("[SupportChat] escalation email failed:", e));
      } else {
        console.warn("[SupportChat] escalation requested but no SUPPORT_ESCALATION_EMAIL / from-address set.");
      }

      // Best-effort owner ping too (no-op unless the legacy notifier is configured).
      notifyOwner({
        title: `Human Handoff Requested: ${nameForSubject(visitorName)}`,
        content: `A visitor wants to talk to a human.\nName: ${visitorName}\nEmail: ${visitorEmail || "not provided"}\nSession: #${session.id}`,
      }).catch((e) => backgroundWriteFailed("the note to the staff", e));

      return { success: true };
    }),

  // ─── Agent inbox (protected, you and Iryna) ──────────────────────────────
  listActiveSessions: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "admin" && !(ctx.user as any).isSuperAdmin) {
      throw new TRPCError({ code: "FORBIDDEN" });
    }
    const sessions = await getAllSupportChatSessions();
    return sessions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }),

  getSessionWithMessages: protectedProcedure
    .input(z.object({ sessionId: z.number() }))
    .query(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin" && !(ctx.user as any).isSuperAdmin) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      const session = await getSupportChatSession(input.sessionId);
      if (!session) throw new TRPCError({ code: "NOT_FOUND" });
      const messages = await getSupportChatMessages(input.sessionId);
      return { session, messages };
    }),

  // ─── Agent reply (protected) ──────────────────────────────────────────────
  agentReply: protectedProcedure
    .input(z.object({
      sessionId: z.number(),
      message: z.string().min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin" && !(ctx.user as any).isSuperAdmin) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      const session = await getSupportChatSession(input.sessionId);
      if (!session) throw new TRPCError({ code: "NOT_FOUND" });

      await insertSupportChatMessage({
        sessionId: session.id,
        role: "agent",
        content: input.message,
        agentId: ctx.user.id,
      });

      // Mark as escalated if not already
      if (session.status !== "escalated") {
        await updateSupportChatSession(session.id, { status: "escalated", assignedAgentId: ctx.user.id });
      }

      return { success: true };
    }),

  closeSession: protectedProcedure
    .input(z.object({ sessionId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin" && !(ctx.user as any).isSuperAdmin) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      await updateSupportChatSession(input.sessionId, { status: "closed" });
      return { success: true };
    }),
});
