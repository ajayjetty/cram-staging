// The business's own pictures and videos, from its brand kit. Drawing a picture is
// server/pictureMaker.ts (Improvement 5), which every post, flyer and ad uses.
import { isVideo } from "./media";

type BizLike = {
  name: string;
  industry: string;
  address?: string | null;
  brandPhotoUrls?: string[] | null;         // string[] of uploaded brand-kit photo URLs (Settings)
  googlePhotoUrl?: string | null;
  brandColorPrimary?: string | null;
  brandColorSecondary?: string | null;
  brandStyleNotes?: string | null;
  imageStyleMemory?: string | null;
};

const isHttpOrData = (s: unknown): s is string =>
  // parse-only: URL / tel link format
  typeof s === "string" && /^(https?:\/\/|data:)/i.test(s);

/** The pool of REAL images we can use directly: the owner's uploaded brand-kit
 *  photos first (Settings → Brand Kit), then the Google listing photo as a
 *  last-resort real image. Real imagery beats generic AI for authenticity.
 *
 *  ⚠️ Videos are EXCLUDED. `businesses.brandPhotoUrls` is a flat, untyped array of
 *  URLs holding photos AND videos (Settings uploads both; the microsite hero
 *  uses the video). Without this filter a business with a brand video could get
 *  a .mp4 handed back as a social post's `imageUrl`, a broken image everywhere
 *  it renders. Extension is the only media typing we have, hence `isVideo`. */
export function brandImagePool(biz: BizLike): string[] {
  const photos = Array.isArray(biz.brandPhotoUrls)
    ? (biz.brandPhotoUrls as unknown[]).filter(isHttpOrData).filter((u) => !isVideo(u))
    : [];
  if (photos.length) return photos;
  return isHttpOrData(biz.googlePhotoUrl) && !isVideo(biz.googlePhotoUrl) ? [biz.googlePhotoUrl] : [];
}

/** The mirror image of `brandImagePool`: the owner's uploaded brand-kit VIDEOS.
 *
 *  Same flat, untyped `businesses.brandPhotoUrls` array, same `isVideo` typing, just the
 *  other side of the filter, so neither list is ever built by hand-rolling an extension
 *  check. Meta accepts a video creative, so a paid ad on a Meta surface can offer these;
 *  nothing that renders a STILL may ever read this list.
 *
 *  Deliberately no `googlePhotoUrl` here, that is a listing photo, never a video. */
export function brandVideoPool(biz: BizLike): string[] {
  return Array.isArray(biz.brandPhotoUrls)
    ? (biz.brandPhotoUrls as unknown[]).filter(isHttpOrData).filter((u) => isVideo(u))
    : [];
}
