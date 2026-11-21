/**
 * THE LOOK HE NAMES AND THE PHOTOS HE PASSES, ON A PAGE HE SENDS OUT (the owner's word, 10-11 night: two or three
 * templates, "use the Editorial template", "make it darker", and the app says which one it used; photos from his own
 * library). The tools read Claude's typed choice here; the design itself is server/pageDesign.ts.
 *
 * A website page keeps its look and its own colour as its own facts (entities/horizontal/page.ts look, accent) and its
 * photos as a gallery section, the first of which is the hero. Photos are his, by the #ids Claude passed, read from his library;
 * one that is not his photo is left off and said. Shared code: no trade words.
 */
import { DEFAULT_TEMPLATE, hexColour, httpsUrl, PAGE_TEMPLATES, templateFor, type PageTemplate } from "./pageDesign";
import type { MicrositeSection } from "./micrositeSections";
import { getMediaAssetsByBusinessId } from "./db";

/** The look Claude named, read as the tools' typed choice reads it ("Modern dark", "modern-dark"); null for none or one not offered. Pure. */
export function lookNamed(v: unknown): PageTemplate | null {
  const t = typeof v === "string" ? v.trim().toLowerCase().split(/[\s-]+/).filter(Boolean).join("_") : "";
  return PAGE_TEMPLATES.some((x) => x.key === t) ? (t as PageTemplate) : null;
}

/** "Classic broker": the name he reads for a look. Pure. */
export function templateLabel(t: unknown): string {
  const k = templateFor(t);
  return PAGE_TEMPLATES.find((x) => x.key === k)!.label;
}

/** The line a reply says about the look: which one, and the others he can ask for. Pure. */
export function templateLine(t: PageTemplate): string {
  const others = PAGE_TEMPLATES.filter((x) => x.key !== t).map((x) => x.label);
  return `It is in the ${templateLabel(t)} look; ${others.join(" and ")} are the others.`;
}

export const PHOTOS_NOT_READ = "I could not read your photo library just now, so no photos were put on it. That is a fault on our side; ask again in a moment.";

type PagePhotoRow = { id: number; kind: string; url: string; caption?: string | null };

/**
 * HIS PHOTOS A PAGE MAY CARRY, BY ID (the desk's A, 10-11 night). A photo he sends waits as "pending" until the
 * picture reader captions it (assetLibrary.ts processAssetExtraction: a caption, tags and a score, no other check),
 * three at a time across every account; "here are the photos, put them on the page" found them "not photos in your
 * library". A page and a brochure take his photos pending or ready; never one the reader could not read ("failed")
 * and never one a visitor sent. ownMediaById, which every other tool reads, keeps ready only. Read strictly: a failed
 * read throws to the caller, never "not a photo".
 */
export async function ownPagePhotos(businessId: number): Promise<Map<number, PagePhotoRow>> {
  const all = (await getMediaAssetsByBusinessId(businessId)) as Array<PagePhotoRow & { status: string; uploadedVia?: string | null }>;
  return new Map(all.filter((m) => m.kind === "photo" && (m.status === "ready" || m.status === "pending") && m.uploadedVia !== "visitor").map((m) => [m.id, m]));
}

/**
 * His photos by the #ids passed: the https addresses of his own; the ids that are not his photos; and his photos whose
 * stored address is not https, which a page cannot show (the test lane's ws78: said as not his, which they were).
 */
export async function ownPhotoUrls(businessId: number, ids: unknown): Promise<{ urls: Array<{ url: string; caption?: string }>; notPhotos: string[]; notShown: string[] }> {
  const asked = (Array.isArray(ids) ? ids : []).filter((x) => String(x ?? "").trim());
  const mine = asked.length ? await ownPagePhotos(businessId) : new Map<number, PagePhotoRow>();
  // parse-only: our own #id format
  const media = asked.map((id) => mine.get(Number(String(id).trim().replace(/^#/, ""))) ?? null);
  const urls: Array<{ url: string; caption?: string }> = [];
  const notPhotos: string[] = [];
  const notShown: string[] = [];
  // In the order asked (the first goes at the top). A page is public: a private photo by its public copy (photoPublic.ts), made now
  // the first time.
  const { publicUrlFor } = await import("./photoPublic");
  for (let i = 0; i < asked.length; i++) {
    const m = media[i];
    // parse-only: our own #id format
    const id = `#${String(asked[i]).replace(/^#/, "").trim()}`;
    if (!m) { notPhotos.push(id); continue; }
    const pub = await publicUrlFor(businessId, m as never);
    const url = "url" in pub ? httpsUrl(pub.url) : null;
    if (url) urls.push({ url, ...(m.caption?.trim() ? { caption: m.caption.trim() } : {}) });
    else notShown.push(id);
  }
  return { urls, notPhotos, notShown };
}

export const notPhotosLine = (notPhotos: string[]): string =>
  notPhotos.length === 1 ? `${notPhotos[0]} is not a photo in your library, so it was left off.`
    : notPhotos.length ? `${notPhotos.join(", ")} are not photos in your library, so they were left off.` : "";

export const notShownLine = (notShown: string[]): string =>
  notShown.length === 1 ? `Your photo ${notShown[0]} could not be put on the page, so it was left off.`
    : notShown.length ? `Your photos ${notShown.join(", ")} could not be put on the page, so they were left off.` : "";

/** A page's look, colour and sections, as pages.ts pageView reads them. */
export type PageDress = { sections: MicrositeSection[]; look: PageTemplate | null; accent: string | null };

/**
 * A website page with the look he named, its own colour and his photos: the look and colour set, the gallery's photos
 * replaced by his (the first is the hero). `changed` says whether there is anything to write, and `patch` is those facts
 * only (the page's contract names). Reads his library; writes nothing.
 */
export async function pageWithLook(
  businessId: number,
  page: PageDress,
  ask: { look?: unknown; mediaIds?: unknown; accent?: unknown },
): Promise<PageDress & { changed: boolean; patch: Partial<PageDress>; lines: string[]; /** Each line with what it is about, for a card's rows (the screen pass, 10-13: both rows read "Page"). */ rows: Array<{ field: string; line: string }> }> {
  const named = lookNamed(ask.look);
  let sections = page.sections;
  let look = page.look;
  let accent = page.accent;
  const patch: Partial<PageDress> = {};
  const rows: Array<{ field: string; line: string }> = [];
  const lines = { push: (field: string, line: string) => { rows.push({ field, line }); } };
  const out = () => ({ sections, look, accent, changed: Object.keys(patch).length > 0, patch, lines: rows.map((x) => x.line), rows });
  if (named && look !== named) { look = named; patch.look = named; }
  // The page's own colour (the desk, 10-12), from his words or his brochure as Claude read it; a page given one takes a look.
  const colour = hexColour(ask.accent);
  if (colour && accent !== colour) {
    accent = colour;
    patch.accent = colour;
    if (!look) { look = DEFAULT_TEMPLATE; patch.look = look; }
    lines.push("Colour", `Its colour is ${colour}.`);
  }
  const asked = Array.isArray(ask.mediaIds) && ask.mediaIds.length > 0;
  if (asked) {
    let read: Awaited<ReturnType<typeof ownPhotoUrls>>;
    try { read = await ownPhotoUrls(businessId, ask.mediaIds); }
    catch {
      lines.push("Photos", PHOTOS_NOT_READ);
      if (look) lines.push("Look", templateLine(look));
      return out();
    }
    const { urls, notPhotos, notShown } = read;
    if (urls.length) {
      const at = sections.findIndex((s) => s.type === "gallery");
      const gallery = { ...(at >= 0 ? sections[at] : {}), type: "gallery", photos: urls } as MicrositeSection;
      sections = at >= 0 ? sections.map((s, i) => (i === at ? gallery : s)) : [...sections, gallery];
      patch.sections = sections;
      lines.push("Photos", `${urls.length === 1 ? "Your photo is" : `Your ${urls.length} photos are`} on it, the first at the top.`);
    }
    for (const l of [notPhotosLine(notPhotos), notShownLine(notShown)]) if (l) lines.push("Photos", l);
  }
  if (look) lines.push("Look", templateLine(look));
  return out();
}

/** A key figure, with what kind of figure it is: the record is checked by kind, never by the label's words (the desk, 10-12 night). */
export type KeyFact = { kind?: string; label: string; value: string };
export const FACT_KINDS = ["size", "rate", "price", "cap_rate", "noi", "occupancy", "tenants", "year_built", "type", "other"] as const;
