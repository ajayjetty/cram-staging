/** The sent log, as the shell's Library reads it. */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { sentLog } from "../sentLog";
import { fireHeldFor, skipHeldFor } from "../verticalModule";
import { approveReviewReply, skipReviewReply } from "../reviewReplies";

/** A part of the sent log, as the log names it for ours, in the words he reads on the shelf. */
const SENT_PART_SAID: Record<string, string> = {
  "campaign emails": "Campaign emails",
  "review requests": "Review requests",
  "texts and emails sent": "Texts and emails that went out",
  "review replies": "Review replies",
  "steps held for his yes": "Steps waiting for your yes",
  "messages held for his yes": "Messages waiting for your yes",
};

export const sentRouter = router({
  list: protectedProcedure
    .input(z.object({ sinceDays: z.number().int().positive().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      return sentLog(biz.id, { sinceDays: input?.sinceDays ?? 90 });
    }),
  /**
   * The Sent shelf on the web: the rows, and the parts of the log that could not be read just now (piece 5 of the
   * sweep of routes that swallow a failed read; the desk, 10-10; his rule of 10-08). The log is put together from
   * six reads, each softened so one failure does not blank the shelf; with the held messages unreadable the shelf
   * then showed nothing waiting for his yes, and with nothing readable it said "Nothing has gone out yet". Each
   * part that failed is named, in his words. With no database at all it fails. `list` keeps its plain list.
   */
  shelf: protectedProcedure
    .input(z.object({ sinceDays: z.number().int().positive().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const lost: string[] = [];
      // parse-only: our own source names in a list of unread sources
      const rows = await sentLog(biz.id, { sinceDays: input?.sinceDays ?? 90, notRead: (what) => { if (!lost.includes(what)) lost.push(what); } });
      // parse-only: our own source name in a list of unread sources
      if (lost.includes("the database")) throw new Error("Database not available");
      return { rows, notRead: lost.map((what) => SENT_PART_SAID[what] ?? what) };
    }),
  /** The Send button on a held row. `id` is the sent log's `held-<record>` id. */
  approve: protectedProcedure
    .input(z.object({ id: z.string().min(6).max(120) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (input.id.startsWith("reply-")) {
        const r = await approveReviewReply(biz, ctx.user.id, Number(input.id.slice("reply-".length)));
        if (!r.approved) throw new TRPCError({ code: "BAD_REQUEST", message: r.note });
        return { sent: r.posted, note: r.note };
      }
      if (!input.id.startsWith("held-")) throw new TRPCError({ code: "BAD_REQUEST", message: "Only a held draft can be sent from here." });
      const r = await fireHeldFor(biz.id, input.id.slice("held-".length), ctx.user.id);
      // The reason is a clause the chat reply puts after a colon; on its own here it is a sentence.
      if (!r.sent) throw new TRPCError({ code: "BAD_REQUEST", message: r.reason ? `${r.reason[0].toUpperCase()}${r.reason.slice(1)}${r.reason.endsWith(".") ? "" : "."}` : "It did not go." });
      // What is true of the send is said to the one who pressed it: it went without its PDF.
      // Never "Sent" for a message that had already gone and was not sent again (Bug 170).
      if (r.already) return { sent: true, note: "Not sent again: this same message had already gone. It is no longer waiting." };
      return { sent: true, note: r.note ? `Sent, ${r.note}.` : "Sent." };
    }),
  skip: protectedProcedure
    .input(z.object({ id: z.string().min(6).max(120) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (input.id.startsWith("reply-")) {
        const ok = await skipReviewReply(biz, Number(input.id.slice("reply-".length)));
        if (!ok) throw new TRPCError({ code: "NOT_FOUND", message: "That reply is no longer waiting." });
        return { skipped: true };
      }
      if (!input.id.startsWith("held-")) throw new TRPCError({ code: "BAD_REQUEST", message: "Only a held draft can be skipped." });
      // What is waiting, unreadable, is said as that, never "no longer waiting" (the build lane's sweep, 10-10).
      const ok = await skipHeldFor(biz.id, input.id.slice("held-".length)).catch((e: unknown) => {
        console.error(`[sent] biz=${biz.id}: what is waiting could not be read at a Skip press: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "What is waiting could not be read just now, so it was not set aside. It is still waiting." });
      });
      if (!ok) throw new TRPCError({ code: "NOT_FOUND", message: "That draft is no longer waiting." });
      return { skipped: true };
    }),
});
