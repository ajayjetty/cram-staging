/**
 * Editing what already exists. Block 5 of the customer questions: thirty of them, across
 * the website and its pages, the blog, and social.
 *
 * Everything the product hosts is one of four things: a hosted page (a landing page, a
 * blog post and an FAQ page are one table, `microsites`), a block on the Live Page (the
 * dated statements on the hosted front door, one jsonb list on the business), a social
 * post, and a design. The owner's own website is none of these: it can be audited and
 * advised on, never edited, and the reply says so when asked.
 *
 * Four doors, all horizontal (what a hosted thing says and its state is the page door's view now:
 * entities/horizontal/pageViews.ts, query_records kind page):
 *
 *   edit_content        the thing (its kind, its id or its name) plus the instruction; the model rewrites
 *                       ONLY the words in play; a guard drops any new price, percentage,
 *                       "free" or date the old copy and the instruction did not carry.
 *   replace_everywhere  "my phone number changed, fix it everywhere": exact replacement
 *                       across every hosted thing, no model.
 *   unpublish_content   take a page or a block down; pull a queued post back.
 *   publish_content     a page up now, or at a time (rides the same scheduler as a post).
 *
 * A draft stays a draft. A PUBLISHED page changes live: the page is the owner's and the
 * instruction is the yes. A page or a Live Page block is written through its store (server/pages.ts, livePage.ts),
 * one line on the record of changes per fact that moved, and "undo that" is that record's one undo (answer_changes,
 * by the change's number). A social post and the website are on their stores too (G3.14c): undo_edit puts back the last
 * edit of the hour to a post's words or the website draft, as that change's undo. Sections the model cannot rewrite honestly (a price table, a schedule, a gallery, the
 * map) are locked and re-inserted untouched, and the reply says so.
 */
import { backgroundWriteFailed } from "./notRead";
import { ownMediaById } from "./records/media";
import { lookNamed, pageWithLook } from "./pageLook";
import { DEFAULT_TEMPLATE, hexColour } from "./pageDesign";
import { BRAND_PALETTE_KEY } from "./micrositePalettes";
import { readStore, saveDraft, type SiteContent } from "./siteBuilder";
import { writePost } from "./posts";
import type { DiffCard, ListCard } from "../shared/cards";
import { addTurnCard } from "./_core/turnPayload";
import { ENV } from "./_core/env";
import { invokeLLM } from "./_core/llm";
import { extractJsonObject } from "./businessContext";
import {
  getBusinessByUserId,
  getSocialPostsByBusiness,
  insertActivityLog,
  insertFeedItem,
  updateBusiness,
} from "./db";
import { pageRows } from "./pages";
// The hosted things' words (what a page is, its address, a section's words), read by the page door's views and by these tools alike.
import { livePageUrl, pageState, pageUrl, pageWord, sectionText } from "./entities/horizontal/pageViews";
import { changePage, pageUndoNote, pageView, publishPage, unpublishPage } from "./pages";
import { createTask, scheduledValues } from "./taskStore";
import { getLivePage, liveBlocks, removeLivePageBlock, saveLiveBlocks, type LivePageBlock } from "./livePage";
import { coerceSection, type MicrositeSection } from "./micrositeSections";
import { formatInZone, HOW_TO_TYPE_A_DAY, resolveDueAt } from "./timezone";
import { execPostSocial } from "./socialPublish";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { forClaude, whichOne } from "./whichOne";
import { resultText } from "./sendResult";
import { sameValue } from "../shared/sameValue";

type Biz = NonNullable<Awaited<ReturnType<typeof getBusinessByUserId>>>;
type PageRow = Awaited<ReturnType<typeof pageRows>>[number];
type PostRow = Awaited<ReturnType<typeof getSocialPostsByBusiness>>[number];


export type Target =
  | { kind: "page"; page: PageRow }
  | { kind: "post"; post: PostRow }
  | { kind: "block"; block: LivePageBlock }
  | { kind: "livepage" };

/* ── words ────────────────────────────────────────────────────────────────── */


function pageText(p: PageRow): string {
  return [p.title, p.heroHeadline, p.heroSubhead, p.ctaText, p.metaDescription, ...pageView(p).sections.map(sectionText)]
    .filter(Boolean).join("\n");
}

/* ── finding the thing ────────────────────────────────────────────────────── */

/**
 * WHICH KIND OF THING, as Claude decided it (Improvement 34). No word list reads Claude's
 * `what` to work out whether it meant a post, a blog or the front page any more: the kind
 * is a typed argument, the thing is an id when a list showed one, and `what` is only ever
 * SEARCHED against the records' own names.
 *
 *   page   any hosted page: a landing page, or a blog or FAQ page when they did not say which
 *   blog   a blog post (a hosted article page)
 *   faq    an FAQ page (a hosted article page; one with questions on it first)
 *   post   a drafted or queued social post
 *   block  a block on the Live Page
 *   home   the Live Page itself, the website's front door
 *   any    not said: the newest thing made, or a search across all of them
 */
export const CONTENT_KINDS = ["any", "page", "blog", "faq", "post", "block", "home"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];
export type ContentRef = { kind?: string | null; id?: number | string | null; what?: string | null };

export const kindOf = (k: unknown): ContentKind =>
  (CONTENT_KINDS as readonly string[]).includes(String(k ?? "")) ? (k as ContentKind) : "any"; // parse-only: a typed enum value

/** The id Claude passed ("12", 12 or "#12"), as text so a page's number and a block's key compare alike. */
export const idOf = (v: unknown): string | null => {
  const s = String(v ?? "").trim().replace(/^#/, ""); // parse-only: the # in front of an id
  return s ? s : null;
};

/** Lower case, letters and digits only, one space between: a name, for comparing. */
const plain = (s: string): string => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ");
/** The searchable words: three characters or more, each once. A format rule, not a word list. */
const tokensOf = (s: string): string[] => Array.from(new Set(plain(s).split(" ").filter((w) => w.length >= 3)));

/** A search hit counts from here: at least half of Claude's words are in the record's name. */
const MATCH = 0.5;

/**
 * How well Claude's words find one record. Plain search, nothing judged: 3 when they are the
 * record's name exactly, 2 when one holds the other whole, otherwise the share of their
 * words found in a name. The record's opening words count a little less than its name.
 */
export function searchScore(said: string, names: string[], text = ""): number {
  const s = plain(said);
  const ws = tokensOf(said);
  if (!ws.length) return 0;
  let best = 0;
  for (const n of names.map((x) => plain(x ?? "")).filter(Boolean)) {
    if (n === s) return 3;
    if (` ${n} `.includes(` ${s} `) || ` ${s} `.includes(` ${n} `)) best = Math.max(best, 2); // parse-only: search over stored names; returns candidates with ids, never picks
    best = Math.max(best, ws.filter((w) => n.includes(w)).length / ws.length); // parse-only: search over stored names; returns candidates with ids, never picks
  }
  const t = plain(text);
  if (t) best = Math.max(best, (0.8 * ws.filter((w) => t.includes(w)).length) / ws.length); // parse-only: search over stored names; returns candidates with ids, never picks
  return best;
}

export async function candidatesFor(biz: Biz): Promise<{ pages: PageRow[]; posts: PostRow[]; blocks: LivePageBlock[] }> {
  const [pages, posts, blocks] = await Promise.all([
    // A read that fails is thrown, never "no pages" (G8): the tool says it could not read them.
    pageRows(biz.id),
    getSocialPostsByBusiness(biz.id),
    getLivePage(biz.id),
  ]);
  // A withdrawn page is in no list (db.ts pageRows).
  return { pages, posts, blocks };
}

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);

const isEditablePost = (p: PostRow): boolean =>
  p.status === "draft" || p.status === "queued" || p.status === "approved" || p.status === "manual_required";

/** The records of the kind Claude named. Blog and FAQ pages are the article pages (`post` template). */
function poolFor(kind: ContentKind, c: { pages: PageRow[]; posts: PostRow[]; blocks: LivePageBlock[] }) {
  const posts = c.posts.filter(isEditablePost);
  const articles = c.pages.filter((p) => p.templateType === "post");
  switch (kind) {
    case "page": return { pages: c.pages, posts: [] as PostRow[], blocks: [] as LivePageBlock[] };
    case "blog": return { pages: articles, posts: [] as PostRow[], blocks: [] as LivePageBlock[] };
    case "faq": {
      const withQuestions = articles.filter((p) => pageView(p).sections.some((s) => s.type === "faq"));
      return { pages: withQuestions.length ? withQuestions : articles, posts: [] as PostRow[], blocks: [] as LivePageBlock[] };
    }
    case "post": return { pages: [] as PageRow[], posts, blocks: [] as LivePageBlock[] };
    case "block": return { pages: [] as PageRow[], posts: [] as PostRow[], blocks: c.blocks };
    default: return { pages: c.pages, posts, blocks: c.blocks };
  }
}

const postName = (p: PostRow): string => `the ${p.platform} post "${p.content.split("\n")[0].slice(0, 50)}…"`;

/**
 * The thing Claude means, by the #id it passed (the audit, 10-05). `kind` narrows; an `id` from a
 * list is the thing exactly. With no id nothing is chosen: the newest of the kind used to be taken,
 * and a name was searched and its best hit acted on. Now the candidates of that kind come back to
 * Claude with their ids; `what` only narrows the ones shown to those it finds. The Live Page itself
 * (`home`) is one thing and needs no id.
 */
export async function resolveContent(biz: Biz, ref: ContentRef = {}, tool = "this tool"): Promise<{ ok: true; target: Target } | { ok: false; ask: string }> {
  const kind = kindOf(ref.kind);
  if (kind === "home") return { ok: true, target: { kind: "livepage" } };
  const pool = poolFor(kind, await candidatesFor(biz));
  const all: Target[] = [
    ...[...pool.pages].sort((a, b) => t(b.updatedAt) - t(a.updatedAt)).map((page) => ({ kind: "page" as const, page })),
    ...[...pool.posts].sort((a, b) => b.id - a.id).map((post) => ({ kind: "post" as const, post })),
    ...[...pool.blocks].sort((a, b) => t(b.publishedAt) - t(a.publishedAt)).map((block) => ({ kind: "block" as const, block })),
  ];
  const idText = (tg: Target): string => (tg.kind === "page" ? String(tg.page.id) : tg.kind === "post" ? String(tg.post.id) : tg.kind === "block" ? String(tg.block.id) : "");
  // resolver-ok: a page's state said in lower case for display
  const line = (tg: Target): string => tg.kind === "page" ? `${tg.page.title} (${pageWord(tg.page)}, ${pageState(tg.page).toLowerCase()})`
    : tg.kind === "post" ? postName(tg.post) : tg.kind === "block" ? `"${tg.block.title}" on the Live Page` : "the Live Page";
  const ask = (shown: Target[], unknown?: string) => ({
    ok: false as const,
    ask: whichOne({
      tool, arg: "id", what: kind === "any" ? "page, post or block" : kind === "block" ? "Live Page block" : kind, done: "changed",
      unknown, candidates: shown.map((tg) => ({ id: idText(tg), line: line(tg) })),
      none: kind === "post" ? "There is no drafted post to act on. create_social_post drafts one."
        : kind === "block" ? "There is no block on the Live Page." : "There is nothing hosted of that kind yet.",
    }),
  });

  const id = idOf(ref.id);
  if (id) {
    const byId = all.filter((tg) => idText(tg) === id);
    if (byId.length === 1) return { ok: true, target: byId[0] };
    // A page and a post can share a number: the kind tells them apart, so it is asked.
    if (byId.length > 1) return ask(byId, `More than one thing carries #${id}; pass kind with it.`);
    return ask(all, `Nothing hosted has the number #${id}.`);
  }
  // The words Claude typed narrow the candidates shown, best first; they never choose one.
  const said = (ref.what ?? "").trim();
  if (tokensOf(said).length) {
    const scored = all.map((tg) => ({
      tg,
      score: tg.kind === "page" ? searchScore(said, [tg.page.title, tg.page.heroHeadline ?? "", tg.page.slug], pageText(tg.page).slice(0, 400))
        : tg.kind === "post" ? searchScore(said, [tg.post.content.split("\n")[0].slice(0, 120)], `${tg.post.platform} ${tg.post.content.slice(0, 300)}`)
          : tg.kind === "block" ? searchScore(said, [tg.block.title], tg.block.body) : 0,
    })).filter((x) => x.score >= MATCH).sort((x, y) => y.score - x.score);
    if (scored.length) return ask(scored.map((x) => x.tg));
  }
  return ask(all);
}

const targetName = (tg: Target): string =>
  tg.kind === "page" ? tg.page.title : tg.kind === "post" ? `the ${tg.post.platform} post` : tg.kind === "block" ? `"${tg.block.title}" on the Live Page` : "your Live Page";

/* ── undo ─────────────────────────────────────────────────────────────────── */

/**
 * "UNDO THAT" FOR A POST OR THE WEBSITE (undo_edit): the last change of the hour made by edit_content to a social post's
 * words or by edit_website to the website draft, read from the record of changes (G3.14c; its in-memory copy is deleted)
 * and put back through its store as that line's undo. A page's or a Live Page block's change is undone by its number on
 * the record of changes (answer_changes), the same way.
 */
const UNDO_MS = 60 * 60_000;
const UNDONE_BY_UNDO_EDIT: Array<{ kind: string; op: string }> = [{ kind: "social_post", op: "rewrite" }, { kind: "website", op: "edit" }];

/* ── edit ─────────────────────────────────────────────────────────────────── */

export type EditContentArgs = ContentRef & {
  instruction?: string; mediaId?: number | string;
  /** A page's look and its photos by #id, on an account the new design is on (pageLook.ts, the owner's word 10-11 night). */
  look?: string; mediaIds?: Array<number | string>;
  /** A page's own colour, "#rrggbb", from his words or his own brochure. */
  accent?: string;
};

/** The section types the model may rewrite. The rest carry facts (prices, times, stats) and are locked. */
const REWRITABLE = new Set(["rich_text", "faq", "cta_banner", "feature_grid", "services_list"]);

type LockedPlaceholder = { type: string; locked: true; index: number; heading?: string };

/**
 * "Rewrite the intro", "make it shorter", "add a section about pricing", "remove the old
 * pricing block", "change the headline". The thing, the instruction, the model on the
 * words in play only, the guard, the write, the before-and-after.
 */
export async function execEditContent(biz: Biz, userId: number, args: EditContentArgs = {}): Promise<string> {
  // A note for Claude alone, said after the answer and never on a card (the page's photos, below).
  const told = { pointer: "" };
  const out = await editContentOnce(biz, userId, args, told);
  return told.pointer ? `${out}\n\n${told.pointer}` : out;
}

async function editContentOnce(biz: Biz, userId: number, args: EditContentArgs, told: { pointer: string }): Promise<string> {
  const instruction = (args.instruction ?? "").trim();
  // A look or photos for a page may come with no change to its words.
  const dressing = !!lookNamed(args.look) || (Array.isArray(args.mediaIds) && args.mediaIds.length > 0) || !!hexColour(args.accent);
  if (!instruction && !dressing) return `Nothing was changed.\n\n${forClaude("edit_content needs instruction: the change he asked for, in his words.")}`;
  const found = await resolveContent(biz, args, "edit_content");
  if (!found.ok) return found.ask;
  const tg = found.target;
  if (dressing && tg.kind !== "page") return `A look, a colour and photos are for a hosted page; ${targetName(tg)} is not one. Nothing was changed.`;
  // THE PAGE AS ITS TYPES (pages.ts pageView): its sections, its look and its colour, each its own fact.
  const view = tg.kind === "page" ? pageView(tg.page) : null;
  // A DRAFT PAGE MADE BEFORE THE NEW DESIGN TAKES IT WHEN IT IS CHANGED (the realtor's turn, 10-12: "redo the website ...
  // using the brochure" changed only the words of an old draft, which kept its old look). The look named, else the
  // default; its key figures, when the page has them, lead (micrositePublic.ts). A PUBLISHED page keeps the look it
  // went out in; only a look he names changes it.
  const newLook = tg.kind === "page" && tg.page.status !== "published" && !view!.look;
  // THE LOOK AND THE PHOTOS FIRST: the words, when he asked for a change to them too, are rewritten on the page as it is
  // after, and everything is written together, so a rewrite that fails saves nothing, as its reply says.
  let dressedLines: string[] = [];
  let dressedRows: Array<{ field: string; line: string }> = [];
  let heldLook: Record<string, unknown> | null = null;
  if ((dressing || newLook) && tg.kind === "page") {
    const p = tg.page;
    // LIVE, AS A LABEL (the owner's PLAN 11-02 step 5): a page public before and after this edit is said "Live now", given by "sent".
    if (p.status === "published") (await import("./_core/judgmentLabels")).labelJudgment("sent", "page", [p.id], [p.title]);
    const dressed = await pageWithLook(biz.id, view!, { look: lookNamed(args.look) ?? (newLook ? DEFAULT_TEMPLATE : undefined), mediaIds: args.mediaIds, accent: args.accent });
    dressedLines = dressed.lines;
    dressedRows = dressed.rows;
    // NO PHOTOS ON IT: how his own photos get there, for Claude (the desk, 10-12): photos inside a file he sent (a
    // brochure PDF) are pulled out by code in the sandbox, and each image the code writes is kept as his photo with its
    // #id (sandboxPdfFiled.ts); then this tool with mediaIds puts them on the page. Facts, not a script.
    const hasPhotos = dressed.sections.some((x) => x.type === "gallery" && Array.isArray(x.photos) && x.photos.length > 0);
    if (!hasPhotos && !(Array.isArray(args.mediaIds) && args.mediaIds.length)) told.pointer = forClaude("this page has no photos of his on it. His photos already in his library go on with edit_content and mediaIds (their #ids). Photos inside a file he sent, such as a brochure PDF, can be pulled out with code in the sandbox: each image the code writes is kept as his own photo, its #id on the card under your reply, and then go on with mediaIds.");
    if (dressed.changed) {
      // A draft moving to the new design does not carry an old palette choice over (the desk, 10-12: the realtor's
      // purple in place of his maroon): his brand colour leads.
      heldLook = { ...dressed.patch, ...(newLook ? { paletteKey: BRAND_PALETTE_KEY } : {}) };
      view!.sections = dressed.sections;
      view!.look = dressed.look;
      view!.accent = dressed.accent;
    }
    if (!instruction) {
      const state = p.status === "published" ? `Live now at ${pageUrl(p)}.` : "Still a draft; nothing is public.";
      let changeId: number | null = null;
      if (heldLook) {
        const w = await changePage(biz.id, p.id, heldLook, { op: "dress", said: args.look ? String(args.look) : undefined });
        if (!w.ok) return w.refused;
        changeId = w.changeId;
      }
      const lines = [`**${heldLook ? "Changed" : "Nothing changed on"} ${p.title}.** ${state}`, ...dressedLines];
      if (heldLook) addTurnCard({
        kind: "diff", title: p.title, subtitle: state, changes: dressedRows.map((x) => ({ field: x.field, after: x.line })),
        // ITS OWN LINK, DRAFT OR LIVE (tracker 21-25 W4; siteLinks.ts linksOf): never the Library in its place.
        links: await pageLinks(biz.id, p.id),
        note: "It can be undone.", agent: "microsites",
      } as DiffCard);
      return [...lines, ...(changeId ? ["", forClaude(pageUndoNote(changeId))] : [])].join("\n");
    }
  }
  if (tg.kind === "livepage") return `The Live Page is made of dated blocks. Nothing was changed.\n\n${forClaude('edit_content with kind "block" and the block\'s id changes one block; publish_to_site adds a new one.')}`;

  // The photo, when Claude named one of his by its #id (New feature 23; no words pick it).
  let photoUrl: string | null = null;
  let photoNote = "";
  const namedPhoto = args.mediaId != null && String(args.mediaId).trim() !== "";
  if (namedPhoto) {
    const hit = await ownMediaById(biz.id, args.mediaId);
    // A page is public: the photo's public copy (photoPublic.ts), made now the first time; said when there can be none.
    const pub = hit ? await (await import("./photoPublic")).publicUrlFor(biz.id, hit as never) : null;
    if (pub && "url" in pub) photoUrl = pub.url;
    else if (hit && pub) photoNote = `Photo #${hit.id} cannot go on a public page: ${pub.why}.`;
    else photoNote = `There is no photo #${String(args.mediaId).replace(/^#/, "")} in your library; upload it under Knowledge, or pass the id of one of your photos.`; // parse-only: the # in front of an id
  }

  const changes: DiffCard["changes"] = [];
  const kept: string[] = [];
  let title = targetName(tg);
  let link: DiffCard["links"] = [];
  let stateLine = "";
  // The line on the record of changes a page's or a block's edit made: its undo is that line's (answer_changes).
  let changeId: number | null = null;
  let pageId: number | null = null;

  if (tg.kind === "post") {
    let draft: Record<string, unknown>;
    try { draft = await rewriteWords(biz, "a social post caption", tg.post.content, instruction, { content: "the whole caption" }); }
    catch (e) { return `I could not write that change; nothing was saved. The error: ${(e as Error)?.message ?? String(e)}`; }
    const next = typeof draft.content === "string" ? draft.content.trim() : "";
    if (!next) return `I could not write that change; nothing was saved. The error: the AI's answer held no caption (${JSON.stringify(draft).slice(0, 200)}).`;
    // THROUGH THE POST'S STORE (G3.14c): its words logged as a change, the picture it replaces kept on that line, so
    // "undo that" (undo_edit, answer_changes) puts both back.
    const w = await writePost(biz.id, tg.post.id, { content: next, ...(photoUrl ? { imageUrl: photoUrl, imagePending: false } : {}) }, {
      op: "rewrite", said: instruction, ...(photoUrl ? { undoState: { imageUrl: tg.post.imageUrl ?? null } } : {}),
    });
    changeId = w.changeId;
    changes.push({ field: "Caption", before: tg.post.content, after: next });
    if (photoUrl) changes.push({ field: "Picture", after: "one of your own photos" });
    stateLine = tg.post.status === "queued" ? "Still queued to post, with the new words." : "Still a draft; nothing is posted.";
    link = [{ label: "See the post", link: "/app/library/posts" }];
  } else if (tg.kind === "block") {
    let draft: Record<string, unknown>;
    try { draft = await rewriteWords(biz, "a short block on the business's public page", `${tg.block.title}\n\n${tg.block.body}`, instruction, { title: "the heading", body: "the text" }); }
    catch (e) { return `I could not write that change; nothing was saved. The error: ${(e as Error)?.message ?? String(e)}`; }
    const nextTitle = typeof draft.title === "string" ? draft.title.trim() : "";
    const nextBody = typeof draft.body === "string" ? draft.body.trim() : "";
    // The model returns the whole block; an answer missing either part is an error, never the old text saved as new.
    if (!nextTitle || !nextBody) return `I could not write that change; nothing was saved. The error: the AI's answer held no ${!nextTitle ? "heading" : "text"} (${JSON.stringify(draft).slice(0, 200)}).`;
    if (nextTitle === tg.block.title && nextBody === tg.block.body) return `Nothing on **${title}** changed for "${instruction}"; nothing was saved.`;
    const current = await liveBlocks(biz.id);
    const w = await saveLiveBlocks(biz.id, current.map((b) => (b.id === tg.block.id ? { ...b, title: nextTitle, body: nextBody } : b)), { said: instruction });
    changeId = w.ok ? w.changeId : null;
    if (nextTitle !== tg.block.title) changes.push({ field: "Heading", before: tg.block.title, after: nextTitle });
    if (nextBody !== tg.block.body) changes.push({ field: "Text", before: tg.block.body, after: nextBody });
    stateLine = "Live on your page now.";
    link = [{ label: "Open your Live Page", url: livePageUrl(biz) }];
  } else {
    const p = tg.page;
    const sections = view!.sections;
    const open: Array<MicrositeSection | LockedPlaceholder> = sections.map((s, i) => (REWRITABLE.has(s.type) ? s : { type: s.type, locked: true as const, index: i, heading: (s as { heading?: string }).heading }));
    let draft: Record<string, unknown>;
    try { draft = await rewritePage(biz, p, open, instruction); }
    catch (e) { return `I could not write that change; nothing was saved. The error: ${(e as Error)?.message ?? String(e)}`; }
    const patch: Record<string, unknown> = {};
    const fields: Array<["heroHeadline" | "heroSubhead" | "ctaText" | "metaDescription" | "title", string]> = [
      ["title", "Name"], ["heroHeadline", "Headline"], ["heroSubhead", "Supporting line"], ["ctaText", "Button"], ["metaDescription", "Search description"],
    ];
    for (const [k, label] of fields) {
      const v = draft[k];
      if (typeof v !== "string") continue;
      const next = v.trim();
      const cur = (p[k] ?? "") as string;
      if (!next || next === cur) continue;
      patch[k] = next;
      changes.push({ field: label, before: cur || undefined, after: next });
    }
    if (Array.isArray(draft.sections)) {
      // Locked sections come back as placeholders and are re-inserted from the page as
      // it was. Everything else is coerced to a real section or dropped.
      const rebuilt: MicrositeSection[] = [];
      let dropped = 0;
      for (const raw of draft.sections as unknown[]) {
        const o = raw as Record<string, unknown>;
        if (o && o.locked === true && typeof o.index === "number" && sections[o.index]) { rebuilt.push(sections[o.index]); continue; }
        const s = coerceSection(raw);
        if (!s) { dropped += 1; continue; }
        rebuilt.push(s);
      }
      // Every locked section survives even if the model forgot to echo its placeholder.
      for (let i = 0; i < sections.length; i++) {
        const s = sections[i];
        if (!REWRITABLE.has(s.type) && !rebuilt.includes(s)) rebuilt.splice(Math.min(i, rebuilt.length), 0, s); // parse-only: membership of our own section objects
      }
      const beforeTxt = sections.map(sectionText).join("\n");
      const afterTxt = rebuilt.map(sectionText).join("\n");
      if (afterTxt !== beforeTxt) {
        patch.sections = rebuilt;
        const beforeHeads = sections.map((s) => (s as { heading?: string }).heading ?? s.type);
        const afterHeads = rebuilt.map((s) => (s as { heading?: string }).heading ?? s.type);
        const added = afterHeads.filter((h) => !beforeHeads.includes(h)); // parse-only: comparing two lists of our own section headings
        const removed = beforeHeads.filter((h) => !afterHeads.includes(h)); // parse-only: comparing two lists of our own section headings
        const rewritten = rebuilt.filter((s, i) => sections[i] && sectionText(sections[i]) !== sectionText(s) && beforeHeads.includes((s as { heading?: string }).heading ?? s.type)).map((s) => (s as { heading?: string }).heading ?? s.type); // parse-only: comparing two lists of our own section headings
        if (added.length) changes.push({ field: "Added", after: added.join(", ") });
        if (removed.length) changes.push({ field: "Removed", after: removed.join(", ") });
        if (rewritten.length) changes.push({ field: "Rewritten", after: rewritten.join(", ") });
        if (!added.length && !removed.length && !rewritten.length) changes.push({ field: "Sections", after: `${rebuilt.length} sections, reworded` });
      }
      if (dropped) kept.push(`${dropped} section${dropped === 1 ? "" : "s"} the rewrite returned in a shape the page cannot show`);
    }
    // The look or the photos, held above, go with the words (or alone, when the words had nothing to change): the
    // sections rewritten were the dressed ones, so a rewrite's own sections win and the look and colour join them.
    const wordsChanged = Object.keys(patch).length > 0;
    if (heldLook) for (const [k, v] of Object.entries(heldLook)) if (!(k in patch)) patch[k] = v;
    // Only the look or the photos changed: the words had nothing to change.
    if (heldLook && !wordsChanged) {
      const w = await changePage(biz.id, p.id, patch, { op: "dress", said: instruction });
      if (!w.ok) return w.refused;
      return [`**Changed ${p.title}.** ${p.status === "published" ? `Live now at ${pageUrl(p)}.` : "Still a draft; nothing is public."}`, ...dressedLines, `Its words did not need to change for "${instruction}".`, "", forClaude(pageUndoNote(w.changeId))].join("\n");
    }
    if (!Object.keys(patch).length) {
      return kept.length
        ? `I did not change **${p.title}**; nothing was saved. The error: the rewrite returned ${kept.join(", ")}.`
        : `Nothing on **${p.title}** needed to change for "${instruction}". Nothing was saved.\n\n${forClaude("if that is not what he meant, edit_content with the same target and a plainer instruction tries again.")}`;
    }
    const w = await changePage(biz.id, p.id, patch, { op: "rewrite", said: instruction });
    if (!w.ok) return w.refused;
    changeId = w.changeId;
    title = (patch.title as string) ?? p.title;
    stateLine = p.status === "published" ? `Live now at ${pageUrl(p)}.` : "Still a draft; nothing is public.";
    link = await pageLinks(biz.id, p.id);
    pageId = p.id;
    if (photoUrl || namedPhoto) photoNote = photoNote || "Pages draw their pictures from your brand photos under Knowledge; a photo there joins this page's gallery on its own.";
  }

  // A post's edit is noted in his history (a post is not on a store yet); a page's and a block's are their change lines.
  if (tg.kind === "post") {
    await insertActivityLog({
      businessId: biz.id, actorType: "human", actorId: userId,
      action: "content_edited", details: `post #${tg.post.id} "${title}": ${changes.map((c) => c.field).join(", ")}, "${instruction}"`,
    } as never).catch((e) => backgroundWriteFailed("the activity log line (content_edited)", e));
  }
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "system",
    content: `✏️ Changed ${title}: ${changes.map((c) => c.field.toLowerCase()).join(", ")}.`,
    metadata: { link: "/app/library", cta: "See it" },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

  const card: DiffCard = {
    kind: "diff",
    title,
    subtitle: stateLine,
    changes,
    links: link,
    note: [
      tg.kind === "post" ? "It can be undone within the hour." : "It can be undone.",
      kept.length ? `Left out: ${kept.join(", ")}.` : "",
      ...dressedLines,
      photoNote,
    ].filter(Boolean).join(" "),
    agent: tg.kind === "post" ? "social" : "microsites",
  };
  addTurnCard(card);
  // WHAT CHANGED, PART BY PART, AND ITS LINKS, AS DATA (tracker 21-25 W3, W4): the answer printed by code from the change rows.
  const links = pageId != null ? await (await import("./siteLinks")).linksOf(biz.id, "page", pageId) : null;
  return resultText([
    `**Changed ${title}.** ${stateLine}`,
    ...changes.map((c) => `- ${c.field}: ${c.before ? `${c.before} → ` : ""}${c.after}`),
    ...(links?.draft ? [`Open the draft: ${links.draft}`] : links?.live ? [`Open the page: ${links.live}`] : []),
    "",
    card.note!,
  ].join("\n"), { changed: changes.length > 0, parts: changes.map((c) => ({ part: c.field, before: c.before ?? null, after: c.after })), ...(links ? { links } : {}), ...(changeId ? { changeId } : {}) },
    tg.kind === "post" ? [{ job: "undo_edit" }] : changeId ? [{ job: "answer_changes", args: { answer: "undo", change: String(changeId) } }] : []);
}

/** A page's own links for its card (siteLinks.ts linksOf): the draft for him signed in, or the live page. */
async function pageLinks(businessId: number, id: number): Promise<Array<{ label: string; url: string }>> {
  const l = await (await import("./siteLinks")).linksOf(businessId, "page", id);
  return [...(l.draft ? [{ label: "Open the draft", url: l.draft }] : []), ...(l.live ? [{ label: "Open the page", url: l.live }] : [])];
}

/** The model on a short piece of text: the whole thing back, as the fields named. Throws the direct error. */
async function rewriteWords(biz: Biz, whatItIs: string, current: string, instruction: string, fields: Record<string, string>): Promise<Record<string, unknown>> {
  const prompt = `This is ${whatItIs} for ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}.

CURRENT:
${current}

THE OWNER'S INSTRUCTION: "${instruction}"

Apply the instruction and nothing else. Keep every fact, name, figure and address that is there unless the instruction says to change it. Add no price, percentage, discount, "free" or date the owner did not state. Keep the owner's tone.

Return STRICT JSON only with these keys: ${Object.entries(fields).map(([k, d]) => `"${k}" (${d})`).join(", ")}.`;
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are a careful copy editor. You change only what you are told to change. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  return draftObject(resp);
}

/** The model's JSON object, or the direct error: no text, or text that is not an object. */
function draftObject(resp: { choices: Array<{ message?: { content?: unknown }; finish_reason?: string | null }> }): Record<string, unknown> {
  const raw = String(resp.choices[0]?.message?.content ?? "").trim();
  if (!raw) throw new Error(`the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"})`);
  const obj = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!obj) throw new Error(`the AI's answer was not the JSON asked for (${raw.slice(0, 200)})`);
  return obj;
}

/** The model on a page: the frame and the open sections back; locked ones echoed as placeholders. */
async function rewritePage(biz: Biz, p: PageRow, open: Array<MicrositeSection | LockedPlaceholder>, instruction: string): Promise<Record<string, unknown>> {
  const prompt = `This is a hosted ${pageWord(p)} for ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}, as JSON.

CURRENT PAGE:
${JSON.stringify({ title: p.title, heroHeadline: p.heroHeadline, heroSubhead: p.heroSubhead, ctaText: p.ctaText, metaDescription: p.metaDescription, sections: open }, null, 1)}

THE OWNER'S INSTRUCTION: "${instruction}"

Apply the instruction and nothing else:
- Change only the fields and sections the instruction touches. Copy every other field back exactly as it is.
- A section marked "locked": true carries facts you may not rewrite. Return it EXACTLY as given ({"type":..., "locked": true, "index": N}).
- To add a section, add {"type":"rich_text","heading":"...","body":"..."} where it belongs. To remove one, leave it out.
- Keep every fact, name, figure and address unless the instruction says to change it. Add no price, percentage, discount, "free" or date the owner did not state.
- Keep the owner's tone. Headlines stay short.

Return STRICT JSON only: {"title":"...","heroHeadline":"...","heroSubhead":"...","ctaText":"...","metaDescription":"...","sections":[...]}.`;
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are a careful web copy editor. You change only what you are told to change and you never invent facts. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  return draftObject(resp);
}

/** The last change of the hour to a post's words (edit_content) or to the website draft (edit_website), put back. */
export async function execUndoEdit(biz: Biz, userId: number): Promise<string> {
  const { lastChangeOf, undoEntityChange } = await import("./entities/store");
  const last = await lastChangeOf(biz.id, UNDONE_BY_UNDO_EDIT, new Date(Date.now() - UNDO_MS));
  if (!last) return `There is no post or website edit of the last hour to undo.\n\n${forClaude("a page's or a Live Page block's change is undone by its change number: answer_changes with answer undo and that change.")}`;
  const said = (await undoEntityChange(biz.id, last)) ?? "That change could not be put back. Nothing was changed.";
  await insertActivityLog({ businessId: biz.id, actorType: "human", actorId: userId, action: "content_edit_undone", details: `${last.kind} #${last.recordId}: change #${last.id} put back` } as never).catch((e) => backgroundWriteFailed("the activity log line (content_edit_undone)", e));
  return said;
}

/* ── fix it everywhere ────────────────────────────────────────────────────── */

export type ReplaceArgs = { from?: string; to?: string };

const digitsOf = (s: string) => s.replace(/\D/g, ""); // parse-only: the digits of a number

/**
 * "My phone number changed, fix it everywhere." Exact replacement, no model. A phone
 * number is matched by its digits whatever the punctuation (a format check, regex, built
 * from the digits themselves); any other text is matched as written, then case-blind.
 */
export async function execReplaceEverywhere(biz: Biz, userId: number, args: ReplaceArgs = {}, said = ""): Promise<string> {
  const from = (args.from ?? "").trim();
  const to = (args.to ?? "").trim();
  if (!from || !to) return `Nothing was changed.\n\n${forClaude("replace_everywhere needs from (the old text, exactly as hosted) and to (the new text).")}`;
  const phoneLike = digitsOf(from).length >= 7 && digitsOf(from).length === from.replace(/[\s().+-]/g, "").length; // parse-only: the digits of a phone number
  const matcher: RegExp = phoneLike
    ? new RegExp(`(?:\\+?1[\\s().-]*)?${digitsOf(from).split("").join("[\\s().-]*")}`, "g") // parse-only: a phone number's digits, for the literal replace Claude asked for
    : new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"); // parse-only: escaping the literal text Claude asked to replace
  const swap = (s: string): { out: string; n: number } => {
    let n = 0;
    let out = s.replace(matcher, () => { n += 1; return to; });
    if (!n && !phoneLike) {
      const ci = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"); // parse-only: escaping the literal text Claude asked to replace
      out = s.replace(ci, () => { n += 1; return to; });
    }
    return { out, n };
  };
  const walk = (v: unknown, tally: { n: number }): unknown => {
    if (typeof v === "string") { const r = swap(v); tally.n += r.n; return r.out; }
    if (Array.isArray(v)) return v.map((x) => walk(x, tally));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, tally)]));
    return v;
  };

  const rows: ListCard["rows"] = [];
  let total = 0;
  const { pages, posts, blocks } = await candidatesFor(biz);
  // Every page and the Live Page through their stores, one line each on the record of changes, under this call's key:
  // "undo" of any one of them puts back every one this replace changed (store.ts changeKeyFor).
  for (const p of pages) {
    const tally = { n: 0 };
    const patch: Record<string, unknown> = {};
    for (const k of ["title", "heroHeadline", "heroSubhead", "ctaText", "metaDescription"] as const) {
      const v = p[k];
      if (typeof v !== "string") continue;
      const r = swap(v);
      if (r.n) { patch[k] = r.out; tally.n += r.n; }
    }
    const sections = walk(pageView(p).sections, tally);
    if (tally.n) {
      if (!sameValue(sections, pageView(p).sections)) patch.sections = sections;
      const w = await changePage(biz.id, p.id, patch, { op: "replace", said });
      if (!w.ok) { rows.push({ name: p.title, meta: "not changed", right: "0" }); continue; }
      rows.push({ name: p.title, meta: `${pageWord(p)} · ${pageState(p).toLowerCase()}`, right: `${tally.n}` });
      total += tally.n;
    }
  }
  const current = await liveBlocks(biz.id);
  let blockN = 0;
  const nextBlocks = current.map((b) => { const tally = { n: 0 }; const nb = walk(b, tally) as LivePageBlock; blockN += tally.n; return nb; });
  if (blockN) { await saveLiveBlocks(biz.id, nextBlocks, { op: "replace", said }); rows.push({ name: "Your Live Page", meta: `${blocks.length} block${blocks.length === 1 ? "" : "s"}`, right: `${blockN}` }); total += blockN; }
  for (const p of posts.filter((x) => x.status === "draft" || x.status === "queued")) {
    const r = swap(p.content);
    if (r.n) { await writePost(biz.id, p.id, { content: r.out }, { op: "replace", said }); rows.push({ name: `${p.platform} post`, meta: p.status, right: `${r.n}` }); total += r.n; }
  }
  // THE WEBSITE THIS APP HOSTS FOR HIM (the test lane's H1, 10-12: "555-0100 is not on any hosted page" while his site
  // said "Call us at 555-0100"). Its draft is changed (made from the live site when he has no draft); the live site is
  // changed only when he publishes the draft (publish_content with kind website), so what is live is held for his yes, and said.
  const site = readStore(biz as never);
  const siteBase = site.draft ?? site.live ?? null; // rule4-ok: a new draft starts as a copy of the live site, by design (above)
  let siteHeld = 0;
  let siteDraftChanged = false;
  if (siteBase) {
    const tally = { n: 0 };
    const nextSite = walk(siteBase, tally) as SiteContent;
    if (tally.n) {
      await saveDraft(biz as never, nextSite, null, { op: "replace", said });
      siteDraftChanged = true;
      if (site.live) { const live = { n: 0 }; walk(site.live, live); siteHeld = live.n; }
      rows.push({ name: "Your website (its draft)", meta: siteHeld ? "the live site keeps the old words until you publish" : "draft", right: `${tally.n}` });
      total += tally.n;
    }
  }
  let profileNote = "";
  if (phoneLike && biz.phone && digitsOf(biz.phone).endsWith(digitsOf(from).slice(-7))) {
    const kept = await updateBusiness(biz.id, { phone: to } as never).then(() => true, (e: unknown) => {
      console.error(`[content] biz=${biz.id} the profile's phone was not saved: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return false;
    });
    profileNote = kept
      ? ` Your profile's phone is now ${to} too, so every new page and reply uses it.`
      : ` Your profile's phone was not saved just now and still reads ${biz.phone}; ask me again in a moment to change it there too.`;
  }
  await insertActivityLog({ businessId: biz.id, actorType: "human", actorId: userId, action: "content_replaced", details: `"${from}" → "${to}" in ${total} place${total === 1 ? "" : "s"}` } as never).catch((e) => backgroundWriteFailed("the activity log line (content_replaced)", e));
  if (!total) return `"${from}" is not on any hosted page, block or draft post.${profileNote}`;
  const card: ListCard = {
    kind: "list", title: `"${from}" → "${to}", ${total} place${total === 1 ? "" : "s"}`,
    rows, total: rows.length, rightLabel: "changed",
    links: [{ label: "See your pages", link: "/app/library/pages" }],
    note: "Published pages changed live; drafts stayed drafts; the website hosted here changes in its draft. A website hosted elsewhere is not among these: it cannot be edited from here.",
    agent: "microsites",
  };
  addTurnCard(card);
  // The live page is said whenever the draft changed under it, not only when the old words are still on it (the test
  // lane on H1: a second replace on the draft said nothing, while the live page still held the first one's old words).
  const liveSaid = siteHeld
    ? `Your website's live page still says "${from}" in ${siteHeld} place${siteHeld === 1 ? "" : "s"} until you publish the draft; nothing on it changed yet.`
    : siteDraftChanged && site.live
      ? `Your website's live page still has its old words, not "${to}": it changes when you publish the draft.`
      : "";
  const heldLine = liveSaid ? `${liveSaid}\n\n${forClaude("publish_content with kind website puts the draft live, on his yes.")}` : "";
  return [`**"${from}" → "${to}" in ${total} place${total === 1 ? "" : "s"}.**${profileNote}`, ...rows.map((r) => `- ${r.name}: ${r.right}`), "", card.note!, ...(heldLine ? ["", heldLine] : [])].join("\n");
}

/* ── down, and up ─────────────────────────────────────────────────────────── */

export async function execUnpublishContent(biz: Biz, userId: number, args: ContentRef = {}): Promise<string> {
  const found = await resolveContent(biz, args, "unpublish_content");
  if (!found.ok) return found.ask;
  const tg = found.target;
  if (tg.kind === "livepage") return `The Live Page is your hosted front door; it stays. Name a block on it to take that block down.`;
  if (tg.kind === "post") {
    if (tg.post.status === "queued") { await writePost(biz.id, tg.post.id, { status: "draft", scheduledAt: null }, { op: "hold" }); return `Held. The ${tg.post.platform} post is back to a draft and will not go out.`; }
    if (tg.post.status === "posted") return `That ${tg.post.platform} post has already gone out; take it down on ${tg.post.platform} itself.`;
    return `The ${tg.post.platform} post is a draft; nothing is out.`;
  }
  if (tg.kind === "block") {
    const w = await removeLivePageBlock(biz.id, tg.block.id);
    return `Taken down. "${tg.block.title}" is off your Live Page.\n\n${forClaude(pageUndoNote(w.changeId))}`;
  }
  const p = tg.page;
  // resolver-ok: a page's state said in lower case for display
  if (p.status !== "published") return `**${p.title}** is not public; it is ${pageState(p).toLowerCase()}.`;
  const down = await unpublishPage(biz.id, p.id);
  if (!down.ok) return down.refused;
  await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "system", content: `⬇️ Took ${p.title} down. ${pageUrl(p)} no longer answers.`, metadata: { link: "/app/library/pages" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return `**Taken down.** ${p.title} is a draft again and ${pageUrl(p)} no longer answers.\n\n${forClaude(`publish_content with kind "page" and id ${p.id} puts it back up.`)}`;
}

export type PublishContentArgs = ContentRef & { when?: string };

/**
 * "Publish it", "put the January page up", "schedule that one for Tuesday". A page goes
 * public now, or at the time said, through the same scheduler a queued post rides. A post
 * goes through post_social, which is the same door with the same time words.
 */
export async function execPublishContent(biz: Biz, userId: number, args: PublishContentArgs = {}, said = ""): Promise<string> {
  const found = await resolveContent(biz, args, "publish_content");
  if (!found.ok) return found.ask;
  const tg = found.target;
  if (tg.kind === "post") {
    // The post found is the one that goes: post_social is handed its own words and platform.
    if (tg.post.status === "queued") return `The ${tg.post.platform} post is already queued to go out${tg.post.scheduledAt ? ` ${formatInZone(tg.post.scheduledAt, biz.timezone ?? undefined)}` : ""}.`;
    if (tg.post.status === "posted") { (await import("./_core/judgmentLabels")).labelJudgment("sent", "social_post", [tg.post.id]); return `That ${tg.post.platform} post has already gone out.`; }
    return execPostSocial(biz, userId, { postId: tg.post.id, when: args.when });
  }
  if (tg.kind === "livepage" || tg.kind === "block") return `The Live Page and its blocks are public the moment they exist. Nothing was published.\n\n${forClaude("publish_to_site adds a block to the Live Page.")}`;
  const p = tg.page;
  if (args.when?.trim()) {
    const at = resolveDueAt(args.when, biz.timezone);
    if (!at) return `Nothing was scheduled: the day and time to publish it could not be understood.\n\n${forClaude(`when came as "${args.when.slice(0, 80)}". Pass the day and time in his zone like 2026-10-13T09:00 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day and time, ask him. Then call publish_content again now with the same arguments and that when.`)}`;
    if (at.getTime() < Date.now() - 60_000) return `"${args.when}" reads as ${formatInZone(at, biz.timezone ?? undefined)}, which has passed.`;
    if (p.status === "published") { (await import("./_core/judgmentLabels")).labelJudgment("sent", "page", [p.id], [p.title]); return `**${p.title}** is already public at ${pageUrl(p)}.`; }
    const whenWord = formatInZone(at, biz.timezone ?? undefined);
    await createTask(biz.id, {
      title: `Publish: ${p.title}`.slice(0, 512), description: null, platform: null, assignedTo: null, instructions: null,
      dueAt: at, status: "pending", ...scheduledValues({ action: "publish_content", args: { kind: "page", id: p.id, what: p.title } }),
    });
    await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "system", content: `🗓️ ${p.title} goes public ${whenWord}.`, metadata: { link: "/app/library/pages" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return `**Scheduled.** ${p.title} goes public ${whenWord} at ${pageUrl(p)}.\n\n${forClaude(`unpublish_content with kind "page" and id ${p.id} stops it before then.`)}`;
  }
  if (p.status === "published") { (await import("./_core/judgmentLabels")).labelJudgment("sent", "page", [p.id], [p.title]); return `**${p.title}** is already public at ${pageUrl(p)}.`; }
  // Held for his yes before it got here (rule 6: publish_content's band); the publish is its own door and its own line.
  const up = await publishPage(biz.id, p.id, { said });
  if (!up.ok) return up.refused;
  await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "system", content: `🌐 ${p.title} is public at ${pageUrl(p)}.`, metadata: { link: "/app/library/pages" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const card: DiffCard = {
    kind: "diff", title: p.title, subtitle: `${pageWord(p)} · published`, status: { label: "Published", tone: "good" }, changes: [{ field: "Public at", after: pageUrl(p) }],
    links: [{ label: "Open the page", url: pageUrl(p), primary: true }], agent: "microsites",
  };
  addTurnCard(card);
  // POSTED, PUBLISHED, LIVE, AS A LABEL (the owner's PLAN 11-02 step 5): what is now public is said so by the label "sent".
  (await import("./_core/judgmentLabels")).labelJudgment("sent", "page", [p.id], [p.title]);
  return `**${p.title} is public** at ${pageUrl(p)}.\n\n${forClaude(`unpublish_content with kind "page" and id ${p.id} makes it a draft again.`)}`;
}

/* ── what does it say ─────────────────────────────────────────────────────── */
