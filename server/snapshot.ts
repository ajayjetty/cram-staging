/**
 * The analytics snapshot as a plain function, the exact computation behind
 * `dashboard.getSnapshot` (server/routers.ts), extracted so the Daily Briefing's
 * week-stat strip shows the SAME numbers the dashboard card shows. Two surfaces
 * quoting different figures for "new contacts this week" is how an owner learns
 * to trust neither; one function makes that impossible.
 *
 * All counts are windowed except avgRating, which is a lifetime rate. Read-only.
 */
import {
  getCallLogsByBusinessId,
  getCampaignsByBusinessId,
  getCustomersByBusinessId,
  getReviewResponsesByBusinessId,
  getReviewsByBusinessId,
} from "./db";
import { appointmentRows } from "./appointmentBook";
import { soft } from "./_core/soft";
import { averageStars } from "../shared/reviewWords";

export type SnapshotRange = "7d" | "30d" | "all";

export async function snapshotForBusiness(businessId: number, range: SnapshotRange) {
  const now = Date.now();
  const span = range === "7d" ? 7 * 864e5 : range === "30d" ? 30 * 864e5 : Infinity;
  const since = now - span;
  const inWin = (d: unknown) => {
    if (range === "all") return true;
    if (!d) return false;
    return new Date(d as string).getTime() >= since;
  };

  const [customers, reviews, responses, campaigns, calls, appts] = await Promise.all([
    soft(getCustomersByBusinessId(businessId), [], "customers"),
    soft(getReviewsByBusinessId(businessId), [], "reviews"),
    soft(getReviewResponsesByBusinessId(businessId), [], "reviewResponses"),
    soft(getCampaignsByBusinessId(businessId), [], "campaigns"),
    soft(getCallLogsByBusinessId(businessId), [], "calls"),
    soft(appointmentRows(businessId), [], "appointments"),
  ]);

  // Reviews given no stars are left out of the average (rule 3).
  const avgStars = averageStars(reviews);
  const avgRating = avgStars == null ? null : Math.round(avgStars * 10) / 10;

  return {
    range,
    newContacts: customers.filter((c) => inWin(c.createdAt)).length,
    contactsTotal: customers.length,
    avgRating,
    reviewsTotal: reviews.length,
    reviewsReplied: responses.filter((r) => inWin(r.createdAt)).length,
    campaigns: campaigns.filter((c) => inWin(c.createdAt)).length,
    calls: calls.filter((c) => inWin(c.createdAt)).length,
    appointments: appts.filter((a) => inWin(a.createdAt)).length,
  };
}
