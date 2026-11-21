/**
 * AN AD PLAN, ONE CONTRACT (G3.15, 10-18). Horizontal: every business can plan paid ads.
 *
 * Its name, its goal, the plan in plain words, how many days it runs and where it stands (draft, live, archived). The daily
 * budget is kept with its own currency (budgetDaily in budgetCurrency, never read as dollars), and the launch's own state
 * (approved, launched, the networks' ids and numbers), the platforms and the audience are the record's bookkeeping, each in
 * a typed column (step 6, 10-19: platformKeys, audienceRadiusMiles, audienceAgeBrackets, audienceGender, audienceInterests,
 * audienceKeywords, audienceNote; they were JSON). Its ads are rows of their own (AD_CREATIVE below, table adCreatives).
 * db.ts assembles the plan's `audience` and `creatives` from them for every reader, in the shape they always had.
 *
 * Every write goes through AD_PLAN_STORE (db.ts createAdStrategy, updateAdStrategy, deleteAdStrategy are its door).
 * Nothing is deleted (rule 5): a plan he takes off is marked removed and every read leaves it out.
 */
import { adCreatives, adStrategies } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { z } from "zod";
import { fact } from "../facts";
import { entityStore } from "../store";

export const AD_PLAN_STATUSES = ["draft", "live", "archived"] as const;
const WHOLE = Number.MAX_SAFE_INTEGER;

const WORD = z.string();
/**
 * WHAT THE PLAN'S OWN DOORS KEEP ON IT (build-1031, the desk 10-30: keptByDoors): where it runs and who it reaches, the daily budget in its
 * own currency, its links, and the launch's own state and numbers. Claude reads each in the complete read and never sets one.
 */
const AD_PLAN_KEPT = {
  platforms: fact.list({ label: "runs on", column: adStrategies.platforms, item: WORD, describe: "Where it runs, by key (google_search, meta_feed, instagram_stories ...)." }),
  audienceRadiusMiles: fact.number({ label: "reach", column: adStrategies.audienceRadiusMiles, unit: "miles", min: 0, describe: "How many miles around the business it reaches." }),
  audienceAgeBrackets: fact.list({ label: "ages", column: adStrategies.audienceAgeBrackets, item: WORD, describe: "The age brackets it reaches (18-24 ... 65+); none: all adults." }),
  audienceGender: fact.text({ label: "gender", column: adStrategies.audienceGender, maxLength: 8, describe: "all, male or female." }),
  audienceInterests: fact.list({ label: "interests", column: adStrategies.audienceInterests, item: WORD, describe: "The interests it targets." }),
  audienceKeywords: fact.list({ label: "search words", column: adStrategies.audienceKeywords, item: WORD, describe: "The search keywords it targets." }),
  audienceNote: fact.words({ label: "targeting note", column: adStrategies.audienceNote, maxLength: WHOLE, notFor: [], describe: "The targeting note, in his words." }),
  budgetDaily: fact.integer({ label: "daily budget", column: adStrategies.budgetDaily, unit: "count", min: 0, describe: "The daily spend, in budgetCurrency (never read as dollars)." }),
  budgetCurrency: fact.text({ label: "budget currency", column: adStrategies.budgetCurrency, maxLength: 3, describe: "The daily budget's currency, ISO code (the ad account's own)." }),
  micrositeId: fact.integer({ label: "landing page", column: adStrategies.micrositeId, unit: "count", min: 1, describe: "The landing page it sends people to, by its #id." }),
  eventId: fact.integer({ label: "event", column: adStrategies.eventId, unit: "count", min: 1, describe: "The event it promotes, by its #id." }),
  launchStatus: fact.text({ label: "launch", column: adStrategies.launchStatus, maxLength: 20, describe: "Where the launch stands: draft, awaiting_approval, approved, launching, live, failed or paused." }),
  approvedAt: fact.datetime({ label: "approved", column: adStrategies.approvedAt, describe: "When he approved it; money moves only after this." }),
  launchedAt: fact.datetime({ label: "launched", column: adStrategies.launchedAt, describe: "When it was launched." }),
  launchError: fact.words({ label: "launch failed", column: adStrategies.launchError, maxLength: WHOLE, notFor: [], describe: "Why the launch failed, as the network said." }),
  externalCampaignId: fact.text({ label: "network campaign", column: adStrategies.externalCampaignId, maxLength: 128, describe: "The ad network's own id for the campaign." }),
  externalAdsetId: fact.text({ label: "network ad set", column: adStrategies.externalAdsetId, maxLength: 128, describe: "The ad network's own id for the ad set." }),
  impressions: fact.integer({ label: "seen", column: adStrategies.impressions, unit: "count", min: 0, describe: "Times its ads were shown, as the network reported." }),
  clicks: fact.integer({ label: "clicks", column: adStrategies.clicks, unit: "count", min: 0, describe: "Clicks on its ads, as the network reported." }),
};

export const AD_PLAN = defineEntity({
  name: "ad_plan",
  label: "ad plan",
  owner: "horizontal",
  table: adStrategies,
  idColumn: adStrategies.id,
  tenantColumn: adStrategies.businessId,
  changeKind: "ad_plan_facts",
  labelField: "name", identity: ["name"],
  // Its goal is our code (L-card 10-24: code words on cards): kept and searched, never on a card or a line.
  display: { hide: { goal: "our code for it, never on a card (the owner 10-24, rule 9)" } },
  facts: {
    name: fact.text({ label: "name", column: adStrategies.name, maxLength: 255, describe: "The plan's name." }),
    goal: fact.text({ label: "goal", column: adStrategies.goal, maxLength: 48, describe: "foot_traffic, leads, event or awareness." }),
    objective: fact.words({ label: "plan", column: adStrategies.objective, maxLength: WHOLE, notFor: ["durationDays"], describe: "The plan in plain words." }),
    durationDays: fact.integer({ label: "runs for", column: adStrategies.durationDays, unit: "days", min: 1, describe: "How many days it runs." }),
    status: fact.enum({ label: "status", column: adStrategies.status, vocabulary: AD_PLAN_STATUSES, describe: "draft, live or archived." }),
    ...AD_PLAN_KEPT,
  },
  create: { required: ["name"] },
  update: {},
  removable: { column: adStrategies.removedAt, why: "a plan he takes off leaves every list; nothing is deleted (rule 5)" },
  keptByDoors: Object.fromEntries(Object.keys(AD_PLAN_KEPT).map((k) => [k, "kept by the plan's own doors (db.ts, paidStrategy.ts), never passed"])),
  // Kept and read by nothing (build-1031 Rule 1D): the old JSON platforms, audience and ads migration 0058 copied to typed columns and
  // adCreatives, and the spend to date no stats poll has ever filled.
  unread: [adStrategies.oldPlatforms, adStrategies.oldAudience, adStrategies.oldCreatives, adStrategies.spendToDate],
});

export const AD_PLAN_STORE = entityStore(AD_PLAN);

const WORDS = Number.MAX_SAFE_INTEGER;

/** ONE AD OF A PLAN (step 6, 10-19; table adCreatives): written with the plan by db.ts createAdStrategy and updateAdStrategy. */
export const AD_CREATIVE = defineEntity({
  name: "ad_creative",
  label: "ad",
  owner: "horizontal",
  table: adCreatives,
  idColumn: adCreatives.id,
  tenantColumn: adCreatives.businessId,
  changeKind: "ad_creative",
  labelField: "headline", identity: [],
  parent: { fact: "adStrategyId", to: () => AD_PLAN as unknown as EntityContract, read: "whole" },
  facts: {
    adStrategyId: fact.ref({ label: "ad plan", column: adCreatives.adStrategyId, to: "ad_plan", describe: "The plan it is in, by #id." }),
    position: fact.integer({ label: "place", column: adCreatives.position, unit: "count", min: 0, describe: "Its place in the plan, from 0." }),
    platform: fact.text({ label: "where it runs", column: adCreatives.platform, maxLength: 32, describe: "google_search, google_display, meta_feed, instagram_feed or instagram_stories." }),
    headline: fact.words({ label: "headline", column: adCreatives.headline, maxLength: WORDS, notFor: [], describe: "Its headline." }),
    primaryText: fact.words({ label: "main words", column: adCreatives.primaryText, maxLength: WORDS, notFor: [], describe: "Its main words." }),
    description: fact.words({ label: "description", column: adCreatives.description, maxLength: WORDS, notFor: [], describe: "Its description line." }),
    imageUrl: fact.text({ label: "picture", column: adCreatives.imageUrl, maxLength: WORDS, describe: "Its picture, an http or https address." }),
    videoUrl: fact.text({ label: "video", column: adCreatives.videoUrl, maxLength: WORDS, describe: "Its video, an http or https address." }),
  },
  create: { required: ["adStrategyId", "position"] },
  update: {},
  removable: { column: adCreatives.removedAt, why: "an ad a rewrite leaves off is marked, never deleted (rule 5)" },
});
