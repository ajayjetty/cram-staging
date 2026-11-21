/**
 * THE WEBSITE AND SEARCH, AS CAPABILITIES (step 4, the web group, 10-19; Theo's work): his website (build, change, his
 * photos on it), his hosted pages (a landing page, the Live Page, a block on it, a blog post, an FAQ page, question pages),
 * changing, undoing, publishing and taking down what is hosted, the automatic site updates, the search work (the audits,
 * the AI-search check, competitors, keywords, titles and headings, search markup, what crawlers read), the open web, and
 * the directories. Each calls the work it always did (siteWork.ts, contentWork.ts, siteGrowth.ts, goalActions/*,
 * keywordPlan.ts, directories.ts, and the handlers in routers.ts), imported when it runs.
 *
 * Merged: publish_website into publish_content (kind "website"): putting a draft of his hosted thing live, by his
 * sentence, is one job; the website's draft is one more thing it puts up. Every other old name is kept: each is the
 * plainest name of its own job. A hosted thing named by edit_content, publish_content and unpublish_content is a page, a
 * post or a block by its kind, so its #id stays the one field the content door reads with its kind (contentWork.ts).
 */
import { z } from "zod";
import { factSlot } from "../../entities/factSlot";
import { defineControls } from "../../entities/controls";
import { answered, defineCapability, ref, type Capability } from "../define";
import * as said from "../../heldPlainWords";
import { flag } from "../../argFlag";
import { CONTENT_KINDS } from "../../contentWork";

const KIND_WORDS = "kind is YOUR choice of what they mean: page = a landing page (or a blog or FAQ page when they did not say which), blog = a blog post, faq = the FAQ page, post = a drafted or queued social post, block = a block on the Live Page, home = the Live Page itself, any = nothing says which.";

/** The hosted thing a content capability acts on, as Claude typed it (server/contentWork.ts resolveContent). */
const contentRef = {
  kind: z.enum(CONTENT_KINDS).optional().describe("Which kind of hosted thing: a page, a blog post, an FAQ, a social post, a Live Page block, the Live Page itself (home), or any when not said."),
  id: z.union([z.number(), z.string().max(64)]).optional().describe("the #number a list showed for it; without it nothing changes and the candidates come back"),
  what: z.string().max(200).optional().describe("optional: its name or subject as they said it, without the kind words, to narrow the candidates"),
};

// ── His website ────────────────────────────────────────────────────────────────────────────────────────────────────

/** build_website's own controls, from the registry's tool controls (entities/controls.ts). */
const BUILD_WEBSITE_CONTROLS = defineControls("build_website", {
  about: { label: "about the business", type: "words", describe: "What he said about the business in this message." },
  ownSources: { label: "his own source", type: "text", minLength: 1, describe: "A page of his own he named to build from." },
  webContent: { label: "use web content", type: "choice", choices: ["yes", "no", "not_said"], describe: "Whether he said to use what is on the web about the business." },
  foundPhotos: { label: "use found photos", type: "choice", choices: ["yes", "no", "not_said"], describe: "Whether he said to use photos found on the web." },
});

const BUILD_WEBSITE = defineCapability({
  name: "build_website",
  label: "Writing your website",
  module: "horizontal", crew: "theo", agent: "web_assistant",
  catalog: "Use when the owner wants their website built or rebuilt.",
  input: {
    // What he said about the business in the same message, as Claude passes it (the bridge, 10-06): the writer reads it as a fact.
    about: factSlot(BUILD_WEBSITE_CONTROLS, "about", "optional", undefined, { untold: true }),
    // HIS ANSWER ON OUTSIDE SOURCES (tracker 21-25 W1; DECISIONS 1ck 1: only these three fields). Descriptions by 2.11.
    ownSources: factSlot(BUILD_WEBSITE_CONTROLS, "ownSources", "list", undefined, { untold: true }).optional(),
    webContent: factSlot(BUILD_WEBSITE_CONTROLS, "webContent", "optional", undefined, { untold: true }),
    foundPhotos: factSlot(BUILD_WEBSITE_CONTROLS, "foundPhotos", "optional", undefined, { untold: true }),
  },
  tier: "draft",
  why: "A draft only: nothing is public until the owner says publish",
  run: async (ctx, input) => (await import("../../siteWork")).execBuildWebsite(ctx.biz as never, input),
});

/** edit_website's own controls, from the registry's tool controls (entities/controls.ts). */
const EDIT_WEBSITE_CONTROLS = defineControls("edit_website", {
  instruction: { label: "the change", type: "words", describe: "The change he asked for, in his words." },
  usePhoto: { label: "use a photo", type: "yes_no", forgiving: true, describe: "Whether the change uses one of his photos." },
  photoUrl: { label: "photo link", type: "text", maxLength: 2000, describe: "A photo's link, when he gave one." },
});

const EDIT_WEBSITE = defineCapability({
  name: "edit_website",
  label: "Changing your website",
  module: "horizontal", crew: "theo", agent: "web_assistant",
  catalog: "Use when the owner wants words on the website changed.",
  input: {
    instruction: factSlot(EDIT_WEBSITE_CONTROLS, "instruction", "optional", undefined, { untold: true }),
    // The photo the change uses is the one Claude names by its #id (the audit, 10-05); usePhoto with no mediaId changes
    // nothing and lists his photos. The instruction is never read for "photo".
    mediaId: ref("media").optional(),
    usePhoto: factSlot(EDIT_WEBSITE_CONTROLS, "usePhoto", "optional", undefined, { untold: true }),
    photoUrl: factSlot(EDIT_WEBSITE_CONTROLS, "photoUrl", "optional", undefined, { untold: true }),
  },
  tier: "draft",
  why: "Changes the draft only; the owner sees it before it goes live",
  run: async (ctx, input) => (await import("../../siteWork")).execEditWebsite(ctx.biz as never, input as never),
});

/** add_website_photos' own controls, from the registry's tool controls (entities/controls.ts). */
const ADD_WEBSITE_PHOTOS_CONTROLS = defineControls("add_website_photos", {
  where: { label: "where on the site", type: "choice", choices: ["top", "gallery", "about", "services", "why_us", "section"], describe: "Where the photos go on his site." },
  section: { label: "section", type: "text", describe: "The section, by its heading, when where is section." },
});

const ADD_WEBSITE_PHOTOS = defineCapability({
  name: "add_website_photos",
  label: "Putting your photos on the website",
  module: "horizontal", crew: "theo", agent: "web_assistant",
  catalog: "Use when the owner wants their own photos put on the website.",
  input: {
    where: factSlot(ADD_WEBSITE_PHOTOS_CONTROLS, "where", "one", undefined, { untold: true }),
    section: factSlot(ADD_WEBSITE_PHOTOS_CONTROLS, "section", "optional", undefined, { untold: true }),
    mediaIds: z.array(ref("media")).optional(),
  },
  tier: "draft",
  why: "Puts the owner's own photos on the draft only; the owner sees it before it goes live",
  run: async (ctx, input) => (await import("../../siteWork")).execAddWebsitePhotos(ctx.biz as never, input as never),
});

// ── His hosted pages ───────────────────────────────────────────────────────────────────────────────────────────────

const CREATE_LIVE_PAGE = defineCapability({
  name: "create_live_page",
  label: "Building your page",
  module: "horizontal", crew: "theo", agent: "web_assistant",
  catalog: "Use when the owner wants a hosted page they can update by talking.",
  input: {},
  tier: "outbound", approval: "held",
  why: "A live page is public the moment it exists",
  page: { link: "/web-assistant" },
  heldWords: {
    title: () => "A new page for your site",
    goes: () => "A new page is made for your business, which you change by talking and can put on your own site.",
  },
  run: async (ctx) => (await import("../../goalActions/livePage")).execCreateLivePage(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const EDIT_CONTENT = defineCapability({
  name: "edit_content",
  label: "Changing it",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants a landing page, blog post, FAQ page or drafted post changed.",
  // The instruction may be left out when only a page's look, colour or photos change (the owner's account, 10-12, #3502);
  // with none of the three an empty one changes nothing and says so (contentWork.ts editContentOnce).
  input: {
    ...contentRef,
    instruction: z.string().optional(),
    mediaId: ref("media").optional(),
    look: z.string().max(40).optional(),
    accent: z.string().max(12).optional(),
    mediaIds: z.array(ref("media")).optional(),
  },
  tier: "draft",
  why: "The owner's own words changed on their own page or draft; undone by its change number; a draft stays a draft",
  page: { link: "/app/library" },
  run: async (ctx, input) => (await import("../../contentWork")).execEditContent(ctx.biz as never, ctx.userId ?? 0, input as never), // rule4-ok: the turn's user id from request context, not a record value
});

const UNDO_EDIT = defineCapability({
  name: "undo_edit",
  label: "Putting it back",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants the last change to a social post or the website draft put back.",
  input: {},
  tier: "record",
  why: "Puts the last change back; nothing new leaves",
  page: { link: "/app/library" },
  run: async (ctx) => (await import("../../contentWork")).execUndoEdit(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const REPLACE_EVERYWHERE = defineCapability({
  name: "replace_everywhere",
  label: "Fixing it everywhere",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants one piece of text changed on every hosted page.",
  input: {
    from: z.string().min(1),
    to: z.string().min(1),
  },
  tier: "draft",
  why: "The owner's exact words swapped where they already were; nothing new is said",
  page: { link: "/app/library" },
  run: async (ctx, input) => (await import("../../contentWork")).execReplaceEverywhere(ctx.biz as never, ctx.userId ?? 0, input, ctx.said), // rule4-ok: the turn's user id from request context, not a record value
});

/**
 * PUT A DRAFT LIVE: a hosted page, a blog post, the FAQ, a post (through post_social), or the website's draft (was
 * publish_website). His sentence is the yes once he has seen the draft; one made or changed in the same turn is shown
 * once and held. The website goes live now only: it was never put up at a time.
 */
const PUBLISH_CONTENT = defineCapability({
  name: "publish_content",
  label: "Publishing it",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner says to put a hosted page or the website draft live, now or at a time.",
  input: {
    ...contentRef,
    kind: z.enum([...CONTENT_KINDS, "website"]).optional(),
    when: z.string().max(120).optional(),
  },
  tier: "outbound", approval: "held",
  sentenceIsTheYes: { makers: ["build_website", "edit_website", "add_website_photos", "edit_content", "draft_blog_post", "build_faq_hub", "build_qa_pages", "publish_blog_post", "build_review_wall"] },
  why: "A page or the website goes public under the business's name; the sentence that says publish is the yes",
  page: { link: "/app/library/pages" },
  heldWords: {
    title: (a) => `${said.PAGE_KINDS[said.text(a.kind).toLowerCase()] ?? "A page"} to put up${said.quoted(a.what) ? `: ${said.quoted(a.what)}` : ""}${said.whenSaid(a.when) ? `, on ${said.whenSaid(a.when)}` : ""}`,
    goes: (a) => `${said.PAGE_KINDS[said.text(a.kind).toLowerCase()] ?? "A page"}${said.quoted(a.what) ? ` ${said.quoted(a.what)}` : ""} goes up where the public can read it${said.whenSaid(a.when) ? `, on ${said.whenSaid(a.when)}` : ""}.`,
  },
  run: async (ctx, input) => {
    if (input.kind === "website") {
      if (input.when?.trim()) return "Nothing was published: the website goes live when you say so, not at a set time. Say publish when you want it live.";
      return (await import("../../siteWork")).execPublishWebsite(ctx.biz as never);
    }
    return (await import("../../contentWork")).execPublishContent(ctx.biz as never, ctx.userId ?? 0, input as never, ctx.said); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const UNPUBLISH_CONTENT = defineCapability({
  name: "unpublish_content",
  label: "Taking it down",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants something public taken down.",
  input: contentRef,
  tier: "record",
  why: "Takes something down; nothing leaves, nothing is deleted",
  page: { link: "/app/library/pages" },
  run: async (ctx, input) => (await import("../../contentWork")).execUnpublishContent(ctx.biz as never, ctx.userId ?? 0, input as never), // rule4-ok: the turn's user id from request context, not a record value
});

const PUBLISH_TO_SITE = defineCapability({
  name: "publish_to_site",
  label: "Publishing it",
  module: "horizontal", crew: "theo", agent: "web_assistant",
  catalog: "Use when the owner wants an offer, announcement or update put on their live page.",
  // The explicit-ask gate and the held-or-published decision live in the handler (routers.ts execPublishToSite).
  input: {
    kind: z.enum(["offer", "announcement", "update"]).catch("update"),
    title: z.string().optional(),
    body: z.string().optional(),
    // The last day the block shows, ISO ("2026-10-11"), typed by Claude when the owner gave one.
    endsOn: z.string().max(40).optional(),
    endsWhen: z.string().optional(),
  },
  tier: "outbound", approval: "held",
  why: "It goes on the public site the moment it runs",
  page: { link: "/web-assistant" },
  heldWords: {
    title: (a) => `${said.LIVE_KINDS[said.text(a.kind).toLowerCase()] ?? "A block"} for your page${said.quoted(a.title) ? `: ${said.quoted(a.title)}` : ""}`,
    goes: (a) => `${[said.text(a.title), said.text(a.body)].filter(Boolean).join(": ")}${said.text(a.endsOn) ? ` It shows until ${said.whenSaid(a.endsOn)}.` : ""}`,
  },
  // Priority §1: the step's own text is the "owner message" the publish gate reads on a step nobody watched.
  run: async (ctx, input) => answered(await (await import("../../routers")).execPublishToSite(ctx.biz as never, ctx.userId ?? 0, input, ctx.tz ?? undefined, { approved: !!ctx.approved, said: ctx.said || ctx.brief })), // rule4-ok: the turn's user id from request context, not a record value
});

// ── The automatic site updates ────────────────────────────────────────────────────────────────────────────────────

const SITE_CHANGES = defineCapability({
  name: "site_changes",
  label: "Reading what changed on your site",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner asks what the crew changed on their website by itself.",
  input: {},
  tier: "record",
  reads: "the website's changes", insideOnly: true,
  why: "Reads what the automatic updates changed; nothing moves",
  run: async (ctx) => (await import("../../siteGrowth")).execSiteChanges(ctx.biz.id),
});

const SITE_GROWTH = defineCapability({
  name: "site_growth",
  label: "Changing the site updates",
  module: "horizontal", crew: "theo", agent: "microsites",
  catalog: "Use when the owner wants the automatic site updates paused, turned back on, or the last one undone.",
  input: { action: z.enum(["pause", "resume", "undo_last"]) },
  // Held for "Go ahead?" (the desk, 09-30): pausing changes a standing setting and an undo changes the live site.
  tier: "outbound", approval: "held",
  why: "It changes the automatic updates on the live site (pause, turn on, or undo the last one)",
  heldWords: {
    title: (a) => ({ pause: "A pause for your site's own updates", resume: "Your site's own updates, back on", undo_last: "The last update to your site, taken back" })[said.text(a.action).toLowerCase()] ?? "A change to your site's own updates",
    goes: (a) => ({ pause: "Your site stops updating itself until you turn it back on.", resume: "Your site goes back to updating itself.", undo_last: "The last update your site made to itself is taken back." })[said.text(a.action).toLowerCase()] ?? "How your site updates itself is changed.",
  },
  run: async (ctx, input) => (await import("../../siteGrowth")).execSiteGrowth(ctx.biz.id, input),
});

// ── Pages written from what is on file ────────────────────────────────────────────────────────────────────────────

const DRAFT_BLOG_POST = defineCapability({
  name: "draft_blog_post",
  label: "Writing your blog post",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants a blog post written.",
  // His length and the figures the post states, by record (desk 1fy item 9; IMPACT-2.12 section 5, the desk's 1de 2). Descriptions by 2.11.
  input: { topic: z.string().optional(), lengthWords: z.number().int().positive().optional(), figures: z.array(z.object({ ref: z.object({ kind: z.string().min(1), id: z.number().int().positive() }), field: z.string().min(1) })).optional() },
  tier: "draft",
  why: "Written and sitting in review. Nothing is published until the owner says so",
  run: async (ctx, input) => (await import("../../goalActions/blog")).execDraftBlogPost(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

const PUBLISH_BLOG_POST = defineCapability({
  name: "publish_blog_post",
  label: "Publishing your blog post",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner says to publish a blog post.",
  input: {},
  tier: "draft",
  why: "This week's post is written as a draft; publishing it is held for the owner's yes (publish_content)",
  page: { link: "/microsites" },
  heldWords: {
    title: () => "A blog post to publish",
    goes: () => "Your drafted post goes up on your public site, under the business's name.",
  },
  run: async (ctx) => (await import("../../goalActions/blog")).execPublishBlogPost(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const BUILD_FAQ_HUB = defineCapability({
  name: "build_faq_hub",
  label: "Writing your questions page",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants an FAQ page from real customer questions.",
  input: {},
  tier: "draft",
  why: "A page is built as a draft; publishing it is held for the owner's yes (publish_content)",
  page: { link: "/microsites" },
  run: async (ctx) => (await import("../../goalActions/answerPages")).execFaqHub(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const BUILD_QA_PAGES = defineCapability({
  name: "build_qa_pages",
  label: "Writing your question pages",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants pages answering what people ask AI engines.",
  input: {},
  tier: "draft",
  why: "Pages are built as drafts; publishing each is held for the owner's yes (publish_content)",
  page: { link: "/microsites" },
  run: async (ctx) => (await import("../../goalActions/answerPages")).execQaPages(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const REFRESH_STALE_PAGES = defineCapability({
  name: "refresh_stale_pages",
  label: "Freshening your pages",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner says their pages are out of date.",
  input: {},
  tier: "outbound", approval: "held",
  why: "Changes pages that are already live and public",
  page: { link: "/web-assistant" },
  heldWords: {
    title: () => "Updates to your older pages",
    goes: () => "The pages that have gone out of date are brought up to date: dates, prices and photos.",
  },
  run: async (ctx) => (await import("../../goalActions/stalePages")).execRefreshStalePages(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

// ── Search ────────────────────────────────────────────────────────────────────────────────────────────────────────

const RUN_WEBSITE_AUDIT = defineCapability({
  name: "run_website_audit",
  label: "Checking your website",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants their own website checked for search problems.",
  input: {},
  tier: "record",
  why: "Reading their own site and reporting on it",
  page: { link: "/geo-seo", opens: "See the full website audit" },
  play: { tool: "geo" },
  goal: "visibility",
  run: async (ctx) => answered(await (await import("../../routers")).execRunWebsiteAudit(ctx.biz as never, ctx.userId ?? 0)), // rule4-ok: the turn's user id from request context, not a record value
});

const RUN_GEO_ANALYSIS = defineCapability({
  name: "run_geo_analysis",
  answers: "strategy",
  label: "Checking how AI search sees you",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks how AI search (ChatGPT, Google AI) sees the business.",
  input: {},
  tier: "record",
  // Paid (Improvement 34): every path holds it for the owner's yes; no words decide it.
  spends: true,
  why: "It asks ChatGPT, Perplexity and Google's AI about the business: about a minute of paid lookups, so it runs only on the owner's yes",
  page: { link: "/geo-seo", opens: "See the full GEO / SEO report" },
  play: { tool: "geo", done: true },
  goal: "visibility",
  forOpportunity: { type: "geo", args: () => ({}) },
  heldWords: {
    title: () => "A check of how AI search answers about your business",
    goes: () => "The AI search engines are asked about your business and what they say is reported back.",
  },
  run: async (ctx) => answered(await (await import("../../routers")).execRunGeoAnalysis(ctx.biz as never, ctx.userId ?? 0)), // rule4-ok: the turn's user id from request context, not a record value
});

const RUN_COMPETITOR_ANALYSIS = defineCapability({
  name: "run_competitor_analysis",
  answers: "strategy",
  label: "Looking at your competitors",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks how they compare with businesses nearby.",
  // `focus`: the specific offering to look for nearby, set by the research plan's pinned step; absent in chat.
  input: { focus: z.string().max(200).optional() },
  tier: "record",
  why: "Reading public information about other firms",
  play: { tool: "geo" },
  goal: "visibility",
  run: async (ctx, input) => answered(await (await import("../../routers")).execRunCompetitorAnalysis(ctx.biz as never, ctx.userId ?? 0, input)), // rule4-ok: the turn's user id from request context, not a record value
});

const KEYWORD_RESEARCH = defineCapability({
  name: "keyword_research",
  label: "Looking at what people search for",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks what they should be found for in search.",
  input: {},
  tier: "record",
  why: "Reading what people search for",
  run: async (ctx) => (await import("../../goalActions/keywords")).execKeywordResearch(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const REWRITE_ON_PAGE = defineCapability({
  name: "rewrite_on_page",
  label: "Rewriting your page",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants page titles and headings improved for search.",
  input: {
    pages: z.array(z.object({ id: ref("page"), phrase: z.string().trim().min(1).max(200) })).min(1),
    area: z.string().trim().max(120).optional(),
  },
  tier: "outbound", approval: "held",
  why: "Changes titles and headings on pages that are already live",
  page: { link: "/microsites" },
  heldWords: {
    title: () => "New titles and headings for your pages",
    goes: () => "The titles, descriptions and headings of your pages are rewritten.",
  },
  run: async (ctx, input) => (await import("../../goalActions/onPage")).execRewriteOnPage(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

const GENERATE_SCHEMA_MARKUP = defineCapability({
  name: "generate_schema_markup",
  label: "Improving how search sees your site",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants search markup (schema) added to their pages.",
  input: {},
  tier: "draft",
  why: "Markup produced from the saved profile, to be checked",
  run: async (ctx) => (await import("../../goalActions/schema")).execGenerateSchemaMarkup(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const CHECK_CRAWLER_READINESS = defineCapability({
  name: "check_crawler_readiness",
  label: "Checking your website",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks whether AI crawlers can read their site.",
  input: {},
  tier: "record",
  why: "Reading their own site and reporting on it",
  run: async (ctx) => (await import("../../goalActions/crawlerReadiness")).execCheckCrawlerReadiness(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const WEB_RESEARCH = defineCapability({
  name: "web_research",
  label: "Searching the web",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks something only the open web can answer, with sources, or a public fact not on file: reviews on Google or Yelp, a competitor, a listing.",
  // `mode` decides the SHAPE of the answer: "what does this cost" and "what is this" want different things back.
  input: {
    topic: z.string().min(3),
    mode: z.enum(["answer", "numbers", "requirements", "fact"]).optional(),
  },
  tier: "record",
  // It only adds an activity-log line, which nothing checks (Bug 29): a read, run beside the others.
  reads: "the web", insideOnly: true,
  why: "Reading what is already public",
  play: { tool: "geo" },
  goal: "visibility",
  run: async (ctx, input) => answered(await (await import("../../routers")).execWebResearch(ctx.biz as never, ctx.userId ?? 0, input)), // rule4-ok: the turn's user id from request context, not a record value
});

// ── The keyword plan (the plan every campaign and post is written to) ──────────────────────────────────────────────

const KEYWORD_PLAN = defineCapability({
  name: "keyword_plan",
  label: "Reading your keyword plan",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks about or changes the keywords or the message their content is written to.",
  input: {
    message: z.string().optional(),
    add: z.union([z.array(z.string()), z.string()]).optional(),
    drop: z.union([z.array(z.union([z.number(), z.string()])), z.number(), z.string()]).optional(),
  },
  // A read with no arguments and a write with some (the message set): a write (09-30), not a read.
  tier: "record",
  why: "The owner's own plan: phrases and a message in their words; nothing goes out",
  run: async (ctx, input) => (await import("../../keywordPlan")).execKeywordPlan(ctx.biz as never, input, ctx.said),
});

// ── The directories ───────────────────────────────────────────────────────────────────────────────────────────────

const DIRECTORIES = defineCapability({
  name: "directories",
  label: "Reading the directories",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner asks where the business should be listed, or about directories and review sites besides Google.",
  input: {},
  tier: "record",
  reads: "the directories", insideOnly: true,
  why: "Reads our list of directories for the trade; nothing moves",
  run: async (ctx) => (await import("../../directories")).execDirectories(ctx.biz as never),
});

const LIST_ON_DIRECTORIES = defineCapability({
  name: "list_on_directories",
  label: "Handing the listings to our team",
  module: "horizontal", crew: "theo",
  catalog: "Use when the owner wants the business listed on directories named by #.",
  input: { directories: z.array(z.union([z.number(), z.string()])).optional() },
  tier: "outbound", approval: "held",
  why: "A public listing under the firm's name, so it runs only on the owner's yes",
  heldWords: {
    title: (a) => { const n = said.list(a.directories).length; return n ? `Your business on ${n} ${n === 1 ? "directory" : "directories"}` : "Your business on directories"; },
    goes: (a) => { const n = said.list(a.directories).length; return `Your business is put forward to ${n ? `the ${n === 1 ? "directory" : `${n} directories`}` : "the directories"} you picked.`; },
  },
  run: async (ctx, input) => (await import("../../directories")).execListOnDirectories(ctx.biz as never, input),
});

/** The web group, in catalog order. */
export const WEB_CAPABILITIES: Capability[] = [
  // A landing page is the draft tool's (the owner's spec 10-22, kind 1): its own maker and fact-changer are deleted.
  BUILD_WEBSITE, EDIT_WEBSITE, ADD_WEBSITE_PHOTOS, CREATE_LIVE_PAGE,
  EDIT_CONTENT, UNDO_EDIT, REPLACE_EVERYWHERE, PUBLISH_CONTENT, UNPUBLISH_CONTENT, PUBLISH_TO_SITE,
  SITE_CHANGES, SITE_GROWTH,
  DRAFT_BLOG_POST, PUBLISH_BLOG_POST, BUILD_FAQ_HUB, BUILD_QA_PAGES, REFRESH_STALE_PAGES,
  RUN_WEBSITE_AUDIT, RUN_GEO_ANALYSIS, RUN_COMPETITOR_ANALYSIS, KEYWORD_RESEARCH, REWRITE_ON_PAGE,
  GENERATE_SCHEMA_MARKUP, CHECK_CRAWLER_READINESS, WEB_RESEARCH,
  KEYWORD_PLAN, DIRECTORIES, LIST_ON_DIRECTORIES,
];
