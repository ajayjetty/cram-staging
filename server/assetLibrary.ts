/**
 * The asset library, the Brain's Assets pillar (PLAN-brain.md, B2).
 *
 * The business's OWN photos and videos, each captioned + tagged by the vision
 * model so the crew can actually use them. Two consumers today:
 *   - Cleo's social generation reads the library as context, and when a real photo
 *     matches the request it becomes the post image INSTEAD of a generated one -
 *     the honest answer to "AI content is average".
 *   - The coming iPhone app's camera uploads straight into here.
 *
 * Postures that keep it safe:
 *   - Extraction is a bounded scheduler job (ASSET_EXTRACTION_DISABLED=1 kills it);
 *     a vision failure marks the asset `failed` and moves on, never retries hot.
 *   - caption/tags are owner-editable and owner edits WIN: extraction never
 *     overwrites a caption a human wrote (status ready = hands off).
 *   - Everything multi-tenant: every query scoped by businessId.
 */
import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import { invokeLLM } from "./_core/llm";
import {
  getMediaAssetsByBusinessId,
  getPendingMediaAssets,
  updateMediaAsset,
} from "./db";
import type { MediaAsset } from "../drizzle/schema";

export const ASSET_LIMITS = {
  /** Vision calls per scheduler tick, across all businesses. */
  extractionsPerTick: 3,
} as const;

export function extractionDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ASSET_EXTRACTION_DISABLED === "1";
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// ─── Vision extraction ──────────────────────────────────────────────────────────

export interface Extraction {
  caption: string;
  tags: string[];
  quality: number; // 1-5
  /** False when the image is site chrome (a logo, icon, badge, button, avatar), not a photo. */
  photo: boolean;
}

export function parseExtraction(raw: string): Extraction | null {
  if (!raw || typeof raw !== "string") return null;
  // parse-only: the JSON fence around a model's JSON
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const obj = JSON.parse(text.slice(start, end + 1));
    const caption = typeof obj.caption === "string" && obj.caption.trim() ? obj.caption.trim() : null;
    if (!caption) return null;
    const tags = Array.isArray(obj.tags)
      ? obj.tags.filter((t: unknown): t is string => typeof t === "string" && !!t.trim())
          .map((t: string) => clip(t.trim().toLowerCase(), 40))
      : [];
    const q = Number(obj.quality);
    const quality = Number.isFinite(q) ? Math.min(5, Math.max(1, Math.round(q))) : 3;
    return { caption, tags, quality, photo: obj.photo !== false };
  } catch {
    return null;
  }
}

const VISION_PROMPT = `You are cataloguing a business's own media library. Describe this image for later reuse in social posts and marketing.

Respond with ONLY a JSON object, no code fences:
{"caption": "<one factual sentence describing what's actually in the image>", "tags": ["<3-8 short lowercase tags: subjects, setting, mood>"], "quality": <1-5 usability for marketing: 5 = sharp and well-lit, 1 = unusable>, "photo": <true for a photograph or picture of real things; false for a logo, icon, badge, button, avatar or other website graphic>}

Describe only what is visible. Never invent people's names or the business's claims.`;

/** Caption one photo. Exported for tests; the tick below is the real caller. */
export async function extractPhoto(url: string): Promise<Extraction | null> {
  const res = await invokeLLM({
    messages: [{
      role: "user",
      content: [
        { type: "text", text: VISION_PROMPT },
        { type: "image_url", image_url: { url } },
      ],
    }],
  } as any);
  const raw = ((res as any)?.choices?.[0]?.message?.content ?? "") as string;
  return parseExtraction(typeof raw === "string" ? raw : "");
}

/**
 * One bounded pass over pending assets, oldest first. Photos get the vision
 * treatment; videos go straight to ready (frame extraction is a later pass -
 * honest empty caption beats a hallucinated one).
 */
export async function processAssetExtraction(): Promise<void> {
  if (extractionDisabled()) return;
  const pending = await getPendingMediaAssets(ASSET_LIMITS.extractionsPerTick);
  for (const asset of pending) await withBusinessScope(asset.businessId, async () => {
    try {
      if (asset.kind !== "photo") {
        await updateMediaAsset(asset.businessId, asset.id, { status: "ready" });
        return;
      }
      // A private photo (his knowledge's original, 0131) has no public address: read through a short-lived signed link.
      const url = (asset as { privateAt?: Date | null }).privateAt ? await (await import("./knowledge")).privatePhotoLink(asset.storageKey) : asset.url;
      const ex = url ? await extractPhoto(url) : null;
      if (!ex) {
        await updateMediaAsset(asset.businessId, asset.id, { status: "failed" });
        return;
      }
      // A caption or tags kept while it was being read (his, or Claude's on his word) stay: the reading fills only what is empty.
      const now = (await getMediaAssetsByBusinessId(asset.businessId)).find((m) => m.id === asset.id);
      const hasTags = Array.isArray(now?.tags) && now.tags.length > 0;
      await updateMediaAsset(asset.businessId, asset.id, {
        status: "ready",
        ...(now?.caption ? {} : { caption: ex.caption }),
        ...(hasTags ? {} : { tags: ex.tags }),
        quality: ex.quality,
        extraction: ex,
      });
      // What the app saw goes into the search index as the photo's passage (retrieval/fileIndex.ts, the one indexer).
      await (await import("./retrieval/fileIndex")).indexAssetCaption(asset.businessId, { id: asset.id, caption: now?.caption || ex.caption })
        .catch((e) => backgroundWriteFailed("putting the photo's caption in the search index", e));
    } catch (e: any) {
      console.error(`[assetLibrary] extraction failed for asset ${asset.id}:`, e?.message);
      await updateMediaAsset(asset.businessId, asset.id, { status: "failed" }).catch((e) => backgroundWriteFailed("marking the media asset as failed", e));
    }
  });
}

// ─── The library as context (Cleo reads this) ───────────────────────────────────

type AssetLike = Pick<MediaAsset, "id" | "kind" | "caption" | "quality"> & { tags?: unknown };

const assetTags = (a: AssetLike): string[] =>
  Array.isArray(a.tags) ? (a.tags as unknown[]).filter((t): t is string => typeof t === "string") : [];

/** The prompt block: what real footage exists. Empty library = empty string. */
export function libraryContext(assets: AssetLike[]): string {
  const usable = assets
    .filter(a => a.caption && a.quality != null && a.quality >= 2); // every usable photo, none held back; Rule 4: a rating not on file is never met
  if (usable.length === 0) return "";
  const lines = usable.map(a => `- [asset ${a.id}] ${a.caption}${assetTags(a).length ? ` (${assetTags(a).join(", ")})` : ""}`);
  return `CONTENT LIBRARY (the business's OWN real photos, reference what's genuinely in them, never invent details):\n${lines.join("\n")}`;
}

// pickAssetForRequest is gone (New feature 23, Improvement 34): a post's picture is one of his
// own only when Claude names it by #id (server/records/media.ts); no word overlap picks one.

/** Ready assets for a business, newest first, the shape both consumers want. */
export async function getReadyAssets(businessId: number): Promise<MediaAsset[]> {
  const all = await getMediaAssetsByBusinessId(businessId);
  return all.filter(a => a.status === "ready");
}
