/**
 * The owner's side of customer conversations (New feature 36): every conversation a customer
 * started on the business's website or by email, newest first; one opened, read and answered.
 * The answer reaches the customer where they asked: on the website (the widget asks for it)
 * or by email. Scoped to the owner's own business on every call.
 */
import { backgroundWriteFailed } from "../notRead";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { addMessage, conversationById, countFor, listFor, markSeen, messagesOf, setStatus, whoOf } from "../customerChats";
import { withoutEmDashes } from "../../shared/noDashes";
import { inboxAddressFor } from "../emailInbox";
import { sendToContacts } from "../sendDoor";

async function mine(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
  return biz;
}

export const customerChatsRouter = router({
  list: protectedProcedure
    .input(z.object({ all: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await mine(ctx.user.id);
      // The newest 50 by default; `all` (the screen's "N more" tap) is every one. `total` lets the list say how many more.
      const [chats, total] = await Promise.all([listFor(biz.id, input?.all ? null : 50), countFor(biz.id)]);
      // The account's own forwarding address, once email in is set up (null until then).
      return { chats, total, inbox: inboxAddressFor(biz) };
    }),

  /** One conversation, marked as read. */
  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await mine(ctx.user.id);
      const c = await conversationById(biz.id, input.id);
      if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "That conversation is not on this account." });
      const rows = await messagesOf(biz.id, c.id);
      await markSeen(biz.id, c.id).catch((e) => backgroundWriteFailed("marking the chat as read", e));
      return {
        conversation: {
          id: c.id, channel: c.channel, who: whoOf(c), email: c.visitorEmail, phone: c.visitorPhone,
          status: c.status, at: new Date(c.createdAt).toISOString(),
        },
        messages: rows.map((m) => ({ id: m.id, sender: m.sender, body: m.body, at: new Date(m.createdAt).toISOString() })),
      };
    }),

  /** The owner answers. The customer sees it where they asked; the conversation is no longer waiting. */
  reply: protectedProcedure
    .input(z.object({ id: z.number(), text: z.string().trim().min(1).max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await mine(ctx.user.id);
      const c = await conversationById(biz.id, input.id);
      if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "That conversation is not on this account." });
      const text = withoutEmDashes(input.text);
      if (c.channel === "email") {
        // By email, as the business, answers routed back to its own inbox (then forwarded here).
        if (!c.visitorEmail) throw new TRPCError({ code: "BAD_REQUEST", message: "This conversation has no email address to reply to." });
        // THE ONE SEND DOOR (sendDoor.ts), on his press: an address that asked not to be emailed is left out there.
        const replyTo = biz.email?.trim() || inboxAddressFor(biz) || undefined;
        const out = await sendToContacts({ id: biz.id, name: biz.name ?? "" }, {
          approval: { by: "pressed", userId: ctx.user.id }, channel: "email", to: [{ to: c.visitorEmail }],
          compose: { subject: `A reply from ${biz.name}`, text: () => text, plain: true },
          ...(replyTo ? { replyTo } : {}),
        });
        if (out.refused) throw new TRPCError({ code: out.notRead ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST", message: out.refused });
        const sent = out.tries[0];
        // A send held by the duplicate check says why in its own words: "try again" never works for it (Bug 169).
        if (!sent?.success) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: sent?.skipped && sent.error ? sent.error : "The email did not send. Try again in a moment." });
      } else if (c.channel !== "web") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Replies on this channel are not on yet." });
      }
      const id = await addMessage(c, "owner", text);
      await setStatus(biz.id, c.id, "open");
      await markSeen(biz.id, c.id).catch((e) => backgroundWriteFailed("marking the chat as read", e));
      return { id };
    }),

  /** Done with it, or back to open. */
  setStatus: protectedProcedure
    .input(z.object({ id: z.number(), status: z.enum(["open", "closed"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await mine(ctx.user.id);
      const c = await conversationById(biz.id, input.id);
      if (!c) throw new TRPCError({ code: "NOT_FOUND" });
      await setStatus(biz.id, c.id, input.status);
      return { ok: true };
    }),
});
