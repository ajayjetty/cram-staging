/**
 * WHAT IS HOSTED, AND WHAT EACH THING SAYS (was content_status; the horizontal record tools rebuilt, 10-18). Named views run
 * by query_records:
 *  - page, view hosted: everything hosted with its state: his website (always public), his pages (landing pages, blog posts,
 *    FAQ pages), the blocks on his Live Page, his social posts; narrowed by a kind, and by the page contract's own typed
 *    filters (its kind, look, state, a day), found in SQL by the page's store;
 *  - page, view status: one page by its #id: its state, kind, address, when made, published and last changed (and by whom),
 *    how many sections, and how it opens;
 *  - social_post, view status: one post by its #id: its state, when made, when it goes or went out, who made it, its words;
 *  - live_page, view status: his Live Page right now: its address, the profile facts it shows, its headline, every block.
 * The hosted things' words (what a page is, its address, a section's words) live here too, and the page tools that edit and
 * publish (contentWork.ts, real work) read them from here.
 *
 * A read, nothing moves. A read that fails is said, never "none". Shared code: it names no trade.
 */
import { sentenceCut } from "../../../shared/changeLine";
import { z } from "zod";
import type { ListCard } from "../../../shared/cards";
import type { DoorOverlay } from "../../records/doors";
import type { ViewSpec } from "../../records/types";
import { ENV } from "../../_core/env";
import { getActivityLogsByBusinessId, getBusinessById, getSocialPostsByBusiness } from "../../db";
import { pageLastChangedBy, pageRows, pageView } from "../../pages";
import { getLivePage } from "../../livePage";
import { readStore } from "../../siteBuilder";
import { compactHours } from "../../hoursEdit";
import { formatInZone, shownZone } from "../../timezone";
import type { MicrositeSection } from "../../micrositeSections";
import { forClaude } from "../../whichOne";
import { sameValue } from "../../../shared/sameValue";
import { andMore, moreCount, moreLabel } from "../../../shared/moreLine";
import { SOCIAL_POST } from "./socialPost";
import { LIVE_PAGE } from "./page";
import { notDone } from "../../_core/notDone";

type PageRow = Awaited<ReturnType<typeof pageRows>>[number];
type Biz = { id: number; name: string; phone?: string | null; address?: string | null; openingHours?: string[]; timezone?: string | null };

// ── the hosted things' words ─────────────────────────────────────────────────────

/** A platform as he reads it: "Instagram", "Facebook", "Google" (stored lower case). Pure. */
export const platformName = (p: string | null | undefined): string => {
  const k = String(p ?? "").trim();
  return ({ instagram: "Instagram", facebook: "Facebook", google: "Google", linkedin: "LinkedIn", tiktok: "TikTok", x: "X", twitter: "X" } as Record<string, string>)[k.toLowerCase()] ?? (k ? k.charAt(0).toUpperCase() + k.slice(1) : k);
};

/** A day as he reads it, IN HIS ZONE (the test lane's night #24, 10-12: a draft made at 10:25 PM Pacific read the next day). */
const when = (d: Date | string | null | undefined, tz?: string | null): string => {
  const x = d ? new Date(d) : null;
  return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...shownZone(tz) }) : "";
};

/** What a hosted page IS, in the owner's words: a landing page, a blog post, an FAQ page. */
export function pageWord(p: PageRow): string {
  if (p.templateType !== "post") return "landing page";
  const sections = pageView(p).sections;
  return sections.some((s) => s.type === "faq") && sections.filter((s) => s.type === "rich_text").length === 0 ? "FAQ page" : "blog post";
}

export const pageState = (p: { status: string }): string => (p.status === "published" ? "Published" : "Draft");
export const pageUrl = (p: { slug: string }): string => `${ENV.appUrl}/s/${p.slug}`;
/** His site's home address (0174: /<siteSlug>, sitePublic.ts), never his account number. */
export const livePageUrl = (biz: { id: number; siteSlug?: string | null }): string => {
  if (!biz.siteSlug) throw new Error(`business #${biz.id} has no site address on file`);
  return `${ENV.appUrl}/${biz.siteSlug}`;
};

/** A section's words, for reading and for matching. */
export function sectionText(s: MicrositeSection): string {
  switch (s.type) {
    case "rich_text": return `${s.heading}\n${s.body}`;
    case "faq": return `${s.heading ?? ""}\n${s.items.map((i) => `${i.q}\n${i.a}`).join("\n")}`;
    case "cta_banner": return `${s.heading}\n${s.body ?? ""}\n${s.ctaText ?? ""}`;
    case "feature_grid": return `${s.heading}\n${s.items.map((i) => `${i.title}\n${i.description ?? ""}`).join("\n")}`;
    case "services_list": return `${s.heading}\n${s.items.map((i) => `${i.name}\n${i.description ?? ""}\n${i.price ?? ""}`).join("\n")}`;
    case "pricing_tiers": return `${s.heading}\n${s.tiers.map((t) => `${t.name} ${t.price ?? ""} ${t.cadence ?? ""}\n${t.features.join("\n")}`).join("\n")}`;
    case "stats": return `${s.heading ?? ""}\n${s.stats.map((x) => `${x.value} ${x.label}`).join("\n")}`;
    case "testimonial": return `${s.heading ?? ""}\n${s.quotes.map((q) => `${q.quote}\n${q.attribution ?? ""}`).join("\n")}`;
    case "schedule": return `${s.heading}\n${s.events.map((e) => `${e.name} ${e.when}\n${e.description ?? ""}`).join("\n")}`;
    case "gallery": return s.heading ?? "";
    case "map_hours": return `${s.heading ?? ""}\n${s.note ?? ""}`;
    default: return "";
  }
}

/** Where the business's website stands (New feature 17), in one plain line. */
function siteState(biz: unknown): string {
  const store = readStore(biz as never);
  const waiting = !!store.draft && !sameValue(store.draft, store.live);
  // WHO WROTE THE WORDS IS NOT ON FILE (1gb, the owner 11-04: "your own words" was said of words Claude wrote): only whether and when.
  const words = store.live ? `published ${String(store.publishedAt ?? "").slice(0, 10)}` : "not published yet";
  return waiting ? `${words}; a draft is waiting, not live yet` : words;
}

/** WHAT THE WEBSITE SAYS, READ BACK (the test lane's H1 1, 10-13): the published words, and a waiting draft's headline. */
function siteWords(biz: unknown): string[] {
  const store = readStore(biz as never);
  const live = store.live;
  if (!live) return [];
  const list = (xs: string[]) => xs.filter(Boolean).map((x) => `"${x}"`).join(", ");
  const sections = list(live.sections.map((x) => x.title));
  const services = list(live.services.map((x) => x.name));
  const draft = store.draft && store.draft.headline !== live.headline ? store.draft.headline : "";
  return [
    `It says, as published: the headline "${live.headline}"${live.tagline ? `, under it "${live.tagline}"` : ""}.`,
    ...(services ? [`What you offer: ${services}.`] : []),
    ...(sections ? [`Sections: ${sections}.`] : []),
    ...(draft ? [`A draft waiting, not live, has the headline "${draft}".`] : []),
  ];
}

/** The website's next move, for Claude: which tool does it. Empty when nothing waits. */
function siteNext(biz: unknown): string {
  const store = readStore(biz as never);
  const waiting = !!store.draft && !sameValue(store.draft, store.live);
  return "";
}

async function bizOf(businessId: number): Promise<Biz> {
  const biz = (await getBusinessById(businessId)) as Biz | null;
  if (!biz) throw new Error("the business could not be read");
  return biz;
}

// ── page: hosted ───────────────────────────────────────────────────────────────────

/** Everything hosted, with its state (the old content_status with nothing named). */
const hosted: ViewSpec = {
  describe: "everything he hosts, with its state: his website, his pages (landing, blog, FAQ), the blocks on his Live Page, his social posts; narrowed by kind, or by the page's own filters",
  one: false, filtered: true,
  form: { kind: z.enum(["page", "blog", "faq", "post", "block"]).optional().describe("Only one kind: page (any page), blog, faq, post (social posts) or block (on the Live Page); every one of that kind is listed.") },
  example: { say: "what's live on my site right now?" },
  run: async (businessId, _row, args, ctx) => {
    const biz = await bizOf(businessId);
    const kind = (args as { kind?: string }).kind;
    const [allPages, posts, blocks] = await Promise.all([pageRows(businessId), getSocialPostsByBusiness(businessId), getLivePage(businessId)]);
    // THE PAGES BY THEIR OWN FACTS (G3.8): query_records' filters narrow the pages in SQL; only those are listed.
    let pages = ctx.only ? allPages.filter((p) => ctx.only!.ids.has(p.id)) : allPages;
    if (kind === "blog") pages = pages.filter((p) => pageWord(p) === "blog post");
    if (kind === "faq") pages = pages.filter((p) => pageWord(p) === "FAQ page");
    const tz = biz.timezone;
    const published = pages.filter((p) => p.status === "published");
    // EVERY ONE IS LISTED (rule 1): with no kind named, every page, block and post; a kind named lists that kind only.
    const pagesShown = pages;
    const blocksShown = kind === "block" ? blocks : kind ? [] : blocks;
    const postsShown = kind === "post" ? posts : kind ? [] : posts;
    const moreOf = kind ? [] : [
      { n: moreCount(pages.length, pagesShown.length), word: "pages", kind: "page", say: "Show me every page I have" },
      { n: moreCount(blocks.length, blocksShown.length), word: "blocks on your Live Page", kind: "block", say: "Show me every block on my Live Page" },
      { n: moreCount(posts.length, postsShown.length), word: "posts", kind: "post", say: "Show me every social post I have" },
    ].filter((m) => m.n > 0);
    const showPages = kind !== "post" && kind !== "block";
    const listed: Array<{ id: string; row: ListCard["rows"][number] }> = [
      ...(showPages ? pagesShown.map((p) => ({ id: `page #${p.id}`, row: { name: p.title, meta: `${pageWord(p)} · ${p.status === "published" ? pageUrl(p) : `updated ${when(p.updatedAt, tz)}`}`, right: pageState(p) } })) : []),
      ...blocksShown.map((b) => ({ id: `block ${b.id}`, row: { name: b.title, meta: `on your Live Page since ${when(b.publishedAt, tz)}`, right: "Live" } })),
      // A post set to go out shows when it goes out, not the day it was made (the test lane's night #15, 10-12).
      // parse-only: underscores of our own status codes
      ...postsShown.map((p) => ({ id: `post #${p.id}`, row: { name: `${platformName(p.platform)} post`, meta: `${(p as { scheduledAt?: Date | string | null }).scheduledAt && !p.postedAt ? `goes out ${formatInZone(new Date((p as { scheduledAt: Date | string }).scheduledAt), tz)}` : when(p.createdAt, tz)} · ${p.content.split("\n")[0].slice(0, 60)}`, right: p.status.replace(/_/g, " ") } })),
    ];
    // PUBLIC ONLY ON HIS YES (sitePublic.ts siteOpenOf, the one rule): his website published, or a block on his Live Page.
    const { siteOpenOf } = await import("../../sitePublic");
    const open = siteOpenOf(biz as never, blocks.length);
    const rows: ListCard["rows"] = [...(kind ? [] : [{ name: "Your website", meta: `${livePageUrl(biz)} · ${siteState(biz)}`, right: open ? "Public" : "Not public yet" }]), ...listed.map((x) => x.row)];
    const card: ListCard = {
      kind: "list", title: "What is hosted, and its state", rows, total: rows.length + moreOf.reduce((a, m) => a + m.n, 0), rightLabel: "state",
      links: [
        { label: "Open your website", url: livePageUrl(biz), primary: true },
        ...published.slice(0, 3).map((p) => ({ label: `Open ${p.title}`.slice(0, 60), url: pageUrl(p) })),
        { label: "Library", link: "/app/library/pages" },
      ],
      note: published.length || !showPages ? undefined : "Nothing else is published: every other page is a draft or taken down.",
      // "14 more posts": one tap asks for every one of them.
      ...(moreOf.length ? { actions: moreOf.map((m) => ({ label: `${moreLabel(m.n)} ${m.word}`, prompt: m.say })) } : {}),
      agent: "microsites",
    };
    return {
      card, ...(showPages ? { listed: pages.map((p) => p.id) } : {}),
      text: [
        ...(kind ? [] : [`**Your website:** ${livePageUrl(biz)} (${open ? "public" : "not public yet: it opens to everyone when you publish it or put something on your Live Page"}; ${siteState(biz)}).`, ...siteWords(biz)]),
        ...(showPages ? [published.length ? `**Published pages:** ${published.map((p) => `${p.title} ${pageUrl(p)}`).join("; ")}.` : "No other page is published."] : []),
        ...(ctx.only?.said.length ? [`Pages ${ctx.only.said.join(", ")}.`] : []),
        ...listed.map(({ id, row }) => `- ${row.name} (${id}) · ${row.meta} · ${row.right}`),
        ...moreOf.map((m) => `- ${andMore(m.n, `${m.word} not listed; the hosted view with kind "${m.kind}" lists every one`)}`),
        ...(!kind && siteNext(biz) ? ["", siteNext(biz)] : []),
      ].join("\n"),
    };
  },
};

// ── page: status ───────────────────────────────────────────────────────────────────

/** One page as it stands (the old content_status on a page). */
const pageStatus: ViewSpec = {
  describe: "one page as it stands: its state, kind, address, when it was made, published and last changed and by whom, and how it opens",
  one: true,
  run: async (businessId, row) => {
    const biz = await bizOf(businessId);
    const p = (await pageRows(businessId)).find((x) => x.id === row!.id);
    if (!p) return { text: `There is no page #${row!.id} on file.` };
    const tz = biz.timezone;
    const sections = pageView(p).sections;
    const opening = [p.heroHeadline, p.heroSubhead, sections.map(sectionText).join("\n").slice(0, 400)].filter(Boolean).join("\n");
    // Who changed it last is the page's own record of changes (its newest line): his, or the crew's.
    const who = await pageLastChangedBy(businessId, p.id, tz).catch((e: unknown) => { console.error(`[page status] biz=${businessId}: page #${p.id}'s changes could not be read: ${(e as Error)?.message ?? e}`); return "who did it could not be read just now"; });
    const rows: ListCard["rows"] = [
      ...(p.status === "published" ? [{ name: "Address", right: pageUrl(p) }] : []),
      { name: "Made", right: when(p.createdAt, tz) },
      ...(p.publishedAt ? [{ name: "Published", right: when(p.publishedAt, tz) }] : []),
      // ONE DATE, ONE WHO (screen-rules M5): the change line carries its own day.
      { name: "Last changed", right: who.charAt(0).toUpperCase() + who.slice(1) },
      { name: "Sections", right: `${sections.length}` },
      { name: "It opens with", meta: sentenceCut(opening, 300) },
    ];
    const card: ListCard = {
      kind: "list", title: p.title, subtitle: `${pageState(p)} · ${pageWord(p).charAt(0).toUpperCase()}${pageWord(p).slice(1)}`, rows, total: rows.length,
      links: p.status === "published" ? [{ label: "Open the page", url: pageUrl(p), primary: true }] : [{ label: "See the page", link: "/app/library/pages" }],
      agent: "microsites",
    };
    // resolver-ok: a page's state said in lower case for display
    return { card, text: [`**${p.title}**: ${pageState(p).toLowerCase()} ${pageWord(p)}, made ${when(p.createdAt, tz)}, last changed ${when(p.updatedAt, tz)} (${who}).${p.status === "published" ? ` Public at ${pageUrl(p)}.` : ""}`, "", sentenceCut(opening, 400)].join("\n") };
  },
};

/** The page door's named views (records/horizontal.ts puts them on the page contract's door). */
export const PAGE_VIEWS: Record<string, ViewSpec> = { hosted, status: pageStatus };

// ── social post: status ────────────────────────────────────────────────────────────

/** One social post as it stands (the old content_status on a post). */
const postStatus: ViewSpec = {
  describe: "one post as it stands: its state, when it was made, when it goes or went out, who made it, and its words",
  one: true,
  run: async (businessId, row) => {
    const biz = await bizOf(businessId);
    const p = (await getSocialPostsByBusiness(businessId)).find((x) => x.id === row!.id);
    if (!p) return { text: `There is no post #${row!.id} on file.` };
    const tz = biz.timezone;
    // Who made its change, from the history by our own "post #id" marker; a history that could not be read is said (G8).
    const logs = await getActivityLogsByBusinessId(businessId, 300).catch((e: unknown) => { console.error(`[post status] biz=${businessId}: the history could not be read: ${(e as Error)?.message ?? e}`); return null; });
    // parse-only: our own written "#id" marker in our own activity log
    const hit = logs?.find((l) => (l.details ?? "").includes(`post #${p.id}`));
    // parse-only: underscores of our own action codes
    const by = !logs ? notDone("who did it could not be read just now") : hit ? `${hit.action.replace(/_/g, " ")} by ${hit.actorType === "human" ? "you, by chat" : "your crew"}, ${when(hit.createdAt, tz)}` : "your crew";
    const scheduledAt = (p as { scheduledAt?: Date | string | null }).scheduledAt;
    const rows: ListCard["rows"] = [
      // parse-only: underscores of our own status codes
      { name: "State", right: p.status.replace(/_/g, " ") },
      { name: "Made", right: when(p.createdAt, tz) },
      ...(scheduledAt ? [{ name: "Goes out", right: formatInZone(scheduledAt, tz ?? undefined) }] : []),
      ...(p.postedAt ? [{ name: "Went out", right: when(p.postedAt, tz) }] : []),
      { name: "By", right: by },
      { name: "It says", meta: p.content },
    ];
    // parse-only: underscores of our own status codes
    return { card: { kind: "list", title: `The ${platformName(p.platform)} post`, rows, total: rows.length, links: [{ label: "See the post", link: "/app/library/posts" }], agent: "social" } as ListCard, text: [`**The ${platformName(p.platform)} post**: ${p.status.replace(/_/g, " ")}, made ${when(p.createdAt, tz)}.`, p.content].join("\n") };
  },
};

/** The social post contract's door entry: its own view (its other ops are its contract's). */
/** A post goes out at its time by itself (queued) and is read by the public once posted: a change to it waits for his yes. */
export const socialPostDoor: DoorOverlay = { entities: [SOCIAL_POST.name], madeBy: { by: "tool", tool: "act" }, views: { status: postStatus }, effect: "outside" };

// ── live page: status ──────────────────────────────────────────────────────────────

/** His Live Page right now (the old content_status on the Live Page): every block on it, whole. */
const livePageStatus: ViewSpec = {
  describe: "his Live Page right now: its address, the profile facts it shows, its headline, and every block on it",
  one: false,
  run: async (businessId) => {
    const biz = await bizOf(businessId);
    const blocks = await getLivePage(businessId);
    const tz = biz.timezone;
    const facts = [biz.name, biz.phone, biz.address, compactHours(biz.openingHours ?? [])].filter(Boolean).join(" · ");
    const live = readStore(biz as never).live;
    const rows: ListCard["rows"] = [
      { name: "Address", right: livePageUrl(biz) },
      { name: "It shows", meta: facts, right: "your profile" },
      ...(live ? [{ name: "Headline", meta: live.headline, right: "published" }] : []),
      ...blocks.map((b) => ({ name: b.title, meta: b.body, right: `since ${when(b.publishedAt, tz)}` })),
    ];
    const empty = live ? "No news, offers or events are posted on it yet." : "No blocks on it yet: it shows your profile facts and nothing else.";
    const card: ListCard = { kind: "list", title: "Your Live Page, right now", rows, total: rows.length, links: [{ label: "Open it", url: livePageUrl(biz), primary: true }], note: blocks.length ? undefined : empty, agent: "microsites" };
    return { card, text: [`**Your Live Page, right now** (${livePageUrl(biz)}): ${facts}.`, ...siteWords(biz), ...blocks.map((b) => `- ${b.title}: ${b.body} (since ${when(b.publishedAt, tz)}${b.expiresAt ? `, comes off ${when(b.expiresAt, tz)}` : ""})`), ...(blocks.length ? [] : [empty])].join("\n") };
  },
};

/** The Live Page contract's door entry: its own view (its blocks are written by their own tools). */
export const livePageDoor: DoorOverlay = { entities: [LIVE_PAGE.name], madeBy: { by: "none", why: "the business's own row, made at sign-up" }, views: { status: livePageStatus } };
