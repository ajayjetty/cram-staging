// ─── Unified analytics layer ────────────────────────────────────────────────
// One place that reads across EVERY module and computes the real metrics an
// owner would ask about in natural language ("how many lapsed customers?",
// "which campaign got the most clicks?", "what's my no-show rate?"). The
// orchestrator injects formatMetricsForPrompt() so it can ANSWER from real
// numbers instead of guessing. Data volumes per business are small (hundreds of
// rows), so we aggregate in JS from the existing per-table getters, no schema
// changes, reuses queries that are already tested.

import { shownZone } from "./timezone";
import {
  getCampaignsByBusinessId,
  getCustomersByBusinessId,
  getReviewsByBusinessId,
  getCallLogsByBusinessId,
  getTasksByBusiness,
  getSocialPostsByBusiness,
  getLeadsByBusinessId,
  getAdStrategiesByBusinessId,
  getReviewRequestsByBusinessId,
  getContactEventsByBusinessId,
  getCampaignSendsByBusinessId,
  getPartnershipsForBusiness,
  getCoMarketingCampaignsForBusiness,
} from "./db";
import { appointmentRows } from "./appointmentBook";
import { pageRows } from "./pages";
import { soft } from "./_core/soft";
import { averageStars, starred } from "../shared/reviewWords";

type Biz = { id: number; geoScore?: number | null };

const DAY = 86400000;
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const tallies = (arr: string[]) => arr.reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {});
const time = (d: any) => (d ? new Date(d).getTime() : 0);

// ── Time-window helper: count timestamps per period so the assistant can answer
// "how many X last month / this month / in the last 7-30-90 days" precisely.
export type Bucket = { thisMonth: number; lastMonth: number; last7: number; last30: number; last90: number };
function periods(now: number) {
  const d = new Date(now);
  return {
    now,
    thisMonthStart: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
    lastMonthStart: new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(),
  };
}
function bucket(dates: number[], P: ReturnType<typeof periods>): Bucket {
  const ts = dates.filter(Boolean);
  return {
    thisMonth: ts.filter((t) => t >= P.thisMonthStart).length,
    lastMonth: ts.filter((t) => t >= P.lastMonthStart && t < P.thisMonthStart).length,
    last7: ts.filter((t) => P.now - t < 7 * DAY).length,
    last30: ts.filter((t) => P.now - t < 30 * DAY).length,
    last90: ts.filter((t) => P.now - t < 90 * DAY).length,
  };
}

export interface BusinessMetrics {
  generatedAt: string;
  reviews: { total: number; avg: number | null; distribution: Record<number, number>; last30: number; positivePct: number };
  campaigns: {
    total: number; sent: number; scheduled: number; draft: number; byType: Record<string, number>;
    recipients: number; avgOpenRate: number; avgClickRate: number; optedOut: number;
    best: { title: string; clicks: number; clickRate: number } | null;
  };
  customers: {
    total: number; byPersona: Record<string, number>; byTag: Record<string, number>; lapsed: number; newThisMonth: number;
    optedInSms: number; optedInEmail: number; withEmail: number; withPhone: number; avgVisits: number | null;
    top: { name: string; visits: number } | null;
  };
  appointments: { upcoming: number; completed: number; cancelled: number; noShow: number; noShowRatePct: number; next: string | null };
  calls: { total: number; last7: number; byOutcome: Record<string, number>; avgDurationSec: number };
  social: { total: number; byStatus: Record<string, number>; avgImageRating: number | null };
  microsites: { total: number; published: number; totalViews: number; top: { title: string; views: number } | null };
  ads: { total: number; live: number; draft: number; totalDailyBudget: number; totalPlannedSpend: number; plannedNoDuration: number; budgetNotSet: number };
  leads: { total: number; thisMonth: number; bySource: Record<string, number> };
  reviewRequests: { total: number; completed: number; conversionPct: number };
  coMarketing: { partnerships: number; active: number; campaigns: number };
  geo: { score: number | null };
  trends: {
    reviews: Bucket; newCustomers: Bucket; campaignsSent: Bucket;
    leads: Bucket; calls: Bucket; appointments: Bucket; reviewRequests: Bucket;
  };
}

export async function computeBusinessMetrics(biz: Biz): Promise<BusinessMetrics> {
  // 15 independent reads, every one fail-soft. This runs inside dashboard.chat to build
  // the orchestrator's analytics context, under a bare Promise.all a single stuttering
  // table took down the ENTIRE chat turn, not just one metric. A missing source now
  // degrades its own numbers to zero and the crew still answers. See _core/soft.ts.
  const [campaigns, customers, reviews, calls, _tasks, posts, leads, microsites, ads, appts, reviewReqs, events, partnerships, coCampaigns, sends] =
    await Promise.all([
      soft(getCampaignsByBusinessId(biz.id), [], "campaigns"),
      soft(getCustomersByBusinessId(biz.id), [], "customers"),
      soft(getReviewsByBusinessId(biz.id), [], "reviews"),
      soft(getCallLogsByBusinessId(biz.id), [], "calls"),
      soft(getTasksByBusiness(biz.id), [], "tasks"),
      soft(getSocialPostsByBusiness(biz.id), [], "posts"),
      soft(getLeadsByBusinessId(biz.id), [], "leads"),
      soft(pageRows(biz.id), [], "microsites"),
      soft(getAdStrategiesByBusinessId(biz.id), [], "adStrategies"),
      soft(appointmentRows(biz.id), [], "appointments"),
      soft(getReviewRequestsByBusinessId(biz.id), [], "reviewRequests"),
      soft(getContactEventsByBusinessId(biz.id), [], "contactEvents"),
      soft(getPartnershipsForBusiness(biz.id), [], "partnerships"),
      soft(getCoMarketingCampaignsForBusiness(biz.id), [], "coMarketing"),
      soft(getCampaignSendsByBusinessId(biz.id), [], "campaignSends"),
    ]);

  const now = Date.now();
  const monthStart = (() => { const d = new Date(now); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const P = periods(now);

  // ── Reviews ──
  const rTotal = reviews.length;
  // Reviews given no stars count as reviews and are left out of the average and the star counts (rule 3).
  const rAvg = averageStars(reviews);
  const rDist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of starred(reviews)) rDist[r.rating] = (rDist[r.rating] ?? 0) + 1;
  const rLast30 = reviews.filter((r) => now - time(r.reviewedAt ?? r.createdAt) < 30 * DAY).length;

  // ── Campaigns + engagement ──
  // Primary source is `campaignSends` (one row per recipient, written by every send
  // path, flipped by the Resend webhook). `contactEvents` is kept as a secondary
  // source only because older/seeded data lives there, it has no writer in app code,
  // which is why these numbers used to be structurally zero.
  const perCampaign = new Map<number, { sent: number; opened: number; clicked: number; optedOut: number }>();
  let optedOut = 0;
  for (const s of sends) {
    const c = perCampaign.get(s.campaignId) ?? { sent: 0, opened: 0, clicked: 0, optedOut: 0 };
    if (s.status === "sent") c.sent++;
    if (s.openedAt) c.opened++;
    if (s.clickedAt) c.clicked++;
    if (s.complainedAt) { c.optedOut++; optedOut++; }
    perCampaign.set(s.campaignId, c);
  }
  for (const e of events) {
    if (e.campaignId == null) { if (e.eventType === "opted_out") optedOut++; continue; }
    // Don't double-count a campaign that already has real send rows.
    if (perCampaign.has(e.campaignId) && sends.some((s) => s.campaignId === e.campaignId)) continue;
    const c = perCampaign.get(e.campaignId) ?? { sent: 0, opened: 0, clicked: 0, optedOut: 0 };
    if (e.eventType === "sent") c.sent++;
    else if (e.eventType === "opened") c.opened++;
    else if (e.eventType === "clicked") c.clicked++;
    else if (e.eventType === "opted_out") { c.optedOut++; optedOut++; }
    perCampaign.set(e.campaignId, c);
  }
  let recipients = 0, opens = 0, clicks = 0;
  let best: BusinessMetrics["campaigns"]["best"] = null;
  for (const c of campaigns) {
    const s = perCampaign.get(c.id);
    if (!s) continue;
    recipients += s.sent; opens += s.opened; clicks += s.clicked;
    const rate = pct(s.clicked, s.sent);
    if (!best || s.clicked > best.clicks) best = { title: c.title, clicks: s.clicked, clickRate: rate };
  }

  // ── Customers / retention ──
  // Rule 4: an empty persona / outcome / source is tallied as "not on file", never a guessed bucket.
  const persona = tallies(customers.map((c) => c.persona || "not on file" /* rule4-ok: empty already reads as not on file */));
  const lapsed = customers.filter((c) => c.persona === "lapsed" || c.persona === "lost" ||
    (c.lastVisitDate && now - time(c.lastVisitDate) > 60 * DAY)).length;
  // The tags as stored, counted; which of them means a VIP is Claude's reading, not a word match.
  const byTag = tallies(customers.flatMap((c) => (Array.isArray(c.tags) ? (c.tags as unknown[]).filter((t): t is string => typeof t === "string" && !!t.trim()) : [])));
  // Rule 4: a customer with no visit count on file is left out of the average and the top pick, not counted as 0.
  const visitsArr = customers.map((c) => c.totalVisits).filter((v): v is number => v != null);
  const topCust = customers.reduce<{ name: string; visits: number } | null>(
    (best2, c) => (c.totalVisits != null && c.totalVisits > (best2?.visits ?? -1) ? { name: c.name, visits: c.totalVisits } : best2), null);

  // ── Appointments ──
  const pastAppts = appts.filter((a) => time(a.startsAt) < now);
  const noShow = appts.filter((a) => a.status === "no_show").length;
  const upcoming = appts.filter((a) => time(a.startsAt) >= now && a.status !== "cancelled")
    .sort((a, b) => time(a.startsAt) - time(b.startsAt));
  const nextA = upcoming[0];

  // ── Calls ──
  const callOutcomes = tallies(calls.map((c) => c.actionTaken || "not on file" /* rule4-ok: empty already reads as not on file */));
  const callDur = calls.filter((c) => c.duration).map((c) => c.duration as number);

  // ── Social ──
  const socialStatus = tallies(posts.map((p) => p.status));
  const rated = posts.map((p) => p.imageRating).filter((r): r is number => r != null);
  const avgImg = rated.length ? rated.reduce((s, r) => s + r, 0) / rated.length : null;

  // ── Microsites ──
  const published = microsites.filter((m) => m.status === "published");
  // rule4-ok: a page's view counter the code itself keeps (NOT NULL, starts at 0), summed; never a value stated
  const totalViews = microsites.reduce((s, m) => s + (m.views ?? 0), 0);
  const topSite = microsites.reduce<{ title: string; views: number } | null>(
    // rule4-ok: the view counter the code itself keeps (NOT NULL, starts at 0), compared to find the top page
    (b, m) => ((m.views ?? 0) > (b?.views ?? -1) ? { title: m.title, views: m.views ?? 0 } : b), null);

  // ── Ads ──
  const adsLive = ads.filter((a) => a.status === "live");
  // Rule 4: a plan with no daily budget on file is left out of both sums and counted apart.
  const totalDaily = ads.reduce((s, a) => (a.budgetDaily == null ? s : s + a.budgetDaily), 0);
  const budgetNotSet = ads.filter((a) => a.budgetDaily == null).length;
  // Rule 4: a plan with no duration on file is left out of planned spend and counted apart.
  const totalPlanned = ads.reduce((s, a) => (a.durationDays == null || a.budgetDaily == null ? s : s + a.budgetDaily * a.durationDays), 0);
  const plannedNoDuration = ads.filter((a) => a.durationDays == null).length;

  // ── Leads ──
  const leadSource = tallies(leads.map((l) => l.source || "not on file" /* rule4-ok: empty already reads as not on file */));
  const leadsThisMonth = leads.filter((l) => time(l.createdAt) >= monthStart).length;

  // ── Review requests ──
  const rrCompleted = reviewReqs.filter((r) => r.status === "completed").length;

  return {
    generatedAt: new Date(now).toISOString(),
    reviews: { total: rTotal, avg: rAvg, distribution: rDist, last30: rLast30, positivePct: pct(rDist[4] + rDist[5], starred(reviews).length) },
    campaigns: {
      total: campaigns.length,
      sent: campaigns.filter((c) => c.status === "sent").length,
      scheduled: campaigns.filter((c) => c.status === "scheduled").length,
      draft: campaigns.filter((c) => c.status === "draft").length,
      byType: tallies(campaigns.map((c) => c.campaignType)),
      recipients, avgOpenRate: pct(opens, recipients), avgClickRate: pct(clicks, recipients), optedOut, best,
    },
    customers: {
      total: customers.length, byPersona: persona, byTag, lapsed,
      newThisMonth: customers.filter((c) => time(c.createdAt) >= monthStart).length,
      optedInSms: customers.filter((c) => c.optInSms).length,
      optedInEmail: customers.filter((c) => c.optInEmail).length,
      withEmail: customers.filter((c) => c.email).length,
      withPhone: customers.filter((c) => c.phone).length,
      avgVisits: visitsArr.length ? Math.round((visitsArr.reduce((a, b) => a + b, 0) / visitsArr.length) * 10) / 10 : null,
      top: topCust,
    },
    appointments: {
      upcoming: upcoming.length,
      completed: appts.filter((a) => a.status === "completed").length,
      cancelled: appts.filter((a) => a.status === "cancelled").length,
      noShow, noShowRatePct: pct(noShow, pastAppts.length),
      next: nextA ? `${nextA.customerName}${nextA.service ? `: ${nextA.service}` : ""} on ${new Date(nextA.startsAt).toLocaleString("en-US", { ...shownZone((biz as { timezone?: string | null }).timezone) })}` : null,
    },
    calls: { total: calls.length, last7: calls.filter((c) => now - time(c.createdAt) < 7 * DAY).length, byOutcome: callOutcomes, avgDurationSec: callDur.length ? Math.round(callDur.reduce((a, b) => a + b, 0) / callDur.length) : 0 },
    social: { total: posts.length, byStatus: socialStatus, avgImageRating: avgImg ? Math.round(avgImg * 10) / 10 : null },
    microsites: { total: microsites.length, published: published.length, totalViews, top: topSite },
    ads: { total: ads.length, live: adsLive.length, draft: ads.filter((a) => a.status === "draft").length, totalDailyBudget: totalDaily, totalPlannedSpend: totalPlanned, plannedNoDuration, budgetNotSet },
    leads: { total: leads.length, thisMonth: leadsThisMonth, bySource: leadSource },
    reviewRequests: { total: reviewReqs.length, completed: rrCompleted, conversionPct: pct(rrCompleted, reviewReqs.length) },
    coMarketing: { partnerships: partnerships.length, active: partnerships.filter((p: any) => p.status === "active").length, campaigns: coCampaigns.length },
    geo: { score: biz.geoScore ?? null },
    trends: {
      reviews: bucket(reviews.map((r) => time(r.reviewedAt ?? r.createdAt)), P),
      newCustomers: bucket(customers.map((c) => time(c.createdAt)), P),
      campaignsSent: bucket(campaigns.filter((c) => c.sentAt).map((c) => time(c.sentAt)), P),
      leads: bucket(leads.map((l) => time(l.createdAt)), P),
      calls: bucket(calls.map((c) => time(c.createdAt)), P),
      appointments: bucket(appts.map((a) => time(a.createdAt)), P),
      // Rule 4: only requests with a sent time on file count as sent; creation time is not a send time.
      reviewRequests: bucket(reviewReqs.filter((r) => r.sentAt).map((r) => time(r.sentAt)), P),
    },
  };
}

const rec = (o: Record<string, number>) => Object.entries(o).filter(([, v]) => v > 0).map(([k, v]) => `${k}: ${v}`).join(", ") || "none";

/** Dense, labeled metrics block for the orchestrator prompt, real numbers the
 *  assistant answers analytics questions from. */
export function formatMetricsForPrompt(m: BusinessMetrics): string {
  const c = m.customers, ca = m.campaigns, a = m.appointments;
  return [
    "LIVE ANALYTICS (this business's REAL, current numbers, answer analytics questions from these; do not invent figures):",
    `• Reviews: ${m.reviews.total} total, avg ${m.reviews.avg?.toFixed(1) ?? "n/a"}★, ${m.reviews.positivePct}% are 4-5★, ${m.reviews.last30} in last 30 days. Star breakdown: ${rec(m.reviews.distribution as any)}.`,
    `• Customers: ${c.total} total (${rec(c.byPersona)}). Tags: ${rec(c.byTag)}. Lapsed (no visit 60d+ / lapsed / lost): ${c.lapsed}. New this month: ${c.newThisMonth}. Avg visits: ${c.avgVisits ?? "not on file"}. Opted-in, SMS ${c.optedInSms}, email ${c.optedInEmail}. With email: ${c.withEmail}, with phone: ${c.withPhone}.${c.top ? ` Most-frequent: ${c.top.name} (${c.top.visits} visits).` : ""}`,
    `• Campaigns: ${ca.total} total (${ca.sent} sent, ${ca.scheduled} scheduled, ${ca.draft} draft; by type: ${rec(ca.byType)}). Across sent: ${ca.recipients} recipients, ~${ca.avgOpenRate}% open rate, ~${ca.avgClickRate}% click rate, ${ca.optedOut} opt-outs.${ca.best ? ` Best-performing by clicks: "${ca.best.title}" (${ca.best.clicks} clicks, ${ca.best.clickRate}% CTR).` : ""}`,
    `• Appointments: ${a.upcoming} upcoming, ${a.completed} completed, ${a.cancelled} cancelled, ${a.noShow} no-shows (no-show rate ${a.noShowRatePct}% of past appts).${a.next ? ` Next: ${a.next}.` : ""}`,
    `• Calls (AI receptionist): ${m.calls.total} total, ${m.calls.last7} in last 7 days, avg ${m.calls.avgDurationSec}s. Outcomes: ${rec(m.calls.byOutcome)}.`,
    `• Social posts: ${m.social.total} total (${rec(m.social.byStatus)}). Avg image rating: ${m.social.avgImageRating ?? "n/a"}★.`,
    `• Landing pages (microsites): ${m.microsites.published} published of ${m.microsites.total}, ${m.microsites.totalViews} total views.${m.microsites.top ? ` Top: "${m.microsites.top.title}" (${m.microsites.top.views} views).` : ""}`,
    `• Paid ads: ${m.ads.total} plans (${m.ads.live} live, ${m.ads.draft} draft). Total daily budget $${m.ads.totalDailyBudget}, planned spend $${m.ads.totalPlannedSpend}${m.ads.plannedNoDuration ? ` (${m.ads.plannedNoDuration} plan(s) with no duration on file, not included)` : ""}${m.ads.budgetNotSet ? ` (${m.ads.budgetNotSet} plan(s) with no daily budget set, not included)` : ""}.`,
    `• Leads: ${m.leads.total} total, ${m.leads.thisMonth} this month (by source: ${rec(m.leads.bySource)}).`,
    `• Review requests: ${m.reviewRequests.total} sent, ${m.reviewRequests.completed} converted to reviews (${m.reviewRequests.conversionPct}%).`,
    `• Co-marketing: ${m.coMarketing.partnerships} partnerships (${m.coMarketing.active} active), ${m.coMarketing.campaigns} joint campaigns.`,
    `• GEO visibility score: ${m.geo.score != null ? `${m.geo.score}/100` : "not on file"}.`,
    "",
    "TIME TRENDS (exact counts by period. Use these for 'last month', 'this month', 'last 7/30/90 days' questions; 'last month' = the previous calendar month):",
    ...(() => {
      const t = m.trends;
      const row = (label: string, b: Bucket) => `• ${label}. This month: ${b.thisMonth}, last month: ${b.lastMonth}, last 7d: ${b.last7}, last 30d: ${b.last30}, last 90d: ${b.last90}`;
      return [
        row("Reviews received", t.reviews),
        row("New customers added", t.newCustomers),
        row("Campaigns sent", t.campaignsSent),
        row("Leads captured", t.leads),
        row("Calls answered", t.calls),
        row("Appointments booked", t.appointments),
        row("Review requests sent", t.reviewRequests),
      ];
    })(),
  ].join("\n");
}
