/**
 * WHAT THE CREW READ OF HIS BUSINESS: THREE CONTRACTS (step "every table has a definition", 10-19). Horizontal: every
 * business gets its AI-search audit, its growth read and its channels' daily numbers.
 *
 *  - GEO_AUDIT (geoAuditReports): an audit of how AI search sees the business: its score, its name and website as audited,
 *    how ChatGPT, Perplexity and Google's AI show it, the report in full, its top issues and quick wins, and the email a
 *    public audit was asked from. A public audit (no business) has no tenant and is never read as his.
 *  - GROWTH_READ (growthIntel): the crew's latest growth read of the business, one per business, and when it was made.
 *  - CHANNEL_READING (channelSignals): one number a channel reported for a day (a profile's views, an email's opens).
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through its own code (the audit, Vic's growth read, signals.ts) until step 4 moves them onto it.
 * Typed in step 6 (10-19; migrations 0055_plan_reading_values and 0056_reading_figures): the growth read's `payload` is
 * each window's own day and country (typed columns) and its news and ideas (GROWTH_READ_NEWS, GROWTH_READ_IDEA); an
 * audit's `topIssues` and `quickWins` are lists of lines, and how each engine shows it is a choice of GEO_VISIBILITY (the
 * words it was kept as are the *Visibility text columns); a reading's day is a date (dayOn). The JSON and text columns are
 * kept as they were and no longer written or read.
 */
import { z } from "zod";
import { channelSignals, geoAuditReports, growthIntel, growthReadIdeas, growthReadNews } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;

/**
 * HOW AN AI ENGINE SHOWS THE BUSINESS, ONE LIST (geoAuditReports.*Standing): from its share of the discovery questions that
 * named it (geoEngines.ts), not analyzed when the engine did not run; mentioned and featured are the words of the first
 * audits, kept as they were said.
 */
export const GEO_VISIBILITY = ["not_found", "rarely_mentioned", "sometimes_mentioned", "frequently_cited", "not_analyzed", "mentioned", "featured"] as const;
export type GeoVisibility = (typeof GEO_VISIBILITY)[number];
/** Each as it is said on screen. */
export const GEO_VISIBILITY_SAID: Record<GeoVisibility, string> = {
  not_found: "Not Found", rarely_mentioned: "Rarely Mentioned", sometimes_mentioned: "Sometimes Mentioned", frequently_cited: "Frequently Cited",
  not_analyzed: "Not analyzed yet", mentioned: "Mentioned", featured: "Featured",
};

export const GEO_AUDIT = defineEntity({
  name: "geo_audit",
  label: "AI search audit",
  owner: "horizontal",
  table: geoAuditReports,
  idColumn: geoAuditReports.id,
  tenantColumn: geoAuditReports.businessId,
  changeKind: "geo_audit_facts",
  labelField: "businessName", identity: ["businessName"],
  facts: {
    geoScore: fact.integer({ label: "score", column: geoAuditReports.geoScore, unit: "count", min: 0, max: 100, describe: "How AI search sees the business, 0 to 100." }),
    businessName: fact.text({ label: "business", column: geoAuditReports.businessName, maxLength: 255, match: "whole", describe: "The business's name as audited." }),
    websiteUrl: fact.text({ label: "website", column: geoAuditReports.websiteUrl, maxLength: 512, match: "whole", describe: "The website audited." }),
    industry: fact.text({ label: "industry", column: geoAuditReports.industry, maxLength: 64, match: "whole", describe: "The industry it was audited as." }),
    chatgptVisibility: fact.enum({ label: "on ChatGPT", column: geoAuditReports.chatgptStanding, vocabulary: GEO_VISIBILITY, describe: "How ChatGPT shows it: not_found, rarely_mentioned, sometimes_mentioned, frequently_cited or not_analyzed." }),
    perplexityVisibility: fact.enum({ label: "on Perplexity", column: geoAuditReports.perplexityStanding, vocabulary: GEO_VISIBILITY, describe: "How Perplexity shows it, as ChatGPT's." }),
    googleAiVisibility: fact.enum({ label: "on Google's AI", column: geoAuditReports.googleAiStanding, vocabulary: GEO_VISIBILITY, describe: "How Google's AI shows it, as ChatGPT's." }),
    reportContent: fact.words({ label: "report", column: geoAuditReports.reportContent, maxLength: WHOLE, notFor: ["geoScore"], describe: "The report in full, as written." }),
    topIssues: fact.list({ label: "top issues", column: geoAuditReports.topIssueLines, item: z.string(), describe: "The issues to fix first, one line each." }),
    quickWins: fact.list({ label: "quick wins", column: geoAuditReports.quickWinLines, item: z.string(), describe: "What to do this week, one line each." }),
    leadEmail: fact.text({ label: "asked by", column: geoAuditReports.leadEmail, maxLength: 320, match: "whole", sensitive: true, describe: "The email a public audit was asked from." }),
  },
  create: { required: ["businessName", "geoScore", "reportContent"] },
  update: {},
  display: { card: ["geoScore", "businessName", "websiteUrl"] },
  // Kept and read by nothing (build-1031 Rule 1D): the old words for each engine's standing and the old JSON lists, kept as they were;
  // the standings and the lines are the typed columns above (0055_plan_reading_values; db.ts reads those).
  unread: [geoAuditReports.chatgptVisibility, geoAuditReports.perplexityVisibility, geoAuditReports.googleAiVisibility, geoAuditReports.topIssues, geoAuditReports.quickWins],
});

export const GROWTH_READ = defineEntity({
  name: "growth_read",
  label: "growth read",
  owner: "horizontal",
  table: growthIntel,
  idColumn: growthIntel.id,
  tenantColumn: growthIntel.businessId,
  changeKind: "growth_read_facts",
  labelField: "generatedAt", identity: [],
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the old JSON read, its news and ideas rows of their own since step 6
  // (0055_plan_reading_values); db.ts keepGrowthReadWindow no longer writes it.
  unread: [growthIntel.payload],
  facts: {
    generatedAt: fact.datetime({ label: "made", column: growthIntel.generatedAt, describe: "When it was made, ISO with its offset." }),
    weekGeneratedAt: fact.datetime({ label: "this week's made", column: growthIntel.weekGeneratedAt, describe: "When this week's read was made, ISO with its offset." }),
    weekCountry: fact.text({ label: "this week's country", column: growthIntel.weekCountry, maxLength: 2, describe: "The country (ISO code) this week's read was kept to." }),
    anyGeneratedAt: fact.datetime({ label: "any date's made", column: growthIntel.anyGeneratedAt, describe: "When the any-date read was made, ISO with its offset." }),
    anyCountry: fact.text({ label: "any date's country", column: growthIntel.anyCountry, maxLength: 2, describe: "The country (ISO code) the any-date read was kept to." }),
  },
  create: { required: [] },
  update: {},
  display: { card: ["generatedAt"] },
});

export const CHANNEL_READING = defineEntity({
  name: "channel_reading",
  label: "channel reading",
  owner: "horizontal",
  table: channelSignals,
  idColumn: channelSignals.id,
  tenantColumn: channelSignals.businessId,
  changeKind: "channel_reading_facts",
  labelField: "metric", identity: ["metric"],
  facts: {
    channel: fact.text({ label: "channel", column: channelSignals.channel, maxLength: 24, match: "whole", describe: "The channel that reported it: google_profile, email, reviews, ..." }),
    metric: fact.text({ label: "measure", column: channelSignals.metric, maxLength: 40, match: "whole", describe: "What was counted (views, calls, opens, ...)." }),
    value: fact.integer({ label: "count", column: channelSignals.value, unit: "count", min: 0, describe: "The number reported." }),
    day: fact.date({ label: "day", column: channelSignals.dayOn, precision: channelSignals.dayOnPrecision, describe: "The day it is for, YYYY-MM-DD." }),
  },
  create: { required: ["channel", "metric", "value", "day"] },
  update: {},
  display: { card: ["value", "metric", "channel", "day"] },
});

export const GROWTH_WINDOWS = ["week", "any"] as const;

/** One news item of a growth read's window (was growthIntel.payload.<window>.news). */
export const GROWTH_READ_NEWS = defineEntity({
  name: "growth_read_news",
  label: "news in the growth read",
  owner: "horizontal",
  table: growthReadNews,
  idColumn: growthReadNews.id,
  tenantColumn: growthReadNews.businessId,
  changeKind: "growth_read_news_facts",
  labelField: "title", identity: ["title"],
  parent: { fact: "growthIntelId", to: () => GROWTH_READ as unknown as EntityContract, read: "whole" },
  facts: {
    growthIntelId: fact.ref({ label: "growth read", column: growthReadNews.growthIntelId, to: "growth_read", describe: "The growth read it is in, by #id." }),
    window: { ...fact.enum({ label: "window", column: growthReadNews.window, vocabulary: GROWTH_WINDOWS, describe: "week (only the last week's news) or any (older news too)." }), ownOf: "its own record's fact (news in the growth read: week (only the last week's news) or any (older news too))" },
    position: fact.integer({ label: "place", column: growthReadNews.position, unit: "count", min: 0, describe: "Its place in the window, 0 first." }),
    title: fact.text({ label: "headline", column: growthReadNews.title, maxLength: WHOLE, describe: "The news, in a line." }),
    whyItMatters: fact.words({ label: "why it matters", column: growthReadNews.whyItMatters, maxLength: WHOLE, notFor: [], describe: "Why it matters to the business." }),
    sourceUrl: { ...fact.text({ label: "source", column: growthReadNews.sourceUrl, maxLength: WHOLE, describe: "Where it was read." }), ownOf: "its own record's fact (news in the growth read: Where it was read)" },
    publishedAt: fact.datetime({ label: "published", column: growthReadNews.publishedAt, describe: "When the source published it." }),
    replacedAt: { ...fact.datetime({ label: "replaced", column: growthReadNews.replacedAt, describe: "When a fresher read left it out (kept, never deleted)." }), ownOf: "its own record's fact (news in the growth read: When a fresher read left it out (kept, never deleted))" },
  },
  create: { required: ["growthIntelId", "window", "position", "title", "sourceUrl"] },
  update: {},
  display: { hide: { position: "its place is the window's order" }, card: ["title", "publishedAt"] },
});

/** One growth idea of a growth read's window (was growthIntel.payload.<window>.opportunities). */
export const GROWTH_READ_IDEA = defineEntity({
  name: "growth_read_idea",
  label: "idea in the growth read",
  owner: "horizontal",
  table: growthReadIdeas,
  idColumn: growthReadIdeas.id,
  tenantColumn: growthReadIdeas.businessId,
  changeKind: "growth_read_idea_facts",
  labelField: "description", identity: [],
  parent: { fact: "growthIntelId", to: () => GROWTH_READ as unknown as EntityContract, read: "whole" },
  facts: {
    growthIntelId: fact.ref({ label: "growth read", column: growthReadIdeas.growthIntelId, to: "growth_read", describe: "The growth read it is in, by #id." }),
    window: { ...fact.enum({ label: "window", column: growthReadIdeas.window, vocabulary: GROWTH_WINDOWS, describe: "week or any, as the news." }), ownOf: "its own record's fact (idea in the growth read: week or any, as the news)" },
    position: fact.integer({ label: "place", column: growthReadIdeas.position, unit: "count", min: 0, describe: "Its place in the window, 0 first." }),
    description: fact.words({ label: "idea", column: growthReadIdeas.description, maxLength: WHOLE, notFor: [], describe: "The idea, in a line." }),
    sourceUrl: { ...fact.text({ label: "source", column: growthReadIdeas.sourceUrl, maxLength: WHOLE, describe: "Where it was read; none when the read gave none." }), ownOf: "its own record's fact (idea in the growth read: Where it was read; none when the read gave none)" },
    tool: fact.text({ label: "tool", column: growthReadIdeas.tool, maxLength: 24, describe: "The tool that would do it; none when none fits." }),
    replacedAt: { ...fact.datetime({ label: "replaced", column: growthReadIdeas.replacedAt, describe: "When a fresher read left it out (kept, never deleted)." }), ownOf: "its own record's fact (idea in the growth read: When a fresher read left it out (kept, never deleted))" },
  },
  create: { required: ["growthIntelId", "window", "position", "description"] },
  update: {},
  display: { hide: { position: "its place is the window's order" }, card: ["description", "tool"] },
});
