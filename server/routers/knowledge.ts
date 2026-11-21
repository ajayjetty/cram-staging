/**
 * HIS KNOWLEDGE, ON THE SCREENS (the owner's knowledge feed, 10-22): what he told, newest first, with its date and its use; what he
 * added today (the right panel); his use of an entry set by his own tap (that tap is his yes); his words corrected (a new version,
 * not public until Claude reads it again); and his delete, for good. The same procedures the phone calls. Plain words only: an
 * entry's #id is the screen's handle, never shown.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { safeZone } from "../timezone";
import { KNOWLEDGE_USAGES } from "../entities/horizontal/note";
import { changeEntry, dayRange, entriesBetween, eraseEntry, todayIn, type ChangeFault, type EntryShown } from "../knowledge";
import { BACKUPS_LINE, PRIVACY_PROMISE } from "../../shared/knowledge";

/** One entry as a screen shows it: plain words, figures first, no field names. */
function forScreen(e: EntryShown) {
  return {
    id: e.id, day: e.day, at: e.createdAt.toISOString(), summary: e.deletedAt ? null : e.summary, words: e.deletedAt ? null : e.words,
    kind: e.kind, came: e.medium, usage: e.usage, usageWords: e.usageWords, flags: e.flagWords, on: e.links,
    photoUrl: e.photoUrl, publicPhotoUrl: e.publicPhotoUrl, deleted: e.deletedAt ? `Deleted by you on ${e.deletedDay}` : null,
  };
}

/** What a change that was not made says on his screen. */
const SCREEN_FAULT: Record<ChangeFault, string> = {
  not_on_file: "That is not on file any more.",
  not_his: "That is kept by your records, not your knowledge; change it where it is kept.",
  flagged: "This one is marked sensitive, so it is not used publicly. Turn on \"Use it anyway\" to approve it.",
  unread: "Tell it in the chat to make this public: it is read for anything sensitive first.",
  bad_link: "One of the records it is on is not on file.",
  refused: "That could not be changed just now.",
};

async function bizOf(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
  return { id: biz.id, tz: safeZone((biz as { timezone?: string | null }).timezone ?? undefined) };
}

export const knowledgeRouter = router({
  /** What he told between two of his days (YYYY-MM-DD), newest first; with the privacy promise the screen shows above it. */
  list: protectedProcedure
    .input(z.object({ from: z.string(), to: z.string() }))
    .query(async ({ ctx, input }) => {
      const biz = await bizOf(ctx.user.id);
      const range = dayRange(input.from, input.to, biz.tz);
      if (!range) throw new TRPCError({ code: "BAD_REQUEST", message: "Those days could not be read." });
      const rows = await entriesBetween(biz.id, range.start, range.end, biz.tz);
      return { promise: PRIVACY_PROMISE, backups: BACKUPS_LINE, today: todayIn(biz.tz), entries: rows.reverse().map(forScreen) };
    }),

  /** What he added today, in his own day: the right panel's "Added to your knowledge today". */
  today: protectedProcedure.query(async ({ ctx }) => {
    const biz = await bizOf(ctx.user.id);
    const day = todayIn(biz.tz);
    const range = dayRange(day, day, biz.tz)!;
    const rows = await entriesBetween(biz.id, range.start, range.end, biz.tz, { withDeleted: false });
    return { day, entries: rows.reverse().map(forScreen) };
  }),

  /** His use of an entry, set by his own tap: private, internal, or approved for public use (`override` for a marked one, his word). */
  setUsage: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), usage: z.enum(KNOWLEDGE_USAGES), override: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await bizOf(ctx.user.id);
      const done = await changeEntry(biz.id, input.id, { usage: input.usage, override: input.override ?? null }, { userId: ctx.user.id, tz: biz.tz, said: "" });
      if ("refused" in done) throw new TRPCError({ code: "BAD_REQUEST", message: SCREEN_FAULT[done.why] });
      return forScreen(done.entry);
    }),

  /** His words corrected on the screen: a new version (the earlier one kept); not public until Claude reads it again. */
  edit: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), words: z.string().trim().min(1), summary: z.string().trim().min(1).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await bizOf(ctx.user.id);
      const done = await changeEntry(biz.id, input.id, { words: input.words, ...(input.summary ? { summary: input.summary } : {}) }, { userId: ctx.user.id, tz: biz.tz, said: "", unread: true });
      if ("refused" in done) throw new TRPCError({ code: "BAD_REQUEST", message: SCREEN_FAULT[done.why] });
      return forScreen(done.entry);
    }),

  /** His delete, for good: the words and photo erased everywhere, the drafts that used it too; what already went out is named. */
  remove: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await bizOf(ctx.user.id);
      const gone = await eraseEntry(biz.id, input.id, { userId: ctx.user.id, tz: biz.tz });
      if ("refused" in gone) throw new TRPCError({ code: "BAD_REQUEST", message: "That could not be deleted: it is not on file, or it was deleted already." });
      return { day: gone.day, draftsErased: gone.drafts, photoErased: gone.photos > 0, alreadyOut: gone.sent };
    }),
});
