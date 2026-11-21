/**
 * WHERE A REVIEW REQUEST SENDS THE CUSTOMER (New feature 26).
 *
 * Every request goes through our review page (/review/<business>), which helps a happy customer
 * write it and routes an unhappy one to private feedback. The page then sent everyone to Google,
 * whatever platform the request was for, so "ask for reviews on Yelp" never reached Yelp. The
 * platform now rides on the link, and the page sends the customer there.
 *
 * Google: its write-a-review box when the Place ID is known. Any other site: we hold no link to
 * the business's own page there, so a search for "<business> <town> <site> reviews", which lands
 * on it without guessing a site's address format.
 */
import { ENV } from "./_core/env";
import { locationHint } from "./businessContext";

export const REVIEW_PLATFORMS: Record<string, string> = {
  google: "Google", yelp: "Yelp", healthgrades: "Healthgrades", avvo: "Avvo", zillow: "Zillow", facebook: "Facebook", tripadvisor: "Tripadvisor",
};

type Biz = { id: number; name: string; address?: string | null; googlePlaceId?: string | null };

/** The link in the email: our review page, carrying the platform when it is not Google. */
export function reviewPageUrl(businessId: number, platform?: string | null): string {
  const base = `${(ENV.appUrl || "https://example.com").replace(/\/$/, "")}/review/${businessId}`; // parse-only: URL syntax
  const p = (platform ?? "").trim().toLowerCase();
  return p && p !== "google" && p in REVIEW_PLATFORMS ? `${base}?p=${p}` : base;
}

/** Where the page sends a happy customer to post, and the site's name for the button. */
export function reviewPostUrl(biz: Biz, platform?: string | null): { url: string; label: string } {
  const p = (platform ?? "").trim().toLowerCase();
  if (!p || p === "google" || !(p in REVIEW_PLATFORMS)) {
    if (biz.googlePlaceId) return { url: `https://search.google.com/local/writereview?placeid=${biz.googlePlaceId}`, label: "Google" };
    const q = `${biz.name} ${locationHint(biz.address) || ""} reviews`.replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
    return { url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, label: "Google" };
  }
  const label = REVIEW_PLATFORMS[p];
  const q = `${biz.name} ${locationHint(biz.address) || ""} ${label} reviews`.replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
  return { url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, label };
}
