/**
 * The picture on an ad. One pure module, shared by the launch path and the UI.
 *
 * ── WHY THIS EXISTS ───────────────────────────────────────────────────────────
 * A real Meta launch through the managed connector came back with the provider's own
 * words, on the plan card:
 *
 *     "This didn't reach your ad account, imageUrl or video is required. Nothing was spent."
 *
 * A plan's ads carried copy and nothing else (`{platform, headline,
 * primaryText, description}`), and Meta will not run a link ad without media. So every
 * paid launch was doomed before it left the building, and the only way to find out was to
 * spend a round trip discovering it at Meta.
 *
 * That failure was the safety design working (the provider's wording reached the owner,
 * nothing was spent). This module is what stops it happening at all: it answers "does this
 * creative have media?" and "can this plan launch?" in ONE place, so the plan card can grey
 * the Launch button out for exactly the reason `launchViaConnector` would have refused.
 *
 * ── PURE ON PURPOSE ───────────────────────────────────────────────────────────
 * No `node:` imports, no env, no db. `client/src/pages/PaidAds.tsx` imports it directly
 * (the same way it already imports `server/adPlatformSpecs` and `server/currency`), which
 * is the only way the button's reason and the server's refusal can't drift apart.
 */
import { metaCreatives } from "./adPlatforms/metaPayloads";
import type { LaunchCreative } from "./adPlatforms/types";

/** Anything carrying creative copy + (maybe) media. Deliberately loose: plans written
 *  before this feature existed have no media keys at all, and that is legitimate. */
export type CreativeMediaLike = {
  platform?: string;
  imageUrl?: unknown;
  videoUrl?: unknown;
};

/**
 * A URL a *platform* can actually fetch.
 *
 * Absolute http(s) only, and that is not pedantry:
 *  • a `data:` URI is ~1.2MB of base64, it renders locally and means nothing to Meta,
 *    and stored per-creative it would reinflate every `paidStrategy.list` payload (the
 *    exact bug `withLightImageUrl` exists to fix for social posts);
 *  • `/api/social-image/:id` is a RELATIVE, cookie-authenticated route. Meta fetching it
 *    would get a 401, not an image.
 * So the pickers only ever offer, and the editor only ever stores, a real public URL.
 */
export function isUsableMediaUrl(url: unknown): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url); // parse-only: a URL's scheme
}

export type CreativeMediaKind = "image" | "video";
export type CreativeMediaRef = { url: string; kind: CreativeMediaKind };

/**
 * The media one creative will launch with, or null.
 *
 * IMAGE WINS when a creative somehow has both. `imageUrl` and `videoUrl` are separate
 * fields precisely so a video can never be mistaken for a still, the same rule
 * `brandImagePool` enforces for social posts, where a `.mp4` handed back as an `imageUrl`
 * is a broken image everywhere it renders.
 */
export function creativeMedia(c: CreativeMediaLike | null | undefined): CreativeMediaRef | null {
  if (isUsableMediaUrl(c?.imageUrl)) return { url: c!.imageUrl as string, kind: "image" };
  if (isUsableMediaUrl(c?.videoUrl)) return { url: c!.videoUrl as string, kind: "video" };
  return null;
}

export const hasCreativeMedia = (c: CreativeMediaLike | null | undefined): boolean =>
  creativeMedia(c) !== null;

/**
 * Is this surface a Meta one (Facebook or Instagram)? Delegates to `metaCreatives` rather
 * than re-testing the prefixes, so "what counts as Meta" has one definition.
 */
export const isMetaSurface = (surface?: string): boolean =>
  metaCreatives([{ platform: surface }] as LaunchCreative[]).length > 0;

/** Only Meta surfaces can carry a video. A Google responsive search ad is text. */
export const surfaceSupportsVideo = isMetaSurface;

/** Does this surface REFUSE to run without media? Meta does; that's the whole story. */
export const surfaceRequiresMedia = isMetaSurface;

/** A plan's ads as a list (db.ts assembles them from their rows, adCreatives); anything else is none. */
export const creativeList = <T extends CreativeMediaLike>(creatives: unknown): T[] =>
  (Array.isArray(creatives) ? creatives.filter((c) => c && typeof c === "object") : []) as T[];

/**
 * The ONE creative a connector launch actually sends to Meta.
 *
 * `POST /ads/create` takes a single headline/body/image, so out of a plan's 3–4 creatives
 * exactly one goes out. It used to be `metaCreatives(all)[0] ?? all[0]`, position only -
 * which meant a plan whose second ad had the image still launched the first one and failed
 * on media it demonstrably had.
 *
 * Order: a Meta creative WITH media, then any creative with media (a Google-tagged one
 * still gives Meta a usable headline + picture, its 30-char headline fits Meta's 40),
 * then position as before so a plan with no media anywhere still produces an inspectable
 * payload for the dry-run and the tests.
 */
export function metaLaunchCreative<T extends CreativeMediaLike>(creatives: unknown): T | undefined {
  const all = creativeList<T>(creatives);
  const meta = metaCreatives(all as LaunchCreative[]) as unknown as T[];
  return meta.find(hasCreativeMedia) ?? all.find(hasCreativeMedia) ?? meta[0] ?? all[0];
}

/**
 * Keep the pictures across a REGENERATE.
 *
 * A regenerate rewrites the COPY. It does not un-choose the owner's images, but the write
 * replaces `creatives` wholesale with the model's output, and the model is never asked for
 * (and could not invent) a real image URL. So without this, one click on Regenerate
 * silently emptied every picture and dropped the plan back to "Meta needs an image on each
 * ad", with nothing on screen saying an asset had just been thrown away.
 *
 * Matched by POSITION, because that is the only correspondence that exists between an old
 * creative and a freshly written one. It is a guess, and a deliberately visible one: the
 * preview shows each pairing immediately and every picture is one click from being changed.
 * Only media that would actually launch is carried, a stale unusable URL is worth less
 * than an honest blank.
 */
export function carryCreativeMedia(next: unknown, prev: unknown): any[] {
  const old = creativeList<any>(prev);
  return creativeList<any>(next).map((c, i) => {
    const src = old[i];
    if (!src) return c;
    return {
      ...c,
      ...(isUsableMediaUrl(src.imageUrl) ? { imageUrl: src.imageUrl } : {}),
      ...(isUsableMediaUrl(src.videoUrl) ? { videoUrl: src.videoUrl } : {}),
    };
  });
}

/** What the owner is told, in the one place both the card and the launch read it from. */
export const META_MEDIA_BLOCKER =
  "Meta needs an image on each ad, add one in the Ads tab. Pick one from your social posts, your Brand Kit, or generate one.";
const NO_CREATIVES_BLOCKER =
  "This plan has no ads yet, add one in the Ads tab, with an image. Meta won't run an ad without media.";

/**
 * Why a Meta launch can't go out, or null when it can.
 *
 * Exactly the condition `buildMetaConnectorRequest` would fail on, by construction: it is
 * `metaLaunchCreative`, the very creative that would be sent, having no media. Checking
 * anything looser would grey out a button over an ad we weren't going to launch anyway.
 */
export function metaLaunchMediaBlocker(creatives: unknown): string | null {
  const all = creativeList(creatives);
  if (!all.length) return NO_CREATIVES_BLOCKER;
  return hasCreativeMedia(metaLaunchCreative(all)) ? null : META_MEDIA_BLOCKER;
}
