/**
 * Shared business-context builders.
 *
 * Extracted from routers.ts so BOTH the dashboard orchestrator and the
 * Receptionist voice engine inject the *same* "knowledge bank" into their
 * prompts. This module depends only on ./db (and the schema), never on
 * routers.ts or twilio.ts, so it can be imported anywhere without creating an
 * import cycle.
 */
import {
  getBusinessByUserId,
  getCallLogsByBusinessId,
  getCampaignsByBusinessId,
  getCustomersByBusinessId,
  getReviewsByBusinessId,
  getSocialPostsByBusiness,
  getTasksByBusiness,
  getStrategyItems,
  updateStrategyItem,
  getGeoAuditReportsByBusinessId,
} from "./db";
import { audienceRows } from "./audiences";
import { GEO_VISIBILITY_SAID, type GeoVisibility } from "./entities/horizontal/readings";
import { DEFAULT_LAPSE_DAYS, filterBySegment, emailReachable, type SegmentCriteria } from "./segments";
import { resolveVertical, buildVerticalContext } from "./verticals";
import { compactHours } from "./hoursEdit";
import { soft } from "./_core/soft";
import { formatInZone, relativeDayLabel } from "./timezone";
import { voiceProfileOf, formatVoiceProfile, type VoiceColumns } from "./voiceProfile";
import { learningNotes, learningsContext } from "./learning";
import { averageStars, starsShort } from "../shared/reviewWords";

// ─── Reactive Game Plan ─────────────────────────────────────────────────────
// When the crew actually DOES something (via the command bar or a play's Start
// button, or a confirmed bulk send), the matching Game Plan play should complete
// itself, so the plan reflects real activity instead of a manual checkbox. Which play
// an action completes is its declaration's `play` with `done` (server/capabilities/define.ts).

/** Mark the first open Game Plan play for this action's tool as done. Best-effort. */
export async function completePlayForAction(businessId: number, action: string): Promise<void> {
  const { anyCapability } = await import("./capabilities/registry");
  const play = anyCapability(action)?.play;
  if (!play?.done) return;
  const tool = play.tool;
  try {
    const items = await getStrategyItems(businessId);
    const target = items.find((i) => i.tool === tool && i.status !== "done" && i.status !== "dismissed");
    if (target) await updateStrategyItem(target.id, { status: "done" });
  } catch (e: any) {
    console.error("[completePlayForAction]", e?.message);
  }
}

// ─── Industry label map ─────────────────────────────────────────────────────
export const INDUSTRY_LABELS: Record<string, string> = {
  dental: "dental practice",
  legal: "law firm",
  medical: "medical practice",
  realestate: "real estate agency",
  restaurant: "restaurant",
  retail: "retail store",
  other: "business",
};
export function industryLabel(industry: string): string {
  return INDUSTRY_LABELS[industry] ?? "business";
}

/**
 * Extract a "City, State/Region" hint from a free-form address, used to GROUND
 * image generation to the business's actual locale (so a San Francisco practice
 * gets locally-authentic imagery instead of a random default demographic).
 * Returns "" when nothing usable is present.
 */
export function locationHint(address?: string | null): string {
  if (!address) return "";
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return "";
  // Last two parts are usually "City, ST"; strip a leading street number.
  // parse-only: address formatting, drops a leading street number for an image locale hint
  return parts.slice(-2).join(", ").replace(/^\d+\s+/, "").trim();
}

// ─── Shared business context ────────────────────────────────────────────────
// Formats the saved business profile into a block injected into every AI prompt
// so agents reference the owner's REAL details instead of inventing placeholders
// like "[Your Phone Number]". Only includes fields that are actually present.
export type BusinessLike = {
  name: string;
  industry: string;
  /** Free-form trade from Google Places / onboarding ("coworking space"). The
   *  `industry` enum can't express most verticals, 8 of our 12 flagships are "other". */
  vertical?: string | null;
  website?: string | null;
  phone?: string | null;
  address?: string | null;
  knowledgeBase?: string | null;
  crewMemory?: string | null;
  websiteSummary?: string | null;
  imageStyleMemory?: string | null;
  /** His opening hours as lines (businessRow.ts, from businessHours). */
  openingHours?: string[];
  /** His weekly learnings, oldest first (businessRow.ts, from businessLearnings). */
  weeklyLearnings?: Array<{ day: string; note: string | null }>;
} & VoiceColumns;
export function buildBusinessContext(biz: BusinessLike): string {
  // Resolve the REAL vertical, not just the coarse enum. A coworking space has
  // industry "other", which alone renders as "business", so the crew used to
  // write generic copy about "customers" for a business whose people are "members".
  const v = resolveVertical(biz);
  const lines: string[] = [
    `Business name: ${biz.name}`,
    `Industry: ${v.key === "generic" ? industryLabel(biz.industry) : v.label}`,
  ];
  if (biz.phone) lines.push(`Phone: ${biz.phone}`);
  if (biz.address) lines.push(`Address: ${biz.address}`);
  if (biz.website) lines.push(`Website: ${biz.website}`);
  // Opening hours were never in this block, the receptionist was told "never invent
  // hours" without being given them. The hours are rows of businessHours (0045), read as Google's weekday lines and
  // edited by voice through the business door's op hours (server/hoursSave.ts).
  const hoursLine = compactHours(biz.openingHours ?? []);
  if (hoursLine) lines.push(`Opening hours: ${hoursLine}`);
  if (biz.knowledgeBase) lines.push(`About / notes: ${biz.knowledgeBase}`);
  if (biz.crewMemory) lines.push(`Learned facts (things your crew has noted about this business): ${biz.crewMemory}`);
  if (biz.imageStyleMemory) lines.push(`Learned visual/image taste (apply to any generated imagery): ${biz.imageStyleMemory}`);
  // The voice profile renders as a rule block, how this business SOUNDS. Absent
  // profile = no block = prompts read exactly as before (crewMemory pattern).
  const voice = voiceProfileOf(biz);
  if (voice) lines.push(formatVoiceProfile(voice));
  // Weekly learnings (Brain B4): what this business's own results taught the crew.
  const learned = learningsContext(learningNotes(biz.weeklyLearnings ?? []));
  if (learned) lines.push(learned);
  // Domain vocabulary last, so it reads as the rule the model applies to everything above.
  if (v.key !== "generic") lines.push(buildVerticalContext(biz));
  return [
    "REAL BUSINESS DETAILS (use these exact values; never output bracketed placeholders like [Your Phone Number], [Your Website], or [Address], if a detail is missing, simply omit it):",
    ...lines,
  ].join("\n");
}

// Vertical feature gates now live in the capability registry (single source of
// truth), re-exported here so existing call sites keep importing from
// businessContext. See server/capabilities.ts + docs/VERTICAL_ARCHITECTURE.md.
export { supportsLoyalty, supportsAuto, hasCapability, capabilitiesFor } from "./capabilities";

/** Format the business's CURRENTLY-ACTIVE offers into a block shared by marketing
 *  generation AND the receptionist/chat, so both promote/mention the same live
 *  deals, and expired ones never leak in. Returns "" when there are no live offers. */
export function buildOffersContext(activeOffers: Array<{ title: string; description?: string | null; value?: string | null; endsAt?: Date | string | null; audience?: string | null }>): string {
  if (!activeOffers.length) return "";
  const lines = activeOffers.map((o) => {
    const ends = o.endsAt ? ` (ends ${new Date(o.endsAt).toLocaleDateString("en-US")})` : "";
    const aud = o.audience && o.audience !== "all" ? ` [${o.audience} customers only]` : "";
    return `  - ${o.title}${o.value ? `: ${o.value}` : ""}${o.description ? `: ${o.description}` : ""}${ends}${aud}`;
  });
  return [
    "CURRENT ACTIVE OFFERS (these are LIVE right now, promote them in marketing content and mention them to callers when relevant; do NOT invent or reference any offer not listed here):",
    ...lines,
  ].join("\n");
}

/** Pull the first JSON object out of an LLM response, tolerating markdown fences. */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  // parse-only: strips markdown fences around model JSON
  let s = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Build the "Account Knowledge Bank", a compact snapshot of the business's REAL
 * data (customers, campaigns, reviews, calls, tasks, posts). Injected so agents
 * can answer questions and target actions against actual records.
 */

/**
 * The GEO/AI-search findings, written so the model can only say specific things.
 *
 * Three deliberate choices:
 *  - Name the ENGINES that missed them. "ChatGPT: Not Found" is a concrete gap an owner
 *    can act on; "62/100" is a mood.
 *  - Pass the audit's own topIssues/quickWins verbatim. They were generated FROM this
 *    business's site, so they're already specific, the failure was never generating them,
 *    it was never showing them to the planner.
 *  - When there's no audit yet, say so plainly and name the action that produces one. The
 *    old code emitted "0/100", which reads as a terrible score rather than "not measured",
 *    and invited the model to explain away a problem that may not exist.
 */
function geoBlock(
  biz: { geoScore?: number | null },
  geo: {
    geoScore: number;
    /** Each engine's standing, a choice of GEO_VISIBILITY (typed columns, step 6). */
    chatgptStanding: string | null;
    perplexityStanding: string | null;
    googleAiStanding: string | null;
    topIssueLines: string[] | null;
    quickWinLines: string[] | null;
    createdAt: Date | string;
  } | null,
): string {
  if (!geo) {
    return [
      "• GEO / AI-search visibility: NOT MEASURED YET: no audit has been run for this business.",
      "  Do NOT guess at their visibility, invent a score, or give generic SEO advice as if you knew the gaps.",
      "  Run run_geo_analysis to find out; until then say plainly that you need to look first.",
    ].join("\n");
  }

  // Every stored finding, whole: the audit's own list is short, and a cut one hides the fix.
  const list = (v: string[] | null): string[] =>
    (v ?? []).filter((x) => !!x.trim())
      .map((x) => x.replace(/\s+/g, " ").trim()); // parse-only: collapses whitespace in a stored finding

  const engines = [
    ["ChatGPT", geo.chatgptStanding],
    ["Perplexity", geo.perplexityStanding],
    ["Google AI", geo.googleAiStanding],
  ].filter(([, v]) => !!v) as Array<[string, GeoVisibility]>;

  // Which engines can't find them at all, the single most actionable fact in the audit.
  // The audit keeps each engine's standing as a typed choice; not_found is that choice.
  const missing = engines.filter(([, v]) => v === "not_found").map(([e]) => e);

  const issues = list(geo.topIssueLines);
  const wins = list(geo.quickWinLines);
  const when = new Date(geo.createdAt).toISOString().slice(0, 10);

  const out = [`• GEO / AI-search visibility: ${geo.geoScore}/100 (audited ${when})`];
  if (engines.length) out.push(`  - Per engine: ${engines.map(([e, v]) => `${e} = ${GEO_VISIBILITY_SAID[v] ?? v}`).join(", ")}`);
  if (missing.length) {
    out.push(`  - CANNOT FIND THEM: ${missing.join(", ")}. Name these engines specifically when explaining the gap.`);
  }
  if (issues.length) out.push(`  - Issues the audit found:\n${issues.map((i) => `    · ${i}`).join("\n")}`);
  if (wins.length) out.push(`  - Quick wins the audit suggested:\n${wins.map((w) => `    · ${w}`).join("\n")}`);
  out.push("  Use the specifics above when asked about search/SEO/being found. Do NOT substitute generic advice for them.");
  out.push("  These findings are the CREW'S work orders, not the owner's: run the matching actions (structured-data gaps -> generate_schema_markup; page gaps -> the page tools) and report the outcome. Never turn a finding into owner homework or teach the owner its technical words.");
  return out.join("\n");
}

export async function buildAccountContext(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
): Promise<string> {
  // Fail-soft per source (segments already was). This context feeds BOTH the
  // orchestrator and the live phone receptionist, one stuttering table must never
  // take down a turn or drop a call. See _core/soft.ts.
  const [campaigns, customers, reviews, calls, tasks, posts, segments] = await Promise.all([
    soft(getCampaignsByBusinessId(biz.id), [], "campaigns"),
    soft(getCustomersByBusinessId(biz.id), [], "customers"),
    soft(getReviewsByBusinessId(biz.id), [], "reviews"),
    soft(getCallLogsByBusinessId(biz.id), [], "calls"),
    soft(getTasksByBusiness(biz.id), [], "tasks"),
    soft(getSocialPostsByBusiness(biz.id), [], "posts"),
    soft(audienceRows(biz.id), [], "segments"),
  ]);
  // The GEO audit's real findings, not just its headline number.
  //
  // ⚠️ This context used to end at "• GEO visibility score: 62/100", a number with no
  // content behind it. Asked "how do I rank first?", the model had nothing specific to
  // work from, so it filled the space with textbook advice (claim your Google Business
  // Profile, be consistent across directories) and, being non-deterministic, gave a
  // DIFFERENT flavour of the same advice each time the owner asked. Meanwhile the audit
  // already knew which engines had missed them and what to fix, it just never got read.
  const geoReports = await soft(getGeoAuditReportsByBusinessId(biz.id), [], "geo");
  const geo = geoReports[0] ?? null;

  const byNewest = <T extends { id: number }>(arr: T[]): T[] => [...arr].sort((a, b) => b.id - a.id);
  // parse-only: collapses whitespace; the words stay whole.
  const clean = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();
  // A short preview on every turn; each list says its total and where the rest is read in full.
  const more = (shown: number, total: number) => (total > shown ? `\n  (${total} in all; ${shown} shown here)` : "");

  const campLines = byNewest(campaigns).slice(0, 6).map(
    (c) => `  - #${c.id} [${c.status}] ${c.campaignType}: "${c.title}": ${clean(c.content)}`,
  );
  const withEmail = customers.filter((c) => c.email);
  const custLines = withEmail.slice(0, 10).map((c) => `  - ${c.name}${c.email ? ` <${c.email}>` : ""}`);
  // Reviews given no stars are left out of the average and said as such (rule 3).
  const avgStars = averageStars(reviews);
  const avgRating = avgStars == null ? "n/a" : avgStars.toFixed(1);
  const reviewLines = byNewest(reviews).slice(0, 3).map((r) => `  - ${starsShort(r.rating)} ${r.reviewerName ?? "Anonymous"}: ${clean(r.reviewText)}`);
  const callLines = byNewest(calls).slice(0, 3).map((c) => `  - ${c.callerName ? c.callerName : "name not on file"}${c.callerPhone ? ` (${c.callerPhone})` : ""}: ${clean([c.summary, c.actionTaken ? `action taken: ${c.actionTaken}` : ""].filter(Boolean).join("; ")) || "no summary on file"}`);
  const openTasks = tasks.filter((t) => t.status === "pending" || t.status === "in_progress");
  // The owner's zone, labelled, never the server's. toLocaleString() printed the host's
  // clock (UTC on Railway), so a 9am reminder read back as "due 4:00 PM"; the model then
  // "added" the 9am one again as a second task, at the wrong time.
  const ownerTz = (biz as { timezone?: string | null }).timezone;
  const taskLines = openTasks.slice(0, 6).map((t) => `  - #${t.id} [${t.status}] ${t.title}${t.dueAt ? ` (due ${formatInZone(t.dueAt, ownerTz)}: ${relativeDayLabel(t.dueAt, ownerTz)})` : ""}`);
  // List individual recent posts (newest first) with their id + whether they
  // already have an image, so the orchestrator can target "the post" / "that
  // post", e.g. to generate_post_image for it, instead of only seeing counts.
  const postLines = byNewest(posts).slice(0, 5).map(
    (p) => `  - #${p.id} [${p.status}] ${p.platform} ${p.imageUrl ? "(has image)" : "(no image)"}: "${clean(p.content)}"`,
  );
  // Saved audiences (segments) the owner can target by name, e.g. "email my regulars".
  const segLines = segments.map((s) => {
    const reach = emailReachable(filterBySegment(customers, s.criteria as SegmentCriteria, (biz as { winbackLapseDays?: number | null }).winbackLapseDays ?? DEFAULT_LAPSE_DAYS)).length;
    return `  - "${s.name}" (${reach} reachable by email)`;
  });

  return [
    "ACCOUNT KNOWLEDGE BANK (this business's REAL data. Use it to answer questions and to target actions like send_campaign):",
    `• Customers with email (${withEmail.length}):${custLines.length ? "\n" + custLines.join("\n") : " none"}${more(custLines.length, withEmail.length)}`,
    `• Campaigns, newest first (${campaigns.length} total; status shows draft vs sent):${campLines.length ? "\n" + campLines.join("\n") : " none"}${more(campLines.length, campaigns.length)}`,
    `• Reviews: ${reviews.length} total, avg ${avgRating}★${reviewLines.length ? "\n" + reviewLines.join("\n") : ""}${more(reviewLines.length, reviews.length)}`,
    `• Recent calls (${calls.length} total):${callLines.length ? "\n" + callLines.join("\n") : " none"}${more(callLines.length, calls.length)}`,
    `• Open tasks (${openTasks.length}):${taskLines.length ? "\n" + taskLines.join("\n") : " none"}${more(taskLines.length, openTasks.length)}`,
    `• Social posts, newest first (${posts.length} total; a tool names its post by #id):${postLines.length ? "\n" + postLines.join("\n") : " none"}${more(postLines.length, posts.length)}`,
    `• Saved audiences (pass the NAME as create_campaign "audience" to target them):${segLines.length ? "\n" + segLines.join("\n") : " none, the owner hasn't built any; a campaign with no audience goes to everyone"}`,
    geoBlock(biz, geo),
  ].join("\n");
}
