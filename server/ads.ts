/**
 * Paid Ads, shared launch helpers.
 *
 * Track A (today): the owner APPROVES a strategy and gets a launch-ready HANDOFF, a
 * clean checklist they paste into their own Ads Manager. Money never moves through us.
 * Track B (gated on Meta/Google app approval): the same `resolveGeoTarget` feeds the
 * real API launch, Meta wants `custom_locations{lat,lng,radius}`, Google wants a
 * `ProximityInfo{geo_point,radius}`. One helper, both platforms.
 *
 * Spec: docs/paid-ads-implementation.md (§9 radius targeting, §13 build sequence).
 */
import {
  MIN_DAILY_BUDGET, DAILY_OVERSPEND_MULTIPLIER, GOOGLE_MONTHLY_MULTIPLIER,
  splitDailyBudget, projectedSpend,
  bracketsToMetaRange, describeAge,
  CREATIVE_LIMITS, RADIUS_MILES, SPECIAL_AD_CATEGORIES, GOOGLE_AGE_BRACKETS,
  type AdPlatformKey,
} from "./adPlatformSpecs";
import { platformsOf, metaObjective } from "./adPlatforms/metaPayloads";
import { googleChannel } from "./adPlatforms/googlePayloads";
// One definition of "does this ad have a picture?", shared with the connector launch.
import { creativeMedia } from "./adCreativeMedia";
import type { AdHandoffPlan, HandoffField, HandoffSection } from "./adHandoffTypes";
import { namePossessive } from "../shared/possessive";

export type GeoTarget = { lat: number | null; lng: number | null; radiusMiles: number; address: string | null };

/** Geocode the business address once (Google Maps key is a platform-level backend
 *  secret). Returns nulls when unkeyed/unresolvable, the handoff still reads fine
 *  with the plain address, so this never blocks the owner. */
export async function resolveGeoTarget(
  biz: { address?: string | null; serviceRadiusMiles?: number | null },
  overrideRadiusMiles?: number | null,
): Promise<GeoTarget> {
  // Strategy-level radius (owner-editable) wins over the business default.
  const radiusMiles = Number(overrideRadiusMiles ?? biz.serviceRadiusMiles ?? 5) || 5;
  const address = biz.address?.trim() || null;
  const key = process.env.GOOGLE_MAPS_API_KEY || "";
  if (!address || !key) return { lat: null, lng: null, radiusMiles, address };

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${key}`;
    const res = await fetch(url);
    const data: any = await res.json();
    const loc = data?.results?.[0]?.geometry?.location;
    if (data?.status === "OK" && loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
      return { lat: loc.lat, lng: loc.lng, radiusMiles, address };
    }
  } catch (e: any) {
    console.error("[ads.resolveGeoTarget] geocode failed:", e?.message);
  }
  return { lat: null, lng: null, radiusMiles, address };
}

const PLATFORM_LABEL: Record<string, string> = {
  google_search: "Google Search",
  google_display: "Google Display",
  meta_feed: "Facebook Feed",
  instagram_feed: "Instagram Feed",
  instagram_stories: "Instagram Stories",
};
const platformLabel = (p: string) => PLATFORM_LABEL[p] ?? p;

// ─── Formatting ──────────────────────────────────────────────────────────────

const money = (n: number) => `$${n.toFixed(2)}`;
const whole = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** Deep links to the exact console screen, so launching is one click and not a hunt. */
const CONSOLE_URL = {
  meta: "https://adsmanager.facebook.com/adsmanager/manage/campaigns",
  google: "https://ads.google.com/aw/campaigns",
} as const;

/** Which of a strategy's surfaces belong to this billing platform. */
function surfacesFor(platforms: string[], key: AdPlatformKey): string[] {
  return platforms
    .filter((p) => (key === "google" ? p.startsWith("google") : p.startsWith("meta") || p.startsWith("instagram")))
    .map(platformLabel);
}

/** Creatives written for this platform. Untagged creatives (older strategies never set
 *  `platform`) fall back to the whole pool, the same thing the launch payload builders
 *  do, so the checklist can't show copy the API wouldn't actually send. */
function creativesFor(all: Array<Record<string, any>>, key: AdPlatformKey): Array<Record<string, any>> {
  const matched = all.filter((c) => {
    const p = String(c.platform ?? "");
    return key === "google" ? p.startsWith("google") : p.startsWith("meta") || p.startsWith("instagram");
  });
  return matched.length ? matched : all;
}

/** Code points, not UTF-16 units, an emoji is one character to the ad platforms and
 *  two to `String.length`, so `.length` over-counts and cries wolf. */
const charLen = (v: string) => Array.from(v).length;

/**
 * The character budget for one piece of copy: `hint` when it fits, `warn` when it
 * doesn't. Google truncates a long headline mid-word at upload without asking, so the
 * owner otherwise discovers it live, in an ad they are paying for.
 */
function limitOf(value: string, max: number, platform: string): Pick<HandoffField, "hint" | "warn"> {
  const len = charLen(value);
  if (len <= max) return { hint: `${len}/${max} characters.` };
  return { warn: `${len} characters: ${len - max} over ${namePossessive(platform)} ${max} limit. Cut ${len - max} or ${platform} truncates it mid-word.` };
}

/** One entry in a multi-value list, carrying its own count so a single bad headline in a
 *  set of twelve is visible without counting by hand. The field's `copy` stays clean. */
function countedItem(value: string, max: number): string {
  const len = charLen(value);
  return len > max ? `${value}  (${len}/${max}: ${len - max} OVER)` : `${value}  (${len}/${max})`;
}

/** Everything wrong with a SET of headlines or descriptions, in one sentence. Google
 *  rejects a responsive search ad outright when it is short of either. */
function creativeSetWarn(
  values: string[], noun: string, spec: { max: number; minCount: number },
): string | undefined {
  const parts: string[] = [];
  if (values.length < spec.minCount) {
    parts.push(`Google requires at least ${spec.minCount} ${noun}s. You have ${values.length}. Add ${spec.minCount - values.length} more, or the ad is rejected at upload.`);
  }
  const over = values.filter((v) => charLen(v) > spec.max).length;
  if (over) {
    parts.push(`${count(over, noun)} ${over === 1 ? "is" : "are"} over Google's ${spec.max}-character limit, shorten ${over === 1 ? "it" : "them"} or Google cuts ${over === 1 ? "it" : "them"} mid-word.`);
  }
  return parts.length ? parts.join(" ") : undefined;
}

/** Goal → the objective tile the owner actually clicks in each console. */
const META_OBJECTIVE_LABEL: Record<string, string> = {
  OUTCOME_TRAFFIC: "Traffic",
  OUTCOME_LEADS: "Leads",
  OUTCOME_ENGAGEMENT: "Engagement",
  OUTCOME_AWARENESS: "Awareness",
};
const GOOGLE_OBJECTIVE_LABEL: Record<string, string> = {
  leads: "Leads",
  foot_traffic: "Website traffic",
  event: "Website traffic",
  awareness: "Awareness and consideration",
};

/** Gender, in each console's own words. Meta says Men/Women; Google says Male/Female
 *  and has a third "Unknown" bucket that is on by default. */
function genderFor(gender: unknown): { meta: string; google: string } {
  const g = String(gender ?? "all").toLowerCase();
  if (g === "male" || g === "men") return { meta: "Men", google: "Male" };
  if (g === "female" || g === "women") return { meta: "Women", google: "Female" };
  return { meta: "All", google: "All (Male, Female, Unknown)" };
}

/** Age, resolved once and rendered the way each console asks for it. */
function ageFor(a: Record<string, any>) {
  // The brackets Claude or the owner chose; no age is read out of free text.
  const brackets: string[] = Array.isArray(a.ageBrackets) ? a.ageBrackets : [];
  const { min, max } = bracketsToMetaRange(brackets);
  return {
    brackets,
    metaRange: `Min ${min}, Max ${max >= 65 ? "65+" : max}`,
    googleBrackets: describeAge(brackets),
    isAllAdults: !brackets.length,
  };
}

/**
 * The owner's free-text targeting note, as it was written (the owner's rule 14, 10-16: code never
 * reads its words to drop a sentence). The radius and age are stated in their own steps from the
 * stored strategy; a figure in this note is the crew's prose and is shown as written.
 */
export function freshNote(note: unknown, _radiusMiles: number | null | undefined): string {
  return String(note ?? "").trim();
}

/**
 * The launch-ready HANDOFF, as STRUCTURE: everything the owner needs to recreate this
 * campaign in their own Ads Manager, in the order the platforms ask for it, using each
 * console's OWN field names, not ours, and only for the platforms this strategy targets.
 *
 * Deterministic; built straight from the stored strategy, no LLM call.
 *
 * This used to return one fixed-width string with dot leaders. It held the right facts
 * and was still useless, you can't copy one field out of a `<pre>`, you can't tell where
 * Meta ends and Google begins, and you lose your place the second you tab to the console.
 * So it emits fields now, and `handoffToText` renders the SAME fields for the clipboard.
 */
export function buildAdHandoffPlan(
  biz: { name: string; phone?: string | null; website?: string | null },
  s: {
    name: string; goal?: string | null; objective?: string | null;
    platforms?: unknown; audience?: unknown; creatives?: unknown;
    budgetDaily?: number | null; durationDays?: number | null;
  },
  geo: GeoTarget,
  landingUrl?: string | null,
): AdHandoffPlan {
  const platforms = (Array.isArray(s.platforms) ? s.platforms : []) as string[];
  const a = (s.audience && typeof s.audience === "object" ? s.audience : {}) as Record<string, any>;
  const creatives = (Array.isArray(s.creatives) ? s.creatives : []) as Array<Record<string, any>>;
  const perDay = s.budgetDaily ?? null; // Rule 4: a daily budget not on file is said as not set, never $0
  const days = s.durationDays ?? null; // Rule 4: a duration not on file is unknown, not 0: no total over it is said

  // The two BILLING platforms this strategy actually touches. Every section below is
  // emitted from this list, so a Meta-only plan never mentions Google.
  const active = platformsOf(s);
  const hasMeta = active.includes("meta"); // parse-only: membership in a typed list, our own keys or ids
  const hasGoogle = active.includes("google"); // parse-only: membership in a typed list, our own keys or ids
  const split = perDay != null ? splitDailyBudget(perDay, active) : null;
  const spend = perDay != null && days != null ? projectedSpend(perDay, days, active) : null;
  const age = ageFor(a);
  const gender = genderFor(a.gender);
  const url = landingUrl || biz.website || null;

  const sections: HandoffSection[] = [];

  // ─── Budget ────────────────────────────────────────────────────────────────
  // First section on purpose. "Is $50/day per platform or in total?" is the single
  // most-asked question about this screen and the old checklist never answered it.

  /** One platform's share, carrying its own floor, the warning belongs on the number
   *  it is about, not in a footnote three screens away. */
  const shareField = (key: AdPlatformKey, label: string, name: string, floorNote: string): HandoffField => {
    if (!split) return { label, value: "Not set", hint: "This plan's daily budget is not set: set it on the plan first." };
    const amount = split[key];
    const min = MIN_DAILY_BUDGET[key];
    const f: HandoffField = { label, value: `${money(amount)} / day`, copy: amount.toFixed(2) };
    if (amount > 0 && amount < min) {
      f.warn = `${namePossessive(name)} share (${money(amount)}) is BELOW its minimum of ${money(min)}/day. Raise the daily budget or drop a platform, or this campaign won't deliver.`;
    } else {
      f.hint = floorNote;
    }
    return f;
  };

  const budget: HandoffField[] = [];
  if (hasMeta) {
    budget.push(shareField("meta", "Meta (Facebook / Instagram)", "Meta",
      `${money(MIN_DAILY_BUDGET.meta)}/day is Meta's minimum for a clicks or leads campaign.`));
  }
  if (hasGoogle) {
    budget.push(shareField("google", "Google Ads", "Google",
      `${money(MIN_DAILY_BUDGET.google)}/day is the practical floor, below that a Search campaign can't win a click.`));
  }
  if (active.length) {
    budget.push({
      label: "COMBINED TOTAL (leaves your card)",
      value: perDay != null ? `${money(perDay)} / day` : "Not set",
      hint: active.length > 1 && perDay != null
        ? "The shares above add up to exactly this, your number, not a multiple of it."
        : undefined,
    });
  }
  if (spend && days != null && days > 0 && active.length) {
    budget.push({ label: `Expected total over ${days} days`, value: whole(spend.expected) });
    if (spend.max > spend.expected) {
      budget.push({
        label: "Possible maximum",
        value: whole(spend.max),
        hint: `Google can spend up to ${DAILY_OVERSPEND_MULTIPLIER.google}x the daily budget on a busy day and less on a slow one. Meta paces to its daily number exactly.`,
      });
    }
    if (spend.monthlyCap != null) {
      budget.push({
        label: "Google monthly ceiling",
        value: whole(spend.monthlyCap),
        hint: `${GOOGLE_MONTHLY_MULTIPLIER}x the daily budget, Google will not exceed this in a calendar month, whatever any single day looked like.`,
      });
    }
  }

  const budgetLine = perDay == null || !split
    ? "This plan's daily budget is not set: set it on the plan before you enter it in Ads Manager."
    : !active.length
    ? `Your daily budget is ${money(perDay)}/day. No ad platform is selected yet, so there is nothing to split it across, pick platforms on the strategy first.`
    : active.length === 1
      ? `${money(perDay)}/day goes entirely to ${active[0] === "meta" ? "Meta" : "Google Ads"}. It is the only platform in this plan, so your whole daily budget is that one campaign's budget.`
      : `${money(perDay)}/day is the COMBINED total across both platforms, NOT ${money(perDay)} each. Meta gets ${money(split.meta)}/day and Google gets ${money(split.google)}/day, and the two shares add up to your ${money(perDay)}.`;

  sections.push({
    key: "budget",
    title: "Budget: read this first",
    intro: "Meta and Google bill the card you enter in THEIR console, directly, for the amounts below. Cram never bills you for ad spend and never touches your card.",
    fields: budget,
  });

  // ─── Meta ──────────────────────────────────────────────────────────────────
  if (hasMeta) {
    const lim = CREATIVE_LIMITS.meta;
    const objective = metaObjective(s.goal);
    const metaAds = creativesFor(creatives, "meta");
    const f: HandoffField[] = [];

    f.push({ label: "Campaign > Buying type", value: "Auction" });
    f.push({
      label: "Campaign > Objective",
      value: META_OBJECTIVE_LABEL[objective] ?? "Traffic",
      hint: `Meta's internal name for this one is ${objective}.`,
    });
    f.push({
      label: "Campaign > Special Ad Category",
      value: "None",
      hint: `Set a category ONLY if this ad is about ${SPECIAL_AD_CATEGORIES.join(" / ")}. If you do, Meta forces a ${RADIUS_MILES.metaSpecialCategoryMin} mi minimum radius and an 18-65 age range, overriding the targeting below.`,
    });
    f.push(split ? { label: "Ad set > Daily budget", value: money(split.meta), copy: split.meta.toFixed(2) } : { label: "Ad set > Daily budget", value: "Not set" });
    f.push({
      label: "Ad set > Schedule",
      value: days ? `Start today, end after ${days} days` : "Start today (set an end date)",
    });

    const metaLoc: HandoffField = geo.lat != null && geo.lng != null
      ? {
        label: "Audience > Locations",
        value: `Drop pin, ${geo.radiusMiles} mi radius`,
        copy: `${geo.lat.toFixed(6)}, ${geo.lng.toFixed(6)}`,
        hint: `Paste into the location search: ${geo.lat.toFixed(6)}, ${geo.lng.toFixed(6)}, then choose "Drop Pin" and drag the radius to ${geo.radiusMiles} mi.`,
      }
      : {
        label: "Audience > Locations",
        value: `${geo.radiusMiles} mi around your address`,
        copy: geo.address ?? undefined,
        hint: geo.address
          ? `Search this address, then switch it to "+${geo.radiusMiles} mi": ${geo.address}`
          : `Add your business address, then set the radius to ${geo.radiusMiles} mi.`,
      };
    if (geo.radiusMiles > RADIUS_MILES.max) {
      metaLoc.warn = `Meta's maximum radius is ${RADIUS_MILES.max} mi. It will clamp this ${geo.radiusMiles} mi radius.`;
    }
    if (geo.radiusMiles < RADIUS_MILES.min) {
      metaLoc.warn = `Meta's minimum radius is ${RADIUS_MILES.min} mi. It will not accept ${geo.radiusMiles} mi.`;
    }
    f.push(metaLoc);

    f.push({
      label: "Audience > Age",
      value: age.metaRange,
      hint: age.isAllAdults
        ? "No age bracket was picked, so this is Meta's full adult range, the widest and most expensive audience."
        : undefined,
    });
    f.push({ label: "Audience > Gender", value: gender.meta });

    const interests = (Array.isArray(a.interests) ? a.interests : []).map((i: unknown) => String(i)).filter(Boolean);
    f.push(interests.length
      ? {
        label: "Audience > Detailed Targeting",
        value: `${count(interests.length, "interest")}, search each by name`,
        items: interests,
        copy: interests.join("\n"),
        hint: "Type each one into the Detailed Targeting box and pick Meta's closest suggestion. Meta targets interests by internal ID and we can only supply names, so if a name returns no suggestion, skip it rather than guess.",
      }
      : { label: "Audience > Detailed Targeting", value: "Leave empty (broad)" });

    const metaNote = freshNote(a.customNote, geo.radiusMiles);
    if (metaNote) {
      f.push({
        label: "Targeting note",
        value: metaNote,
        hint: "Guidance from your plan, not a console field. Apply it as you set the audience above.",
      });
    }

    f.push({
      label: "Ad > Facebook Page",
      value: "Select your business Page",
      hint: "Required, Meta will not publish an ad without a Page you admin, and the Page name is what people see as the advertiser.",
    });
    f.push(url
      ? { label: "Ad > Website URL", value: url, copy: url }
      : { label: "Ad > Website URL", value: "(add your landing page)", warn: "No landing page is set, the click has nowhere to go." });
    if (biz.phone) {
      f.push({ label: "Ad > Call to action", value: `Call Now: ${biz.phone}`, copy: String(biz.phone) });
    }

    if (!metaAds.length) {
      f.push({
        label: "Ad > Copy",
        value: "(none generated)",
        warn: "This plan has no ad copy for Meta, write a primary text and a headline before you publish.",
      });
    }
    metaAds.forEach((c, i) => {
      const surface = c.platform ? ` (${platformLabel(String(c.platform))})` : "";
      const tag = `Ad ${i + 1}${surface}`;
      if (c.primaryText) {
        const v = String(c.primaryText);
        f.push({ label: `${tag} > Primary text`, value: v, copy: v, ...limitOf(v, lim.primaryText.max, "Meta") });
      }
      if (c.headline) {
        const v = String(c.headline);
        f.push({ label: `${tag} > Headline`, value: v, copy: v, ...limitOf(v, lim.headline.max, "Meta") });
      }
      if (c.description) {
        const v = String(c.description);
        f.push({ label: `${tag} > Description`, value: v, copy: v, ...limitOf(v, lim.description.max, "Meta") });
      }
      // The field Meta refuses an ad over. A live launch came back "imageUrl or video is
      // required", the automated path now blocks on it, and the paste-it-yourself path
      // has to say the same thing or the checklist quietly omits the one mandatory asset.
      const media = creativeMedia(c as any);
      f.push(media
        ? {
          label: `${tag} > ${media.kind === "video" ? "Video" : "Image"}`,
          value: media.url,
          copy: media.url,
          hint: "Open the link, save the file, and upload it as this ad's media. It's the same picture your preview shows.",
        }
        : {
          label: `${tag} > Image`,
          value: "(none chosen)",
          warn: "Meta won't publish an ad without an image or video, pick one in the Ads tab, or upload your own here.",
        });
    });

    sections.push({
      key: "meta",
      title: "Meta Ads Manager",
      subtitle: surfacesFor(platforms, "meta").join(", ") || undefined,
      url: CONSOLE_URL.meta,
      intro: `Every field name below is Meta's own. Character limits: Primary text ${lim.primaryText.max} · Headline ${lim.headline.max} · Description ${lim.description.max}.`,
      fields: f,
    });
  }

  // ─── Google ────────────────────────────────────────────────────────────────
  if (hasGoogle) {
    const lim = CREATIVE_LIMITS.google;
    const channel = googleChannel(s.goal);
    const googleAds = creativesFor(creatives, "google");
    const headlines = googleAds.map((c) => String(c.headline ?? "")).filter(Boolean);
    // Google fills descriptions from BOTH long fields, same as the launch payload, so
    // what the owner pastes matches what the API would have sent on their behalf.
    const descriptions = googleAds
      .flatMap((c) => [String(c.primaryText ?? ""), String(c.description ?? "")])
      .filter(Boolean);
    const f: HandoffField[] = [];

    f.push({
      label: "Campaign > Objective",
      value: GOOGLE_OBJECTIVE_LABEL[s.goal ?? ""] ?? "Leads",
      hint: `Or "Create a campaign without a goal's guidance" for full control.`,
    });
    f.push({ label: "Campaign > Campaign type", value: channel === "DISPLAY" ? "Display" : "Search" });
    f.push(split ? {
      label: "Budget > Average daily budget",
      value: money(split.google),
      copy: split.google.toFixed(2),
      hint: `AVERAGE, not a cap: Google may spend up to ${money(split.google * DAILY_OVERSPEND_MULTIPLIER.google)} on a busy day and less on a slow one, never more than ${whole(split.google * GOOGLE_MONTHLY_MULTIPLIER)} in a calendar month.`,
    } : { label: "Budget > Average daily budget", value: "Not set" });
    f.push({
      label: "Bidding > Bid strategy",
      value: "Manual CPC, Enhanced CPC on",
      hint: `Choose "Select a bid strategy directly" > Manual CPC, then tick "Help increase conversions with Enhanced CPC". Move to Maximize clicks once you have data.`,
    });
    f.push({
      label: "Bidding > Maximum CPC bid",
      value: "$1.00",
      hint: "A starting point, raise it if the campaign gets no impressions.",
    });
    f.push({
      label: "Campaign > Start and end dates",
      value: days ? `Today, ending in ${days} days` : "Today (set an end date)",
    });

    f.push(geo.lat != null && geo.lng != null
      ? {
        label: "Locations > Radius targeting",
        value: `${geo.radiusMiles} mi`,
        copy: `${geo.lat.toFixed(6)}, ${geo.lng.toFixed(6)}`,
        hint: `Locations > "Enter another location" > Radius, then paste: ${geo.lat.toFixed(6)}, ${geo.lng.toFixed(6)} and set the radius to ${geo.radiusMiles} mi.`,
      }
      : {
        label: "Locations > Radius targeting",
        value: `${geo.radiusMiles} mi around your address`,
        copy: geo.address ?? undefined,
        hint: geo.address ? `Use this address: ${geo.address}` : "Add your business address, then set the radius.",
      });
    // Google's DEFAULT here quietly spends the budget outside the radius. It is the most
    // expensive wrong default in this console, so it gets a warning, not a footnote.
    f.push({
      label: "Locations > Location options",
      value: "Presence: people in or regularly in your targeted locations",
      warn: `Google's default is "Presence or interest", which ALSO shows your ads to people merely interested in the area, spending your budget well outside your ${geo.radiusMiles} mi radius. Change it before you launch.`,
    });

    f.push({
      label: "Demographics > Age",
      value: age.googleBrackets,
      // One bracket is already the whole value, a list of one is just noise.
      items: !age.isAllAdults && age.brackets.length > 1 ? age.brackets : undefined,
      hint: age.isAllAdults
        ? `Leave every bracket on: ${GOOGLE_AGE_BRACKETS.join(", ")}, Unknown.`
        : `Untick every other bracket. Google only accepts whole brackets, there is no 27-41 here. Leave "Unknown" on unless the budget is tight.`,
    });
    f.push({ label: "Demographics > Gender", value: gender.google });

    const keywords = (Array.isArray(a.keywords) ? a.keywords : []).map((k: unknown) => String(k)).filter(Boolean);
    f.push(keywords.length
      ? {
        label: "Ad group > Keywords",
        value: `${count(keywords.length, "keyword")}, BROAD match`,
        items: keywords,
        copy: keywords.join("\n"),
        hint: `Paste them exactly as written, plain text means BROAD match, which is what this plan assumes. To tighten it: "quotes" = phrase match, [brackets] = exact match. Broad reaches the most people and wastes the most budget.`,
      }
      : {
        label: "Ad group > Keywords",
        value: "None generated",
        warn: channel === "DISPLAY"
          ? "No keywords in this plan, add your own if you want this Display campaign to target by search terms."
          : "A Search campaign with no keywords will not run. Add your own before you launch.",
      });

    const googleNote = freshNote(a.customNote, geo.radiusMiles);
    if (googleNote) {
      f.push({
        label: "Targeting note",
        value: googleNote,
        hint: "Guidance from your plan, not a console field. Apply it as you set the audience above.",
      });
    }

    f.push(url
      ? { label: "Responsive search ad > Final URL", value: url, copy: url }
      : { label: "Responsive search ad > Final URL", value: "(add your landing page)", warn: "No landing page is set, the click has nowhere to go." });
    if (biz.phone) f.push({ label: "Assets > Call asset", value: String(biz.phone), copy: String(biz.phone) });

    f.push({
      label: "Responsive search ad > Headlines",
      value: `${headlines.length} of ${lim.headline.minCount}-${lim.headline.maxCount}, ${lim.headline.max} characters max`,
      items: headlines.length ? headlines.map((h) => countedItem(h, lim.headline.max)) : undefined,
      copy: headlines.length ? headlines.join("\n") : undefined,
      warn: creativeSetWarn(headlines, "headline", lim.headline),
    });
    f.push({
      label: "Responsive search ad > Descriptions",
      value: `${descriptions.length} of ${lim.description.minCount}-${lim.description.maxCount}, ${lim.description.max} characters max`,
      items: descriptions.length ? descriptions.map((d) => countedItem(d, lim.description.max)) : undefined,
      copy: descriptions.length ? descriptions.join("\n") : undefined,
      warn: creativeSetWarn(descriptions, "description", lim.description),
    });

    sections.push({
      key: "google",
      title: "Google Ads",
      subtitle: surfacesFor(platforms, "google").join(", ") || undefined,
      url: CONSOLE_URL.google,
      intro: "Every field name below is Google's own.",
      fields: f,
    });
  }

  // ─── What only the owner can supply ────────────────────────────────────────
  const prerequisites: string[] = [];
  if (hasMeta) {
    prerequisites.push("A Facebook Page you admin. Meta won't publish an ad without one, and the Page name is what people see as the advertiser.");
    prerequisites.push("A Meta Business account with a payment method on file.");
    prerequisites.push("The Meta Pixel on your website, if you want to know which ads produced bookings rather than just clicks.");
  }
  if (hasGoogle) {
    prerequisites.push("A Google Ads account with billing set up and the account verified.");
    prerequisites.push("The Google tag on your website for conversion tracking. Without it Google optimises toward clicks, not customers.");
  }
  if (!url) prerequisites.push("A landing page for the click to go to (the Paid Ads page can build one).");
  if (active.length) {
    prerequisites.push("Create the campaign PAUSED, check the budget and targeting against this checklist, then turn it on.");
  }

  return { campaignName: s.name, budgetLine, sections, prerequisites };
}

/**
 * The same plan, as plain text for the clipboard.
 *
 * Deliberately boring: headings, blank lines, `- ` bullets. It has to survive being
 * pasted into Notes, an email, or a message to whoever actually handles the marketing,
 * so there is no alignment to break, no markdown to render as literal asterisks, and no
 * box drawing. Serialised from the structure, so it can never disagree with the screen.
 */
export function handoffToText(plan: AdHandoffPlan): string {
  const L: string[] = [];
  L.push(`LAUNCH CHECKLIST: ${plan.campaignName}`);
  L.push("");
  L.push(plan.budgetLine);

  for (const sec of plan.sections) {
    L.push("");
    L.push("");
    L.push(sec.subtitle ? `${sec.title.toUpperCase()}: ${sec.subtitle}` : sec.title.toUpperCase());
    if (sec.url) L.push(sec.url);
    if (sec.intro) L.push(sec.intro);
    L.push("");
    for (const f of sec.fields) {
      L.push(`- ${f.label}: ${f.value}`);
      if (f.items?.length) for (const item of f.items) L.push(`    ${item}`);
      // `copy` only earns its own line when it isn't already on screen. In the UI it's a
      // button, so it can sit behind a value it duplicates; in text it would just make
      // the thing a wall again, which is the exact problem this rewrite exists for.
      const shown = !f.copy
        || f.items?.length
        || f.copy.includes("\n") // parse-only: line break in our own copy field
        || f.value.includes(f.copy) // parse-only: exact copy of our own field already on the line
        || (f.hint ?? "").includes(f.copy); // parse-only: exact copy of our own field already on the line
      if (!shown) L.push(`  Paste: ${f.copy}`);
      if (f.hint) L.push(`  ${f.hint}`);
      if (f.warn) L.push(`  !! ${f.warn}`);
    }
  }

  if (plan.prerequisites.length) {
    L.push("");
    L.push("");
    L.push("YOU'LL NEED (we can't do these for you)");
    L.push("");
    for (const p of plan.prerequisites) L.push(`- ${p}`);
  }

  return L.join("\n");
}
