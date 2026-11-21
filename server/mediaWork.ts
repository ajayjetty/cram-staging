/**
 * EDIT ONE OF HIS PHOTOS (New feature 23). Claude names the photo by its #id (query_records kind
 * media) and says what to change in his words; the one picture maker (Improvement 5) edits it,
 * and the result is saved as a NEW photo in his library, captioned with what changed. The
 * original is kept. Nothing goes out: the new photo is his to use in a post, a page or a design.
 */
import { insertMediaAsset } from "./db";
import { makePicture } from "./pictureMaker";
import { mediaLabel, ownMediaById } from "./records/media";
import { addTurnCard } from "./_core/turnPayload";
import { forClaude } from "./whichOne";

type Biz = { id: number; name: string; industry: string } & Record<string, unknown>;

export async function execEditPhoto(biz: Biz, args: { mediaId?: unknown; instruction?: unknown }): Promise<string> {
  // parse-only: collapses whitespace
  const instruction = String(args?.instruction ?? "").replace(/\s+/g, " ").trim();
  const src = await ownMediaById(biz.id, args?.mediaId);
  // parse-only: an id with its #
  if (!src) return `There is no photo #${String(args?.mediaId ?? "").replace(/^#/, "") || "?"} in your library. Pass the id of one of your photos; nothing was changed.`;
  if (src.kind !== "photo") return `#${src.id} is a video; a video is trimmed in its clip editor under Knowledge. Nothing was changed.`;
  if (!instruction) return `What should change on photo #${src.id} (${mediaLabel(src)})? Nothing was changed.`;
  let url: string;
  try {
    // The picture model reads his photo by a short-lived signed link when it is private (photoPublic.ts shownUrl).
    const base = (await (await import("./photoPublic")).shownUrl(src as never)) ?? src.url;
    ({ url } = await makePicture(biz as never, { use: "post", theme: src.caption ?? "", instruction, base }));
  } catch (e) {
    console.warn(`[media] biz=${biz.id} edit of #${src.id} failed: ${(e as Error)?.message?.slice(0, 160)}`);
    return `The picture could not be edited: ${(e as Error)?.message ?? String(e)}. Photo #${src.id} is unchanged.`;
  }
  const caption = `${mediaLabel(src)} (edited: ${instruction})`;
  const row = await insertMediaAsset({
    businessId: biz.id, kind: "photo", url, uploadedVia: "edit", status: "ready",
    caption, tags: Array.isArray(src.tags) ? src.tags : [],
  } as never);
  const id = (row as { id?: number } | undefined)?.id;
  addTurnCard({
    // What it is, never its number (FIX4 D, rule 9): the edited copy under the original's own label.
    kind: "media", title: `Edited copy of ${mediaLabel(src)}`,
    items: [{ url, kind: "image", label: caption, alt: caption }],
    note: "Saved as a new photo in your library; the original is kept. Nothing was posted.",
  });
  return `Edited photo #${src.id} (${instruction}) and saved it as a new photo, #${id ?? "?"}, in your library; the original is kept. Nothing was posted.`
    + (id ? `\n\n${forClaude(`create_social_post with mediaId ${id} puts it in a post.`)}` : "");
}
