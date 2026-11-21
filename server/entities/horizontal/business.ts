/**
 * HIS BUSINESS'S PROFILE, ONE CONTRACT (the horizontal record tools rebuilt, 10-18). Horizontal: every business has one.
 *
 * One per business, on the business's own row (its id is the business's): its name, how to reach it (its phone, the email
 * replies to anything sent for him land at, its address, its website), what it is about in his words, its two brand
 * colours (hex), the recall interval by default, the time zone captured from his browser, what he picked at onboarding
 * (goals, tools he uses, what he wants help with, how customers are reached, their languages), his brand kit's photos, how
 * the business sounds (the voice), his keyword map's parts and message, and his referral program's terms. Each fact typed
 * and in its own column (0045 moved the last JSON values into them); the rest of the row (the website, the Live Page, the
 * integrations) is other contracts' or the row's bookkeeping.
 *
 * ITS CHILD ROWS, EACH A CONTRACT BELOW (0045): the opening hours (BUSINESS_HOURS, a row per shift, closure or line of his
 * words), the recall interval per service (RECALL_INTERVAL), the target phrases of his keyword map (KEYWORD_PHRASE), the
 * frozen questions of his visibility score (GEO_QUERY) and the weekly learnings (BUSINESS_LEARNING).
 *
 * Every write goes through BUSINESS_STORE (entities/horizontal/businessOps.ts is its door from chat): one transaction, one
 * line on the record of changes, undone like any change. The hours, a closure, the colours and the recall interval are each
 * their own op (a day of the week typed, a closure on ISO days, a colour as said, a cadence), never a correction of the
 * stored shape. The hours are written by server/hoursSave.ts (its rows, and one line on the business's record of changes
 * whose undo puts the week back); a service's recall interval through RECALL_INTERVAL_STORE.
 */
import { z } from "zod";
import { businesses, businessHours, businessIndustryEnum, businessLearnings, geoQueriesTable, keywordPhrases, MOVED_BUSINESS_JSON, recallIntervals } from "../../../drizzle/schema";
import { BUSINESS_SELECT, businessOf } from "../../businessRow";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { entityView } from "../view";

const WHOLE = Number.MAX_SAFE_INTEGER;
const WORD = z.string().trim().min(1);

/**
 * WHAT THE BUSINESS'S OWN DOORS KEEP ON ITS ROW (build-1031, the desk 10-30: keptByDoors): his login, his trade, what his settings,
 * onboarding and connections keep, what the crew learned, and when each sync last ran. Claude reads each in the complete read and never
 * sets one; each is written where it always was (Settings, onboarding, the connections, the syncs).
 */
const BUSINESS_KEPT = {
  userId: fact.integer({ label: "his login", column: businesses.userId, unit: "count", min: 1, describe: "The login that holds the account, by its id." }),
  industry: fact.enum({ label: "trade", column: businesses.industry, vocabulary: businessIndustryEnum.enumValues, describe: "The business's trade, as onboarding set it." }),
  vertical: fact.text({ label: "kind of business", column: businesses.vertical, maxLength: 120, describe: "The kind of business in a word or two (gym, salon, brokerage)." }),
  senderAskedAt: fact.datetime({ label: "sender shown", column: businesses.senderAskedAt, describe: "When he was first shown who his emails are signed as." }),
  senderConfirmedAt: fact.datetime({ label: "sender confirmed", column: businesses.senderConfirmedAt, describe: "When he confirmed who his emails are signed as." }),
  googlePlaceId: fact.text({ label: "Google place", column: businesses.googlePlaceId, maxLength: 255, describe: "His business's place on Google, by Google's id." }),
  googleRating: fact.text({ label: "Google rating", column: businesses.googleRating, maxLength: 8, describe: "His Google rating as Google showed it (4.6)." }),
  googleReviewCount: fact.integer({ label: "Google reviews", column: businesses.googleReviewCount, unit: "count", min: 0, describe: "How many Google reviews he has, as Google showed it." }),
  googlePhotoUrl: fact.text({ label: "Google photo", column: businesses.googlePhotoUrl, maxLength: WHOLE, describe: "The photo Google shows for the business, by its address." }),
  knowledgeBaseUpdatedAt: fact.datetime({ label: "about last changed", column: businesses.knowledgeBaseUpdatedAt, describe: "When what the business is about last changed." }),
  knowledgeBaseSummarizedAt: fact.datetime({ label: "about last tidied", column: businesses.knowledgeBaseSummarizedAt, describe: "When what the business is about was last tidied into one text." }),
  knowledgeBasePrev: fact.words({ label: "about, before the last tidy", column: businesses.knowledgeBasePrev, maxLength: WHOLE, notFor: [], describe: "What the business was about before the last tidy, kept whole to put back." }),
  crewMemory: fact.words({ label: "what the crew learned", column: businesses.crewMemory, maxLength: WHOLE, notFor: [], describe: "What the crew learned about the business, apart from his own words about it." }),
  websiteSummary: fact.words({ label: "website summary", column: businesses.websiteSummary, maxLength: WHOLE, notFor: [], describe: "An older summary of his website, kept as it was." }),
  descriptionEnrichedAt: fact.datetime({ label: "about read from the website", column: businesses.descriptionEnrichedAt, describe: "When what the business is about was last filled from his website." }),
  socialProfileId: fact.text({ label: "social profile", column: businesses.socialProfileId, maxLength: 64, describe: "His profile at the posting service, by its id." }),
  identityNoticeAskedAt: fact.datetime({ label: "name notice shown", column: businesses.identityNoticeAskedAt, describe: "When the notice about his business's name was last shown." }),
  identityNoticeDismissedAt: fact.datetime({ label: "name notice closed", column: businesses.identityNoticeDismissedAt, describe: "When he closed that notice for good." }),
  geoScore: fact.integer({ label: "AI search score", column: businesses.geoScore, unit: "count", min: 0, max: 100, describe: "His visibility in AI search, 0 to 100, as last measured." }),
  geoScoreUpdatedAt: fact.datetime({ label: "AI search score measured", column: businesses.geoScoreUpdatedAt, describe: "When that score was measured." }),
  geoQueriesAt: fact.datetime({ label: "AI search questions set", column: businesses.geoQueriesAt, describe: "When the questions the score is measured against were frozen." }),
  gmbAccountId: fact.text({ label: "Google Business account", column: businesses.gmbAccountId, maxLength: 255, describe: "His Google Business Profile account, by Google's id." }),
  gmbLocationId: fact.text({ label: "Google Business location", column: businesses.gmbLocationId, maxLength: 255, describe: "His Google Business Profile location, by Google's id." }),
  gmbConnectedAt: fact.datetime({ label: "Google Business connected", column: businesses.gmbConnectedAt, describe: "When he connected his Google Business Profile." }),
  gmbReviewsSyncedAt: fact.datetime({ label: "Google reviews read", column: businesses.gmbReviewsSyncedAt, describe: "When his Google reviews were last read." }),
  signalsSyncedAt: fact.datetime({ label: "channels read", column: businesses.signalsSyncedAt, describe: "When his channels' numbers were last read." }),
  accountManagerId: fact.integer({ label: "account manager", column: businesses.accountManagerId, unit: "count", min: 1, describe: "The person at Cram who looks after the account, by their login's id." }),
  logoUrl: fact.text({ label: "logo", column: businesses.logoUrl, maxLength: WHOLE, describe: "His logo, by its address." }),
  receptionistName: fact.text({ label: "receptionist's name", column: businesses.receptionistName, maxLength: 120, describe: "The name the phone receptionist answers with." }),
  receptionistGreeting: fact.words({ label: "receptionist's greeting", column: businesses.receptionistGreeting, maxLength: WHOLE, notFor: [], describe: "The receptionist's opening line, in his words." }),
  receptionistVoice: fact.text({ label: "receptionist's voice", column: businesses.receptionistVoice, maxLength: 64, describe: "The receptionist's voice, by its name." }),
  humanHandoffPhone: fact.text({ label: "hand-off phone", column: businesses.humanHandoffPhone, maxLength: 32, describe: "The number a call is passed to when a person is asked for." }),
  twilioNumber: fact.text({ label: "business line", column: businesses.twilioNumber, maxLength: 32, describe: "The phone number Cram answers and texts from for the business." }),
  winbackLapseDays: fact.integer({ label: "lapsed after", column: businesses.winbackLapseDays, unit: "days", min: 1, describe: "Days since a customer's last visit after which they count as lapsed." }),
  serviceRadiusMiles: fact.integer({ label: "serves within", column: businesses.serviceRadiusMiles, unit: "miles", min: 0, describe: "How many miles around the business it serves." }),
  brandTone: fact.text({ label: "brand tone", column: businesses.brandTone, maxLength: 48, describe: "The brand's tone in a word (friendly, professional, playful, luxury)." }),
  brandStyleNotes: fact.words({ label: "brand style", column: businesses.brandStyleNotes, maxLength: WHOLE, notFor: [], describe: "His notes on the brand's look and style." }),
  imageStyleMemory: fact.words({ label: "picture taste", column: businesses.imageStyleMemory, maxLength: WHOLE, notFor: [], describe: "His taste in pictures, learned from his stars and notes." }),
  onboardingStep: fact.integer({ label: "onboarding step", column: businesses.onboardingStep, unit: "count", min: 0, describe: "The furthest onboarding step he reached." }),
  onboardingCompletedAt: fact.datetime({ label: "onboarding done", column: businesses.onboardingCompletedAt, describe: "When he finished onboarding." }),
  staleListingWeeks: fact.integer({ label: "a listing is stale after", column: businesses.staleListingWeeks, unit: "count", min: 1, describe: "Weeks unseen after which a listing is stale." }),
  lastBriefingAt: fact.datetime({ label: "last briefing", column: businesses.lastBriefingAt, describe: "When his daily briefing last went out." }),
};

export const BUSINESS = defineEntity({
  name: "business",
  label: "business profile",
  plural: "business profiles",
  owner: "horizontal",
  table: businesses,
  idColumn: businesses.id,
  tenantColumn: businesses.id,
  changeKind: "business_profile",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "business name", column: businesses.name, maxLength: 255, describe: "The business's name as he gives it." }),
    phone: fact.text({ label: "phone", column: businesses.phone, maxLength: 32, describe: "The business's phone number, as he said it." }),
    email: fact.text({ label: "email", column: businesses.email, maxLength: 320, describe: "The business's email: replies to anything sent for him land there." }),
    address: fact.words({ label: "address", column: businesses.address, maxLength: WHOLE, notFor: [], describe: "The business's address, as he said it." }),
    website: fact.text({ label: "website", column: businesses.website, maxLength: 512, describe: "His own website's address." }),
    knowledgeBase: fact.words({ label: "about", column: businesses.knowledgeBase, maxLength: WHOLE, notFor: ["phone", "email", "address", "website", "hours"], describe: "What the business is and does, in his words: never a phone, an email, an address or the hours." }),
    brandColorPrimary: fact.text({ label: "primary colour", column: businesses.brandColorPrimary, maxLength: 16, describe: "The main brand colour, hex." }),
    brandColorSecondary: fact.text({ label: "secondary colour", column: businesses.brandColorSecondary, maxLength: 16, describe: "The accent colour, hex." }),
    recallDefaultDays: fact.integer({ label: "recall interval", column: businesses.recallDefaultDays, unit: "days", min: 1, describe: "Days between visits, by default (per service: the recall intervals)." }),
    timezone: fact.text({ label: "time zone", column: businesses.timezone, maxLength: 64, describe: "His business's time zone, as he set it at sign-up or in Settings." }),
    searchPingOn: fact.boolean({ label: "tell search engines when my site changes", column: businesses.searchPingOn, describe: "true only when he says to tell search engines (IndexNow) each time a page of his website changes: a request that reaches outside, with page addresses only. Off until he says." }),
    // READ MY REPORTS OVERNIGHT (plan item d, 0188): his setting and the hour, his own time.
    readReportsTonight: fact.boolean({ label: "read my reports overnight", column: businesses.readReportsTonight, describe: "true only when he says to read the reports and flyers he adds after hours instead of at once (each waits until readTonightHour, his time); false when he says to read them at once again." }),
    readTonightHour: fact.integer({ label: "overnight reads start at", column: businesses.readTonightHour, unit: "hour_of_day", min: 0, max: 23, describe: "The hour of his day (0 to 23, his time zone) the overnight reads start, as he says it; 22 until he says another." }),
    // HIS SITE'S ADDRESS (0174, sitePublic.ts): the words of /<siteSlug>/, and the ones it had before (each redirected).
    siteSlug: fact.text({ label: "site address", column: businesses.siteSlug, maxLength: 80, describe: "The words of his site's address, /<words>/: lower case letters, digits and single hyphens, as he says it; a change keeps the one before answering with a redirect." }),
    sitePriorSlugs: fact.list({ label: "earlier site addresses", column: businesses.sitePriorSlugs, item: WORD, describe: "The addresses his site had before, each answering with a redirect to the current one." }),
    // What he picked at onboarding (0045; were JSON lists).
    goalKeys: fact.list({ label: "goals", column: businesses.goalKeys, item: WORD, describe: "The goals he picked at onboarding, by key." }),
    toolsInUse: fact.list({ label: "tools he uses", column: businesses.toolsInUse, item: WORD, describe: "The tools he already uses, as the onboarding list names them." }),
    helpWantedKeys: fact.list({ label: "wants help with", column: businesses.helpWantedKeys, item: WORD, describe: "What he wants help with, by key." }),
    prefersSms: fact.boolean({ label: "reach customers by text", column: businesses.prefersSms, describe: "He likes customers reached by text." }),
    prefersEmail: fact.boolean({ label: "reach customers by email", column: businesses.prefersEmail, describe: "He likes customers reached by email." }),
    languageCodes: fact.list({ label: "languages", column: businesses.languageCodes, item: WORD, describe: "The languages his customers are served in, by code (en, es, ...)." }),
    brandPhotoUrls: fact.list({ label: "brand photos", column: businesses.brandPhotoUrls, item: WORD, describe: "His brand kit's photos and videos, each by its address, in the order he added them." }),
    // How the business sounds (Brain B1, voiceProfile.ts; 0045, was voiceProfile).
    voiceTone: fact.list({ label: "tone", column: businesses.voiceTone, item: WORD, describe: "How the business sounds, a few words." }),
    voicePhrasesUse: fact.list({ label: "sounds like", column: businesses.voicePhrasesUse, item: WORD, describe: "Phrases that sound like the business." }),
    voicePhrasesAvoid: fact.list({ label: "never sounds like", column: businesses.voicePhrasesAvoid, item: WORD, describe: "Phrases that never sound like the business." }),
    voiceAudience: fact.words({ label: "speaking to", column: businesses.voiceAudience, maxLength: WHOLE, notFor: [], describe: "Who the business speaks to, one line." }),
    voiceForbiddenClaims: fact.list({ label: "never claim", column: businesses.voiceForbiddenClaims, item: WORD, describe: "Claims that must never appear." }),
    voiceSignoff: fact.words({ label: "sign-off", column: businesses.voiceSignoff, maxLength: WHOLE, notFor: [], describe: "How the business signs off." }),
    voiceLessons: fact.list({ label: "lessons from your edits", column: businesses.voiceLessons, item: WORD, describe: "Lessons from his own edits of drafts, oldest first." }),
    voiceUpdatedAt: fact.datetime({ label: "voice updated", column: businesses.voiceUpdatedAt, describe: "When the voice last changed." }),
    // His keyword map's own parts (goalActions/keywords.ts, keywordPlan.ts; 0045, was keywordMap); its phrases are KEYWORD_PHRASE.
    keywordMapAt: fact.datetime({ label: "keyword map built", column: businesses.keywordMapAt, describe: "When the keyword map was built." }),
    keywordServices: fact.list({ label: "services", column: businesses.keywordServices, item: WORD, describe: "The services of the keyword map, in his own words." }),
    keywordAreas: fact.list({ label: "areas", column: businesses.keywordAreas, item: WORD, describe: "The areas of the keyword map, in his own words." }),
    keywordAskedOfEngines: fact.list({ label: "asked of AI search", column: businesses.keywordAskedOfEngines, item: WORD, describe: "The questions the visibility scan asks the AI engines." }),
    keywordMessage: fact.words({ label: "message", column: businesses.keywordMessage, maxLength: WHOLE, notFor: [], describe: "The line every campaign and post carries, in his words." }),
    // His referral program (goalActions/referral.ts; 0045, was referralProgram).
    referralGive: fact.words({ label: "the friend gets", column: businesses.referralGive, maxLength: WHOLE, notFor: [], describe: "What the referred friend gets, in his words." }),
    referralGet: fact.words({ label: "the referrer gets", column: businesses.referralGet, maxLength: WHOLE, notFor: [], describe: "What the customer who referred gets, in his words." }),
    referralStartedAt: fact.datetime({ label: "referral program started", column: businesses.referralStartedAt, describe: "When the referral program started." }),
    ...BUSINESS_KEPT,
  },
  keptByDoors: Object.fromEntries(Object.keys(BUSINESS_KEPT).map((k) => [k, "kept by the business's own doors (Settings, onboarding, connections, syncs), never passed"])),
  // His Google Business Profile tokens (the desk 10-30): credentials, never a fact; the Google sync reads them from the row.
  secret: [businesses.gmbAccessToken, businesses.gmbRefreshToken],
  // What was read to write his website, kept whole (schema.ts siteContent): the website's own body, read whole by its writer, never a value.
  body: [businesses.siteContent],
  display: { wholeReadLeavesOut: { knowledgeBasePrev: "the copy kept before the last tidy, whole: read when asked for" } },
  // Kept and read by nothing (build-1031 Rule 1D): the JSON columns 0045 moved to typed homes (schema.ts MOVED_BUSINESS_JSON; businessRow.ts
  // leaves them out of every read).
  unread: MOVED_BUSINESS_JSON.map((k) => businesses[k]),
  create: {
    required: ["name"],
    forbidden: { timezone: "set by him at sign-up or in Settings", recallDefaultDays: "set by op recall" },
  },
  update: {
    forbidden: {
      brandColorPrimary: "the colours change by op colours (hex or a colour word)",
      brandColorSecondary: "the colours change by op colours (hex or a colour word)",
      recallDefaultDays: "the recall interval changes by op recall",
      timezone: "set by him at sign-up or in Settings",
      goalKeys: "picked at onboarding", toolsInUse: "picked at onboarding", helpWantedKeys: "picked at onboarding",
      prefersSms: "picked at onboarding", prefersEmail: "picked at onboarding", languageCodes: "picked at onboarding",
      brandPhotoUrls: "his brand kit is changed in Settings",
      voiceTone: "the voice is written by its own screen", voicePhrasesUse: "the voice is written by its own screen", voicePhrasesAvoid: "the voice is written by its own screen",
      voiceAudience: "the voice is written by its own screen", voiceForbiddenClaims: "the voice is written by its own screen", voiceSignoff: "the voice is written by its own screen",
      voiceLessons: "learned from his edits", voiceUpdatedAt: "kept with the voice",
      keywordMapAt: "kept by keyword research", keywordServices: "kept by keyword research", keywordAreas: "kept by keyword research",
      keywordAskedOfEngines: "kept by keyword research", keywordMessage: "set by keyword_plan",
      referralGive: "set by the referral program", referralGet: "set by the referral program", referralStartedAt: "kept with the referral program",
    },
  },
  search: {
    exclude: {
      recallDefaultDays: "read whole", goalKeys: "read whole", toolsInUse: "read whole", helpWantedKeys: "read whole", prefersSms: "read whole",
      prefersEmail: "read whole", languageCodes: "read whole", brandPhotoUrls: "read whole", voiceTone: "read whole", voicePhrasesUse: "read whole",
      voicePhrasesAvoid: "read whole", voiceAudience: "read whole", voiceForbiddenClaims: "read whole", voiceSignoff: "read whole", voiceLessons: "read whole",
      voiceUpdatedAt: "read whole", keywordMapAt: "read whole", keywordServices: "read whole", keywordAreas: "read whole", keywordAskedOfEngines: "read whole",
      keywordMessage: "read whole", referralGive: "read whole", referralGet: "read whole", referralStartedAt: "read whole",
    },
  },
  rules: [
    // parse-only: a colour's own shape, #rrggbb
    (f, { touched }) => (touched("brandColorPrimary") && f.brandColorPrimary != null && !/^#[0-9a-f]{6}$/.test(String(f.brandColorPrimary)) ? "the primary colour is not a #rrggbb colour" : null),
    // parse-only: a colour's own shape, #rrggbb
    (f, { touched }) => (touched("brandColorSecondary") && f.brandColorSecondary != null && !/^#[0-9a-f]{6}$/.test(String(f.brandColorSecondary)) ? "the secondary colour is not a #rrggbb colour" : null),
  ],
});

export const BUSINESS_STORE = entityStore(BUSINESS);

/**
 * THE ACCOUNT ROW (step reads2, 10-19): the business as sign-in and every screen take it, its declared columns with its
 * opening hours as lines and its weekly learnings, from their child rows in the same statement (businessRow.ts). db.ts
 * getBusinessById, getBusinessByUserId and their siblings read it here.
 */
export const ACCOUNT = entityView(BUSINESS, { name: "account", select: BUSINESS_SELECT, shape: businessOf });

/** WHO HOLDS AN ACCOUNT AND WHAT IT IS CALLED, ALONE: its id, its holder's login and its name, for a reader that needs no more. */
export const ACCOUNT_KEYS = entityView(BUSINESS, { name: "account keys", select: { id: businesses.id, userId: businesses.userId, name: businesses.name }, shape: (r) => r });

/**
 * ONE ROW OF HIS OPENING HOURS (0045; were businesses.hours): a day's shift, a day closed, a closure on its days, or a line of
 * his own words that names no day, in order. Written by server/hoursSave.ts only (a week changed marks the rows it replaces
 * and adds the new ones, one line on the business's record of changes); read as lines by businessRow.ts (hoursRows.ts).
 */
export const BUSINESS_HOURS = defineEntity({
  name: "business_hours",
  label: "line of the opening hours",
  plural: "lines of the opening hours",
  owner: "horizontal",
  table: businessHours,
  idColumn: businessHours.id,
  tenantColumn: businessHours.businessId,
  changeKind: "business_hours",
  labelField: "weekday", identity: [],
  facts: {
    position: fact.integer({ label: "place", column: businessHours.position, unit: "count", min: Number.MIN_SAFE_INTEGER, describe: "Its place in the hours, in order." }),
    weekday: fact.enum({ label: "day", column: businessHours.weekday, vocabulary: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const, describe: "The day of the week a shift or a closed day is for." }),
    opensMinute: fact.integer({ label: "opens", column: businessHours.opensMinute, unit: "minutes", min: 0, max: 1440, describe: "When it opens, minutes after midnight." }),
    closesMinute: fact.integer({ label: "closes", column: businessHours.closesMinute, unit: "minutes", min: 0, max: 1440, describe: "When it closes, minutes after midnight (earlier than it opens: after midnight)." }),
    closedAllDay: fact.boolean({ label: "closed all day", column: businessHours.closedAllDay, describe: "The day is closed." }),
    closedOn: fact.date({ label: "closed on", column: businessHours.closedOn, precision: businessHours.closedOnPrecision, describe: "A closure's first day." }),
    closedUntil: fact.date({ label: "closed until", column: businessHours.closedUntil, precision: businessHours.closedUntilPrecision, describe: "A closure's last day, for a run of days." }),
    note: fact.words({ label: "as said", column: businessHours.note, maxLength: WHOLE, notFor: ["opensMinute", "closesMinute", "closedOn"], describe: "A line of his own words that names no day (\"Member access 24/7\"), or on a day's shift his words after its times (\"by appointment\")." }),
  },
  create: { required: ["position"] },
  update: { forbidden: { position: "a line keeps its place; a week changed writes new lines" } },
  search: { exclude: { position: "read in order", opensMinute: "read whole", closesMinute: "read whole", note: "read whole" } },
  removable: { column: businessHours.removedAt, why: "a line of a week changed since is kept, marked, out of every read; nothing is deleted (rule 5)" },
});

/** ONE SERVICE'S RECALL INTERVAL (0045; were businesses.serviceIntervals.byService): the service by its name and the days. */
export const RECALL_INTERVAL = defineEntity({
  name: "recall_interval",
  label: "recall interval for a service",
  plural: "recall intervals",
  owner: "horizontal",
  table: recallIntervals,
  idColumn: recallIntervals.id,
  tenantColumn: recallIntervals.businessId,
  changeKind: "recall_interval",
  labelField: "service", identity: ["service"],
  facts: {
    position: fact.integer({ label: "place", column: recallIntervals.position, unit: "count", min: 0, describe: "Its place in the list, in order." }),
    service: fact.text({ label: "service", column: recallIntervals.service, maxLength: WHOLE, describe: "The service, as he named it." }),
    days: fact.integer({ label: "every", column: recallIntervals.days, unit: "days", min: 1, describe: "Days between visits for it." }),
  },
  create: { required: ["position", "service", "days"] },
  update: { forbidden: { position: "it keeps its place", service: "a service set again moves its own days" } },
  search: { exclude: { position: "read in order" } },
  removable: { column: recallIntervals.removedAt, why: "an interval taken back is kept, marked, out of every read; nothing is deleted (rule 5)" },
});

/** ONE TARGET PHRASE OF HIS KEYWORD MAP (0045; were businesses.keywordMap.phrases): the service, the area and the phrase. */
export const KEYWORD_PHRASE = defineEntity({
  name: "keyword_phrase",
  label: "target phrase",
  plural: "target phrases",
  owner: "horizontal",
  table: keywordPhrases,
  idColumn: keywordPhrases.id,
  tenantColumn: keywordPhrases.businessId,
  changeKind: "keyword_phrase",
  labelField: "phrase", identity: [],
  facts: {
    position: fact.integer({ label: "place", column: keywordPhrases.position, unit: "count", min: Number.MIN_SAFE_INTEGER, describe: "Its place in the plan, in order." }),
    service: fact.words({ label: "service", column: keywordPhrases.service, maxLength: WHOLE, notFor: [], describe: "The service it is for, in his words." }),
    area: fact.words({ label: "area", column: keywordPhrases.area, maxLength: WHOLE, notFor: [], describe: "The area it names; none: a near-me phrase." }),
    phrase: fact.words({ label: "phrase", column: keywordPhrases.phrase, maxLength: WHOLE, notFor: [], describe: "The phrase pages are pointed at." }),
  },
  create: { required: ["position", "service", "phrase"] },
  update: { forbidden: { position: "it keeps its place" } },
  search: { exclude: { position: "read in order" } },
  removable: { column: keywordPhrases.removedAt, why: "a phrase dropped from the plan is kept, marked, out of every read; nothing is deleted (rule 5)" },
});

/** ONE FROZEN QUESTION OF HIS VISIBILITY SCORE (0045; were businesses.geoQueries): its words, its kind, its review phrase. */
export const GEO_QUERY = defineEntity({
  name: "geo_query",
  label: "AI search question",
  plural: "AI search questions",
  owner: "horizontal",
  table: geoQueriesTable,
  idColumn: geoQueriesTable.id,
  tenantColumn: geoQueriesTable.businessId,
  changeKind: "geo_query",
  labelField: "text", identity: [],
  facts: {
    position: fact.integer({ label: "place", column: geoQueriesTable.position, unit: "count", min: 0, describe: "Its place in the list, in order." }),
    text: fact.words({ label: "question", column: geoQueriesTable.text, maxLength: WHOLE, notFor: [], describe: "The question as the engines are asked it." }),
    kind: fact.enum({ label: "kind", column: geoQueriesTable.kind, vocabulary: ["category", "intent", "comparison", "brand"] as const, describe: "category, intent, comparison or brand." }),
    reviewPhrase: fact.words({ label: "review phrase", column: geoQueriesTable.reviewPhrase, maxLength: WHOLE, notFor: [], describe: "On a category question: the phrase a customer would write in a review, as Claude gave it." }),
  },
  create: { required: ["position", "text", "kind"] },
  update: { forbidden: { position: "it keeps its place", text: "the questions are frozen", kind: "the questions are frozen" } },
  search: { exclude: { position: "read in order" } },
});

/** ONE WEEK'S LEARNING (0045; were businesses.learnings): the day and the note (none: a quiet week). Only added to. */
export const BUSINESS_LEARNING = defineEntity({
  name: "business_learning",
  label: "weekly learning",
  plural: "weekly learnings",
  owner: "horizontal",
  table: businessLearnings,
  idColumn: businessLearnings.id,
  tenantColumn: businessLearnings.businessId,
  changeKind: "business_learning",
  labelField: "day", identity: [],
  facts: {
    position: fact.integer({ label: "place", column: businessLearnings.position, unit: "count", min: 0, describe: "Its place in the list, oldest first." }),
    day: fact.date({ label: "learned", column: businessLearnings.day, precision: businessLearnings.dayPrecision, describe: "The day it was learned." }),
    note: fact.words({ label: "learning", column: businessLearnings.note, maxLength: WHOLE, notFor: [], describe: "What his own results taught the crew; none: a quiet week." }),
  },
  create: { required: ["position", "day"] },
  update: { forbidden: { position: "it keeps its place", day: "a week's learning keeps its day" } },
  search: { exclude: { position: "read in order" } },
});

export const RECALL_INTERVAL_STORE = entityStore(RECALL_INTERVAL);
