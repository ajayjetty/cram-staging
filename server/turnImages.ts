/**
 * A PICTURE HE SENDS IS SEEN, NOT NAMED (the owner, 10-05: "Claude does the understanding"). A
 * screenshot of a listing, a photo of a page, a sign, a flyer, a review, a menu, a receipt: sent with
 * his words, it went to his library and only its file name reached Claude, so Claude could not read
 * it. Now each picture of the turn goes to Claude as an image beside his words, for every business.
 *
 * Code only fetches the picture and checks it can be shown: its type read from its own bytes (a
 * phone's HEIC photo cannot be, and is named back with what to do), and its size within what Claude
 * reads. Claude does the reading. Nothing here decides what the picture is. Shared code: no trade.
 */
import type { ImageContent } from "./_core/llm";

/** At most this many pictures go to Claude in one turn. */
export const MAX_TURN_IMAGES = 5;
/** Claude reads a picture up to about 5 MB. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** The picture's type from its first bytes: the four Claude reads, else null. Pure. */
export function imageMime(b: Buffer): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b.subarray(0, 6).toString("ascii").startsWith("GIF8")) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export type TurnPhoto = { id: number; kind: string; name: string | null; storageKey: string | null; url?: string | null };

/**
 * The pictures of a turn as image parts for Claude, and a line for each one that could not be shown
 * (why, in his words). A video, or a picture past the first five, is not sent as an image.
 */
export async function imagesForTurn(
  photos: TurnPhoto[], read: (key: string) => Promise<Buffer>,
): Promise<{ images: ImageContent[]; notShown: string[] }> {
  const images: ImageContent[] = [];
  const notShown: string[] = [];
  for (const p of photos) {
    const label = p.name ?? `picture ${p.id}`;
    if (p.kind !== "photo") continue;
    if (images.length >= MAX_TURN_IMAGES) { notShown.push(`${label}: only the first ${MAX_TURN_IMAGES} pictures of a message are read; send it again on its own`); continue; }
    if (!p.storageKey) { notShown.push(`${label}: it could not be fetched`); continue; }
    let bytes: Buffer;
    try { bytes = await read(p.storageKey); } catch { notShown.push(`${label}: it could not be fetched just now`); continue; }
    const mime = imageMime(bytes);
    if (!mime) { notShown.push(`${label}: its format cannot be read (a phone's HEIC photo, for one); a screenshot, a JPEG or a PNG can`); continue; }
    if (bytes.length > MAX_IMAGE_BYTES) { notShown.push(`${label}: it is over 5 MB; a smaller copy or a screenshot of it can be read`); continue; }
    images.push({ type: "image_url", image_url: { url: `data:${mime};base64,${bytes.toString("base64")}` } });
  }
  return { images, notShown };
}

/** The line Claude reads when a picture he sent could not be shown to it. Empty when all were. */
export function notShownLine(notShown: string[]): string {
  return notShown.length
    // say-ok: a note to Claude, not words to him
    ? `\n\n[For you, not the owner: these pictures he sent could not be shown to you, so say so and what he can do: ${notShown.join("; ")}.]`
    : "";
}
