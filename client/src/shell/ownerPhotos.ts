/**
 * HIS PHOTOS IN HIS OWN MESSAGE (the owner's screen, 10-12, U6: photos he attached showed only as their names,
 * "📎 redwood 1.jpg, redwood 2.jpeg"). The message's row carries each photo's address (metadata.photoUrls, a field the
 * server added beside `photos`); the bubble shows them as pictures, and the line that only named them is not repeated.
 * Pure.
 */
export type OwnerPhoto = { id: number; url: string; kind: "photo" | "video" };

/** The pictures his message carries, https only; none for a message without them. */
export function ownerPhotosOf(metadata: unknown): OwnerPhoto[] {
  const raw = (metadata as { photoUrls?: unknown } | null | undefined)?.photoUrls;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p) => (p && typeof p === "object" ? (p as Record<string, unknown>) : {}))
    .filter((p) => typeof p.url === "string" && p.url.startsWith("https://"))
    .map((p) => ({ id: Number(p.id), url: String(p.url), kind: p.kind === "video" ? "video" : "photo" }));
}

/**
 * His words with the line naming his pictures left out when the pictures themselves are shown. The pictures' line is
 * the first "📎" line (pictures come before documents, server/attachedTurn.ts); a documents line stays.
 */
export function wordsBesidePhotos(text: string, shown: number): string {
  // A message sent with a file and no words starts with the blank lines its empty words left (#3573, 10-13: an empty grey
  // band above "📎 name"); they are not drawn.
  if (!shown) return text.trim();
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith("📎 "));
  if (at < 0) return text;
  // parse-only: blank lines left by the removed line, collapsed
  return lines.filter((_, i) => i !== at).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
