/**
 * GROWTH, AS CAPABILITIES (step 4, 10-19): the front-of-house work every business has for getting customers, keeping them
 * and hearing from them. Reviews and the Google profile (Rio), growth signals (Vic), the numbers in words (Ivy), partners,
 * loyalty and referrals (Piper), enquiries and bookings (Ana), and the account's own state and what is set for later (Jett).
 * Each calls the work it always did, imported when it runs; each tier, band and gate is the one the old lists gave it.
 *
 * Moved from the shared executor's switch (routers.ts executeGoalActionHeadless), the old catalog lines and forms
 * (horizontalCatalog.ts, horizontalForms.ts, toolForms.ts for reply_to_reviews) and the hand rows (bands, step labels,
 * agents, tool areas, the outside list, the read words). Every record is named by its #id (ref); a customer's name that
 * only narrowed a list is no longer taken. The work that fits only other trades (a restaurant's slow nights and regulars,
 * an auto shop's service recalls and declined work) is not declared here: it is offered to no business until its trade has
 * a module.
 */
import { z } from "zod";
import { factSlot } from "../../entities/factSlot";
import { defineControls } from "../../entities/controls";
import { JOINT_OFFER } from "../../entities/horizontal/jointOffer";
import { REVIEW } from "../../entities/horizontal/reviews";
import { LOYALTY_PROGRAM } from "../../entities/horizontal/loyaltyRecords";
import { defineCapability, factOf as tieFact, ref, type Capability } from "../define";
import * as said from "../../heldPlainWords";
import { flag } from "../../argFlag";
import { REPLY_TO_REVIEWS_ARGS } from "../../entities/horizontal/reviewForms";

const routers = () => import("../../routers");

// ── Reviews and the Google profile (Rio) ─────────────────────────────────────────────────────────────────────────

const SEND_REVIEW_REQUESTS = defineCapability({
  name: "send_review_requests",
  label: "Preparing review requests",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants customers asked for reviews.",
  input: {
    platform: z.enum(["google", "yelp", "healthgrades", "avvo", "zillow", "facebook", "tripadvisor"]),
    // Who, as Claude heard the owner (Improvement 34): all, recent, lapsed or regulars; or one customer by their #id (g9a).
    audience: z.string().optional(),
    customerId: ref("contact").optional(),
    customerIds: z.array(ref("contact")).optional(),
    days: z.union([z.number(), z.string()]).optional(),
    // He said to ask the same people again, with an ask to them already waiting (Flow 6, 10-15).
    again: flag.optional(),
  },
  tier: "outbound",
  why: "Reaches customers",
  page: { link: "/review-requests", opens: "Review & send" },
  play: { tool: "reviewRequests", done: true },
  goal: "reputation",
  heldWords: {
    title: (a) => {
      const one = said.text(a.customer);
      const where = said.platform(a.platform);
      // `asksWho`: who it asks by name, read at the hold (routers.ts); one held before says its audience.
      return `${one ? `A review request to ${one}` : `Review requests to ${said.text(a.asksWho) || said.AUDIENCES[said.text(a.audience).toLowerCase()] || "your customers"}`}${where ? `, for ${where}` : ""}`;
    },
    goes: (a) => {
      const one = said.text(a.customer);
      const where = said.platform(a.platform);
      // Who it asks by name, read at the hold, as the title says it (the test lane's Flow 6, 10-14: the title named two people
      // and this line said "All your customers are asked").
      const who = said.text(a.asksWho);
      return `${one ? `${one} is asked` : who ? `${said.cap(who)} ${who.includes(" people: ") ? "are" : "is"} asked` : `${said.cap(said.AUDIENCES[said.text(a.audience).toLowerCase()] ?? "your customers")} are asked`} by email for a review${where ? ` on ${where}` : ""}, with the link to leave one.`; // parse-only: our own "N people:" form written in routers.ts
    },
  },
  approval: "held",
  // CUT OFF FOR CLAUDE (the owner's spec 10-22, kind 4): a review ask is written with draft (kind email, purpose review_ask) and sent
  // with act. Kept for a scheduled ask saved with it (routers/scheduler.ts), which runs without Claude.
  offered: false,
  run: async (ctx, input) => {
    if (ctx.claudeCall) throw new Error("old send_review_requests called");
    return (await routers()).execSendReviewRequests(ctx.biz as never, ctx.userId ?? 0, input as never, ctx.said) as never; // rule4-ok: the turn's user id from request context, not a record value
  },
});

const DRAFT_REVIEW_RESPONSE = defineCapability({
  name: "draft_review_response",
  label: "Drafting a review reply",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants a reply drafted to one review.",
  input: {
    reviewId: ref("review?"),
    // Coerced: the model writes the stars as a string ("5" for a 5-star review).
    rating: factSlot(REVIEW, "rating", "optional", undefined, { coerce: true }),
  },
  tier: "draft",
  why: "Tone on a public reply is the owner's call",
  page: { link: "/reputation" },
  play: { tool: "reviews", done: true },
  goal: "reputation",
  forOpportunity: { type: "review_reply", args: (ref) => ({ reviewId: ref.id ?? undefined }) },
  run: async (ctx, input) => (await import("../../reviewReplies")).execDraftReviewResponse(ctx.biz as never, input),
});

const REPLY_TO_REVIEWS = defineCapability({
  name: "reply_to_reviews",
  label: "Replying to your reviews",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants replies drafted to every unanswered review.",
  // The review contract's own fields and provenance (entities/horizontal/reviewForms.ts, G3.9).
  input: REPLY_TO_REVIEWS_ARGS.shape,
  tier: "draft",
  why: "Every reply drafted and held; each is the owner's call before it is public",
  run: async (ctx, input) => (await import("../../reviewReplies")).execReplyToReviews(ctx.biz as never, ctx.userId ?? 0, input as never), // rule4-ok: the turn's user id from request context, not a record value
});

const APPROVE_REVIEW_RESPONSE = defineCapability({
  name: "approve_review_response",
  label: "Posting the review reply",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner says to post a drafted review reply.",
  input: {
    responseId: ref("reviewReply?"),
    // "Post them all": every drafted reply.
    all: flag.optional(),
  },
  tier: "outbound",
  why: "The reply appears publicly under the review",
  page: { link: "/reputation" },
  play: { tool: "reviews", done: true },
  goal: "reputation",
  resolves: ["review_reply_approve", "review_reply"],
  heldWords: {
    title: (a) => (said.yes(a.all) ? "Your replies to reviews, all of them" : "A reply to a review"),
    goes: (a) => (said.yes(a.all) ? "Every reply drafted for a review is posted under that review." : "The drafted reply is posted under the review."),
  },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => (await routers()).execApproveReviewResponse(ctx.biz as never, ctx.userId ?? 0, input as never) as never, // rule4-ok: the turn's user id from request context, not a record value
});

const REVIEW_VELOCITY_CHECK = defineCapability({
  name: "review_velocity_check",
  label: "Checking your reviews",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner asks whether they are getting enough reviews.",
  input: {},
  tier: "record",
  why: "Counting reviews over time",
  page: { link: "/reputation" },
  run: async (ctx) => (await import("../../goalActions/velocity")).execReviewVelocityCheck(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const BUILD_REVIEW_WALL = defineCapability({
  name: "build_review_wall",
  label: "Building your reviews page",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants their reviews shown on their page.",
  input: {},
  tier: "draft",
  why: "The wall of reviews is built as a draft; publishing it is held for the owner's yes (publish_content)",
  page: { link: "/microsites" },
  heldWords: {
    title: () => "A wall of your reviews on your page",
    goes: () => "Your reviews go up on your page, marked so search engines can read them.",
  },
  run: async (ctx) => (await import("../../goalActions/reviewWall")).execReviewWall(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const HARVEST_TESTIMONIAL = defineCapability({
  name: "harvest_testimonial",
  label: "Collecting a testimonial",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants a real review turned into a post.",
  input: {},
  tier: "draft",
  why: "A post made from a real review. Posting it is separate",
  page: { link: "/social-media" },
  run: async (ctx) => (await import("../../goalActions/reviewWall")).execHarvestTestimonial(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const CONNECT_GOOGLE_BUSINESS = defineCapability({
  name: "connect_google_business",
  label: "Connecting your Google profile",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants their Google Business Profile connected.",
  input: {},
  tier: "outbound",
  why: "Links their real Google profile, which posts follow",
  page: { link: "/reputation" },
  heldWords: {
    title: () => "Connecting your Google listing",
    goes: () => "The connection to your Google listing is started; Google then asks you to allow it.",
  },
  approval: "held",
  run: async (ctx) => (await import("../../goalActions/gbp")).execConnectGoogleBusiness(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const GBP_POST = defineCapability({
  name: "gbp_post",
  label: "Writing your Google post",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants an update posted to their Google listing.",
  input: {
    offerId: ref("offer?"),
    pageId: ref("page?"),
    blockId: z.string().trim().min(1).optional(),
  },
  tier: "draft",
  why: "Drafts a listing post for his approval; it posts only when he approves it",
  page: { link: "/reputation" },
  run: async (ctx, input) => (await import("../../goalActions/gbp")).execGbpPost(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

const GBP_SEED_QA = defineCapability({
  name: "gbp_seed_qa",
  label: "Writing questions and answers for your Google profile",
  module: "horizontal",
  crew: "rio",
  catalog: "Use when the owner wants questions answered on their Google listing.",
  input: {},
  tier: "outbound",
  why: "Public questions and answers on the Google profile",
  page: { link: "/reputation" },
  heldWords: {
    title: () => "Questions and answers for your Google listing",
    goes: () => "The questions customers really ask go on your Google listing, each with its answer.",
  },
  approval: "held",
  run: async (ctx) => (await import("../../goalActions/gbp")).execGbpSeedQa(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

// ── Growth signals and the numbers (Vic, Ivy, Maya) ──────────────────────────────────────────────────────────────

const SPEED_TO_LEAD = defineCapability({
  name: "speed_to_lead",
  label: "Checking how fast enquiries are answered",
  module: "horizontal",
  crew: "vic",
  catalog: "Use when the owner wants new web enquiries answered faster.",
  input: {},
  tier: "draft",
  why: "The reply is drafted at once, not sent at once",
  page: { link: "/task-queue" },
  run: async (ctx) => (await import("../../goalActions/speedToLead")).execSpeedToLead(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const REFRESH_CUSTOMER_SEGMENTS = defineCapability({
  name: "refresh_customer_segments",
  label: "Sorting your customers",
  module: "horizontal",
  crew: "vic",
  catalog: "Use when the owner wants their customer segments rebuilt.",
  input: {},
  tier: "record",
  why: "Regrouping their own contacts. Rebuildable",
  page: { link: "/contacts" },
  run: async (ctx) => (await import("../../goalActions/segments")).execRefreshCustomerSegments(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

// ── Partners, loyalty and referrals (Piper) ─────────────────────────────────────────────────────────────────────

const FIND_PARTNERS = defineCapability({
  name: "find_partners",
  label: "Finding businesses near you",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants real businesses nearby found as partners or prospects.",
  input: {
    mode: z.enum(["partner", "customer"]).catch("partner"),
    focus: z.string().optional(),
  },
  tier: "record",
  why: "It looks up real nearby businesses on Google Places, a paid search, so it runs only on the owner's yes. Nobody is approached",
  page: { link: "/co-marketing", opens: "Open Co-Marketing" },
  heldWords: {
    title: (a) => (said.text(a.mode).toLowerCase() === "customer" ? "A search for nearby businesses that could be customers" : "A search for nearby businesses to partner with"),
    goes: (a) => `Nearby businesses are looked up on the map${said.text(a.focus) ? `, for ${said.text(a.focus)}` : ""}, and shown to you. Nothing is sent to them.`,
  },
  // A Google Places search: paid, so it runs only on his yes. Nobody is approached.
  spends: true,
  run: async (ctx, input) => (await routers()).execFindPartners(ctx.biz as never, ctx.userId ?? 0, input) as never, // rule4-ok: the turn's user id from request context, not a record value
});

/** track_partners' own control, from the registry's tool controls (entities/controls.ts): the picked businesses, by their ids on the list. */
const TRACK_PARTNERS_CONTROLS = defineControls("track_partners", {
  ids: { label: "picked business", type: "text", minLength: 1, listMin: 1, describe: "A business picked from the partner list, by its id there." },
});

const TRACK_PARTNERS = defineCapability({
  name: "track_partners",
  label: "Saving your partners",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner picks businesses from the partner list to keep as partners.",
  input: {
    ids: factSlot(TRACK_PARTNERS_CONTROLS, "ids", "list", undefined, { untold: true }),
  },
  tier: "record",
  why: "It saves the picked businesses as partners with a drafted pitch, looking each up on Google Places (a paid lookup), so it runs on your yes. Nothing is sent",
  page: { link: "/app/library/partner" },
  heldWords: { title: () => "Partners to save from the list" },
  // Each new pick is one paid Place Details lookup and a read of their site. Nothing is sent to anyone.
  spends: true,
  run: async (ctx, input) => {
    // "Nothing was saved" is not done: an approve on Today is not closed as completed and a goal step is not credited.
    const o = await (await import("../../partnerWork")).trackPartners(ctx.biz as never, input);
    return o.sent ? o.text : { refused: o.text };
  },
});

const DRAFT_PARTNER_OUTREACH = defineCapability({
  name: "draft_partner_outreach",
  label: "Writing your introduction",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants an introduction drafted to one business he names.",
  input: {
    partnerName: z.string().min(1),
    angle: z.string().optional(),
    placeId: z.string().optional(),
  },
  tier: "draft",
  why: "Drafts an introduction to one business and parks it for the owner to read. Nothing is sent",
  page: { link: "/co-marketing", opens: "Open Co-Marketing" },
  run: async (ctx, input) => (await routers()).execDraftPartnerOutreach(ctx.biz as never, input) as never,
});

const SEND_PARTNER_PITCH = defineCapability({
  name: "send_partner_pitch",
  label: "Sending the pitch",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants a partner's drafted pitch emailed to them.",
  input: { partnerId: ref("partner") },
  tier: "outbound",
  why: "An email to a local business outside the firm, under the business's name",
  page: { link: "/app/library/partner" },
  heldWords: { title: () => "A pitch to a partner" },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => {
    // A "nothing was sent" is not done: it comes back refused, so nothing is credited with a send that did not happen.
    // His yes to the held pitch is the door's yes (sendDoor.ts held_yes, DECISIONS 1di).
    const o = await (await import("../../partnerWork")).sendPartnerPitch(ctx.biz as never, input, { by: "held_yes", stepId: ctx.heldTaskId ?? "" });
    return o.sent ? o.text : { refused: o.text };
  },
});

/** record_partner_deal's own controls, from the registry's tool controls (entities/controls.ts): what each side gives, in his words. */
const RECORD_PARTNER_DEAL_CONTROLS = defineControls("record_partner_deal", {
  weOffer: { label: "what we give", type: "words", minLength: 1, describe: "What his business gives in the deal, in his words." },
  theyOffer: { label: "what they give", type: "words", minLength: 1, describe: "What the partner gives in the deal, in his words." },
});

const RECORD_PARTNER_DEAL = defineCapability({
  name: "record_partner_deal",
  label: "Recording the deal",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner says a partner agreed and what each side gives.",
  input: {
    partnerId: ref("partner"),
    weOffer: factSlot(RECORD_PARTNER_DEAL_CONTROLS, "weOffer", "one", undefined, { untold: true }),
    theyOffer: factSlot(RECORD_PARTNER_DEAL_CONTROLS, "theyOffer", "one", undefined, { untold: true }),
    launchAt: factSlot(JOINT_OFFER, "launchAt", "optional", undefined, { untold: true }),
  },
  tier: "draft",
  why: "Records what each side gives, in his words, and drafts his half of the joint offer. Nothing is sent",
  page: { link: "/app/library/partner" },
  run: async (ctx, input) => (await import("../../partnerWork")).execRecordPartnerDeal(ctx.biz as never, input, ctx.said),
});

const SHARE_PARTNER_OFFER = defineCapability({
  name: "share_partner_offer",
  label: "Sharing the offer with your customers",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants his half of a joint offer sent to his own customers.",
  input: { campaignId: ref("campaign") },
  tier: "outbound",
  why: "His half of a joint offer reaches his own customers who take his email, or is armed to on the launch date",
  page: { link: "/app/library/partner" },
  heldWords: { title: () => "A joint offer to your customers" },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => {
    const { sharePartnerOffer } = await import("../../partnerWork");
    const { campaignOf } = await import("../../campaigns");
    const { sendScheduledCampaign } = await routers();
    // His half goes to exactly his own customers who take his email; the send is the scheduler's.
    const o = await sharePartnerOffer(ctx.biz as never, input, async (campaignId, recipientEmails) => {
      const campaign = await campaignOf(ctx.biz.id, campaignId);
      if (!campaign) return { sent: 0, failed: 0 };
      // His own sentence asked for it (this runs only on it): the one send door's yes.
      return sendScheduledCampaign(ctx.biz as never, campaign, "email", recipientEmails, { by: "said", said: ctx.said });
    });
    return o.sent ? o.text : { refused: o.text };
  },
});

const CREATE_LOYALTY_PROGRAM = defineCapability({
  name: "create_loyalty_program",
  label: "Setting up your loyalty scheme",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants a rewards or punch-card program set up.",
  input: {
    name: factSlot(LOYALTY_PROGRAM, "name", "optional", undefined, { untold: true }),
    threshold: factSlot(LOYALTY_PROGRAM, "threshold", "optional", undefined, { untold: true }),
    reward: factSlot(LOYALTY_PROGRAM, "reward", "optional", undefined, { untold: true }),
    earnLabel: factSlot(LOYALTY_PROGRAM, "earnLabel", "optional", undefined, { untold: true }),
  },
  tier: "draft",
  why: "Their scheme, their terms, worth reading before it runs",
  page: { link: "/loyalty" },
  run: async (ctx, input) => (await import("../../goalActions/loyalty")).execCreateLoyaltyProgram(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

const CREATE_REFERRAL_PROGRAM = defineCapability({
  name: "create_referral_program",
  label: "Setting up your referral scheme",
  module: "horizontal",
  crew: "piper",
  catalog: "Use when the owner wants a refer-a-friend program set up.",
  input: {
    give: z.string().max(200).optional(),
    get: z.string().max(200).optional(),
  },
  tier: "draft",
  why: "Their give and get, worth reading before it runs",
  page: { link: "/contacts" },
  run: async (ctx, input) => (await import("../../goalActions/referral")).execCreateReferralProgram(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

// ── Enquiries and bookings (Ana) ─────────────────────────────────────────────────────────────────────────────────

const MISSED_INQUIRY_DIGEST = defineCapability({
  name: "missed_inquiry_digest",
  label: "Checking enquiries that got no answer",
  module: "horizontal",
  crew: "ana",
  catalog: "Use when the owner asks what calls, forms or chats went unanswered.",
  input: { windowHours: z.number().int().positive().optional() },
  tier: "record",
  why: "A list of who never heard back. Nobody is contacted",
  page: { link: "/task-queue" },
  run: async (ctx, input) => (await import("../../goalActions/inquiries")).execMissedInquiryDigest(ctx.biz as never, ctx.userId ?? 0, input), // rule4-ok: the turn's user id from request context, not a record value
});

const ENQUIRY_PATH = defineCapability({
  name: "enquiry_path",
  label: "Following the enquiries",
  module: "horizontal",
  crew: "ana",
  catalog: "Use when the owner asks where enquiries drop off or how many became bookings or customers.",
  input: { days: z.union([z.number(), z.string()]).optional() },
  tier: "record",
  why: "Follows enquiries through the records; nothing moves",
  tryIt: "Where do enquiries drop off?",
  reads: "where enquiries drop off",
  run: async (ctx, input) => (await import("../../enquiryPath")).execEnquiryPath(ctx.biz as never, input),
});

const ENABLE_BOOKING_FUNNEL = defineCapability({
  name: "enable_booking_funnel",
  label: "Setting up booking reminders",
  module: "horizontal",
  crew: "ana",
  catalog: "Use when the owner wants online booking set up.",
  input: {},
  tier: "outbound",
  why: "Turns on confirmations and reminders that reach customers",
  page: { link: "/appointments" },
  heldWords: {
    title: () => "Booking, set up end to end",
    goes: () => "Your hours, the number that takes bookings, and the confirmation and reminder texts are set up.",
  },
  approval: "held",
  run: async (ctx) => (await import("../../goalActions/booking")).execEnableBookingFunnel(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

const NO_SHOW_LADDER = defineCapability({
  name: "no_show_ladder",
  label: "Setting up no-show follow-ups",
  module: "horizontal",
  crew: "ana",
  catalog: "Use when the owner wants appointment reminders to cut no-shows.",
  input: {},
  tier: "outbound",
  why: "Turns on texts and emails that go to customers before every appointment",
  page: { link: "/appointments" },
  heldWords: {
    title: () => "Reminders before every appointment",
    goes: () => "Before every appointment the customer gets a text, and then an email.",
  },
  approval: "held",
  run: async (ctx) => {
    const { isTwilioConfigured } = await import("../../twilio");
    return (await import("../../goalActions/noShow")).execNoShowLadder(ctx.biz as never, ctx.userId ?? 0, { smsReady: isTwilioConfigured() }); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const RECALL_ENGINE = defineCapability({
  name: "recall_engine",
  label: "Checking who is due back",
  module: "horizontal",
  crew: "ana",
  catalog: "Use when the owner asks who is overdue to come back.",
  input: {},
  tier: "draft",
  why: "Reminders are DRAFTED here; sending them is a separate act",
  page: { link: "/task-queue" },
  run: async (ctx) => (await import("../../goalActions/recall")).execRecallEngine(ctx.biz as never, ctx.userId ?? 0), // rule4-ok: the turn's user id from request context, not a record value
});

// ── The account's own state, and what is set for later (Jett) ────────────────────────────────────────────────────

const WHAT_YOU_CAN_DO = defineCapability({
  name: "what_you_can_do",
  label: "Listing what I can do for you",
  module: "horizontal",
  crew: "jett",
  catalog: "Use when the owner asks what the app can do, or how to use it.",
  input: {},
  tier: "record",
  why: "Reads the list of what the app does for this business. Writes nothing",
  reads: "what I can do for you",
  run: async (ctx) => (await import("../../whatYouCanDo")).execWhatYouCanDo(ctx.biz),
});

const SCHEDULE_ACTION = defineCapability({
  name: "schedule_action",
  label: "Scheduling it",
  module: "horizontal",
  crew: "jett",
  catalog: "Use when the owner wants one of our actions to run at a later time.",
  input: {
    action: z.string().min(1),
    args: z.record(z.string(), z.unknown()).optional(),
    when: z.string().optional(),
    dueAt: z.string().optional(),
    title: z.string().min(1),
    sendToAll: flag.optional(),
  },
  tier: "outbound",
  why: "Scheduling IS the irreversible act, and what it schedules can be a send",
  page: { link: "/task-queue" },
  heldWords: {
    title: (a) => `${said.scheduledThing(said.text(a.action))} set for ${said.whenSaid(a.when) || "a later time"}`,
    goes: (a) => `${said.scheduledThing(said.text(a.action))} is made and goes by itself ${said.whenSaid(a.when) ? `on ${said.whenSaid(a.when)}` : "at the time set"}.`,
  },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => (await routers()).execScheduleAction(ctx.biz as never, ctx.userId ?? 0, input as never, ctx.tz ?? undefined) as never, // rule4-ok: the turn's user id from request context, not a record value
});

/** The growth group, in catalog order. */
export const GROWTH_CAPABILITIES: Capability[] = [
  SEND_REVIEW_REQUESTS, DRAFT_REVIEW_RESPONSE, REPLY_TO_REVIEWS, APPROVE_REVIEW_RESPONSE, REVIEW_VELOCITY_CHECK,
  BUILD_REVIEW_WALL, HARVEST_TESTIMONIAL, CONNECT_GOOGLE_BUSINESS, GBP_POST, GBP_SEED_QA,
  SPEED_TO_LEAD, REFRESH_CUSTOMER_SEGMENTS, WHAT_YOU_CAN_DO,
  FIND_PARTNERS, TRACK_PARTNERS, DRAFT_PARTNER_OUTREACH, SEND_PARTNER_PITCH, RECORD_PARTNER_DEAL, SHARE_PARTNER_OFFER,
  CREATE_LOYALTY_PROGRAM, CREATE_REFERRAL_PROGRAM,
  MISSED_INQUIRY_DIGEST, ENQUIRY_PATH, ENABLE_BOOKING_FUNNEL, NO_SHOW_LADDER, RECALL_ENGINE,
  SCHEDULE_ACTION,
];
