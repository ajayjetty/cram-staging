/**
 * Memory, the owner-facing surface.
 *
 * The whole reason this exists: a note the owner cannot see is a note they cannot
 * correct, and an uncorrectable note is a lie that quietly changes every document after
 * it. "Marrick Law pays late" has to be deletable the day they start paying on time.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId, getNotesByBusinessId } from "../db";
import { addNote, editNote, SUBJECT_TYPES } from "../notes";
import { ownNoteFor } from "../verticalModule";

export const notesRouter = router({
  list: protectedProcedure
    .input(z.object({ includeArchived: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      // WHAT HE ASKED US TO REMEMBER, AND NOTHING THE TRADE KEEPS BESIDE IT (the owner's screen, 10-10): a client's
      // saved search is not a note, so it is not listed here; it is on Clients.
      const own = await ownNoteFor(biz.id);
      const rows = (await getNotesByBusinessId(biz.id, input?.includeArchived ?? false)).filter((n) => !own(n as never));
      return rows.map((n) => ({
        id: n.id, body: n.body, subjectType: n.subjectType,
        subjectLabel: n.subjectLabel, source: n.source, status: n.status,
        // Surfaced so a note nothing ever reads becomes visible and can be thrown away.
        lastUsedAt: n.lastUsedAt, createdAt: n.createdAt,
      }));
    }),

  add: protectedProcedure
    .input(z.object({
      body: z.string().trim().min(3),
      subjectType: z.enum(SUBJECT_TYPES as [string, ...string[]]).optional(),
      subjectLabel: z.string().trim().max(200).optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const row = await addNote(biz.id, {
        body: input.body,
        // A note typed in on the Memory screen names what it is about in words, with no record's id: it is a note about
        // the business, its label shown as typed and never matched to a record (g6-notes). `subjectType` is still
        // accepted from older screens and not used.
        subjectType: "business",
        subjectLabel: input.subjectLabel ?? null,
        keepLabel: true,
        source: "manual",
      });
      // addNote returns null when this is a repeat of something already remembered.
      return { added: !!row, id: row?.id ?? null };
    }),

  edit: protectedProcedure
    .input(z.object({ id: z.number(), body: z.string().trim().min(3) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Correcting REPLACES. Memory that only ever grows is memory nobody trusts.
      await editNote(input.id, biz.id, input.body);
      return { ok: true };
    }),

  forget: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // No Forget on this screen removes a client's search or another of the trade's own rows: it is never
      // listed here, and an id sent anyway is refused in his words.
      const [row] = await getNotesByBusinessId(biz.id, true, { id: input.id });
      if (row && (await ownNoteFor(biz.id))(row as never)) throw new TRPCError({ code: "BAD_REQUEST", message: "That is not one of your notes, so it was not forgotten." });
      // FORGET ERASES FOR GOOD (the owner's decision, 10-22): the same delete as the Knowledge screen's (knowledge.ts eraseEntry): its
      // words, its versions, the drafts that used it and the conversation's copies, a bare row "deleted by you on <date>" kept.
      const { eraseEntry } = await import("../knowledge");
      const { safeZone } = await import("../timezone");
      const gone = await eraseEntry(biz.id, input.id, { userId: ctx.user.id, tz: safeZone((biz as { timezone?: string | null }).timezone ?? undefined) });
      if ("refused" in gone) throw new TRPCError({ code: "BAD_REQUEST", message: "That could not be deleted: it is not on file, or it was deleted already." });
      return { ok: true, draftsErased: gone.drafts, alreadyOut: gone.sent };
    }),
});
