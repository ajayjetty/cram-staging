/**
 * Voice router, the owner-facing surface of the voice profile (Brain B1).
 * Read it, regenerate it from real material, or edit any field by hand. The
 * owner's edits are authoritative: regenerate never runs without an explicit ask.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getCampaignsByBusinessId,
  getSocialPostsByBusiness,
  updateBusiness,
} from "../db";
import {
  generateVoiceProfile,
  parseVoiceProfile,
  voiceColumns,
  voiceProfileOf,
  type VoiceProfile,
} from "../voiceProfile";

const listField = z.array(z.string().trim().min(1));

export const voiceRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    return voiceProfileOf(biz);
  }),

  /** Build (or rebuild) the profile from the business's own material + approved copy.
   *  Rebuilding preserves accumulated lessons, those came from the owner. */
  regenerate: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

    // His own copy grounds the profile: a failed read is thrown and nothing is rebuilt (G8), never a profile written without it.
    const [campaigns, posts] = await Promise.all([
      getCampaignsByBusinessId(biz.id),
      getSocialPostsByBusiness(biz.id),
    ]);
    const recentCopy = [
      ...campaigns.filter(c => c.status === "sent" || c.status === "approved").map(c => c.content),
      ...posts.map((p: any) => p.content),
    ].filter((c): c is string => typeof c === "string" && !!c.trim());

    const generated = await generateVoiceProfile(biz as any, recentCopy);
    const existing = voiceProfileOf(biz);
    const profile: VoiceProfile = { ...generated, lessons: existing?.lessons ?? [], updatedAt: new Date().toISOString() };
    await updateBusiness(biz.id, voiceColumns(profile));
    return profile;
  }),

  /** Owner edits, partial: only the fields sent change. Sending lessons replaces
   *  them (that's how the owner deletes a lesson they disagree with). */
  update: protectedProcedure
    .input(z.object({
      tone: z.array(z.string().trim().min(1)).min(1).optional(),
      phrasesUse: listField.optional(),
      phrasesAvoid: listField.optional(),
      audience: z.string().trim().optional(),
      forbiddenClaims: listField.optional(),
      signoff: z.string().trim().max(80).optional(),
      lessons: z.array(z.string().trim().min(1)).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const current = voiceProfileOf(biz);
      if (!current && !input.tone) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No profile yet, generate one first, or include tone." });
      }
      const base: VoiceProfile = current ?? {
        tone: [], phrasesUse: [], phrasesAvoid: [], audience: "",
        forbiddenClaims: [], signoff: "", lessons: [], updatedAt: "",
      };
      const merged: VoiceProfile = {
        ...base,
        ...(input.tone ? { tone: input.tone } : {}),
        ...(input.phrasesUse !== undefined ? { phrasesUse: input.phrasesUse } : {}),
        ...(input.phrasesAvoid !== undefined ? { phrasesAvoid: input.phrasesAvoid } : {}),
        ...(input.audience !== undefined ? { audience: input.audience } : {}),
        ...(input.forbiddenClaims !== undefined ? { forbiddenClaims: input.forbiddenClaims } : {}),
        ...(input.signoff !== undefined ? { signoff: input.signoff } : {}),
        ...(input.lessons !== undefined ? { lessons: input.lessons } : {}),
        updatedAt: new Date().toISOString(),
      };
      const valid = parseVoiceProfile(merged);
      if (!valid) throw new TRPCError({ code: "BAD_REQUEST", message: "Profile needs at least one tone word." });
      await updateBusiness(biz.id, voiceColumns(valid));
      return valid;
    }),
});
