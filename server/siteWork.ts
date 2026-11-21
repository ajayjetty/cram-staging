/**
 * The website, by talking (New feature 17): "build my website", "change the headline to ...",
 * "add a section about our podcast room", "use this photo at the top", "publish my website".
 *
 * Every change lands on the DRAFT and opens on the right (web) or as a link (phone); nothing
 * is public until the owner says publish. Facts that move by themselves (rating, reviews,
 * offers, news, events, video reviews) are never edited here: they come from the records.
 * Shared code: no trade's vocabulary (verticals/isolation.test).
 */
import { addTurnPreview } from "./_core/turnPayload";
import { flag } from "./argFlag";
import { getChatHistory, getMediaAssetsByBusinessId } from "./db";
import { forClaude, idOf, idsOf, passed, whichOne } from "./whichOne";

import {
  buildSiteDraft, describeChange, draftUrl, editSiteDraft, findSection, keepPlacedPhotos, placePhotos, publishSite, readStore,
  saveDraft, siteUrl, siteView, type PhotoPlace, type SiteBiz,
} from "./siteBuilder";
import { sameValue } from "../shared/sameValue";
import { resultText } from "./sendResult";
import { linksOf } from "./siteLinks";


function showDraft(biz: SiteBiz) {
  addTurnPreview({ kind: "website", title: "Your website (draft)", url: draftUrl(biz) } as never);
}

export async function execBuildWebsite(biz: SiteBiz, args: { about?: string | null; ownSources?: string[] | null; webContent?: "yes" | "no" | "not_said" | null; foundPhotos?: "yes" | "no" | "not_said" | null } = {}): Promise<string> {
  const about = typeof args.about === "string" ? args.about.trim() : "";
  // HIS ANSWER ON OUTSIDE SOURCES, KEPT FIRST (tracker 21-25 W1; DECISIONS 1ck 1): what he said in this message, through the website's
  // store, so this build and every later one read it. Not said is left as it was.
  const said = await keepSourcesAnswer(biz, args);
  const site = { ...biz, ...said } as SiteBiz;
  const built = await buildSiteDraft(site, undefined, about || null);
  // A rebuild keeps the photos the owner placed; the words are new.
  const store = readStore(site);
  const before = store.draft ?? store.live ?? null; // rule4-ok: the same site's newest version, its draft else what is published
  const kept = before ? { ...keepPlacedPhotos(before, built.content), heroPhoto: before.heroPhoto || built.content.heroPhoto } : built.content;
  // A PHOTO FROM AN OUTSIDE SITE STAYS ONLY ON HIS YES (W1; TRACE item 3: another firm's photos stayed through a rebuild).
  const content = outsidePhotosOff(site, kept);
  await saveDraft(site, content, built.sources, { op: "build" });
  const view = await siteView(site);
  showDraft(site);
  // WHAT CHANGED, PART BY PART, SHOWN BY CODE (W3; TRACE item 4): the draft before and after this write.
  const parts = before ? describeChange(before, content) : [];
  const links = await linksOf(site.id, "website", site.id);
  const has = [
    content.services.length ? `${content.services.length} things you offer` : "",
    content.whyUs.length ? `${content.whyUs.length} reasons you are different` : "",
    view.rating ? `${view.rating.average} stars from ${view.rating.count} reviews` : "",
    view.quotes.length ? `${view.quotes.length} customer quotes` : "",
    view.photos.length || content.gallery?.length ? `${new Set([...(content.gallery ?? []), ...view.photos]).size} photos` : "",
    built.sources.site ? `what your own website says` : "",
    built.sources.publicText ? `what the web says about you, with ${built.sources.publicSources?.length ?? 0} sources` : "",
  ].filter(Boolean);
  const found = built.sources.found;
  const answer = [
    before
      ? (parts.length ? `Your website draft is written again. Changed: ${parts.join("; ")}.` : "Your website draft is written again, and it reads the same as before.")
      : `Your website draft is ready, written from what is on file${has.length ? `: ${has.join(", ")}` : ""}.`,
    ...(found?.site ? [`A website at ${found.site} is named on your profile, but you have not said it is yours, so nothing from it is used.`] : []),
    "It is not live yet.",
    ...(links.draft ? [`Open the draft: ${links.draft}`] : []),
  ].join("\n\n");
  return resultText(answer, { built: true, changed: before ? parts.length > 0 : true, parts, ...(found ? { found } : {}), links, live: false },
    [{ job: "publish_content", args: { kind: "website" } }, ...(found ? [{ job: "build_website" }] : [])]);
}

/** His answer on outside sources from build_website's inputs, kept on the website record when he said any of it; the columns as they now read. */
async function keepSourcesAnswer(biz: SiteBiz, args: { ownSources?: string[] | null; webContent?: string | null; foundPhotos?: string | null }): Promise<Partial<SiteBiz>> {
  const yesNo = (v?: string | null) => (v === "yes" ? true : v === "no" ? false : undefined);
  const facts: Record<string, unknown> = {
    ...(args.ownSources?.length ? { sourcesHis: args.ownSources.map((s) => s.trim()).filter(Boolean) } : {}),
    ...(yesNo(args.webContent) !== undefined ? { webContentYes: yesNo(args.webContent) } : {}),
    ...(yesNo(args.foundPhotos) !== undefined ? { foundPhotosYes: yesNo(args.foundPhotos) } : {}),
  };
  if (!Object.keys(facts).length) return {};
  const { loginColumn } = await import("./_core/loginScope");
  const { WEBSITE_STORE } = await import("./entities/horizontal/website");
  const w = await WEBSITE_STORE.update(biz.id, biz.id, { ...facts, sourcesSaidAt: new Date().toISOString(), ...(loginColumn() != null ? { sourcesSaidBy: loginColumn() } : {}) }, { op: "sources_said" });
  if (!w.ok) throw new Error(`His answer on outside sources was not kept: ${w.refused}`);
  return {
    ...(facts.sourcesHis ? { siteSourcesHis: facts.sourcesHis as string[] } : {}),
    ...(facts.webContentYes !== undefined ? { siteWebContentYes: facts.webContentYes as boolean } : {}),
    ...(facts.foundPhotosYes !== undefined ? { siteFoundPhotosYes: facts.foundPhotosYes as boolean } : {}),
  } as Partial<SiteBiz>;
}

/** The draft without photos copied from an outside site (siteSourcePhotos) when he has not said yes to them. Pure. */
function outsidePhotosOff(biz: SiteBiz, content: ReturnType<typeof readStore>["draft"] & object): typeof content {
  if ((biz as { siteFoundPhotosYes?: boolean | null }).siteFoundPhotosYes === true) return content;
  const outside = new Set((biz as { siteSourcePhotos?: string[] | null }).siteSourcePhotos ?? []);
  if (!outside.size) return content;
  return { ...content, heroPhoto: content.heroPhoto && outside.has(content.heroPhoto) ? "" : content.heroPhoto, gallery: (content.gallery ?? []).filter((p) => !outside.has(p)) };
}

export async function execEditWebsite(biz: SiteBiz, args: { instruction?: string; photoUrl?: string; usePhoto?: boolean | string; mediaId?: number | string } = {}): Promise<string> {
  const instruction = (args.instruction ?? "").trim();
  if (!instruction) return `Nothing was changed.\n\n${forClaude("edit_website needs instruction: the change he asked for, in his words.")}`;
  const store = readStore(biz);
  const current = store.draft ?? store.live ?? null; // rule4-ok: the same site's newest version, its draft else what is published
  // THE PHOTO CLAUDE NAMED BY ITS #ID (the audit, 10-05): "use the photo" took his newest upload.
  // usePhoto with no mediaId changes nothing, and his photos come back with their ids.
  let photo: string | null = /^https:\/\//.test(args.photoUrl ?? "") ? args.photoUrl! : null; // parse-only: a URL's scheme
  if (!photo && passed(args.mediaId)) {
    const hit = (await ownPhotos(biz.id)).find((p) => p.id === idOf(args.mediaId));
    if (!hit) return photoChoices(biz.id, "edit_website", "mediaId", `There is no photo #${String(args.mediaId).replace(/^#/, "").trim()} of his.`); // parse-only: the # in front of an id
    // His site is public: the photo's public copy (photoPublic.ts), made now the first time; said when there can be none.
    const pub = await (await import("./photoPublic")).publicUrlFor(biz.id, hit.media as never);
    if (!("url" in pub)) return `Photo #${hit.id} cannot go on your website: ${pub.why}. Nothing was changed.`;
    photo = pub.url;
  } else if (!photo && flag.safeParse(args.usePhoto).data === true) {
    return photoChoices(biz.id, "edit_website", "mediaId");
  }
  if (!current) {
    // No website yet: written once, with the change in it (it used to write the whole site
    // and then write it again with the change: two long waits, 38 seconds on 09-27).
    const built = await buildSiteDraft(biz, { instruction, photoUrl: photo });
    // Through the website's store, as an edit: undo_edit puts it back (G3.14c).
    await saveDraft(biz, built.content, built.sources, { op: "edit", said: instruction });
    showDraft(biz);
    const links = await linksOf(biz.id, "website", biz.id);
    return resultText([
      `I wrote your website draft with that change in it, from what is on file${built.sources.site || built.sources.publicText ? " and what is public about you" : ""}.`,
      "Not live yet.",
      ...(links.draft ? [`Open the draft: ${links.draft}`] : []),
    ].join("\n\n"), { built: true, changed: true, parts: [], ...(built.sources.found ? { found: built.sources.found } : {}), links, live: false }, [{ job: "publish_content", args: { kind: "website" } }]);
  }
  const next = await editSiteDraft(biz, current, instruction, photo);
  const changes = describeChange(current, next);
  if (!changes.length) {
    // The edit came back the same. Most often the draft already says it: "change my headline
    // to Commercial space, found faster" a second time, with that headline waiting in the
    // draft, was answered "I could not find what to change" (Summit, #2476). So the facts
    // go back instead: what the headline is, and whether that draft is live.
    // NOTHING CHANGED IS SAID AS DATA (tracker 21-25 W3): changed false, no part moved.
    const links = await linksOf(biz.id, "website", biz.id);
    return resultText([
        `Nothing changed: the website ${store.draft ? "draft" : "page"} came back the same, so it may already say this. Its headline is "${current.headline}".`,
        store.draft ? `That draft is not live yet.${links.draft ? ` Open the draft: ${links.draft}` : ""}` : "That is what is live now.",
      ].join(" "), { changed: false, parts: [], headline: current.headline, links, live: !store.draft }, [{ job: "edit_website" }]);
  }
  // Through the website's store, as an edit: undo_edit puts it back (G3.14c).
  await saveDraft(biz, next, null, { op: "edit", said: instruction });
  showDraft(biz);
  const links = await linksOf(biz.id, "website", biz.id);
  return resultText([
    `Changed on the website draft: ${changes.join("; ")}.`,
    "Not live yet.",
    ...(links.draft ? [`Open the draft: ${links.draft}`] : []),
  ].join("\n\n"), { changed: true, parts: changes, links, live: false }, [{ job: "publish_content", args: { kind: "website" } }, { job: "undo_edit" }]);
}

export async function execPublishWebsite(biz: SiteBiz): Promise<string> {
  const store = readStore(biz);
  // LIVE, AS A LABEL (the owner's PLAN 11-02 step 5): a website already live or put live now is said so by the label "sent".
  const live = async () => (await import("./_core/judgmentLabels")).labelJudgment("sent", "website", [], ["website"]);
  if (store.live && (!store.draft || sameValue(store.live, store.draft))) await live();
  if (!store.draft) {
    return store.live
      ? `Your website is already live at ${siteUrl(biz)}, with nothing new waiting.`
      : `There is no website draft yet. Nothing was published.\n\n${forClaude("build_website writes one from what is on file.")}`;
  }
  if (store.live && sameValue(store.live, store.draft)) {
    return `Your website is already live at ${siteUrl(biz)}, with nothing new waiting.`;
  }
  const ok = await publishSite(biz);
  if (!ok) return `There is no website draft yet. Nothing was published.\n\n${forClaude("build_website writes one from what is on file.")}`;
  addTurnPreview({ kind: "website", title: "Your website", url: siteUrl(biz) } as never);
  await live();
  return [
    `Your website is live at ${siteUrl(biz)}. Reviews, offers, news and events keep it current on their own.`,
    "Changes from here wait as a draft until it is published again.",
  ].join("\n\n");
}

/* ── Photos from the chat, on the website (Improvement 21) ─────────────────── */

/** One of his photos as a candidate; `media` is its row, for its public copy when it is placed (photoPublic.ts). */
type OwnPhoto = { id: number; url: string; name: string; at: number; media: Record<string, unknown> };

/** The name the owner gave the file: the storage key without its folder and its upload suffix. */
export function fileNameOf(storageKey: string | null | undefined): string {
  const base = String(storageKey ?? "").split("/").pop() ?? "";
  return base.replace(/_(?:[0-9a-f]{32}|[0-9a-f]{8})(\.[^.]+)?$/i, "$1"); // parse-only: a file name's extension and its stored suffix (32 characters from 10-24, 8 before)
}

/** The owner's own photos, newest first: not a visitor's, not failed, not held or turned down. */
async function ownPhotos(bizId: number): Promise<OwnPhoto[]> {
  const media = (await getMediaAssetsByBusinessId(bizId)) as Array<{
    id: number; kind: string; url: string; storageKey?: string | null; uploadedVia: string; status: string; createdAt?: unknown; privateAt?: unknown;
  }>;
  // A private photo (0178) has no address of its own: it is a candidate by its file, placed by its public copy.
  return media
    .filter((m) => m.kind === "photo" && m.uploadedVia !== "visitor" && !["failed", "held", "rejected"].includes(m.status) && (m as { keptAt?: unknown }).keptAt == null && (/^https:\/\//.test(m.url) || (m.privateAt != null && !!m.storageKey))) // parse-only: a URL's scheme
    .map((m) => ({ id: m.id, url: m.url, name: fileNameOf(m.storageKey), at: m.createdAt ? new Date(m.createdAt as string).getTime() || 0 : 0, media: m as unknown as Record<string, unknown> }));
}

/**
 * "These": the photos the owner sent last, as candidates. A batch sent in the conversation
 * carries its photos' ids on its row, so that batch exactly; otherwise none is marked. It
 * only marks the candidates shown to Claude; it never chooses them (the audit, 10-05).
 */
export function justSent(photos: OwnPhoto[], lastBatch: number[] | null): OwnPhoto[] {
  if (!photos.length || !lastBatch?.length) return [];
  return photos.filter((p) => lastBatch.includes(p.id)); // parse-only: a list of ids
}

async function lastSentBatch(bizId: number): Promise<number[] | null> {
  const rows = (await getChatHistory(bizId, 40)) as Array<{ metadata?: unknown }>;
  for (let i = rows.length - 1; i >= 0; i--) {
    const ids = (rows[i].metadata as { photos?: unknown } | null)?.photos;
    if (Array.isArray(ids) && ids.length) return ids.map(Number).filter(Number.isFinite);
  }
  return null;
}

/** His photos as candidates for Claude, by #id, the ones he sent last marked; nothing is changed. */
async function photoChoices(bizId: number, tool: string, arg: string, unknown?: string): Promise<string> {
  const photos = await ownPhotos(bizId);
  const sent = new Set(justSent(photos, await lastSentBatch(bizId)).map((p) => p.id));
  return whichOne({
    tool, arg, what: "photo", done: "changed on the website", unknown, max: 12,
    candidates: photos.map((p) => ({ id: p.id, line: `${p.name || "a photo"}${sent.has(p.id) ? " (sent with his last message that had photos)" : ""}` })),
    none: "He has no photo of his own on file: he attaches one in the chat first.",
  });
}

const PLACE_WORDS: Record<string, PhotoPlace["kind"] | "about" | "services" | "why_us"> = {
  top: "top", gallery: "gallery", about: "about", services: "services", why_us: "why_us", section: "section",
};

export async function execAddWebsitePhotos(
  biz: SiteBiz,
  args: { where?: string | null; section?: string | null; mediaIds?: unknown },
): Promise<string> {
  const photos = await ownPhotos(biz.id);
  if (!photos.length) {
    return `There is no photo of yours on file to put on the website. Nothing was changed.\n\n${forClaude("he attaches a photo in the chat (the paperclip, or dropped on the conversation); then add_website_photos with its mediaIds places it.")}`;
  }

  // WHICH PHOTOS ARE CLAUDE'S, BY THEIR #IDS (the audit, 10-05): file names matched by their start,
  // "the newest N" and "added within ten minutes of the newest" chose them. Now exactly the ids passed.
  const ids = idsOf(args.mediaIds);
  if (!ids.length) return photoChoices(biz.id, "add_website_photos", "mediaIds");
  const chosen = ids.map((id) => photos.find((p) => p.id === id)).filter((p): p is OwnPhoto => !!p);
  const missingIds = ids.filter((id) => !photos.some((p) => p.id === id));
  if (!chosen.length) return photoChoices(biz.id, "add_website_photos", "mediaIds", `None of ${missingIds.map((i) => `#${i}`).join(", ")} is a photo of his.`);

  const store = readStore(biz);
  let current = store.draft ?? store.live ?? null; // rule4-ok: the same site's newest version, its draft else what is published
  let sources = null;
  if (!current) {
    const built = await buildSiteDraft(biz);
    current = built.content;
    sources = built.sources;
  }

  // Where they go is Claude's typed choice (step 6): never the gallery by default.
  const where = PLACE_WORDS[String(args.where ?? "").toLowerCase()];
  if (!where) return `Nothing was changed.\n\n${forClaude('add_website_photos takes where: "top", "gallery", "about", "services", "why_us" or "section" (with section, its title).')}`;
  let place: PhotoPlace;
  if (where === "about" || where === "services") place = { kind: "block", block: where };
  else if (where === "why_us") place = { kind: "block", block: "whyUs" };
  else if (where === "section") {
    const index = findSection(current, args.section ?? "");
    if (index < 0) {
      const titles = current.sections.map((s) => `"${s.title}"`);
      return titles.length
        ? `There is no "${args.section ?? ""}" section on the website. Its sections are ${titles.join(", ")}, plus About, What we do and Why us.`
        : `The website has no added sections yet, only About, What we do and Why us. Nothing was changed.\n\n${forClaude('edit_website adds a section; add_website_photos with where "about", "services" or "why_us" uses one of those.')}`;
    }
    place = { kind: "section", index };
  } else place = { kind: where as "top" | "gallery" };

  // His site is public: each photo by its public copy (photoPublic.ts), made now the first time; one with none is said, not placed.
  const { publicUrlFor } = await import("./photoPublic");
  const placed: string[] = [], notPlaced: string[] = [];
  for (const p of chosen) { const pub = await publicUrlFor(biz.id, p.media as never); if ("url" in pub) placed.push(pub.url); else notPlaced.push(`#${p.id} (${pub.why})`); }
  if (!placed.length) return `None of those photos can go on your website: ${notPlaced.join("; ")}. Nothing was changed.`;
  const { content, said } = placePhotos(current, place, placed);
  if (!said.length) return `I could not put those photos on the website. Try attaching them again.`;
  await saveDraft(biz, content, sources, { op: "photos" });
  showDraft(biz);
  const links = await linksOf(biz.id, "website", biz.id);
  return resultText([
    `Added to the website draft: ${said.join(", and ")}.`,
    ...(notPlaced.length ? [`Left off: ${notPlaced.join("; ")}.`] : []),
    "Not live yet.",
    ...(links.draft ? [`Open the draft: ${links.draft}`] : []),
  ].join("\n\n"), { changed: true, parts: said, ...(notPlaced.length ? { leftOff: notPlaced } : {}), links, live: false }, [{ job: "publish_content", args: { kind: "website" } }]);
}
