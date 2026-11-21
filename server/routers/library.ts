/**
 * Library router, the owner-facing surface of the asset library (Brain B2).
 * Upload media, see what the crew learned about each piece, fix a caption, or
 * remove something. The same endpoints the iPhone app's camera will call.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { ENV } from "../_core/env";
import { withThread } from "../_core/threadScope";
import {
  createThread,
  deleteMediaAsset,
  documentNamed,
  getBusinessByUserId,
  getMediaAssetsByBusinessId,
  insertChatMessage,
  insertFeedItem,
  insertMediaAsset,
  newestThreadId,
  threadBelongsTo,
  updateMediaAsset,
} from "../db";
import { storagePut } from "../storage";
import { safeZone } from "../timezone";
import { MEDIA, onlyAChatAttachment } from "../entities/horizontal/media";
import { shownMany } from "../records/shown";

const MAX_PHOTO_MB = 8;
const MAX_VIDEO_MB = 50;

/** What is said when the reason is our own failure, not the file's: never the database's own words. */
export const NOT_SAVED_WHY = "it could not be saved just now, and nothing is wrong with the file. Send it again";

export const libraryRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // A photo's public copy made for his knowledge (location taken out) is not a second photo of his library: it is shown with its entry.
    // A picture only sent with a chat message stays in that chat until he keeps it (media.ts onlyAChatAttachment, the owner's 10-23).
    const rows0 = (await getMediaAssetsByBusinessId(biz.id)).filter((r) => r.uploadedVia !== "knowledge" && !onlyAChatAttachment(r));
    // A private photo (his knowledge's original, 0131) is shown through a fresh short-lived signed link, never a stored address.
    const { privatePhotoLink } = await import("../knowledge");
    const rows = await Promise.all(rows0.map(async (r) => (r.privateAt ? { ...r, url: (await privatePhotoLink(r.storageKey)) ?? "" } : r)));
    // Each photo or video whole, as the display says it (rule 1 display, rule 10).
    const shown = await shownMany(biz.id, MEDIA, rows.map((r) => r.id), safeZone(biz.timezone || undefined));
    return rows.map((r) => ({ ...r, shown: shown.get(r.id) ?? null }));
  }),

  /** Same base64-in-JSON shape as business.uploadImage (proven path, one body-size
   *  story), but lands a LIBRARY row that the extraction job will caption. */
  upload: protectedProcedure
    .input(z.object({
      fileName: z.string().min(1),
      mimeType: z.string().min(1),
      contentBase64: z.string().min(1),
      // "chat": sent with one of his chat messages, that chat's attachment until he keeps it (media.ts onlyAChatAttachment).
      uploadedVia: z.enum(["web", "app", "chat"]).default("web"),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // parse-only: file extension or MIME type
      const isVideo = /^video\//.test(input.mimeType);
      // parse-only: file extension or MIME type
      if (!/^image\//.test(input.mimeType) && !isVideo) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Please upload a photo or a video." });
      }
      let buffer: Buffer;
      try { buffer = Buffer.from(input.contentBase64, "base64"); }
      catch { throw new TRPCError({ code: "BAD_REQUEST", message: "Could not read the uploaded file." }); }
      const maxMb = isVideo ? MAX_VIDEO_MB : MAX_PHOTO_MB;
      if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "The file is empty." });
      if (buffer.length > maxMb * 1024 * 1024) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `That file is ${(buffer.length / 1048576).toFixed(1)} MB, the limit is ${maxMb} MB.` });
      }
      // STORED PRIVATE (the owner's yes, 10-25): his photo or video, sent in chat or added here, is in the private bucket, shown to
      // him by a short-lived signed link; it gets a public copy only when it goes on something public (photoPublic.ts publicUrlFor).
      let stored: { key: string; url: string; privateAt: Date };
      try {
        stored = await (await import("../photoPublic")).storePrivate(`library/${biz.id}/${input.fileName}`, buffer, input.mimeType);
      } catch (err) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: err instanceof Error ? err.message : "Upload failed." });
      }
      return insertMediaAsset({
        businessId: biz.id,
        kind: isVideo ? "video" : "photo",
        url: stored.url,
        privateAt: stored.privateAt,
        storageKey: stored.key,
        mime: input.mimeType,
        sizeBytes: buffer.length,
        uploadedVia: input.uploadedVia,
        status: "pending",
      });
    }),

  /**
   * Photos and videos the owner just added, said in the conversation (Improvement 21).
   *
   * Called once per batch after the uploads land, from the chat's paperclip, a drop, a
   * paste, the Knowledge page or the phone's camera. The "Sent ..." line and where they went
   * are written to the feed (what the owner sees, web and phone) and to the conversation the
   * model reads, the owner's line carrying the ids, so "add these to the website" knows which
   * photos "these" are. Documents already do this (business.addDocument).
   */
  sent: protectedProcedure
    .input(z.object({
      assetIds: z.array(z.number().int().positive()).min(1),
      names: z.array(z.string().trim().max(200)).optional(),
      /** The conversation open on screen (Bug 5). "new": this starts one. Omitted: the newest. */
      threadId: z.union([z.number().int().min(0), z.literal("new")]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // parse-only: membership in a typed list of ids, keys or enum values
      const mine = (await getMediaAssetsByBusinessId(biz.id)).filter((a) => input.assetIds.includes(a.id));
      if (!mine.length) throw new TRPCError({ code: "NOT_FOUND", message: "Those files are not in your library." });
      const photos = mine.filter((a) => a.kind === "photo").length;
      const videos = mine.length - photos;
      const names = (input.names ?? []).filter(Boolean);
      const what = [
        photos ? (photos === 1 ? "a photo" : `${photos} photos`) : "",
        videos ? (videos === 1 ? "a video" : `${videos} videos`) : "",
      ].filter(Boolean).join(" and ");
      // Nothing is written into his conversation by code (Bug 394, the owner 10-05). Pictures sent in
      // the conversation go with his message, and Claude sees them; added elsewhere, they are in his library.
      void what; void names;
      return { ok: true, count: mine.length, threadId: undefined };
    }),

  /**
   * FILES THAT WERE NOT ADDED ARE SAID IN THE CONVERSATION, WHERE IT STAYS (Bug 266). He sent
   * eighteen files and fourteen arrived. The four that did not were each refused with a message
   * on the screen that names the file and says why, and then disappears: among fourteen
   * "Added" messages nobody sees it, and nothing in the conversation said a file was missing.
   * The screen now sends the refusals here in one go, and they are written as one message that
   * stays, each file with its reason.
   */
  notAdded: protectedProcedure
    .input(z.object({
      files: z.array(z.object({
        name: z.string().trim().min(1).max(300),
        // Long reasons are cut when said (notAddedSay), never refused: one long reason dropped the whole message.
        why: z.string().trim().min(1).max(4000),
        /** The file's size, when the upload was tried and failed: to find out whether it arrived after all. */
        size: z.number().int().min(0).optional(),
      })).min(1),
      /** How many files of the same batch were added. */
      landed: z.number().int().min(0).optional(),
      /** How many further files were not added and are not in `files`. */
      more: z.number().int().min(0).optional(),
      threadId: z.union([z.number().int().min(0), z.literal("new")]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // A FILE WHOSE UPLOAD FAILED ON THE WAY BACK MAY BE ON FILE (the reader, 10-02): a large
      // PDF can be stored and the answer lost. One of the same name and size added in the
      // last ten minutes did arrive: it is not said as "not on file".
      const arrived: string[] = [];
      const files: Array<{ name: string; why: string }> = [];
      for (const f of input.files) {
        const on = f.size != null ? await documentNamed(biz.id, f.name) : null;
        const recent = on && Date.now() - new Date(on.createdAt as unknown as string).getTime() < 10 * 60 * 1000;
        // The same size only when its size is on file (Rule 4: a size not on file matches nothing).
        const onSize = (on as { fileSize?: number | null } | null)?.fileSize;
        if (on && recent && onSize != null && Number(onSize) === f.size) arrived.push(f.name);
        else files.push({ name: f.name, why: f.why });
      }
      if (!files.length && !(input.more ?? 0)) return { ok: true, count: 0, arrived, threadId: typeof input.threadId === "number" ? input.threadId : undefined };
      // Said on the screen, in a message that stays until he closes it; nothing is written into his
      // conversation by code (Bug 394).
      return { ok: true, count: files.length + (input.more ?? 0), arrived, threadId: undefined };
    }),

  /** Owner fixes what the crew got wrong, their words win permanently. */
  annotate: protectedProcedure
    .input(z.object({
      assetId: z.number(),
      caption: z.string().trim().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const asset = (await getMediaAssetsByBusinessId(biz.id)).find(a => a.id === input.assetId);
      if (!asset) throw new TRPCError({ code: "NOT_FOUND", message: "That picture is no longer in your library." });
      await updateMediaAsset(biz.id, asset.id, {
        ...(input.caption !== undefined ? { caption: input.caption } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        // An owner annotation makes a failed/pending asset usable immediately.
        status: "ready",
      });
      // His caption is the photo's passage in the search index (retrieval/fileIndex.ts, the one indexer).
      if (input.caption !== undefined) await (await import("../retrieval/fileIndex")).indexAssetCaption(biz.id, { id: asset.id, caption: input.caption });
      return { ok: true };
    }),

  remove: protectedProcedure
    .input(z.object({ assetId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await deleteMediaAsset(input.assetId, biz.id);
      await (await import("../retrieval/fileIndex")).removeAssetCaption(biz.id, input.assetId);
      return { ok: true };
    }),
});
