/**
 * Channel signals, the Brain's Signals pillar (PLAN-brain.md, B3).
 *
 * One normalized row per business per channel per metric per DAY. Two producers:
 *   - GBP performance sync (external): profile impressions, calls, website clicks,
 *     direction requests via the Business Profile Performance API, using the OAuth
 *     tokens gmb.ts already holds. Fail-soft: an API outage costs rows, never a tick.
 *   - Internal derivation: email engagement (campaignSends) and review velocity
 *     (reviews) normalized into the same table, so EVERY business has signals on
 *     day one, connected or not.
 *
 * Three consumers: Ivy's analytics context, observations (views-drop detector via
 * summarize), and a big-mover feed insight signed by Ivy that the next morning's
 * briefing picks up automatically ("since yesterday" reads the feed).
 *
 * Kill switch: SIGNALS_DISABLED=1. Per-business cadence: at most one sync per 20h.
 */
import { withBusinessScope } from "./tenant";
import {
  getActiveBusinesses,
  getBusinessById,
  getCampaignSendsByBusinessId,
  getChannelSignalsSince,
  getFeedByBusinessId,
  getReviewsByBusinessId,
  insertFeedItem,
  updateBusiness,
  upsertChannelSignals,
} from "./db";
import { refreshGmbToken } from "./gmb";
import { optionalRead, backgroundWriteFailed } from "./notRead";

export const SIGNAL_LIMITS = {
  businessesPerTick: 3,
  /** Re-sync a business at most this often. */
  minSyncGapHours: 20,
  /** How far back each sync (re)writes daily rows. Idempotent upserts make this safe. */
  backfillDays: 30,
  /** Feed insight fires only on a swing at least this large… */
  insightMinDeltaPct: 30,
  /** …with at least this much volume last week (no "views doubled from 1 to 2"). */
  insightMinBaseline: 20,
} as const;

export function signalsDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SIGNALS_DISABLED === "1";
}

export type SignalRow = { channel: string; metric: string; value: number; day: string };

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);

// ─── GBP performance (external) ─────────────────────────────────────────────────

export const GBP_METRICS = [
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "CALL_CLICKS",
  "WEBSITE_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
] as const;

const GBP_METRIC_NAME: Record<string, string> = {
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: "views_desktop_search",
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: "views_mobile_search",
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: "views_desktop_maps",
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: "views_mobile_maps",
  CALL_CLICKS: "calls",
  WEBSITE_CLICKS: "website_clicks",
  BUSINESS_DIRECTION_REQUESTS: "directions",
};

/** The four impression metrics roll up to "views" in summaries. */
export const GBP_VIEW_METRICS = [
  "views_desktop_search", "views_mobile_search", "views_desktop_maps", "views_mobile_maps",
];

/** Parse fetchMultiDailyMetricsTimeSeries JSON → normalized rows. Pure. */
export function parseGbpTimeSeries(json: unknown): SignalRow[] {
  const rows: SignalRow[] = [];
  const seriesList = (json as any)?.multiDailyMetricTimeSeries;
  if (!Array.isArray(seriesList)) return rows;
  for (const outer of seriesList) {
    const inner = outer?.dailyMetricTimeSeries;
    if (!Array.isArray(inner)) continue;
    for (const s of inner) {
      const metric = GBP_METRIC_NAME[s?.dailyMetric];
      const dated = s?.timeSeries?.datedValues;
      if (!metric || !Array.isArray(dated)) continue;
      for (const dv of dated) {
        const { year, month, day } = dv?.date ?? {};
        if (!year || !month || !day) continue;
        const value = Number(dv.value ?? 0);
        if (!Number.isFinite(value)) continue;
        rows.push({
          channel: "google_profile",
          metric,
          value: Math.max(0, Math.round(value)),
          day: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        });
      }
    }
  }
  return rows;
}

/** The stored gmbLocationId is v4-style ("accounts/…/locations/…"); the
 *  performance API wants just the trailing "locations/{id}". */
export function performanceLocation(locationId: string | null | undefined): string | null {
  if (!locationId) return null;
  // parse-only: the Google location id path
  const m = locationId.match(/locations\/[^/]+$/);
  return m ? m[0] : null;
}

type Fetcher = typeof fetch;

export async function syncGbpSignals(
  biz: { id: number; gmbAccessToken?: string | null; gmbRefreshToken?: string | null; gmbLocationId?: string | null },
  fetchImpl: Fetcher = fetch,
  now = new Date(),
): Promise<SignalRow[]> {
  const location = performanceLocation(biz.gmbLocationId);
  if (!location || !biz.gmbAccessToken) return [];

  const end = now;
  const start = new Date(now.getTime() - SIGNAL_LIMITS.backfillDays * 86400_000);
  const params = new URLSearchParams();
  for (const m of GBP_METRICS) params.append("dailyMetrics", m);
  params.append("dailyRange.start_date.year", String(start.getUTCFullYear()));
  params.append("dailyRange.start_date.month", String(start.getUTCMonth() + 1));
  params.append("dailyRange.start_date.day", String(start.getUTCDate()));
  params.append("dailyRange.end_date.year", String(end.getUTCFullYear()));
  params.append("dailyRange.end_date.month", String(end.getUTCMonth() + 1));
  params.append("dailyRange.end_date.day", String(end.getUTCDate()));
  const url = `https://businessprofileperformance.googleapis.com/v1/${location}:fetchMultiDailyMetricsTimeSeries?${params}`;

  const call = (token: string) => fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  let res = await call(biz.gmbAccessToken);
  if (res.status === 401 && biz.gmbRefreshToken) {
    const fresh = await refreshGmbToken(biz.gmbRefreshToken);
    if (fresh) {
      await updateBusiness(biz.id, { gmbAccessToken: fresh } as any).catch((e) => backgroundWriteFailed("keeping the refreshed Google token", e));
      res = await call(fresh);
    }
  }
  if (!res.ok) {
    console.warn(`[signals] GBP sync failed for biz ${biz.id}:`, res.status);
    return [];
  }
  return parseGbpTimeSeries(await res.json());
}

// ─── Internal derivation ────────────────────────────────────────────────────────

/** Email engagement + review velocity as daily rows, last `backfillDays`. Pure. */
export function deriveInternalRows(
  sends: Array<{ sentAt?: string | Date | null; openedAt?: string | Date | null; clickedAt?: string | Date | null }>,
  reviews: Array<{ reviewedAt?: string | Date | null }>,
  now = new Date(),
): SignalRow[] {
  const cutoff = now.getTime() - SIGNAL_LIMITS.backfillDays * 86400_000;
  const buckets = new Map<string, number>(); // "channel|metric|day" → count
  const bump = (channel: string, metric: string, when: string | Date | null | undefined) => {
    if (!when) return;
    const t = new Date(when).getTime();
    if (!Number.isFinite(t) || t < cutoff || t > now.getTime()) return;
    const key = `${channel}|${metric}|${dayOf(new Date(t))}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  };
  for (const s of sends) {
    bump("email", "sent", s.sentAt);
    bump("email", "opened", s.openedAt);
    bump("email", "clicked", s.clickedAt);
  }
  for (const r of reviews) bump("reviews", "new_reviews", r.reviewedAt);
  const rows: SignalRow[] = [];
  buckets.forEach((value, key) => {
    const [channel, metric, day] = key.split("|");
    rows.push({ channel, metric, value, day });
  });
  return rows;
}

// ─── Summaries (what the consumers read) ────────────────────────────────────────

export type WeekDelta = {
  channel: string;
  metric: string;
  thisWeek: number;
  lastWeek: number;
  deltaPct: number | null; // null when lastWeek is 0
};

/** Week-over-week totals per channel/metric, with GBP views rolled up. Pure. */
export function summarizeSignals(rows: SignalRow[], now = new Date()): WeekDelta[] {
  const weekAgo = dayOf(new Date(now.getTime() - 7 * 86400_000));
  const twoWeeksAgo = dayOf(new Date(now.getTime() - 14 * 86400_000));
  const today = dayOf(now);
  const totals = new Map<string, { thisWeek: number; lastWeek: number }>();
  for (const r of rows) {
    // parse-only: Google metric codes
    const metric = GBP_VIEW_METRICS.includes(r.metric) ? "views" : r.metric;
    const key = `${r.channel}|${metric}`;
    const t = totals.get(key) ?? { thisWeek: 0, lastWeek: 0 };
    if (r.day > weekAgo && r.day <= today) t.thisWeek += r.value;
    else if (r.day > twoWeeksAgo && r.day <= weekAgo) t.lastWeek += r.value;
    totals.set(key, t);
  }
  const out: WeekDelta[] = [];
  totals.forEach(({ thisWeek, lastWeek }, key) => {
    if (thisWeek === 0 && lastWeek === 0) return;
    const [channel, metric] = key.split("|");
    out.push({
      channel, metric, thisWeek, lastWeek,
      deltaPct: lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null,
    });
  });
  return out.sort((a, b) => Math.abs(b.deltaPct ?? 0) - Math.abs(a.deltaPct ?? 0));
}

const CHANNEL_LABEL: Record<string, string> = {
  google_profile: "Google profile",
  email: "Email",
  reviews: "Reviews",
};
const METRIC_LABEL: Record<string, string> = {
  views: "views", calls: "calls from Google", website_clicks: "website clicks from Google",
  directions: "direction requests", sent: "emails sent", opened: "emails opened",
  clicked: "email clicks", new_reviews: "new reviews",
};

/** The one delta worth interrupting the owner about, or null. Pure. */
export function pickInsight(deltas: WeekDelta[]): WeekDelta | null {
  for (const d of deltas) {
    if (d.deltaPct === null) continue;
    if (Math.abs(d.deltaPct) >= SIGNAL_LIMITS.insightMinDeltaPct && d.lastWeek >= SIGNAL_LIMITS.insightMinBaseline) {
      return d;
    }
  }
  return null;
}

export function insightMessage(d: WeekDelta): string {
  const label = `${CHANNEL_LABEL[d.channel] ?? d.channel} ${METRIC_LABEL[d.metric] ?? d.metric}`;
  const dir = (d.deltaPct ?? 0) >= 0 ? "up" : "down";
  return `📊 Your ${label} are ${dir} ${Math.abs(d.deltaPct ?? 0)}% week over week (${d.lastWeek} → ${d.thisWeek}).`;
}

// ─── The tick ───────────────────────────────────────────────────────────────────

let cursor = 0;

export async function runSignalsTick(now = new Date()): Promise<void> {
  if (signalsDisabled()) return;
  const businesses = await getActiveBusinesses();
  if (!businesses.length) return;

  const gapMs = SIGNAL_LIMITS.minSyncGapHours * 3600_000;
  const due = businesses.filter(b => {
    const last = (b as any).signalsSyncedAt ? new Date((b as any).signalsSyncedAt).getTime() : 0;
    return now.getTime() - last > gapMs;
  });
  if (!due.length) return;

  const start = cursor % due.length;
  const slice = due.slice(start, start + SIGNAL_LIMITS.businessesPerTick);
  cursor = (start + slice.length) % Math.max(due.length, 1);

  for (const b of slice) await withBusinessScope(b.id, async () => {
    try {
      await syncBusinessSignals(b.id, now);
    } catch (e: any) {
      console.error(`[signals] business ${b.id}:`, e?.message);
    }
  });
}

export async function syncBusinessSignals(businessId: number, now = new Date()): Promise<void> {
  const biz = await getBusinessById(businessId);
  if (!biz) return;

  // A failed read is thrown (the sweep logs it), never counted as zero sends or reviews and written (G8).
  const [sends, reviews] = await Promise.all([
    getCampaignSendsByBusinessId(businessId),
    getReviewsByBusinessId(businessId),
  ]);
  const rows: SignalRow[] = [
    ...deriveInternalRows(sends as any, reviews as any, now),
    ...((await syncGbpSignals(biz as any, fetch, now).catch((e) => optionalRead("the Google profile numbers", e))) ?? []),
  ];
  if (rows.length) await upsertChannelSignals(businessId, rows);
  // Stamp even when empty, "nothing to sync" is a completed sync, not a retry loop.
  await updateBusiness(businessId, { signalsSyncedAt: now } as any).catch((e) => backgroundWriteFailed("stamping the signals sync time", e));

  // The big-mover insight, at most one per sync (so at most ~1/day/business).
  const since = dayOf(new Date(now.getTime() - 14 * 86400_000));
  const all = await getChannelSignalsSince(businessId, since);
  const insight = pickInsight(summarizeSignals(all as any, now));
  if (insight && !(await recentSignalInsightExists(businessId, now))) {
    await insertFeedItem({
      businessId,
      feedType: "task_update",
      agentType: "analyst",
      content: insightMessage(insight),
      metadata: { source: "signals", channel: insight.channel, metric: insight.metric },
    } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
}

/** True when Ivy already raised a signals insight in the last 3 days, a delta that
 *  persists all week should read as ONE insight, not a daily nag. */
async function recentSignalInsightExists(businessId: number, now: Date): Promise<boolean> {
  // Guards a second insight: a failed read is thrown, never "none raised yet" (G8).
  const feed = await getFeedByBusinessId(businessId);
  const cutoff = now.getTime() - 3 * 86400_000;
  return feed.some((f: any) =>
    f.agentType === "analyst" &&
    (f.metadata as any)?.source === "signals" &&
    new Date(f.createdAt).getTime() >= cutoff,
  );
}
