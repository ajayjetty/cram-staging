/**
 * Media router, owner-facing video trimming ("clip a slice out of my footage").
 *
 * Vendor-free: the trim runs through the machine's own ffmpeg (FFMPEG_BIN, or ffmpeg on the PATH) as a
 * stream copy. See `server/media.ts` for the limits, the SSRF gate, the
 * concurrency guard and the keyframe caveat.
 *
 * Gated by the **MEDIA_CLIPPING_ENABLED** env flag (see `isClippingEnabled`).
 * `config` exists so the client can hide the Trim affordance when it's off
 * rather than letting owners click into an error.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import {
  ClipError,
  clipVideo,
  isClippingEnabled,
  isVideo,
  MAX_CLIP_SECONDS,
  MAX_SOURCE_BYTES,
  MIN_CLIP_SECONDS,
  type ClipErrorCode,
} from "../media";

/** ClipError → tRPC. Keeps the owner-facing message, drops nothing to a 500. */
const TRPC_CODE: Record<ClipErrorCode, TRPCError["code"]> = {
  disabled: "PRECONDITION_FAILED",
  invalid_input: "BAD_REQUEST",
  forbidden_source: "FORBIDDEN",
  busy: "TOO_MANY_REQUESTS",
  too_large: "PAYLOAD_TOO_LARGE",
  download_failed: "BAD_REQUEST",
  ffmpeg_missing: "INTERNAL_SERVER_ERROR",
  ffmpeg_failed: "UNPROCESSABLE_CONTENT",
  timeout: "TIMEOUT",
  empty_output: "BAD_REQUEST",
};

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

export const mediaRouter = router({
  /** What the client needs to decide whether (and how) to show the trim UI. */
  config: protectedProcedure.query(() => ({
    enabled: isClippingEnabled(),
    minClipSeconds: MIN_CLIP_SECONDS,
    maxClipSeconds: MAX_CLIP_SECONDS,
    maxSourceMb: Math.round(MAX_SOURCE_BYTES / 1048576),
  })),

  /**
   * Trim a brand video down to [startSec, endSec] and store the clip in the
   * public media bucket. Returns the new URL, the CALLER decides what to do
   * with it. (Settings stages it into the Brand Kit form; the owner still has
   * to press Save Profile, exactly like an upload.)
   */
  clip: protectedProcedure
    .input(
      z.object({
        sourceUrl: z.string().url(),
        startSec: z.number().finite().min(0),
        endSec: z.number().finite().min(0),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!isClippingEnabled()) {
        throw new TRPCError({
          code: TRPC_CODE.disabled,
          message: "Video trimming isn't switched on for this environment.",
        });
      }
      const biz = await requireBiz(ctx.user.id);

      // ── Tenant scoping ────────────────────────────────────────────────────
      // The storage allow-list in media.ts stops the server being pointed at
      // arbitrary hosts, but the media bucket is PUBLIC, so on its own it
      // would still let tenant A trim tenant B's video. Require the source to
      // be one of THIS business's own brand-kit items.
      const ownMedia = Array.isArray(biz.brandPhotoUrls) ? (biz.brandPhotoUrls as unknown[]) : [];
      const owned = ownMedia.some((u) => typeof u === "string" && u === input.sourceUrl);
      if (!owned || !isVideo(input.sourceUrl)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "That video isn't in your Brand Kit.",
        });
      }

      try {
        const result = await clipVideo({
          businessId: biz.id,
          sourceUrl: input.sourceUrl,
          startSec: input.startSec,
          endSec: input.endSec,
        });
        return result;
      } catch (err) {
        if (err instanceof ClipError) {
          throw new TRPCError({ code: TRPC_CODE[err.code], message: err.message });
        }
        console.error("[media.clip]", err);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: err instanceof Error ? err.message : "Could not create the clip.",
        });
      }
    }),
});
