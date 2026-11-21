/**
 * THE ONE PICTURE MAKER (Improvement 5). Posts, flyers, posters, ads, and later brochures, all
 * draw their picture here, so a fix to how a picture is drawn lands everywhere. Before, five
 * places each had their own prompt and their own order: the "new picture every time" fix
 * (bug 32) reached posts and not flyers, and flyers never carried the brand colours.
 *
 * - `picturePrompt`: one prompt for every use; only the use's own line differs (a table).
 * - `makePicture`: edit the picture when he said what to change and there is one; otherwise
 *   draw a new one. When drawing fails it throws the picture model's own error: no photo of
 *   his stands in for a picture that was not drawn.
 * - `ownPictures`: the business's own photos, for pages and brochures, which draw nothing.
 *
 * Each caller makes the one picture call it made before; nothing new is called.
 */
import { editImage, generateImage } from "./_core/imageGeneration";
import { industryLabel, locationHint } from "./businessContext";
import { isVideo } from "./media";
import { brandImagePool } from "./postImage";

export type PictureBiz = {
  name: string;
  industry: string;
  vertical?: string | null;
  address?: string | null;
  brandPhotoUrls?: string[] | null;
  googlePhotoUrl?: string | null;
  brandColorPrimary?: string | null;
  brandColorSecondary?: string | null;
  brandStyleNotes?: string | null;
  imageStyleMemory?: string | null;
  brandTone?: string | null;
};

export type PictureUse = "post" | "design" | "ad" | "brochure";

export type PictureRequest = {
  use: PictureUse;
  /** What the picture is about: the post's words, the flyer's headline, the ad's copy. */
  theme: string;
  /** Where it will show: a post's platform, an ad's placement. */
  platform?: string;
  /** A design's kind: flyer, poster, door hanger. */
  assetType?: string;
  /** His own words for the picture, when he gave any. */
  instruction?: string;
};

// parse-only: hex colour
const isHex = (s: unknown): boolean => /^#[0-9a-fA-F]{6}$/.test(String(s ?? ""));
// parse-only: whitespace and character cleanup for display
const plain = (s: string) => s.replace(/\s+/g, " ").trim();

/** What each use asks for, beside what every picture asks for. */
const USE: Record<PictureUse, (r: PictureRequest, who: string) => [string, string]> = {
  post: (r, who) => [
    `Professional social media image for ${who}.`,
    `Clean, modern, suited to ${r.platform ?? "social media"}; high quality photography style.`,
  ],
  design: (r, who) => [
    // parse-only: our own key or enum shown as words, or words back to the key
    `Marketing hero image for ${who}${r.assetType ? `, for a ${r.assetType.replace(/_/g, " ")}` : ""}.`, // Rule 4: a kind not given is left out, never a flyer
    "Clean, high quality, professional; leave clear space for a headline.",
  ],
  ad: (r, who) => [
    // parse-only: our own key or enum shown as words, or words back to the key
    `Advertising image for ${who}${r.platform ? `, for ${r.platform.replace(/_/g, " ")}` : ""}.`,
    "Clean, modern, high quality photography style.",
  ],
  brochure: (_r, who) => [
    `Brochure picture for ${who}.`,
    "Clean, high quality, professional; leave clear space for a heading.",
  ],
};

/** The one prompt: the use's line, then what every picture carries. Pure. */
export function picturePrompt(biz: PictureBiz, r: PictureRequest): string {
  const trade = biz.vertical || industryLabel(biz.industry);
  const [opening, style] = USE[r.use](r, `a ${trade} called "${biz.name}"`);
  const loc = locationHint(biz.address);
  const colors = [biz.brandColorPrimary, biz.brandColorSecondary].filter(isHex);
  const notes = (biz.brandStyleNotes ?? "").trim();
  const learned = (biz.imageStyleMemory ?? "").trim();
  const tone = (biz.brandTone ?? "").trim();
  return [
    opening,
    loc ? `Located in ${loc}; people, styling and setting authentic to this area.` : "",
    `Theme: ${plain(r.theme)}.`,
    r.instruction?.trim() ? `The owner asked for: ${plain(r.instruction)}.` : "",
    colors.length ? `Use the brand colour palette (${colors.join(", ")}) prominently in the composition.` : "",
    notes ? `Brand style: ${plain(notes)}.` : "",
    learned ? `Owner's learned visual taste (follow closely): ${plain(learned)}.` : "",
    tone ? `Tone: ${plain(tone)}.` : "",
    style,
    "No text, words or logos in the image.",
  ].filter(Boolean).join(" ");
}

/** A picture that can be edited: stored or inline, not a video. */
export const editable = (u: unknown): u is string =>
  // parse-only: URL syntax
  typeof u === "string" && /^(https?:\/\/|data:)/i.test(u) && !isVideo(u);

/** The business's own photos (brand kit, then uploaded photos, then the Google photo), never a video. */
export function ownPictures(biz: PictureBiz, uploaded: string[] = []): string[] {
  const out = [...brandImagePool(biz), ...uploaded.filter(editable)];
  if (editable(biz.googlePhotoUrl)) out.push(biz.googlePhotoUrl);
  return Array.from(new Set(out));
}

export type Picture = { url: string; drawn: boolean; edited: boolean };

/**
 * One picture for one use. `base` is the picture there now: with his words for the change, it is
 * edited rather than drawn again. A failed or empty drawing throws; the caller tells the owner.
 */
export async function makePicture(
  biz: PictureBiz,
  r: PictureRequest & { base?: string | null },
): Promise<Picture> {
  if (r.instruction?.trim() && editable(r.base)) {
    const { url } = await editImage({
      prompt: `Edit the provided image as instructed, keeping the same overall composition and framing unless the change requires otherwise. Change: ${plain(r.instruction)}.`,
      baseImage: r.base,
    });
    if (!url) throw new Error("the picture model returned no image");
    return { url, drawn: true, edited: true };
  }
  const { url } = await generateImage({ prompt: picturePrompt(biz, r) });
  if (!url) throw new Error("the picture model returned no image");
  return { url, drawn: true, edited: false };
}
