import { TRPCError } from "@trpc/server";
import { draftCampaign, moveCampaignSend, reworkUnsentCampaign } from "../campaigns";
import { z } from "zod";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getBusinessById,
  getPartnerBusinessById,
  insertPartnerFeedItem,
  getPartnerOwnerById,
  getAllBusinessesExcept,
  createPartnership,
  getPartnershipsForBusiness,
  getPartnershipByInviteToken,
  updatePartnership,
  createPartnershipMessage,
  getPartnershipMessages,
  getMessagesForPartnerships,
  createCoMarketingCampaign,
  getCoMarketingCampaignsForBusiness,
  getCoMarketingCampaignsByPairKey,
  getCoMarketingCampaignsBetween,
  getBusinessesByIds,
  getTasksByBusiness,
  getUserById,
  getCoMarketingCampaignById,
  updateCoMarketingCampaign,
  deleteCoMarketingCampaign,
  insertFeedItem,
  getCustomersByBusinessId,
  getReviewsByBusinessId,
  getActiveStrategy,
  createStrategy,
  insertStrategyItems,
} from "../db";
import { changeOffer, makeOffer } from "../offers";
import { createTask, removeTask, reopenTask, scheduledValues, writeTask } from "../taskStore";
import { invokeLLM } from "../_core/llm";
import { discoverPartnerEmail, type EmailSource } from "../partnerEmail";
import { scorePartnerFit, categoryFitFromRank } from "../partnerFit";
import { extractJsonObject, industryLabel, locationHint } from "../businessContext";
// Geocodes the owner's address so a partner card can show a real distance. Reused rather
// than reimplemented, `businesses` stores an address but no coordinates.
import { resolveGeoTarget } from "../ads";
import { formatInZone, safeZone } from "../timezone";
import { textSearchBusinesses, placeDetails, cleanWebsiteUrl, placeMapsUrl } from "../places";

/** Compact profile of a business used to help the AI design a tailored joint
 *  campaign, audience size, rating, and what they offer. Best-effort. */
async function partnerProfile(bizId: number): Promise<string> {
  try {
    // Another account's size, as a count and an average only: read outside the wall, on purpose.
    const [custs, reviews] = await outsideScope(() => Promise.all([getCustomersByBusinessId(bizId), getReviewsByBusinessId(bizId)]));
    // Reviews given no stars are left out of the average and its count (rule 3).
    const stars = averageStars(reviews);
    const avg = stars == null ? null : stars.toFixed(1);
    return `~${custs.length} customers${avg ? `, ${avg}★ (${starred(reviews).length} reviews)` : ""}`;
  } catch { return ""; }
}
import { nanoid } from "nanoid";
import { ENV } from "../_core/env";
import { outsideScope } from "../tenant";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { namePossessive } from "../../shared/possessive";

import { averageStars, starred } from "../../shared/reviewWords";

/** Draft the PITCH sent TO a prospective partner business, partner-facing
 *  outreach ("I run X nearby, want to team up on…"), NOT a customer message.
 *  This is what "Propose" produces: you reach out to the company FIRST; the
 *  customer-facing campaign only comes later, after they've agreed. A failed
 *  model call throws its own error to the owner; no template stands in. */
async function draftPartnerPitch(
  biz: any,
  input: { partnerBusinessId?: number; partnerName?: string; seedIdea?: string; partnerReviews?: Array<{ rating: number; text: string }> },
): Promise<string> {
  let partnerName = (input.partnerName ?? "").trim() || "there";
  let partnerDesc = "a local business";
  if (input.partnerBusinessId != null) {
    const partner = await getPartnerBusinessById(input.partnerBusinessId);
    if (partner) { partnerName = partner.name; partnerDesc = partner.vertical || industryLabel(partner.industry); }
  }
  const ownDesc = biz.vertical || industryLabel(biz.industry);

  // What their own customers say. Referencing it is what makes the message read as
  // written by a neighbour who looked them up, the single biggest difference between
  // this and a mail-merge. Grounded strictly: the model may only use what's here, so it
  // can't flatter them for something they don't actually do.
  const reviews = (input.partnerReviews ?? []).filter((r) => r.text);
  const reviewBlock = reviews.length
    ? `\nWhat THEIR customers say about them (real Google reviews. Use these, do not invent any others):\n${reviews.map((r) => `- (${r.rating}★) ${r.text}`).join("\n")}\n`
    : "";

  const prompt = `Write a short, warm outreach message FROM ${biz.name} (a ${ownDesc}${locationHint(biz.address) ? ` in ${locationHint(biz.address)}` : ""}) TO ${partnerName} (${partnerDesc}) proposing a local co-marketing partnership, teaming up to cross-promote to each other's customers so you both win new local business.
${input.seedIdea ? `A specific idea to anchor it: ${input.seedIdea}.` : ""}${reviewBlock}
Rules: it is addressed to the PARTNER business owner (NOT to customers), so do NOT use any {customer_name} token or greeting to a customer. 2-4 sentences, friendly and concrete, propose one simple joint offer, and invite them to team up. No placeholders/brackets, no subject line, no quotes.
${reviews.length ? `IMPORTANT: open by referring to ONE specific thing their reviewers praise, in your own words and WITHOUT quoting a review or mentioning reviews/ratings at all. It should sound like you know the place, not like you read their Google page. Only say what the reviews above actually support.` : ""}
Return ONLY the message text.`;
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You write concise, friendly B2B partnership-outreach messages between two local businesses. Return only the message text." },
      { role: "user", content: prompt },
    ],
  });
  const txt = ((resp.choices[0]?.message?.content as string) ?? "").trim();
  if (!txt) throw new Error("The partner pitch was not written: the model returned no text.");
  return txt.replace(/^["']|["']$/g, ""); // parse-only: quote marks round the model's reply
}

/**
 * The same approach, written for the channel it's actually going out on.
 *
 * Most local businesses publish no email, or publish a template's filler address, so
 * "email them" is frequently not an option at all, and a flow that only knows how to
 * email is a dead end for the majority of good prospects. A phone number and a street
 * address are almost always there.
 *
 * A 4-sentence email pasted into a text message reads like spam, and read aloud on the
 * phone it reads like a script being read aloud. So each channel gets its own draft:
 * short and plain for a text, talking points (not prose) for a call, one line for
 * walking in. We only SEND email; the rest we write and the owner delivers.
 */
export type OutreachChannel = "email" | "sms" | "call" | "visit";

const CHANNEL_BRIEF: Record<Exclude<OutreachChannel, "email">, string> = {
  // say-ok: an instruction to the model, not words to him
  sms: "Write a TEXT MESSAGE. Max 2 short sentences, under 300 characters, plain and casual, how a person actually texts. Say who you are, the one thing you're proposing, and ask if they're interested. No greeting line, no sign-off block, no emoji.",
  call: "Write 3 short TALKING POINTS for a phone call, as bullet lines starting with '- '. Not a script to read aloud: the opener (who you are and why you're calling), the offer in one line, and the ask. Keep each under 15 words.",
  visit: "Write ONE sentence the owner can say when they walk in and introduce themselves, natural spoken English, not written English. Under 30 words.",
};

async function draftOutreachForChannel(
  biz: any,
  opts: { partnerName: string; partnerDesc: string; seedIdea?: string; channel: Exclude<OutreachChannel, "email">; mode: DiscoveryMode },
): Promise<string> {
  const ownDesc = biz.vertical || industryLabel(biz.industry);
  const where = locationHint(biz.address) ? ` in ${locationHint(biz.address)}` : "";
  const aim = opts.mode === "customer"
    ? `You want ${opts.partnerName} to become a CUSTOMER of ${biz.name}. You are selling to them, not proposing a mutual promotion.`
    : `You want to team up with ${opts.partnerName} on a local cross-promotion, so you both reach each other's customers.`;
  const prompt = `You are ${biz.name}, a ${ownDesc}${where}. You are reaching out to ${opts.partnerName} (${opts.partnerDesc}), a nearby business.
${aim}
${opts.seedIdea ? `Anchor it on this: ${opts.seedIdea}.` : ""}
${CHANNEL_BRIEF[opts.channel]}
No placeholders or square brackets, no subject line, no quotes. Return ONLY the text.`;
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You write short, natural B2B outreach for a business owner. Return only the text, nothing else." },
      { role: "user", content: prompt },
    ],
  });
  const txt = ((resp.choices[0]?.message?.content as string) ?? "").trim();
  if (!txt) throw new Error(`The ${opts.channel} outreach was not written: the model returned no text.`);
  return txt.replace(/^["']|["']$/g, ""); // parse-only: quote marks round the model's reply
}

/** Turn an APPROVED co-marketing deal into a real Offer, so every other agent
 *  knows about it: the receptionist can quote it to a caller ("show your X
 *  receipt for 10% off"), and social / microsite / email generation pick it up
 *  via getActiveOffers. Gated on approval on purpose, an unapproved draft must
 *  never have the phone promising something the owner hasn't agreed to.
 *  `startsAt` = the launch date, so it only goes live when the campaign does.
 *  Idempotent: updates the offer it already created instead of duplicating. */
async function syncOffer(biz: any, camp: any, launch: Date | null, where: string[]) {
  try {
    const description = [
      camp.offer,
      where.length > 1 ? `Where to find ${where[0]}: ${where.slice(1).join(" · ")}` : null,
      camp.partnerName ? `This is a co-marketing partnership with ${camp.partnerName}.` : null,
    ].filter(Boolean).join("\n");
    const fields = {
      title: String(camp.title).slice(0, 250),
      description,
      startsAt: launch ?? null, // live only from the agreed launch moment
      status: "active", // re-approving revives an offer that was archived
    };
    // THROUGH THE OFFER'S STORE (G3.14c): checked and logged; a refusal is said in the log, the send still stands.
    if (camp.offerId) {
      const w = await changeOffer(biz.id, camp.offerId, fields, { op: "co_marketing" });
      if (!w.ok) console.error(`[coMarketing.syncOffer] biz=${biz.id}: offer #${camp.offerId} not changed: ${w.refused}`);
      return;
    }
    const created = await makeOffer(biz.id, {
      title: fields.title, ...(fields.description ? { description: fields.description } : {}), ...(fields.startsAt ? { startsAt: fields.startsAt.toISOString() } : {}),
      dealType: "other", audience: "all", status: "active",
    }, "ai", { op: "co_marketing" });
    if (!created.ok) { console.error(`[coMarketing.syncOffer] biz=${biz.id}: no offer made: ${created.refused}`); return; }
    await updateCoMarketingCampaign(biz.id, camp.id, { offerId: created.id } as any);
  } catch (e: any) {
    console.error("[coMarketing.syncOffer]", e?.message); // non-fatal, the send still stands
  }
}

/** THE TASK QUEUE IS THE SCHEDULER. Setting `campaigns.scheduledFor` alone does
 *  nothing, `runDueScheduledActions()` only fires a campaign when a due TASK
 *  carries a scheduled action pointing at it (scheduledCampaignId). This creates/moves that task.
 *  Idempotent: reuses the campaign's existing task instead of queueing a second
 *  send, and clearing the date stands the timer down. Resets `remindedAt` so a
 *  rescheduled task can be claimed again by the scheduler's double-send guard. */
async function syncSendSchedule(businessId: number, campaignId: number, title: string, launch: Date | null) {
  try {
    const tasks = await getTasksByBusiness(businessId);
    const existing = tasks.find((t) => t.scheduledCampaignId === campaignId);
    const future = !!launch && launch.getTime() > Date.now();

    if (!future) {
      // No usable launch date → make sure no stale timer is left armed: taken off the list, kept (rule 5). Nothing was
      // sent, so it is no Done line.
      if (existing && existing.status === "pending") await removeTask(businessId, existing.id);
      return null;
    }
    const scheduled = scheduledValues({
      action: "create_campaign",
      args: { campaignType: "email", goal: title },
      sendToAll: true, // auto-send at the due time (owner already approved)
      campaignId,
    });
    if (existing) {
      if (existing.status === "done") await reopenTask(businessId, existing.id);
      await writeTask(businessId, existing.id, { dueAt: launch, status: "pending", remindedAt: null, ...scheduled }, { op: "reschedule" });
      return existing.id;
    }
    const created = await createTask(businessId, {
      title: `Send: ${title}`, description: null, platform: null,
      assignedTo: null, instructions: null, dueAt: launch, status: "pending", ...scheduled,
    });
    return created.id;
  } catch (e: any) {
    console.error("[coMarketing.syncSendSchedule]", e?.message);
    return null;
  }
}

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

function pub(b: any) {
  return {
    id: b.id, name: b.name, vertical: b.vertical, industry: b.industry, address: b.address,
    // Enough to tell two same-named businesses apart and know who you're
    // proposing to BEFORE you click, several accounts share a name, so the
    // location + a line about them is what actually disambiguates.
    city: locationHint(b.address) || "",
    photoUrl: /* rule4-ok: a picture of the business to show, its Google photo else its logo; never said as either */ b.googlePhotoUrl ?? b.logoUrl ?? null,
    // Its own one-line description; its knowledge base is another fact (build-1031 Rule 4).
    blurb: (b.description ?? "").toString().trim().slice(0, 160) || null,
    website: b.website ?? null,
  };
}

/** Core: AI-draft a joint offer + a shared message for a co-marketing campaign.
 *  Shared by the "Draft campaign" box AND the one-click "Add/Propose & draft"
 *  discovery flow, so adding a partner always produces a reviewable, editable
 *  deal (never a silent, empty partnership row). A failed model call throws its
 *  own error and nothing is saved; no default copy stands in. */
async function draftJointCampaign(
  biz: any,
  input: {
    /** The partnership it is with, by #id (G3.15): who the partner is comes from it, never from a name typed. */
    partnershipId: number;
    partnerBusinessId?: number; partnerName?: string;
    type: "cross_offer" | "poster" | "event"; focus: string;
    pairKey?: string; launchAt?: Date | null;
    // When mirroring to the partner: the deal is ALREADY agreed, so lock the terms
    // and only re-voice the customer message. Both halves must promise the same thing.
    fixedOffer?: string;
    // …and carry ONE campaign name across both halves, so partners talking to each
    // other aren't looking at the same campaign under two different names.
    fixedTitle?: string;
  },
) {
  let partnerName = (input.partnerName ?? "").trim();
  let partnerDesc = "a local business";
  let partnerId: number | null = null;
  let partnerStats = "";
  if (input.partnerBusinessId != null) {
    const partner = await getPartnerBusinessById(input.partnerBusinessId);
    if (!partner) throw new TRPCError({ code: "NOT_FOUND", message: "That partner is no longer there." });
    partnerId = partner.id;
    partnerName = partner.name;
    partnerDesc = partner.vertical || industryLabel(partner.industry);
    partnerStats = await partnerProfile(partner.id); // audience/rating → tailored strategy
  }
  // Our own side's stats too, so the AI balances the exchange (who has the
  // bigger list, complementary audiences, etc.).
  const ownStats = await partnerProfile(biz.id);

  const typeBrief =
    input.type === "poster"
      ? `Make a CO-BRANDED POSTER. "offer" = the poster's big headline + the deal (short, punchy, print-ready). "sharedMessage" = a one-line tagline featuring both business names.`
      : input.type === "event"
      ? `Make a JOINT EVENT/BUNDLE. "offer" = the combined event/bundle deal. "sharedMessage" = an invite both send to their lists.`
      : `Make a CROSS-OFFER. "offer" MUST be RECIPROCAL and spell out BOTH directions in one line, (a) what ${namePossessive(biz.name)} customers get when they visit ${partnerName}, AND (b) what ${namePossessive(partnerName)} customers get when they visit ${biz.name}. A one-directional deal is INVALID: each business has to have something to offer its own list, or one side has nothing to send. "sharedMessage" = only direction (a): ${namePossessive(biz.name)} email to ${namePossessive(biz.name)} own customers.`;

  const prompt = `Design a co-marketing campaign where two local businesses promote each other.

Business A: ${biz.name}, ${biz.vertical || industryLabel(biz.industry)}${ownStats ? ` (${ownStats})` : ""}${biz.knowledgeBase ? `. About: ${biz.knowledgeBase}` : ""}
Business B: ${partnerName}, ${partnerDesc}${partnerStats ? ` (${partnerStats})` : ""}
Use each business's audience size and what they offer to design a balanced, complementary exchange (e.g. steer traffic toward the one that needs it, match the offer value to each list).
Focus: ${input.focus}
Type: ${input.type}. ${typeBrief}
${input.fixedOffer ? `
THE DEAL IS ALREADY AGREED: these exact terms, do NOT alter, extend or re-price them:
"${input.fixedOffer}"
Return that same deal verbatim as "offer". Write ONLY "sharedMessage" fresh.

DIRECTION: this is the part that is easy to get wrong:
The deal above covers BOTH businesses. Write ONLY the half that applies to ${namePossessive(biz.name)} OWN customers, what THEY receive when they go to ${partnerName}. The reader is already a ${biz.name} customer, so you are sending them OUT to ${partnerName}.
NEVER tell them to show a ${partnerName} card/receipt/ticket at ${biz.name}, that is the other business's half and is useless to this reader. If the deal above only names a perk for ${namePossessive(partnerName)} customers, then invite ${namePossessive(biz.name)} customers to visit ${partnerName} and mention the partnership, rather than restating that half back at them.

OCCASION: keep the specific hook from "Focus" above (the event, day or moment), both partners' emails must be recognisably about the SAME thing. Do not fall back to generic phrasing like "exclusive access" when Focus names a concrete occasion.` : ""}

"sharedMessage" is ONE plain-string email, written by ${biz.name} to ${namePossessive(biz.name)} OWN customers, in ${namePossessive(biz.name)} voice, sending them to ${partnerName}. ONE direction only.
It MUST read as coming FROM ${biz.name}. Say plainly that WE (${biz.name}) arranged this, e.g. "we've teamed up with ${partnerName}" / "as a ${biz.name} regular, you get…". A reader must never wonder who is emailing them or why they're being sent somewhere else; an email that only says "enjoy X at ${partnerName}" with no mention of ${biz.name} reads like a stray advert for a competitor. Use "we"/"our" for ${biz.name}.
Then name ${partnerName} and exactly what the reader gets there.
Do NOT write ${namePossessive(partnerName)} version, do NOT restate the same offer from the other side, and do NOT return an object or a list of variants, ${partnerName} writes their own email to their own list. Use the token {customer_name} EXACTLY ONCE, at the start. Keep it to 2-3 short sentences. No repetition.

Return STRICT JSON only (every value a plain string):
{ "title": "campaign name", "offer": "...", "sharedMessage": "..." }`;

  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You design win-win local co-marketing campaigns. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const raw = (resp.choices[0]?.message?.content as string) ?? "";
  const out: any = extractJsonObject(raw);
  if (!out) throw new Error(`The joint campaign was not written: the model's reply was not JSON: ${raw.slice(0, 200) || "(empty reply)"}`);

  // The LLM sometimes returns offer/sharedMessage as a nested OBJECT (e.g.
  // {headline, deal} for a poster) instead of a string. A naive .toString()
  // on that yields the literal "[object Object]", which then shows on the
  // campaign card. Coerce any shape to readable text before persisting.
  //  `pickFirst` matters for sharedMessage: the model often returns BOTH sides'
  //  emails (one per business). Joining those produced one bloated message that
  //  said the same thing twice from opposite perspectives, with two
  //  {customer_name} tokens. Each business owns its own row, so take the FIRST
  //  variant only. `offer` still joins (a poster's headline + deal is one deal).
  const asText = (v: any, pickFirst = false): string => {
    if (v == null) return "";
    if (typeof v === "string") return v.trim();
    const parts = (Array.isArray(v) ? v : typeof v === "object" ? Object.values(v) : [v])
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter(Boolean);
    if (!parts.length) return "";
    return pickFirst ? parts[0] : parts.join(Array.isArray(v) ? " " : ", ");
  };

  //  Last-resort guard: if a single string still carries two customer greetings,
  //  it's two emails welded together, keep only the first.
  const oneMessage = (s: string): string => {
    const second = s.indexOf("{customer_name}", s.indexOf("{customer_name}") + 1);
    if (second === -1) return s;
    return s.slice(0, second).replace(/[\s—–-]+$/, "").trim(); // parse-only: em dash punctuation
  };

  const campaign = await createCoMarketingCampaign({
    businessId: biz.id, partnerBusinessId: partnerId, partnerName, partnershipId: input.partnershipId, type: input.type,
    title: (input.fixedTitle ?? asText(out.title)).slice(0, 250),
    // Terms come from the agreed deal when mirroring, never re-invented.
    offer: input.fixedOffer ?? asText(out.offer),
    sharedMessage: oneMessage(asText(out.sharedMessage, true)),
    status: "draft",
    pairKey: input.pairKey ?? null,
    launchAt: input.launchAt ?? null,
  } as any);
  try { await insertFeedItem({ businessId: biz.id, feedType: "campaign", agentType: "marketer", content: `Drafted a co-marketing ${input.type.replace("_", "-")} with ${partnerName}, review it in Co-Marketing.` } as any); } catch { /* non-fatal */ }
  return campaign;
}

/** Straight-line miles between two points. Google gives us coordinates on every Text
 *  Search hit, so "1.2 mi away" costs nothing extra, and a partner's distance is the
 *  single most decisive fact on a card: nobody cross-promotes with a shop 40 miles away. */
export function distanceMiles(
  aLat: number | null, aLng: number | null,
  bLat: number | null, bLng: number | null,
): number | null {
  if (aLat == null || aLng == null || bLat == null || bLng == null) return null;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 3958.8; // Earth radius, miles
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
}

export type SuggestedPartner = {
  placeId: string;
  name: string;
  address: string;
  rating: string;
  reviewCount: number;
  category: string;
  whyFit: string;
  suggestedOffer: string;
  /** Through our proxy, never a Google URL carrying the API key. */
  photoUrl: string;
  distanceMiles: number | null;
  lat: number | null;
  lng: number | null;
  /** 0–100 relevance, see server/partnerFit.ts. Drives the order they're shown in. */
  fitScore: number;
  /** One-line justification for that ranking, shown on the card. */
  fitReason: string;
  /** Google Maps link, what a business with no website of its own is looked up by. */
  mapsUrl: string;
};

/**
 * Find real, nearby, COMPLEMENTARY businesses to co-market with.
 *
 * Extracted out of the `suggestPartners` procedure so the ORCHESTRATOR can call it too -
 * a tRPC procedure is only reachable over HTTP from the client, so the crew could never
 * "find me partners" on its own while this logic lived inside one.
 *
 * Two stages: the model proposes complementary CATEGORIES (never competitors), then
 * Google Places turns each category into actual businesses. If Places is unconfigured we
 * still return the categories, so the owner gets partner TYPES to chase rather than
 * invented business names.
 */
/**
 * Discovery results, kept per business so "show me another" is FREE.
 *
 * ⚠️ Every Google Places Text Search is a billed call, and every photo we render is
 * another. The old code searched all 5 categories up front and returned ~15 businesses
 * with 15 photos, for a UI that shows ONE at a time. The owner paid for 15 to look at 1.
 *
 * So: search only as many categories as it takes to fill the page, cache what we got, and
 * spend again only when the owner asks for more.
 */
const discoverCache = new Map<string, { cats: any[]; results: SuggestedPartner[]; nextCat: number; at: number }>();
const cacheKey = (businessId: number, mode: string, focus = "") => `${businessId}:${mode}:${focus.toLowerCase()}`;
const DISCOVER_TTL_MS = 30 * 60 * 1000;
/** Businesses per Places search we keep. Places returns ~20; we don't need or want them all. */
const PER_CATEGORY = 3;

/**
 * WHY we're looking up nearby businesses, it changes who counts as a good result.
 *
 *  • "partner" , complementary businesses to CO-MARKET with. A coffee shop next to a
 *                 co-working space: different offering, shared customers, mutual promo.
 *  • "customer", businesses that would BUY from this owner. For a co-working space
 *                 that's nearby startups and small agencies, leads, not partners.
 *
 * Same Places machinery, same email discovery, completely different ranking and pitch.
 * Conflating the two is why "find me businesses" used to only ever mean co-marketing.
 */
export type DiscoveryMode = "partner" | "customer";

export async function findPartnersFor(
  biz: any,
  opts: { limit?: number; refresh?: boolean; mode?: DiscoveryMode; focus?: string } = {},
): Promise<{
  businesses: SuggestedPartner[];
  categories: Array<{ category: string; query: string; whyFit: string; suggestedOffer: string }>;
  placesUsed: boolean;
  hasMore: boolean;
  mode: DiscoveryMode;
}> {
  const limit = Math.max(1, /* rule4-ok: the page size or window when none is asked, not a record's value */ opts.limit ?? 5); // as many as asked; the next page is "more"
  const mode: DiscoveryMode = opts.mode ?? "partner";
  // What they're actually promoting, when it isn't simply "the business".
  //
  // ⚠️ This is the fix for the worst failure we've had: an owner said they were opening a
  // CO-WORKING SPACE above their dental practice and got back beauty salons and gyms -
  // perfectly good partners for a dentist, nonsense for a co-working space. The account's
  // vertical is "dental", so every signal came from dental. A new room, service or venture
  // needs partners for THAT, and no amount of better ranking can fix the wrong question.
  const focus = (opts.focus ?? "").trim();

  // Serve from cache when we already have enough, no LLM call, no Places call, no spend.
  // Keyed by mode too: partners and prospects are different lists for the same business.
  const cached = discoverCache.get(cacheKey(biz.id, mode, focus));
  if (cached && !opts.refresh && Date.now() - cached.at < DISCOVER_TTL_MS) {
    if (cached.results.length >= limit || cached.nextCat >= cached.cats.length) {
      return {
        businesses: cached.results.slice(0, limit),
        categories: cached.cats,
        placesUsed: cached.results.length > 0,
        hasMore: cached.results.length > limit || cached.nextCat < cached.cats.length,
        mode,
      };
    }
  }
  return findPartnersUncached(biz, limit, mode, focus, cached && !opts.refresh ? cached : null);
}

async function findPartnersUncached(
  biz: any,
  limit: number,
  mode: DiscoveryMode,
  focus: string,
  resume: { cats: any[]; results: SuggestedPartner[]; nextCat: number } | null | undefined,
): Promise<{
  businesses: SuggestedPartner[];
  categories: Array<{ category: string; query: string; whyFit: string; suggestedOffer: string }>;
  placesUsed: boolean;
  hasMore: boolean;
  mode: DiscoveryMode;
}> {
  const city = locationHint(biz.address) || "nearby";
  const accountVertical = biz.vertical || industryLabel(biz.industry);
  // When the owner named a specific thing they're launching, THAT is what we're finding
  // partners/buyers for, the account's own vertical becomes background, not the subject.
  const vertical = focus || accountVertical;
  const focusNote = focus
    ? `
IMPORTANT: ${biz.name} is primarily a ${accountVertical}, but this request is specifically about: ${focus}. Choose categories that fit ${focus}, NOT ones that merely suit a ${accountVertical}. If the two would give different answers, follow ${focus}.
`
    : "";

  // Where the OWNER is, so each card can state a real distance. `businesses` stores no
  // coordinates (only an address), so geocode it once here rather than per partner -
  // reusing the paid-ads helper, which already caches nothing but is a single call and
  // degrades to nulls when unkeyed (distance then simply isn't shown).
  let ownLat: number | null = null;
  let ownLng: number | null = null;
  try {
    const geo = await resolveGeoTarget(biz);
    ownLat = geo.lat;
    ownLng = geo.lng;
  } catch { /* no distance is fine; a wrong distance would not be */ }

  // 1) LLM → complementary categories + why + a suggested joint offer.
  // Skipped entirely when we're just topping up an existing run, the categories don't
  // change, so re-asking the model would be a second bill for the same answer.
  // A failed call throws its own error, and a reply with no categories says so; an empty list
  // is never handed back as "no partners" (the owner, 10-05).
  let cats: Array<{ category: string; query: string; whyFit: string; suggestedOffer: string }> = resume?.cats ?? [];
  if (!resume) {
    const resp = await invokeLLM({
      messages: mode === "customer"
        ? [
          { role: "system", content: "You find local businesses that would BUY from the owner, B2B prospects, not partners. Output STRICT JSON only." },
          { role: "user", content: `A ${vertical} called "${biz.name}" in ${city} wants to find nearby businesses that would become its CUSTOMERS.${focusNote}
List 5 types of local ORGANISATION that plausibly need what a ${vertical} sells, and would pay for it, ORDERED STRONGEST FIRST: position 1 must be the likeliest buyer, position 5 the least likely of the five. The order is used directly, so it matters more than any score you give.
Think about who actually writes the cheque: for a co-working space that's startups, small agencies, remote-first teams and solo consultants; for a commercial cleaner it's offices, clinics and gyms; for a caterer it's offices and event venues.
CRITICAL: these are BUYERS, not co-marketing partners. Do NOT list another ${vertical}, and do not list a business only because its customers overlap. It must plausibly buy the service itself.
For each give: "category" (e.g. "Early-stage startup"), "query" (a Google Maps search like "startups in ${city}"), "whyFit" (one line on why they'd need it), "suggestedOffer" (a one-line opening offer that would get a reply, e.g. a free day pass), and "fit", an HONEST 1-10 score for how likely this type is to actually buy from a ${vertical}. Use the full range: 9-10 only if they clearly and regularly need this exact service, 5 if it's occasional or incidental, 1-3 if you're reaching. Do NOT give everything an 8.
Return JSON: {"partners":[{"category":"Early-stage startup","query":"startups in ${city}","whyFit":"","suggestedOffer":"","fit":9}]}` },
        ]
        : [
          { role: "system", content: "You find COMPLEMENTARY local businesses for co-marketing: different businesses that attract the same customers but sell something the owner does NOT sell. Output STRICT JSON only." },
          { role: "user", content: `A ${vertical} called "${biz.name}" in ${city} wants co-marketing partners nearby.${focusNote}
List 5 complementary business CATEGORIES whose customers overlap with theirs, ORDERED STRONGEST FIRST: position 1 must be the single best partner type, position 5 the weakest of the five. The order is used directly, so it matters more than any score you give.
CRITICAL: never suggest a competitor, do NOT suggest another ${vertical}, or any business that sells the same kind of product/service they do (for an ice cream shop that means NO other ice cream/dessert/frozen-yogurt/cafe shops). Only DIFFERENT industries (e.g. for an ice cream shop: movie theater, bowling alley, arcade, kids' activity center, gym, bookstore, toy store).
For each give: "category" (e.g. "Movie theater"), "query" (a Google Maps search like "movie theaters near ${city}"), "whyFit" (one line on why their customers overlap), "suggestedOffer" (a one-line joint cross-offer idea), and "fit", an HONEST 1-10 score for how strong the MUTUAL benefit is. Use the full range: 9-10 only when the same person plausibly uses both in the same week and each side gains real customers, 5 for a loose overlap, 1-3 when you're stretching to justify it. Do NOT give everything an 8, a weak match scored honestly is more useful than a flattering one.
Return JSON: {"partners":[{"category":"Movie theater","query":"movie theaters near ${city}","whyFit":"","suggestedOffer":"","fit":8}]}` },
        ],
    });
    const text = String(resp.choices[0]?.message?.content ?? "");
    const parsed = extractJsonObject(text) as any;
    cats = (Array.isArray(parsed?.partners) ? parsed.partners : [])
      .filter((c: any) => c && String(c.category ?? "").trim())
      .slice(0, 5);
    if (!cats.length) throw new Error(`No ${mode === "customer" ? "buyer" : "partner"} types were found: the AI's reply had none in it: ${text.slice(0, 300) || "(empty)"}`);
  }

  // 2) For each category, pull REAL nearby businesses from Places (best-effort).
  const ownName = biz.name.toLowerCase();
  const ownVertical = (biz.vertical || industryLabel(biz.industry)).toLowerCase();
  const results: SuggestedPartner[] = resume ? [...resume.results] : [];
  const seen = new Set<string>(results.map((r) => r.name.toLowerCase()));
  let catIdx = resume?.nextCat ?? 0;
  for (; catIdx < cats.length; catIdx++) {
    // Stop the moment we can fill the page. Each extra category is another billed
    // Text Search for businesses the owner may never scroll to.
    if (results.length >= limit) break;
    const c = cats[catIdx];
    const found = await textSearchBusinesses(c.query || `${c.category} near ${city}`);
    for (const b of found.slice(0, PER_CATEGORY)) {
      const key = b.name.toLowerCase();
      if (key === ownName || seen.has(key)) continue;
      if (b.vertical && b.vertical.toLowerCase() === ownVertical) continue; // skip same-type competitors
      // Places sometimes returns fragments ("Pre-") or unit/suite entries at the
      // owner's OWN address. Both look broken on a card the owner is asked to
      // judge a business from, so drop them rather than showing a stub.
      if (b.name.trim().length < 3 || /^[^A-Za-z0-9]*$/.test(b.name)) continue; // parse-only: a name with no letter or digit
      const d = distanceMiles(ownLat, ownLng, b.lat, b.lng);
      if (d === 0) continue; // same building as them — almost always the owner's own listing
      const fit = scorePartnerFit({
        // Rank-blended, not the raw self-score: the model rates every category it
        // suggested a 9 or 10, so its ORDER is the honest signal. See categoryFitFromRank.
        categoryFit: categoryFitFromRank(Number((c as any).fit) || 5, catIdx, Math.max(1, cats.length)),
        distanceMiles: d, rating: b.rating, reviewCount: b.reviewCount, mode,
      });
      seen.add(key);
      results.push({
        // placeId lets us fetch their PHONE on demand (one Place Details call)
        // only if the owner actually adds them, Text Search has no contact data.
        placeId: b.placeId,
        name: b.name, address: b.address, rating: b.rating, reviewCount: b.reviewCount,
        category: c.category, whyFit: c.whyFit, suggestedOffer: c.suggestedOffer,
        photoUrl: b.photoUrl,
        distanceMiles: d,
        lat: b.lat, lng: b.lng,
        fitScore: fit.score,
        fitReason: fit.reason,
        // Always present. A website is not, plenty of local businesses have none, and
        // the owner still needs a way to look them up before walking in.
        mapsUrl: placeMapsUrl(b.placeId, b.name),
      });
    }
  }
  // Best FIT first, not merely closest. Sorting by distance alone is what put a hair
  // salon at the top for a co-working space: it was 0.2 miles away and nothing else
  // counted. See server/partnerFit.ts for what the score weighs.
  results.sort((a, b) => b.fitScore - a.fitScore);

  discoverCache.set(cacheKey(biz.id, mode, focus), { cats, results, nextCat: catIdx, at: Date.now() });

  // If Places is unconfigured/empty, still return the AI categories so the owner
  // has partner TYPES to pursue (honest: no invented business names).
  return {
    businesses: results.slice(0, limit),
    categories: cats,
    placesUsed: results.length > 0,
    // More to show without spending, or more categories left we could still search.
    hasMore: results.length > limit || catIdx < cats.length,
    mode,
  };
}

/**
 * Draft an outreach pitch to ONE named local business, and park it for review.
 *
 * Exists so the orchestrator can do this from chat. `addPartnerAndDraft` below already
 * does it, but only as a tRPC mutation the partner card calls, so an opportunity card
 * saying "pitch your space" had nothing to run, and an offer with no handler behind it is
 * the one thing the offers registry exists to prevent.
 *
 * The difference from the partner-card path is the BRIEF, not the plumbing. That path
 * pitches a standing cross-promotion ("let's send each other customers"); this one pitches
 * a specific occasion ("host your event in my room on the 14th"), which arrives as
 * `angle` and becomes the pitch's seed idea.
 *
 * ⚠️ DRAFTS ONLY, exactly like the card path. `status: "proposed"` with a
 * `proposalMessage` and no `proposalSentAt`, reaching a real local business who never
 * opted in stays behind `sendProposal`, one per click, on the owner's explicit confirm.
 * Nothing here can put mail in front of anyone.
 */
export async function draftOutreachToBusiness(
  biz: any,
  input: { partnerName: string; angle?: string; placeId?: string | null },
): Promise<{ partnerName: string; partnershipId: number | null; hasEmail: boolean; phone: string | null }> {
  const partnerName = input.partnerName.trim();
  if (!partnerName) return { partnerName: "", partnershipId: null, hasEmail: false, phone: null };

  // Reuse an existing conversation rather than starting a second one about the same
  // business, the owner should never be looking at two drafts to the same neighbour. The same business is its place on
  // the map, by Google's own id (G3.15, rule 4): never a partnership found by its name.
  const existing = input.placeId ? (await getPartnershipsForBusiness(biz.id)).find(
    (r) => r.status !== "declined" && r.placeId === input.placeId,
  ) : undefined;
  if (existing) {
    return {
      partnerName, partnershipId: existing.id,
      hasEmail: !!existing.partnerEmail, phone: existing.partnerPhone ?? null,
    };
  }

  let phone: string | null = null;
  let address: string | null = null;
  let website: string | null = null;
  let partnerReviews: Array<{ rating: number; text: string }> = [];
  if (input.placeId) {
    try {
      const details = await placeDetails(input.placeId);
      phone = details?.phone?.trim() || null;
      address = details?.address?.trim() || null;
      website = cleanWebsiteUrl(details?.website) || null;
      partnerReviews = details?.reviews ?? [];
    } catch (e: any) {
      console.error("[coMarketing.draftOutreachToBusiness] placeDetails", e?.message);
    }
  }

  const pitch = await draftPartnerPitch(biz, { partnerName, seedIdea: input.angle, partnerReviews });

  let partnerEmail: string | null = null;
  try {
    const found = await discoverPartnerEmail(website);
    partnerEmail = found?.email ?? null;
  } catch (e: any) {
    console.error("[coMarketing.draftOutreachToBusiness] discoverPartnerEmail", e?.message);
  }

  const partnership = await createPartnership({
    businessId: biz.id, partnerName, partnerContact: null, partnerPhone: phone, placeId: input.placeId ?? null,
    partnerAddress: address, partnerWebsite: website, partnerEmail,
    status: "proposed", initiatedBy: biz.id, proposalMessage: pitch,
  } as any);

  return { partnerName, partnershipId: (partnership as any)?.id ?? null, hasEmail: !!partnerEmail, phone };
}

// ── The engine as plain functions (New feature 20) ────────────────────────────────
//
// Each of these was the body of a procedure below. They are plain functions now so the
// chat's tools (server/partnerWork.ts) run the very same code as the Co-Marketing page:
// one way to add a partner, one way to send a pitch, one way to agree, draft and share.
// The procedures call them unchanged, so the page behaves exactly as before.

/** A row of this business's partnerships by id, from either side, or undefined. */
export async function partnershipFor(biz: any, id: number) {
  return (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === id);
}

/**
 * Add a partner and draft the pitch to them: the duplicate check, the phone and website
 * from Google, the email from their own site, the drafted pitch. What `addPartnerAndDraft`
 * did, and what the chat's track_partners runs (New feature 20). Nothing is sent.
 */
export async function addPartnerAndDraftFor(
  biz: any,
  input: {
    partnerBusinessId?: number; partnerName?: string; partnerContact?: string;
    seedIdea?: string; placeId?: string; partnerAddress?: string;
  },
): Promise<{
  ok: true; partnership: any; phone: string | null;
  partnerEmail?: string | null; emailSource?: EmailSource | null; alreadyExisted?: boolean;
}> {
  if (input.partnerBusinessId != null && input.partnerBusinessId === biz.id) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Can't partner with yourself." });
  }

  // Already reaching out to them? Hand back the existing row instead of creating a
  // second one. Clicking the card twice (or re-running discovery and picking the same
  // business) was producing duplicate Outreach entries for the same partner, each with
  // its own separately-drafted pitch, so the owner couldn't tell which one was real,
  // and could email the same business twice.
  {
    // The same business by its id on Cram, or by its place on the map (Google's own id); never by its name (G3.15).
    const existing = (await getPartnershipsForBusiness(biz.id)).find((r) =>
      r.status !== "declined" && (
        (input.partnerBusinessId != null && r.partnerBusinessId === input.partnerBusinessId) ||
        (!!input.placeId && r.placeId === input.placeId)
      ),
    );
    if (existing) {
      // ⚠️ Backfill before returning. Rows created by earlier flows (or before we
      // looked anything up) can have NO phone, website or email, and handing one of
      // those back makes the card show "no contact details published", which is a lie
      // about the business rather than a gap in our data. If we have a placeId and the
      // row is bare, fill it in now.
      let row = existing;
      const bare = !existing.partnerPhone && !existing.partnerWebsite && !existing.partnerEmail;
      if (bare && input.placeId) {
        try {
          const details = await placeDetails(input.placeId);
          const site = cleanWebsiteUrl(details?.website);
          const found = site ? await discoverPartnerEmail(site) : null;
          const patch = {
            partnerPhone: details?.phone?.trim() || null,
            partnerWebsite: site || null,
            partnerAddress: details?.address?.trim() || existing.partnerAddress,
            partnerEmail: found?.email ?? null,
          };
          await updatePartnership(existing.id, patch as any);
          row = { ...existing, ...patch } as typeof existing;
        } catch (e: any) {
          console.error("[coMarketing.addPartnerAndDraft] backfill", e?.message);
        }
      }
      return {
        ok: true, partnership: row, phone: row.partnerPhone ?? null,
        partnerEmail: row.partnerEmail ?? null, emailSource: null, alreadyExisted: true,
      };
    }
  }

  if (input.partnerBusinessId != null) {
    // On-platform → "proposed" but NOT yet sent (proposalSentAt null) so the
    // owner reviews the pitch before the partner ever sees it.
    const pitch = await draftPartnerPitch(biz, {
      partnerBusinessId: input.partnerBusinessId,
      partnerName: input.partnerName?.trim(),
      seedIdea: input.seedIdea,
    });
    const partnership = await createPartnership({
      businessId: biz.id, partnerBusinessId: input.partnerBusinessId,
      status: "proposed", initiatedBy: biz.id, proposalMessage: pitch,
    } as any);
    return { ok: true, partnership, phone: null };
  }

  // Off-platform (usually a Google Maps business). Google's Text Search has
  // NO contact data, so pull the PHONE with one lazy Place Details call -
  // only now that the owner actually wants this partner. Google never
  // returns an email for any business, so phone is the best we can get.
  //
  // ⚠️ This runs BEFORE the pitch is drafted, and the order matters: the same call
  // returns their REVIEWS, and a pitch that knows what their customers rave about is
  // the difference between outreach and mail-merge. Drafting first would waste it.
  let phone: string | null = null;
  let address: string | null = input.partnerAddress?.trim() || null;
  let website: string | null = null;
  let partnerReviews: Array<{ rating: number; text: string }> = [];
  if (input.placeId) {
    try {
      const details = await placeDetails(input.placeId);
      phone = details?.phone?.trim() || null;
      address = details?.address?.trim() || address;
      website = cleanWebsiteUrl(details?.website) || null;
      partnerReviews = details?.reviews ?? [];
    } catch (e: any) {
      console.error("[coMarketing.addPartnerAndDraft] placeDetails", e?.message);
    }
  }

  const pitch = await draftPartnerPitch(biz, {
    partnerBusinessId: input.partnerBusinessId,
    partnerName: input.partnerName?.trim(),
    seedIdea: input.seedIdea,
    partnerReviews,
  });
  // Google returns no email, so look for one on their own site. Done HERE rather
  // than during discovery: fetching several pages per business would make browsing
  // the carousel slow, and we only need an address for a partner the owner picked.
  // `emailSource` travels to the UI so a scraped address is shown with its
  // provenance ("found on their contact page") instead of appearing from nowhere.
  let partnerEmail: string | null = null;
  let emailSource: EmailSource | null = null;
  if (website) {
    try {
      const found = await discoverPartnerEmail(website);
      partnerEmail = found.email;
      emailSource = found.source;
    } catch (e: any) {
      console.error("[coMarketing.addPartnerAndDraft] discoverPartnerEmail", e?.message);
    }
  }

  // Starts in OUTREACH (status "proposed"), NOT a real partner until the
  // owner confirms they actually agreed.
  const partnership = await createPartnership({
    businessId: biz.id, partnerName: input.partnerName!.trim(), placeId: input.placeId ?? null,
    partnerContact: input.partnerContact ?? null, partnerPhone: phone,
    partnerAddress: address, partnerWebsite: website, partnerEmail,
    status: "proposed", initiatedBy: biz.id, proposalMessage: pitch,
  } as any);
  return { ok: true, partnership, phone, partnerEmail, emailSource };
}

/**
 * Send the drafted pitch: what `sendProposal` did (New feature 20 runs it from the chat,
 * after the owner's yes). Off-platform with an email: one real email, from the business's
 * name, replies to the business. On-platform: marked sent, the first message in the
 * two-sided thread, a line in their feed and an email to their owner's inbox.
 */
export async function sendPartnerPitchFor(biz: any, id: number, approval: import("../sendDoor").SendApproval): Promise<{ ok: true; emailed: boolean; to?: string }> {
  const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === id);
  if (!p || p.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
  const pitch = p.proposalMessage || "";

  // Off-platform partner: there's no in-app inbox, but if we found a published
  // contact address on their website we can email the pitch directly. This is a
  // REAL email to a local business that never opted in, so it stays one partner
  // per click, behind the owner's confirm, never batched, never automatic.
  if (!p.partnerBusinessId) {
    if (!p.partnerEmail) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: p.partnerWebsite
          ? "We couldn't find a published email on their website, copy the pitch and use their contact form or phone."
          : "This partner has no website or email we can reach, copy the pitch and contact them directly.",
      });
    }
    // By the one door (sendDoor.ts sendToContacts, DECISIONS 1di): his yes, who it is signed as, and a "no" of theirs read there.
    const r = await (await import("../sendDoor")).sendToContacts(biz, {
      approval, channel: "email", to: [{ to: p.partnerEmail, name: p.partnerName ?? null }],
      compose: { subject: `${biz.name}: a local partnership idea`, text: () => `${pitch}\n\n${biz.name}`, plain: true },
    });
    if (r.refused) throw new TRPCError({ code: "PRECONDITION_FAILED", message: r.refused });
    const t = r.tries[0];
    // A send held by the duplicate check says why in its own words (Bug 169): it may have gone, so "send it yourself" could be a second copy.
    if (!r.sent) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: t?.skipped && t.error ? t.error : "That email didn't go through. Try again, or copy the pitch and send it yourself." });
    await updatePartnership(id, {
      proposalSentAt: new Date(), status: "proposed", initiatedBy: biz.id,
      initiatorConfirmedAt: new Date(),
    } as any);
    try {
      await insertFeedItem({
        businessId: biz.id, feedType: "partner_message", agentType: "system",
        content: `Partnership pitch sent to ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.partnerName ?? "your partner"} at ${p.partnerEmail}. Replies come straight to your inbox.`,
      } as any);
    } catch { /* non-fatal */ }
    return { ok: true, emailed: true, to: p.partnerEmail };
  }

  // Sending IS the proposer's own "yes", the partner only has to confirm once.
  await updatePartnership(id, {
    proposalSentAt: new Date(), status: "proposed", initiatedBy: biz.id,
    initiatorConfirmedAt: new Date(),
  } as any);

  // The proposal becomes the first message in the two-sided thread.
  try {
    await createPartnershipMessage({ partnershipId: p.id, senderBusinessId: biz.id, body: pitch } as any);
  } catch { /* non-fatal */ }

  // In-app notification on their dashboard…
  try {
    await insertPartnerFeedItem({
      businessId: p.partnerBusinessId, feedType: "partner_message", agentType: "system",
      content: `${biz.name} wants to co-market with you: "${pitch}". Reply in Co-Marketing to discuss, accept or decline.`,
    } as any);
  } catch { /* non-fatal */ }

  // …AND an email, so they see it even if they don't log in. Send to the
  // OWNER'S login inbox, `businesses.email` is the public/customer-facing
  // contact (often a seeded or unmonitored address), NOT where the owner
  // reads mail. This is the same inbox reminders and escalations use.
  let emailed = false;
  try {
    const partner = await getPartnerBusinessById(p.partnerBusinessId);
    const owner = partner ? await getPartnerOwnerById(partner.userId) : null;
    const to = owner?.email || partner?.email; // login inbox first, else the public contact
    if (to) {
      const base = (ENV.appUrl || "https://example.com").replace(/\/$/, ""); // parse-only: a URL's trailing slash
      // By the one door (sendDoor.ts sendToContacts, DECISIONS 1di).
      const r = await (await import("../sendDoor")).sendToContacts(biz, {
        approval, channel: "email", to: [{ to, name: p.partnerName ?? null }],
        compose: { subject: `${biz.name} wants to co-market with you`, text: () => `${pitch}\n\nReply and set this up in Cram:\n${base}/co-marketing\n\n${biz.name}, via Cram`, plain: true },
      });
      if (r.refused) console.error(`[coMarketing.sendProposal] email not sent: ${r.refused}`);
      emailed = r.sent > 0;
    }
  } catch (e: any) {
    console.error("[coMarketing.sendProposal] email", e?.message);
  }
  return { ok: true, emailed };
}

/**
 * "We're working together": what `confirmPartnership` did. An off-platform partner has
 * nobody to click, so the owner confirms for both sides and it is agreed at once; an
 * on-platform one needs the other owner's own yes too.
 */
export async function confirmPartnershipFor(biz: any, id: number): Promise<{ ok: true; active: boolean }> {
  const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === id);
  if (!p) throw new TRPCError({ code: "NOT_FOUND" });
  // A declined partnership must not be revivable by confirming it, the UI
  // hides the button, but the API is the actual gate.
  if (p.status === "declined") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "This partnership was declined, send a new proposal to restart it." });
  }
  const now = new Date();
  const patch: any = {};

  if (!p.partnerBusinessId) {
    // Off-platform: the owner is confirming for both sides.
    patch.initiatorConfirmedAt = p.initiatorConfirmedAt ?? now;
    patch.partnerConfirmedAt = now;
  } else if (p.businessId === biz.id) {
    patch.initiatorConfirmedAt = now;
  } else {
    patch.partnerConfirmedAt = now;
  }

  const bothConfirmed = (patch.initiatorConfirmedAt ?? p.initiatorConfirmedAt) && (patch.partnerConfirmedAt ?? p.partnerConfirmedAt);
  if (bothConfirmed) patch.status = "active";
  await updatePartnership(id, patch);

  if (bothConfirmed && p.partnerBusinessId) {
    // Both dashboards now show the other business as a partner.
    const otherId = p.businessId === biz.id ? p.partnerBusinessId : p.businessId;
    const other = await getPartnerBusinessById(otherId);
    for (const [target, name] of [[otherId, biz.name], [biz.id, other?.name ?? "your partner"]] as Array<[number, string]>) {
      try {
        await insertFeedItem({
          businessId: target, feedType: "partner_message", agentType: "system",
          content: `You're now co-marketing partners with ${name}, draft a joint offer to send your customers in Co-Marketing.`,
        } as any);
      } catch { /* non-fatal */ }
    }
  }
  return { ok: true, active: !!bothConfirmed };
}

/**
 * End a partnership from either side: what `endPartnership` did. The offer the
 * receptionist quotes is archived and a not-yet-sent joint email is stood down, so nothing
 * false outlives it; the other side is told if they ever saw it. change_record's decline
 * on a partner runs this too (New feature 20).
 */
/**
 * Stand joint offers down: the offer archived so the receptionist, social and email stop
 * using it, and a scheduled-but-unsent send and its scheduler task stood down. A send that
 * already went cannot be called back and is left as it is.
 */
export async function standDownJointCampaigns(camps: any[]): Promise<number> {
  let n = 0;
  // NOT SOFTENED (G8b): a stand-down that could not be written is thrown, so no caller says it is stood down
  // while its scheduled send can still go; the callers say it or refuse the delete.
  for (const c of camps) {
    if (c.offerId) {
      const w = await changeOffer(c.businessId, c.offerId, { status: "archived" }, { op: "co_marketing" });
      if (!w.ok && !w.missing) throw new Error(w.refused);
    }
    if (c.sentCampaignId) {
      await reworkUnsentCampaign(c.businessId, c.sentCampaignId, { status: "draft" });
      const tasks = await getTasksByBusiness(c.businessId);
      const t = tasks.find((tk) => tk.scheduledCampaignId === c.sentCampaignId);
      // Its timer stood down: taken off the list, kept (rule 5); nothing was sent, so it is no Done line.
      if (t && t.status === "pending") await removeTask(c.businessId, t.id);
    }
    n++;
  }
  return n;
}

/**
 * Whether the partnership behind a joint offer is agreed, declined, or not agreed yet. Read
 * from either side's view of the one partnership row; a partner not on Cram is matched by
 * name, as the Partners shelf matches it.
 */
export async function offerPartnerStanding(businessId: number, camp: { partnerBusinessId?: number | null; partnershipId?: number | null }, /** Kept for callers that still pass it; every read is strict now: a failed read is thrown (G8, 10-17). */ _strict?: boolean): Promise<"agreed" | "declined" | "not agreed"> {
  const rows = (await getPartnershipsForBusiness(businessId)) as Array<{ id: number; businessId: number; partnerBusinessId: number | null; status: string }>;
  // Its partnership by #id (G3.15, never by the partner's name); one on Cram by the two businesses' ids.
  const p = camp.partnershipId != null ? rows.find((r) => r.id === camp.partnershipId)
    : camp.partnerBusinessId ? rows.find((r) => r.partnerBusinessId === camp.partnerBusinessId || r.businessId === camp.partnerBusinessId) : undefined;
  return p?.status === "active" ? "agreed" : p?.status === "declined" ? "declined" : "not agreed";
}

/**
 * WHY A JOINT OFFER MUST NOT GO, or null (the review of 09-30). Asked where a send is made or
 * armed, and again by the scheduler at the moment it would send: standing an offer down is
 * several writes, any of which can fail quietly, and the old page's buttons never ran the
 * chat's checks. An offer stood down, or one whose partnership was declined, is not sent.
 */
export async function jointOfferBlocked(businessId: number, camp: { status?: string | null; partnerBusinessId?: number | null; partnerName?: string | null }): Promise<string | null> {
  const partner = String(camp.partnerName ?? "").trim() || "the partner";
  if (camp.status === "archived") return `this joint offer with ${partner} was stood down`;
  if ((await offerPartnerStanding(businessId, camp)) === "declined") return `the partnership with ${partner} was declined`;
  return null;
}

/**
 * The same question for a campaign the scheduler is about to send: is it the send of a joint
 * offer that must not go? A joint send stood down is a draft again, so one no longer marked
 * scheduled is not sent either. Any other campaign is not ours to judge: null.
 *
 * A READ THAT FAILS HERE IS THROWN, NEVER TAKEN AS "NOT A JOINT OFFER" (the desk, 10-10). Both reads were
 * softened: with the joint offers unreadable this answered null, as for a campaign that is no joint offer,
 * and with the partnerships unreadable a declined partner read as not declined; either way the scheduled send
 * went out. The scheduler stops the send when this throws (scheduledSendStopped, below).
 */
export async function jointSendBlocked(businessId: number, campaign: { id: number; status?: string | null }): Promise<string | null> {
  const camp = ((await getCoMarketingCampaignsForBusiness(businessId)) as any[]).find((c) => c.sentCampaignId === campaign.id);
  if (!camp) return null;
  return (await jointOfferBlocked(businessId, camp)) ?? (campaign.status !== "scheduled" ? "it was taken off the schedule" : null);
}

/** What he reads when an offer sent or armed by hand could not be checked against the partnership (the desk, 10-10). */
export const PARTNERSHIP_NOT_READ = "whether your partnership still stands could not be read just now";

/** What he reads when that check could not be made at the moment of sending. */
export const JOINT_OFFER_NOT_READ = "whether it is a joint offer that was stood down could not be read just now";

/**
 * Whether a scheduled campaign must not go, as the scheduler asks it at the moment of sending: the reason it was
 * stood down, or that the check itself could not be made (`notRead`), or null when it may go. Never throws.
 */
export async function scheduledSendStopped(businessId: number, campaign: { id: number; status?: string | null }): Promise<{ why: string; notRead: boolean } | null> {
  try {
    const why = await jointSendBlocked(businessId, campaign);
    return why ? { why, notRead: false } : null;
  } catch (e) {
    console.error(`[scheduled send] biz=${businessId} campaign ${campaign.id}: whether it is a stood-down joint offer could not be read, so IT WAS NOT SENT: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { why: JOINT_OFFER_NOT_READ, notRead: true };
  }
}

export async function endPartnershipFor(biz: any, id: number): Promise<{ ok: true; wasActive: boolean }> {
  const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === id);
  if (!p) throw new TRPCError({ code: "NOT_FOUND" });
  if (p.status === "declined") return { ok: true, wasActive: false }; // already ended

  const wasActive = p.status === "active";
  const knownToPartner = wasActive || !!p.proposalSentAt; // did they ever see it?

  // Tear down both sides' joint campaigns' downstream effects. A partner NOT on Cram has
  // only his side, matched by the partner's name as the Partners shelf matches it: before,
  // only on-platform partners were stood down, so a declined off-platform partner's scheduled
  // offer still went out (New feature 20, the review of 09-30).
  // THE OTHER BUSINESS, whichever side ends it (the review of 09-30). The row is the
  // initiator's: read from the partner's side, `partnerBusinessId` is the partner itself, so
  // the lookup asked for the offers "between B and B", found none, and the initiator's
  // scheduled email still went out; the "ended" line went to the ender, never to the other.
  const otherId: number | null = p.businessId === biz.id ? (p.partnerBusinessId ?? null) : p.businessId;
  try {
    const camps = otherId
      ? await getCoMarketingCampaignsBetween(biz.id, otherId)
      : ((await getCoMarketingCampaignsForBusiness(biz.id)) as any[]).filter((c) => c.partnershipId === p.id);
    await standDownJointCampaigns(camps as any[]);
  } catch (e: any) {
    console.error("[coMarketing.endPartnership] cleanup", e?.message);
  }

  await updatePartnership(p.id, { status: "declined" } as any, { op: "decline" });

  if (otherId && knownToPartner) {
    const verb = wasActive ? "ended your co-marketing partnership" : "withdrew their co-marketing proposal";
    try {
      await insertPartnerFeedItem({
        businessId: otherId, feedType: "partner_message", agentType: "system",
        content: `${biz.name} ${verb}.${wasActive ? " Any joint offer and scheduled send have been stood down." : ""}`,
      } as any);
    } catch { /* non-fatal */ }
  }
  return { ok: true, wasActive };
}

/** The branded "accept the deal" landing for an invite token. appUrl, never the Twilio domain. */
export function inviteLinkOf(token: string): string {
  const base = (ENV.appUrl || "https://example.com").replace(/\/$/, ""); // parse-only: a URL's trailing slash
  return `${base}/invite/${token}`;
}

/**
 * The invite link for a partner we cannot email (New feature 20): the one on file, or a new
 * one saved on the partnership. Nothing is sent: the owner passes it on himself.
 */
export async function inviteLinkFor(biz: any, id: number): Promise<string | null> {
  const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === id);
  if (!p || p.businessId !== biz.id) return null;
  const token = p.inviteToken || nanoid(24);
  if (!p.inviteToken) await updatePartnership(p.id, { inviteToken: token } as any);
  return inviteLinkOf(token);
}

/**
 * Draft a joint campaign and, for a confirmed on-platform partner, mirror it into their
 * account in their own voice: what `generateJointCampaign` did. `fixedOffer` locks the
 * terms (New feature 20: the exchange in the owner's own words); `launchAt` carries the
 * agreed date. Nothing is sent to anyone's customers.
 */
export async function generateJointCampaignFor(
  biz: any,
  input: {
    /** The partnership, by #id (G3.15): the partner is the other side of it, never a name typed. */
    partnershipId: number;
    type: "cross_offer" | "poster" | "event"; focus: string;
    fixedOffer?: string; launchAt?: Date | null;
  },
) {
  const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.partnershipId);
  if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "That partner is not on your list." });
  // The other side of it: the business on Cram, or the name kept on the partnership.
  const otherId = p.businessId === biz.id ? (p.partnerBusinessId ?? null) : p.businessId;
  const partner = otherId != null ? { partnerBusinessId: otherId } : { partnerName: (p.partnerName ?? "").trim() };
  // Both halves of a joint campaign share a pairKey so their launch dates stay
  // in sync, but each side owns its OWN row, copy, and customer list.
  const pairKey = nanoid(16);
  const mine = await draftJointCampaign(biz, { ...input, ...partner, pairKey });

  // Mirror it into the PARTNER's account, same deal, but re-written from
  // their perspective for their customers. Never a verbatim copy: their email
  // must speak in their voice and point their customers at US, not at them.
  // Lands as a DRAFT they review/edit/approve, we never queue a send for
  // another business. Fire-and-forget so the creator isn't blocked on a second
  // LLM call; failure is non-fatal (they can still click Campaign themselves).
  if (otherId != null) {
    void (async () => {
      try {
        const partnerBiz = await getPartnerBusinessById(otherId);
        if (!partnerBiz) return;
        // The same partnership, from their side; only a CONFIRMED one is mirrored to.
        const rel = p.status === "active" ? p : null;
        if (!rel) return;
        await draftJointCampaign(partnerBiz, {
          partnershipId: rel.id, partnerBusinessId: biz.id, type: input.type, focus: input.focus, pairKey,
          fixedOffer: mine.offer ?? undefined, // identical terms, their voice
          fixedTitle: mine.title ?? undefined, // one campaign name across both
          launchAt: mine.launchAt ?? null,
        });
        await insertPartnerFeedItem({
          businessId: partnerBiz.id, feedType: "partner_message", agentType: "marketer",
          content: `${biz.name} drafted your joint campaign "${mine.title}", your own version is ready to review in Co-Marketing.`,
        } as any);
        await createPartnershipMessage({
          partnershipId: rel.id, senderBusinessId: biz.id,
          body: `I drafted our joint campaign "${mine.title}". Your own version (written for your customers) is waiting in your Co-Marketing, edit it however you like.`,
        } as any);
      } catch (e: any) {
        console.error("[coMarketing.generateJointCampaign] mirror", e?.message);
      }
    })();
  }
  return mine;
}

/**
 * Turn his half of a joint campaign into a send to HIS OWN customer list: what
 * `sendOfferToCustomers` did. With a launch date still ahead it is armed on the scheduler
 * (which sends only to his customers with an email who take it); otherwise it is a draft
 * the caller sends or leaves for the Marketer. Idempotent: an unsent send is updated in
 * place, never queued twice.
 */
export async function prepareOfferForCustomers(biz: any, campaignId: number): Promise<{
  campaignId: number; scheduledFor: Date | null; updated: boolean; notScheduled: "no_date" | "date_passed" | null;
}> {
  const camp = (await getCoMarketingCampaignsForBusiness(biz.id)).find((c) => c.id === campaignId);
  if (!camp) throw new TRPCError({ code: "NOT_FOUND" });
  // The old page's Send button comes here without the chat's checks (the review of 09-30).
  // A CHECK THAT COULD NOT BE MADE STOPS THIS SEND TOO (the desk, 10-10): with the partnerships unreadable a
  // declined partner read as not declined, and the offer went to his customers.
  let blocked: string | null;
  try { blocked = await jointOfferBlocked(biz.id, camp); }
  catch (e) {
    console.error(`[joint offer] biz=${biz.id} offer ${campaignId}: whether the partnership stands could not be read, so IT WAS NOT SENT: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `It was not sent: ${PARTNERSHIP_NOT_READ}. Nothing went out; try again in a moment.` });
  }
  if (blocked) throw new TRPCError({ code: "BAD_REQUEST", message: `It was not sent: ${blocked}.` });
  // ITS MESSAGE IS THE ONE WRITTEN FOR IT (build-1031 Rule 4): never its offer or its title sent in its place.
  if (!camp.sharedMessage?.trim()) throw new TRPCError({ code: "BAD_REQUEST", message: "It was not sent: no message is written for this joint offer yet. Write it, then send." });
  const body = camp.sharedMessage;
  // If the partners agreed a launch date that's still in the future, hand the
  // campaign to the EXISTING scheduler instead of leaving it as a plain draft.
  const launch = camp.launchAt ? new Date(camp.launchAt) : null;
  const scheduled = !!launch && launch.getTime() > Date.now();
  // Tell the caller WHY it's only a draft, so "approve didn't schedule anything"
  // is never a silent mystery.
  const notScheduled: "no_date" | "date_passed" | null =
    scheduled ? null : launch ? "date_passed" : "no_date";
  // Tell customers WHERE TO GO. An offer at a partner is worthless if the
  // email never says the address, phone or site, resolve it from the partner
  // business (on-platform) or the partnership record (off-platform).
  let where: string[] = [];
  if (camp.partnerBusinessId) {
    const pb = await getPartnerBusinessById(camp.partnerBusinessId);
    if (pb) where = [pb.name, pb.address, pb.phone, pb.email, pb.website].filter(Boolean) as string[];
  } else if (camp.partnershipId != null) {
    // The partnership by its #id (G3.15), never by the partner's name.
    const rel = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === camp.partnershipId);
    if (rel) where = [rel.partnerName, rel.partnerAddress, rel.partnerPhone, rel.partnerEmail, rel.partnerWebsite].filter(Boolean) as string[];
  }
  const whereBlock = where.length > 1 ? `\n\n\nWhere to find ${where[0]}:\n${where.slice(1).join("\n")}` : "";
  // Sign off as the SENDING business. Without this the reader gets an email
  // pointing them at some other company and can't tell who sent it or why.
  const signOff = `\n\nThanks,\n${biz.name}${biz.phone ? `\n${biz.phone}` : ""}`;

  const title = `Co-marketing: ${camp.title}`;
  const content = `Subject: ${camp.title}\n\n${body}${signOff}${whereBlock}`;
  const schedule = scheduled
    ? { status: "scheduled" as const, scheduledFor: launch }
    : { status: "draft" as const, scheduledFor: null };

  // IDEMPOTENT: approving again must NOT queue a second email to the same
  // customers. If this offer already became a send that hasn't gone out,
  // update THAT one in place (copy + schedule) and reuse it.
  if (camp.sentCampaignId) {
    const existing = await reworkUnsentCampaign(biz.id, camp.sentCampaignId, { name: title, words: content, ...schedule });
    if (existing) {
      await syncOffer(biz, camp, launch, where);
      // Arm (or stand down) the task that actually makes the scheduler fire it.
      await syncSendSchedule(biz.id, camp.sentCampaignId, camp.title, scheduled ? launch : null);
      return { campaignId: camp.sentCampaignId, scheduledFor: scheduled ? launch : null, updated: true, notScheduled };
    }
    // else: it already sent, fall through and create a genuinely new one.
  }

  const newId = await draftCampaign(biz.id, { name: title, channel: "email", words: content, ...(scheduled ? { scheduledFor: launch } : {}) });
  // Remember which send this became, so a later launch-date change can move it.
  try { await updateCoMarketingCampaign(biz.id, camp.id, { sentCampaignId: newId } as any); } catch { /* non-fatal */ }
  await syncOffer(biz, camp, launch, where);
  await syncSendSchedule(biz.id, newId as any, camp.title, scheduled ? launch : null);
  return { campaignId: newId as any, scheduledFor: scheduled ? launch : null, updated: false, notScheduled };
}

export const coMarketingRouter = router({
  /**
   * VERIFIED contact details for one Google listing, for the market-feed hand-off.
   *
   * ⚠️ Every field here comes from Google Place Details for the exact `place_id` the card
   * already resolved. Nothing is inferred, guessed or model-written: an owner is about to
   * ring this number or email this address, and a plausible-looking wrong one wastes their
   * time and their reputation. Where Google has no phone or no website, this returns null
   * and the page says so, an honest gap beats a confident invention.
   *
   * `verified` marks that the lookup actually reached Google, so the UI can distinguish
   * "this business has no phone" from "we couldn't check".
   */
  lookupPlace: protectedProcedure
    .input(z.object({ placeId: z.string().min(1) }))
    .query(async ({ input }) => {
      const d = await placeDetails(input.placeId).catch((e) => {
        console.error("[coMarketing.lookupPlace]", e?.message);
        return null;
      });
      if (!d) return { verified: false as const, placeId: input.placeId, name: "", address: "", phone: null, website: null, mapsUrl: placeMapsUrl(input.placeId) };
      return {
        verified: true as const,
        placeId: d.placeId,
        name: d.name,
        address: d.address,
        // Empty string from Places means "not listed", normalise to null so the UI can
        // say "no phone listed" rather than rendering a blank field.
        phone: d.phone?.trim() || null,
        website: d.website?.trim() || null,
        mapsUrl: placeMapsUrl(d.placeId, d.name),
      };
    }),

  // Other businesses on Cram that could be co-marketing partners.
  discoverPartners: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const others = await getAllBusinessesExcept(biz.id);
    return others.map(pub);
  }),

  // PUBLIC: resolve an invite token → the inviting business + the drafted deal,
  // so the invited partner sees a branded "accept this deal" landing (no login).
  getInvite: publicProcedure
    .input(z.object({ token: z.string().min(1) }))
    .query(async ({ input }) => {
      const p = await getPartnershipByInviteToken(input.token);
      if (!p) return null;
      const inviter = await getPartnerBusinessById(p.businessId);
      if (!inviter) return null;
      const camps = await getCoMarketingCampaignsForBusiness(p.businessId);
      // The joint offer of this partnership, by its #id (G3.15): never another partner's, never one found by a name.
      const camp = camps.find((c) => c.partnershipId === p.id) ?? null;
      return {
        inviter: {
          name: inviter.name,
          type: inviter.vertical || industryLabel(inviter.industry),
          city: locationHint(inviter.address),
          logoUrl: inviter.logoUrl ?? null,
          photoUrl: inviter.googlePhotoUrl ?? null,
        },
        partnerName: /* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.partnerName ?? "your business",
        alreadyJoined: !!p.partnerBusinessId,
        campaign: camp ? { title: camp.title, type: camp.type, offer: camp.offer, sharedMessage: camp.sharedMessage } : null,
      };
    }),

  // Concierge: "find me partners." AI picks complementary business CATEGORIES for
  // this business, then Google Places returns REAL nearby businesses for each (never
  // invented names). The owner adds any of them as a partner in one click.
  // `limit` grows by 1 each time the owner asks for another, so we buy exactly the
  // businesses they actually look at. `refresh` forces a brand-new search.
  // Write the approach for a channel other than email. Email already has its draft (the
  // stored proposal); this covers the majority case where there IS no email to send to.
  draftOutreach: protectedProcedure
    .input(z.object({
      id: z.number(),
      channel: z.enum(["sms", "call", "visit"]),
      mode: z.enum(["partner", "customer"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.id);
      if (!p || p.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const text = await draftOutreachForChannel(biz, {
        partnerName: /* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.partnerName ?? "there",
        partnerDesc: /* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.partnerContact || "a local business",
        seedIdea: p.proposalMessage ? undefined : undefined,
        channel: input.channel,
        mode: input.mode ?? "partner",
      });
      return { text };
    }),

  suggestPartners: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).optional(), refresh: z.boolean().optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      return findPartnersFor(biz, { limit: /* rule4-ok: the page size or window when none is asked, not a record's value */ input?.limit ?? 5, refresh: input?.refresh });
    }),

  listPartnerships: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const rows = await getPartnershipsForBusiness(biz.id);
    // One query for every thread → per-partnership unread badge, no N+1.
    const msgs = await getMessagesForPartnerships(rows.filter((r) => r.partnerBusinessId).map((r) => r.id));
    const byPartnership = new Map<number, any[]>();
    for (const m of msgs) {
      const list = byPartnership.get(m.partnershipId);
      if (list) list.push(m); else byPartnership.set(m.partnershipId, [m]);
    }
    // Resolve every on-platform counterpart in ONE query (was a getBusinessById
    // per row, a real N+1 against a 5-connection pool).
    const otherIdOf = (p: (typeof rows)[number]) => (p.businessId === biz.id ? p.partnerBusinessId : p.businessId);
    const bizById = new Map(
      (await getBusinessesByIds(rows.map(otherIdOf).filter((n): n is number => n != null))).map((b) => [b.id, b]),
    );
    // resolve the "other" party for display (on-platform business or off-platform name+contact)
    const out = [];
    for (const p of rows) {
      const incoming = p.initiatedBy !== biz.id;
      // A proposal the partner hasn't been sent yet must NOT show on their side.
      if (incoming && !p.proposalSentAt) continue;
      let partner: any = null;
      const otherId = otherIdOf(p);
      if (otherId) { const other = bizById.get(otherId); if (other) partner = pub(other); }
      if (!partner && p.partnerName) partner = { id: null, name: p.partnerName, vertical: p.partnerContact ?? "", offPlatform: true, email: p.partnerEmail, phone: p.partnerPhone, website: p.partnerWebsite };
      // Whose "yes" is in: drives the mutual "We're working together" button and
      // the Outreach-vs-Partners split (only both-confirmed counts as a partner).
      const iAmInitiator = p.businessId === biz.id;
      const iConfirmed = !!(iAmInitiator ? p.initiatorConfirmedAt : p.partnerConfirmedAt);
      const theyConfirmed = !!(iAmInitiator ? p.partnerConfirmedAt : p.initiatorConfirmedAt);
      // Unread = messages from the OTHER side newer than my own read marker.
      const myLastRead = iAmInitiator ? p.initiatorLastReadAt : p.partnerLastReadAt;
      const unreadCount = (byPartnership.get(p.id) ?? []).filter((m: any) =>
        m.senderBusinessId !== biz.id && (!myLastRead || new Date(m.createdAt) > new Date(myLastRead))
      ).length;
      out.push({
        ...p, partner, incoming, outgoing: !incoming, sent: !!p.proposalSentAt,
        onPlatform: !!p.partnerBusinessId, iConfirmed, theyConfirmed,
        isPartner: p.status === "active", unreadCount,
      });
    }
    return out;
  }),

  // Propose a partnership, with an Cram business (partnerBusinessId) OR a
  // NEW off-platform business by name + contact (we capture their info to reach out).
  propose: protectedProcedure
    .input(z.object({
      partnerBusinessId: z.number().optional(),
      partnerName: z.string().optional(),
      partnerContact: z.string().optional(),
      partnerEmail: z.string().optional(),
      partnerPhone: z.string().optional(),
      note: z.string().optional(),
    }).refine((v) => v.partnerBusinessId != null || (v.partnerName && v.partnerName.trim().length > 0), {
      message: "Pick a partner or enter a partner name.",
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      if (input.partnerBusinessId != null) {
        if (input.partnerBusinessId === biz.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Can't partner with yourself." });
        return createPartnership({
          businessId: biz.id, partnerBusinessId: input.partnerBusinessId,
          status: "proposed", initiatedBy: biz.id, note: input.note ?? null,
        } as any);
      }
      // Off-platform partner → active immediately (there's no one to accept yet).
      return createPartnership({
        businessId: biz.id, partnerName: input.partnerName!.trim(),
        partnerContact: input.partnerContact ?? null, partnerEmail: input.partnerEmail ?? null, partnerPhone: input.partnerPhone ?? null,
        status: "active", initiatedBy: biz.id, note: input.note ?? null,
      } as any);
    }),

  // One click from the discovery lists: create the partnership AND draft the
  // PITCH we send to that partner, because you reach out to the company FIRST,
  // before doing anything customer-facing. The customer campaign is NOT created
  // here; it only happens later, once the partner has agreed (the "Campaign"
  // button on an active partnership). On-platform partners start un-sent so the
  // owner can review/edit the pitch, then "Send proposal"; off-platform partners
  // are simply added with the pitch ready to use (we usually have no way to
  // email a Google-Maps business).
  addPartnerAndDraft: protectedProcedure
    .input(z.object({
      partnerBusinessId: z.number().optional(),
      partnerName: z.string().optional(),
      partnerContact: z.string().optional(), // e.g. the Google category, for display
      seedIdea: z.string().optional(),       // the AI-suggested cross-offer, if we have one
      placeId: z.string().optional(),        // Google place → look up their PHONE on add
      partnerAddress: z.string().optional(), // from the Google suggestion, if we have it
    }).refine((v) => v.partnerBusinessId != null || (v.partnerName && v.partnerName.trim().length > 0), {
      message: "Pick a partner or enter a partner name.",
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is addPartnerAndDraftFor above, shared with the chat's track_partners (New feature 20).
      return addPartnerAndDraftFor(biz, input);
    }),

  // Review-before-send: edit the drafted pitch to a partner.
  updateProposal: protectedProcedure
    .input(z.object({ id: z.number(), proposalMessage: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.id);
      if (!p || p.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      await updatePartnership(input.id, { proposalMessage: input.proposalMessage } as any);
      return { ok: true };
    }),

  // Actually send the proposal to an ON-PLATFORM partner: mark it sent (so it
  // now appears on their side as an incoming request WITH the pitch) and drop a
  // notification into their feed. Off-platform partners have no in-app inbox -
  // the owner copies the pitch and reaches out themselves.
  sendProposal: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is sendPartnerPitchFor above, shared with the chat's send_partner_pitch (New feature 20).
      return sendPartnerPitchFor(biz, input.id, { by: "pressed", userId: ctx.user.id });
    }),

  // ── The two-sided thread ────────────────────────────────────────────────────
  // Either side of an ON-PLATFORM partnership can read and reply, so the two
  // owners can negotiate the deal before committing.
  listMessages: protectedProcedure
    .input(z.object({ partnershipId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.partnershipId);
      if (!p) return [];
      const msgs = await getPartnershipMessages(input.partnershipId);
      return msgs.map((m) => ({ ...m, mine: m.senderBusinessId === biz.id }));
    }),

  // Opening the thread clears its unread badge for THIS side only.
  markThreadRead: protectedProcedure
    .input(z.object({ partnershipId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.partnershipId);
      if (!p) throw new TRPCError({ code: "NOT_FOUND" });
      const patch = p.businessId === biz.id
        ? { initiatorLastReadAt: new Date() }
        : { partnerLastReadAt: new Date() };
      await updatePartnership(p.id, patch as any);
      return { ok: true };
    }),

  sendMessage: protectedProcedure
    .input(z.object({ partnershipId: z.number(), body: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.partnershipId);
      if (!p) throw new TRPCError({ code: "NOT_FOUND" });
      if (!p.partnerBusinessId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This partner isn't on Cram, there's no thread to reply in." });
      }
      const msg = await createPartnershipMessage({
        partnershipId: p.id, senderBusinessId: biz.id, body: input.body,
      } as any);
      // Notify whichever side didn't write it.
      const otherId = p.businessId === biz.id ? p.partnerBusinessId : p.businessId;
      try {
        await insertPartnerFeedItem({
          businessId: otherId, feedType: "partner_message", agentType: "system",
          content: `New message from ${biz.name} about your co-marketing partnership: "${input.body}"`,
        } as any);
      } catch { /* non-fatal */ }
      return msg;
    }),

  // "We're working together", mutual confirmation. The partnership only becomes
  // a real partner (status "active", shown on BOTH dashboards) once both sides
  // have confirmed. For an OFF-platform partner there's no one to click, so the
  // owner confirms on their behalf once they've agreed offline.
  confirmPartnership: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is confirmPartnershipFor above, shared with the chat's record_partner_deal (New feature 20).
      return confirmPartnershipFor(biz, input.id);
    }),

  // End a partnership from EITHER side, at any stage. It's one shared relationship
  // row, so ending it ends it for BOTH, you can't be partnered with someone who
  // has walked away. Symmetric by nature: notify the other side, and clean up the
  // downstream effects so nothing false outlives the partnership (the offer the
  // receptionist quotes, a not-yet-sent scheduled email to customers).
  endPartnership: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is endPartnershipFor above, shared with change_record's decline on a partner (New feature 20).
      return endPartnershipFor(biz, input.id);
    }),

  setStatus: protectedProcedure
    .input(z.object({ id: z.number(), status: z.enum(["proposed", "active", "declined"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const rows = await getPartnershipsForBusiness(biz.id);
      if (!rows.find((r) => r.id === input.id)) throw new TRPCError({ code: "NOT_FOUND" });
      // A decline is an ending: the joint offer and its scheduled send are stood down and the
      // other side is told. This set the status alone, so a declined proposal's email still went.
      if (input.status === "declined") { await endPartnershipFor(biz, input.id); return { ok: true }; }
      await updatePartnership(input.id, { status: input.status } as any);
      return { ok: true };
    }),

  // Closes the loop: when an invited partner signs up via ?invite=token, link the
  // partnership to their brand-new business → the campaign becomes two-sided.
  claimInvite: protectedProcedure
    .input(z.object({ token: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { ok: false, reason: "no_business" as const };
      // The invitation is the INVITER'S row until it is claimed: it names no partner yet, so
      // inside the claimer's own scope the database would not show it (Improvement 36). The
      // secret link is what entitles the claimer to it; it is read and claimed outside the wall.
      const p = await outsideScope(() => getPartnershipByInviteToken(input.token));
      if (!p) return { ok: false, reason: "not_found" as const };
      if (p.businessId === biz.id) return { ok: false, reason: "self" as const };
      if (p.partnerBusinessId) return { ok: true, already: true };
      // An invitation the inviter withdrew is not brought back by its old link.
      if (p.status === "declined") return { ok: false, reason: "declined" as const };
      await outsideScope(() => updatePartnership(p.id, { partnerBusinessId: biz.id, status: "active" } as any));
      // The inviter's joint offers were written by the partner's NAME while they were not on
      // Cram. They get the partner's id now: every later check (is it agreed, stand it
      // down on a decline) looks the offers up by the two ids, and found none of these.
      try {
        // The inviter's own offers of this partnership (by its #id, G3.15), which do not name this account yet: outside the wall too.
        await outsideScope(async () => {
          const theirs = ((await getCoMarketingCampaignsForBusiness(p.businessId)) as any[])
            .filter((c) => !c.partnerBusinessId && c.partnershipId === p.id);
          for (const c of theirs) await updateCoMarketingCampaign(c.businessId, c.id, { partnerBusinessId: biz.id } as any);
        });
      } catch (e: any) { console.error("[coMarketing.claimInvite] offers not linked", e?.message); }

      const inviter = await getPartnerBusinessById(p.businessId);
      const inviterName = inviter?.name ?? "your partner";

      // Notify the inviter that their partner joined.
      try { await insertPartnerFeedItem({ businessId: p.businessId, feedType: "partner_message", agentType: "system", content: `${biz.name} joined Cram and accepted your co-marketing partnership. You can now run joint campaigns together!` } as any); } catch { /* non-fatal */ }

      // ── Make co-marketing the new partner's WEDGE ────────────────────────────
      // They came in for one thing (co-market with the inviter). Put that front and
      // center as their #1 goal, and copy the drafted deal so it's waiting for them.
      try {
        let strat = await getActiveStrategy(biz.id);
        if (!strat) strat = await createStrategy({ businessId: biz.id, summary: `Grow ${biz.name} by co-marketing with local partners, starting with ${inviterName}.`, status: "active", createdBy: "ai" } as any);
        await insertStrategyItems([{
          strategyId: strat.id, businessId: biz.id,
          title: `Run your joint promotion with ${inviterName}`,
          description: `${inviterName} invited you to co-market. Approve the joint offer and send it to your customers. You each bring the other new business.`,
          tool: "coMarketing", priority: "urgent", status: "active", addedBy: "ai", sortOrder: -1,
        }] as any);
      } catch { /* wedge seeding is best-effort */ }

      // Give the new partner the SAME DEAL, but re-drafted in THEIR voice for
      // THEIR customers. Copying the inviter's `sharedMessage` verbatim would put
      // "come visit <inviter>" in front of the invitee's own list, pointing their
      // customers the wrong way and signing it with the wrong business.
      try {
        const camps = await getCoMarketingCampaignsForBusiness(p.businessId);
        const camp = camps.find((c) => c.partnershipId === p.id);
        if (camp) {
          await draftJointCampaign(biz, {
            partnershipId: p.id, partnerBusinessId: p.businessId,
            type: (camp.type as any) ?? "cross_offer",
            focus: camp.offer || camp.title, // the agreed deal is the brief
            fixedOffer: camp.offer ?? undefined, // same terms, re-voiced for them
            fixedTitle: camp.title ?? undefined,
            pairKey: camp.pairKey ?? undefined,
            launchAt: camp.launchAt ?? null,
          });
        }
      } catch { /* non-fatal */ }

      return { ok: true, wedge: true, inviter: inviterName };
    }),

  // Viral loop: email an off-platform partner an invite to join Cram and
  // run the co-marketing together (they promote to their list, you to yours).
  invitePartner: protectedProcedure
    .input(z.object({ partnershipId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const p = (await getPartnershipsForBusiness(biz.id)).find((r) => r.id === input.partnershipId);
      if (!p) throw new TRPCError({ code: "NOT_FOUND" });
      if (!p.partnerEmail) throw new TRPCError({ code: "BAD_REQUEST", message: "Add the partner's email first." });

      const token = nanoid(24);
      // appUrl (NOT publicUrl), never point owners at the Twilio ngrok domain.
      const link = inviteLinkOf(token); // branded "accept the deal" landing
      const subject = `${biz.name} wants to co-market with you`;
      const text = `Hi${p.partnerContact ? " " + p.partnerContact : ""},

${biz.name} would like to run a joint promotion with ${p.partnerName}. You each promote one shared offer to your own customers. It's a simple, mutually-beneficial way to bring each other new business.

Join Cram free to set it up together (you'll also get your own AI crew that answers calls, wins reviews, and runs your marketing):
${link}

${biz.name}, via Cram`;

      // By the one door (sendDoor.ts sendToContacts, DECISIONS 1di): his press is the yes.
      const r = await (await import("../sendDoor")).sendToContacts(biz, {
        approval: { by: "pressed", userId: ctx.user.id }, channel: "email", to: [{ to: p.partnerEmail, name: p.partnerName ?? null }],
        compose: { subject, text: () => text, plain: true },
      });
      if (r.refused) throw new TRPCError({ code: "PRECONDITION_FAILED", message: r.refused });
      await updatePartnership(p.id, { inviteToken: token, inviteSentAt: new Date() } as any);
      try { await insertFeedItem({ businessId: biz.id, feedType: "briefing", agentType: "system", content: `Invited ${p.partnerName} to join Cram and co-market with you.` } as any); } catch { /* non-fatal */ }
      return { ok: true, emailed: r.sent > 0, error: r.sent > 0 ? undefined : r.tries[0]?.error };
    }),

  listCampaigns: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getCoMarketingCampaignsForBusiness(biz.id);
  }),

  // AI drafts a joint offer + a shared message both businesses can send. The
  // partner can be another Cram business (partnerBusinessId) OR any local
  // business by name (partnerName), so you can co-market with the shop next door
  // even before they're on the platform.
  generateJointCampaign: protectedProcedure
    // The partner by the partnership's #id (G3.15): picked from his partners, never a name typed and matched.
    .input(z.object({
      partnershipId: z.number().int().positive(),
      type: z.enum(["cross_offer", "poster", "event"]).default("cross_offer"),
      focus: z.string().min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is generateJointCampaignFor above, shared with the chat's record_partner_deal (New feature 20).
      return generateJointCampaignFor(biz, input);
    }),

  // Human-in-the-loop: edit the drafted offer / message before doing anything.
  updateCampaign: protectedProcedure
    .input(z.object({
      id: z.number(), title: z.string().optional(), offer: z.string().optional(),
      sharedMessage: z.string().optional(),
      launchAt: z.string().nullable().optional(), // ISO datetime, or null to clear
      timezone: z.string().optional(),            // setter's IANA zone, so the partner sees a LABELLED time
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const c = await getCoMarketingCampaignById(input.id);
      if (!c || c.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const patch: any = {};
      if (input.title !== undefined) patch.title = input.title.slice(0, 250);
      if (input.offer !== undefined) patch.offer = input.offer;
      if (input.sharedMessage !== undefined) patch.sharedMessage = input.sharedMessage;

      let launchChanged = false;
      if (input.launchAt !== undefined) {
        const d = input.launchAt ? new Date(input.launchAt) : null;
        if (d && isNaN(d.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "That launch day could not be read. Pick it again." });
        patch.launchAt = d;
        launchChanged = (c.launchAt?.getTime() ?? null) !== (d?.getTime() ?? null);
      }
      await updateCoMarketingCampaign(biz.id, input.id, patch);

      // Keep the partner's half on the SAME launch date, that's the whole point
      // of agreeing one. Only their date; never their copy. And if either side has
      // ALREADY approved their half into a scheduled send, move that send too -
      // otherwise the two partners promote at different times, which is exactly
      // what agreeing a date was meant to prevent.
      const rescheduled: string[] = [];
      const moveSend = async (row: any) => {
        try {
          if (row?.sentCampaignId) {
            const r = await moveCampaignSend(row.businessId, row.sentCampaignId, patch.launchAt ?? null);
            // Moving the campaign row is cosmetic, the TASK's dueAt is what the
            // scheduler reads, so it has to move too or the send never shifts.
            await syncSendSchedule(row.businessId, row.sentCampaignId, row.title, patch.launchAt ?? null);
            if (r.moved) rescheduled.push(String(row.businessId));
          }
          // The live Offer must move too, otherwise the receptionist starts
          // quoting the deal at the OLD date while the email goes at the new one.
          if (row?.offerId) {
            const w = await changeOffer(row.businessId, row.offerId, { startsAt: patch.launchAt ?? null }, { op: "co_marketing" });
            if (!w.ok) console.error(`[coMarketing.updateCampaign] biz=${row.businessId}: offer #${row.offerId} not moved: ${w.refused}`);
          }
        } catch (e: any) {
          console.error("[coMarketing.updateCampaign] reschedule", e?.message);
        }
      };
      if (launchChanged) {
        await moveSend(c);
        if (c.pairKey) {
          try {
            const sibling = (await getCoMarketingCampaignsByPairKey(c.pairKey)).find((x) => x.id !== c.id);
            if (sibling) {
              await updateCoMarketingCampaign(sibling.businessId, sibling.id, { launchAt: patch.launchAt } as any);
              await moveSend(sibling);
            }
          } catch (e: any) {
            console.error("[coMarketing.updateCampaign] launch sync", e?.message);
          }
        }
      }

      // A launch date is only useful if BOTH sides promote at the same time, so
      // tell the partner in the thread (and their bell) whenever it changes.
      if (launchChanged && c.partnerBusinessId) {
        const p = (await getPartnershipsForBusiness(biz.id)).find(
          (r) => r.partnerBusinessId === c.partnerBusinessId || r.businessId === c.partnerBusinessId,
        );
        if (p) {
          // ALWAYS carry a timezone label, the server runs in UTC in prod, so a
          // bare "7:00 PM" would mean something different to each partner.
          // Pin to the business timezone (PST/PDT) like the rest of the app -
          // never the viewer's browser zone, or two partners in different places
          // read different clock times for the same launch.
          const when = patch.launchAt ? formatInZone(patch.launchAt, safeZone(biz.timezone)) : null;
          const body = when
            ? `Proposed launch for "${c.title}": ${when}. We'd both promote it then, does that work for you?${rescheduled.length ? " (Any send already scheduled for this has been moved to match.)" : ""}`
            : `I've cleared the launch date for "${c.title}", let's pick a new one.`;
          try { await createPartnershipMessage({ partnershipId: p.id, senderBusinessId: biz.id, body } as any); } catch { /* non-fatal */ }
          try {
            await insertFeedItem({
              businessId: c.partnerBusinessId, feedType: "partner_message", agentType: "system",
              content: `${biz.name} ${when ? `proposed a launch date (${when})` : "cleared the launch date"} for your joint campaign "${c.title}".`,
            } as any);
          } catch { /* non-fatal */ }
        }
      }
      return { ok: true };
    }),

  // Reject / delete a drafted campaign.
  deleteCampaign: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const c = await getCoMarketingCampaignById(input.id);
      if (!c || c.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // A deleted offer's scheduled email does not go: its send and scheduler task are stood
      // down first (a send that already went is left as it is).
      await standDownJointCampaigns([c]);
      await deleteCoMarketingCampaign(biz.id, input.id);
      return { ok: true };
    }),

  // Turn a joint campaign's shared message into an email draft to send to YOUR
  // customer list (goes through the Marketer's HITL approve-before-send flow).
  sendOfferToCustomers: protectedProcedure
    .input(z.object({ campaignId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // The body is prepareOfferForCustomers above, shared with the chat's share_partner_offer (New feature 20).
      return prepareOfferForCustomers(biz, input.campaignId);
    }),
});
