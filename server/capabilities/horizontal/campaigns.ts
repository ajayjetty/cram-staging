/**
 * THE CAMPAIGNS GROUP (step 4, 10-19): campaigns, sequences, offers, events, ads, press, outreach, one person reached,
 * social posts, designs and photos; Maya's and Cleo's work (Vic's for finding new people). Every business has it, whatever
 * its trade. Each tool is declared once here with defineCapability; its old hand rows (catalog line, form, band, step line,
 * agent, area, the shared switch's case) are gone, made from these declarations instead.
 *
 * Each run calls the work function that already did the job, imported when it runs. A record is named by its #id (ref)
 * when it is a kind every business has; a draft kept where no kind lists it (an outreach, a design, an upload, a press
 * release or an email kept for want of an address) keeps its #id field as before.
 */
import { z } from "zod";
import { factSlot } from "../../entities/factSlot";
import { defineControls } from "../../entities/controls";
import { EVENT } from "../../entities/horizontal/event";
import { SEGMENT } from "../../entities/horizontal/segment";
import { answered, defineCapability, factOf as tieFact, ref, type Capability } from "../define";
import * as said from "../../heldPlainWords";
import { CAMPAIGN } from "../../entities/horizontal/campaign";
import { CREATE_CAMPAIGN_FIELDS, CREATE_CAMPAIGN_PROVENANCE } from "../../campaignTools";
import { flag } from "../../argFlag";

/** A draft's #id where no record kind lists it: 12, "12" or "#12", read by its work function. */
const anId = () => z.union([z.number(), z.string().max(20)]);

// ── Campaigns ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** create_campaign's own controls, from the registry's tool controls (entities/controls.ts). */
const CREATE_CAMPAIGN_CONTROLS = defineControls("create_campaign", {
  audience: { label: "audience", type: "text", describe: "Who it is for, in his words, when no audience is named by #id." },
  eventDate: { label: "event day", type: "text", maxLength: 40, describe: "The day of the event it promotes, as he said it." },
});

const CREATE_CAMPAIGN = defineCapability({
  name: "create_campaign",
  label: "Writing your campaign",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a marketing email, text or social campaign drafted.",
  input: {
    // Its channel and goal are the campaign contract's own fields (the same zod objects), with what each was stated from.
    ...Object.fromEntries(CREATE_CAMPAIGN_FIELDS.map((n) => [n, CAMPAIGN.schemaOf(n as never) as unknown as z.ZodTypeAny])),
    audience: factSlot(CREATE_CAMPAIGN_CONTROLS, "audience", "optional", undefined, { untold: true }),
    audienceId: ref("segment").optional(),
    tags: factSlot(SEGMENT, "tags", "oneOrList"),
    eventDate: factSlot(CREATE_CAMPAIGN_CONTROLS, "eventDate", "optional", undefined, { untold: true }),
    ...CREATE_CAMPAIGN_PROVENANCE.shape,
  },
  tier: "draft",
  why: "Drafts a campaign for him to read; send_campaign sends it, and that is held",
  // Said when one is set for later and the schedule waits for his yes (heldPlainWords.ts scheduledThing).
  heldWords: { title: () => "An email campaign" },
  page: { link: "/marketer", opens: "Open in Marketer" },
  play: { tool: "campaigns", done: true },
  goal: "acquire",
  run: async (ctx, input) => {
    const { execCreateCampaign } = await import("../../routers");
    // Claude's own call drafts only from the channel and goal it states he said (provenance, G3.7).
    if (ctx.claudeCall) {
      const { createCampaignGate } = await import("../../campaignTools");
      const g = createCampaignGate(input as Record<string, unknown>);
      if ("refused" in g) return g.refused;
      return execCreateCampaign(ctx.biz as never, ctx.userId ?? 0, g.args as never, { brief: ctx.brief }); // rule4-ok: the turn's user id from request context, not a record value
    }
    return execCreateCampaign(ctx.biz as never, ctx.userId ?? 0, input as never, { brief: ctx.brief, ...(ctx.silent ? { silent: true } : {}) }); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const SEND_CAMPAIGN = defineCapability({
  name: "send_campaign",
  label: "Preparing to send",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner says to send a campaign that is already drafted.",
  input: {
    recipient: z.string().min(1),
    campaignId: ref("campaign?"),
    // Who it goes to is Claude's (step 6, the owner's order 10-21): a saved audience by its #id; the draft's own audience is not taken by itself.
    audienceId: ref("segment?"),
    // His own contact tags by name: held for everyone carrying any of them (Flow 6, 10-06).
    tags: tieFact("segment", "tags", z.union([z.array(z.string()), z.string()]).optional()),
  },
  tier: "outbound",
  why: "Real people read it and it cannot be unread",
  page: { link: "/marketer", opens: "Open in Marketer" },
  play: { tool: "campaigns", done: true },
  goal: "acquire",
  resolves: ["send_campaign", "followup_opened", "followup_unopened"],
  heldWords: {
    // `goesWho`, `goesTo`, `goesLeft`: who and how many, read at the hold (campaignHold.ts); one held before says its tags.
    title: (a) => `An email campaign${said.text(a.campaignSubject) ? `, "${said.text(a.campaignSubject)}",` : ""} to ${said.text(a.goesWho) || said.campaignTo(a)}`,
    // `goesTo`: how many people and who, read from the records at the hold (campaignHold.ts); one held before says its tags.
    goes: (a) => `Your drafted email campaign${said.text(a.campaignSubject) ? `, "${said.text(a.campaignSubject)}",` : ""} goes to ${said.text(a.goesTo) || said.campaignTo(a)}.${said.text(a.goesLeft) ? ` ${said.text(a.goesLeft)}` : ""}`,
  },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => {
    const { execSendCampaign } = await import("../../routers");
    const r = await execSendCampaign(ctx.biz as never, ctx.userId ?? 0, input as never, ctx.said); // rule4-ok: the turn's user id from request context, not a record value
    return answered(r);
  },
});

const RESEND_TO_NON_OPENERS = defineCapability({
  name: "resend_to_non_openers",
  label: "Preparing a second send",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a campaign that went out resent to people who did not open it.",
  input: {
    campaignId: ref("campaign"),
    subject: z.string().trim().min(1),
  },
  tier: "outbound",
  why: "A second send to people who already got one",
  page: { link: "/marketer" },
  heldWords: {
    title: (a) => `Campaign #${said.text(a.campaignId)} again, to those who did not open it`,
    goes: (a) => `Email campaign #${said.text(a.campaignId)} is drafted once more${said.text(a.subject) ? `, "${said.text(a.subject)}",` : ""} only for the people who never opened it.`,
  },
  approval: "held",
  run: async (ctx, input) => {
    const { execResendToNonOpeners } = await import("../../goalActions/resend");
    return execResendToNonOpeners(ctx.biz as never, ctx.userId ?? 0, input); // rule4-ok: the turn's user id from request context, not a record value
  },
});

// ── Follow-up sequences ───────────────────────────────────────────────────────────────────────────────────────────


/** create_sequence's own control, from the registry's tool controls (entities/controls.ts): the ladder, chosen by the row. */
const CREATE_SEQUENCE_CONTROLS = defineControls("create_sequence", {
  kind: { label: "ladder", type: "choice", choices: ["welcome", "reengagement", "quote"], describe: "which ladder: welcome, reengagement or quote" },
});

const CREATE_SEQUENCE = defineCapability({
  name: "create_sequence",
  label: "Writing the follow-up",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a multi-step follow-up sequence built.",
  input: { kind: factSlot(CREATE_SEQUENCE_CONTROLS, "kind", "optional", undefined, { untold: true }) },
  tier: "draft",
  why: "The steps are written. enrol_sequence is what reaches a person",
  page: { link: "/marketer" },
  run: async (ctx, input) => {
    const { execCreateSequence } = await import("../../goalActions/sequence");
    return execCreateSequence(ctx.biz as never, ctx.userId ?? 0, input); // rule4-ok: the turn's user id from request context, not a record value
  },
});

/** enrol_sequence's own control, from the registry's tool controls (entities/controls.ts): the ladder they join. */
const ENROL_SEQUENCE_CONTROLS = defineControls("enrol_sequence", {
  kind: { label: "ladder", type: "choice", choices: ["welcome", "reengagement", "quote"], describe: "which ladder: welcome, reengagement or quote" },
});

const ENROL_SEQUENCE = defineCapability({
  name: "enrol_sequence",
  label: "Adding them to the follow-up",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants contacts put into an existing sequence.",
  input: { kind: factSlot(ENROL_SEQUENCE_CONTROLS, "kind", "optional", undefined, { untold: true }) },
  tier: "outbound",
  why: "Starts a run of messages to a real customer",
  page: { link: "/contacts" },
  heldWords: {
    title: () => "Contacts to add to a message sequence",
    goes: () => "The contacts that fit are added to your message sequence, and its messages start going to them.",
  },
  approval: "held",
  run: async (ctx, input) => {
    const { execEnrolSequence } = await import("../../goalActions/sequence");
    return execEnrolSequence(ctx.biz as never, ctx.userId ?? 0, input); // rule4-ok: the turn's user id from request context, not a record value
  },
});

// ── Offers, events, ads and the press ─────────────────────────────────────────────────────────────────────────────

const EVENT_PROMOTION_PACK = defineCapability({
  name: "event_promotion_pack",
  label: "Preparing your event",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants an event promoted: the announce, reminder, day-of and follow-up messages.",
  input: {
    name: factSlot(EVENT, "name", "optional", undefined, { untold: true }),
    eventDate: factSlot(EVENT, "eventDate", "optional", undefined, { untold: true }),
    description: factSlot(EVENT, "description", "optional", undefined, { untold: true }),
  },
  tier: "draft",
  why: "Three drafted messages. None of them have gone",
  page: { link: "/marketer" },
  run: async (ctx, input) => {
    const { execEventPromotionPack } = await import("../../goalActions/eventPack");
    return execEventPromotionPack(ctx.biz as never, ctx.userId ?? 0, input); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const EVENT_SEND = defineCapability({
  name: "event_send",
  label: "Sending to the people who signed up",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner says to send an event's reminder, day-of note or follow-up.",
  input: {
    eventId: ref("event?"),
    message: z.enum(["reminder", "day_of", "follow_up"]).optional(),
  },
  tier: "outbound",
  why: "Email to real people who signed up, so it goes only on the owner's yes",
  heldWords: {
    title: (a) => `${said.EVENT_NOTES[said.text(a.message).toLowerCase()] ?? "A note"} to the people signed up for your event`,
    goes: (a) => `${said.EVENT_NOTES[said.text(a.message).toLowerCase()] ?? "A note"} goes to everyone who signed up on the event's page.`,
  },
  approval: "held",
  run: async (ctx, input) => {
    const { execEventSend } = await import("../../eventRun");
    return execEventSend(ctx.biz as never, input, ctx.said);
  },
});

const CREATE_AD_PLAN = defineCapability({
  name: "create_ad_plan",
  label: "Building your ad plan",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a paid advertising plan (Google, Facebook, Instagram ads).",
  input: {
    // omit goal when it isn't clearly stated: he is asked with a choice
    goal: z.enum(["foot_traffic", "leads", "event", "awareness"]).optional(),
    focus: z.string().min(1),
  },
  tier: "draft",
  why: "Spend is proposed here and approved before it runs",
  page: { link: "/paid-ads" },
  play: { tool: "ads", done: true },
  goal: "acquire",
  run: async (ctx, input) => {
    const { execCreateAdPlan } = await import("../../routers");
    return execCreateAdPlan(ctx.biz as never, ctx.userId ?? 0, input, ctx.brief); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const DRAFT_PRESS_RELEASE = defineCapability({
  name: "draft_press_release",
  label: "Writing the press release",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a press release written about news: an opening, an event, a milestone.",
  input: {
    headline: z.string().optional(),
    body: z.string().optional(),
    quote: z.string().optional(),
    quoteBy: z.string().optional(),
    outlets: z.array(z.union([z.string(), z.object({ name: z.string(), email: z.string().optional() })])).optional(),
  },
  tier: "draft",
  why: "A draft on their own Today for the owner to read; nothing goes out",
  run: async (ctx, input) => {
    const { execDraftPressRelease } = await import("../../pressRelease");
    return execDraftPressRelease(ctx.biz as never, input as never, ctx.said);
  },
});

const SEND_PRESS_RELEASE = defineCapability({
  name: "send_press_release",
  label: "Handing the press release to our team",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner says to send a drafted press release.",
  // The draft is kept work no record kind lists; its #id comes back with it, and without one the drafts are listed.
  input: { taskId: anId().optional() },
  tier: "outbound",
  why: "It goes to newsrooms under the firm's name, so it runs only on the owner's yes",
  heldWords: {
    title: () => "A press release to send",
    goes: () => "Your drafted press release goes to the papers and sites on its list.",
  },
  approval: "held",
  run: async (ctx, input) => {
    const { execSendPressRelease } = await import("../../pressRelease");
    return execSendPressRelease(ctx.biz, input);
  },
});

// ── New people, and one person ────────────────────────────────────────────────────────────────────────────────────

const OUTREACH = defineCapability({
  name: "outreach",
  label: "Preparing your message",
  module: "horizontal",
  crew: "vic",
  catalog: "Use when the owner wants new people found and written to.",
  input: {
    kind: z.string().optional(),
    place: z.string().max(120).optional(),
    role: z.string().max(120).optional(),
    subject: z.string().max(200).optional(),
    body: z.string().optional(),
    count: z.union([z.number(), z.string()]).optional(),
    outreachId: anId().optional(),
    drop: z.array(z.union([z.number(), z.string()])).optional(),
  },
  tier: "draft",
  why: "Finds new people and drafts an email to each; nothing is sent",
  run: async (ctx, input) => {
    const { execOutreach } = await import("../../outreach");
    return execOutreach(ctx.biz as never, input as Record<string, unknown>);
  },
});

const SEND_OUTREACH = defineCapability({
  name: "send_outreach",
  label: "Preparing your message",
  module: "horizontal",
  crew: "vic",
  catalog: "Use when the owner says send to an outreach already drafted.",
  input: { outreachId: anId() },
  tier: "outbound",
  why: "New people read it, and it cannot be unread",
  heldWords: { title: () => "An outreach to send" },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => {
    const { execSendOutreach } = await import("../../outreach");
    // His yes to the held outreach is the door's yes (sendDoor.ts held_yes, DECISIONS 1di).
    const o = await execSendOutreach(ctx.biz as never, input as Record<string, unknown>, { by: "held_yes", stepId: ctx.heldTaskId ?? "" });
    return o.sent ? o.text : { refused: o.text };
  },
});

const REACH_BY_ROLE = defineCapability({
  name: "reach_by_role",
  label: "Drafting for the right person",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants the right person at a company on file reached by their role, with a brochure or offer.",
  input: {
    companyId: ref("partner?"),
    role: z.string().optional(),
    person: z.object({ name: z.string().optional(), email: z.string().optional() }).optional(),
    message: z.string().optional(),
    designId: anId().optional(),
    offerId: ref("offer").optional(),
  },
  tier: "draft",
  why: "A draft on the company's record for the owner to read; nothing is sent",
  run: async (ctx, input) => {
    const { execReachByRole } = await import("../../reachByRole");
    return execReachByRole(ctx.biz, input as never);
  },
});

const EMAIL_PERSON = defineCapability({
  name: "email_person",
  label: "Sending the email",
  module: "horizontal",
  crew: "maya",
  // Used most (Bug 90: a one-off email was refused because nothing in front of the model said it could write one).
  catalog: "Use when the owner wants one person emailed.",
  input: {
    to: z.string().optional(),
    contactId: ref("contact").optional(),
    subject: z.string(),
    body: z.string(),
    attach: z.array(z.union([z.number(), z.string()])).optional(),
    draftId: anId().optional(),
  },
  tier: "outbound",
  why: "A real person reads it and it cannot be unread",
  heldWords: {
    title: (a) => { const who = said.text(a.toName) || said.text(a.to) || said.text(a.toAsked); return who ? `An email to ${who}` : "An email"; },
  },
  approval: "held",
  onlyOnHisWords: true,
  // CUT OFF FOR CLAUDE (the owner's spec 10-22, kind 4): an email is written with draft and sent with act. Kept for the messages the
  // trade holds with it for his yes (a signing's letdown, a listing's intake, a file emailed), which run on his yes without Claude.
  offered: false,
  run: async (ctx, input) => {
    if (ctx.claudeCall) throw new Error("old email_person called");
    const { execEmailPerson } = await import("../../emailPerson");
    return execEmailPerson(ctx.biz as never, input as never, { by: "said", said: ctx.said });
  },
});

const TEXT_CUSTOMER = defineCapability({
  name: "text_customer",
  label: "Preparing your text",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants one of his customers texted.",
  input: {
    to: z.string().max(120).optional(),
    contactId: ref("contact").optional(),
    message: z.string(),
  },
  tier: "outbound",
  why: "A customer reads it on their phone at once, and it cannot be unread",
  heldWords: { title: (a) => (said.text(a.to) ? `A text to ${said.text(a.to)}` : "A text to a customer") },
  approval: "held",
  onlyOnHisWords: true,
  run: async (ctx, input) => {
    const { execTextCustomer } = await import("../../customerText");
    const t = await execTextCustomer(ctx.biz as never, input as Record<string, unknown>, ctx.said);
    return t.sent ? t.text : { refused: t.text };
  },
});

// ── Social posts, designs and photos ──────────────────────────────────────────────────────────────────────────────

const CREATE_SOCIAL_POST = defineCapability({
  name: "create_social_post",
  label: "Writing your social post",
  module: "horizontal",
  crew: "cleo",
  catalog: "Use when the owner wants a new social media post written.",
  input: {
    // Any platform he names is taken and answered as it is (socialConnector.ts notPostedHere), never read as facebook.
    platform: z.string().min(1),
    request: z.string().min(1),
    mediaId: ref("media").optional(),
  },
  tier: "draft",
  why: "The owner's voice in public, their taste, not ours",
  // Said when one is set for later and the schedule waits for his yes (heldPlainWords.ts scheduledThing).
  heldWords: { title: () => "A social post" },
  page: { link: "/social-media", opens: "Open in Social" },
  play: { tool: "social", done: true },
  goal: "visibility",
  // CUT OFF FOR CLAUDE (the owner's spec 10-22, kind 3; the desk's #105, a post that invented a website): a post is written with
  // draft. Kept only for a scheduled post saved with it (routers/scheduler.ts), which calls it without Claude; Claude's call throws.
  offered: false,
  run: async (ctx, input) => {
    if (ctx.claudeCall) throw new Error("old create_social_post called");
    const { execCreateSocialPost } = await import("../../routers");
    return execCreateSocialPost(ctx.biz as never, ctx.userId ?? 0, input as never, { brief: ctx.brief, ...(ctx.silent ? { silent: true } : {}) }); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const POST_SOCIAL = defineCapability({
  name: "post_social",
  label: "Queuing your post",
  module: "horizontal",
  crew: "cleo",
  catalog: "Use when the owner says to post a drafted social post, now or at a time.",
  input: {
    postId: ref("social_post?"),
    when: z.string().optional(),
    platform: tieFact("social_post", "platform", z.string().optional()),
  },
  tier: "outbound",
  why: "The post appears in public under the business's name; the sentence that queues it is the yes",
  page: { link: "/app/library/posts", opens: "See the queue" },
  heldWords: {
    title: (a) => `A social post${said.platform(a.platform) ? ` for ${said.platform(a.platform)}` : ""}${said.whenSaid(a.when) ? `, on ${said.whenSaid(a.when)}` : ""}`,
    goes: (a) => `Your drafted post goes up${said.platform(a.platform) ? ` on ${said.platform(a.platform)}` : ""}${said.whenSaid(a.when) ? ` on ${said.whenSaid(a.when)}` : " now"}.`,
  },
  approval: "held",
  // "Post it" is the yes once he has seen the draft; held when its draft was made or changed in the same turn.
  sentenceIsTheYes: { makers: ["generate_post_image", "edit_content"] },
  run: async (ctx, input) => {
    const { execPostSocial } = await import("../../socialPublish");
    return execPostSocial(ctx.biz as never, ctx.userId ?? 0, input as never); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const HOLD_SOCIAL = defineCapability({
  name: "hold_social",
  label: "Holding the post",
  module: "horizontal",
  crew: "cleo",
  catalog: "Use when the owner wants a queued post held back before it goes out.",
  input: { postId: ref("social_post?") },
  tier: "record",
  why: "Pulls a queued post back to a draft; nothing leaves, nothing is lost",
  page: { link: "/app/library/posts", opens: "See the posts" },
  run: async (ctx, input) => {
    const { execHoldSocial } = await import("../../socialPublish");
    return execHoldSocial(ctx.biz as never, ctx.userId ?? 0, input as never); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const GENERATE_POST_IMAGE = defineCapability({
  name: "generate_post_image",
  label: "Drawing a picture",
  module: "horizontal",
  crew: "cleo",
  catalog: "Use when the owner wants a new picture for a social post already drafted.",
  input: { postId: ref("social_post?") },
  tier: "draft",
  why: "A graphic is judged by eye or not at all",
  page: { link: "/social-media", opens: "Open in Social" },
  run: async (ctx, input) => {
    const { execGeneratePostImage } = await import("../../routers");
    return execGeneratePostImage(ctx.biz as never, ctx.userId ?? 0, input as never); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const CREATE_DESIGN = defineCapability({
  name: "create_design",
  label: "Designing it",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a poster, menu, business card, table tent or brochure designed.",
  input: {
    // omit assetType when the owner didn't name one: he is asked with a choice
    assetType: z.enum(["flyer", "poster", "menu", "business_card", "table_tent", "brochure"]).optional(),
    topic: z.string().min(1),
    // His own photos by #id, the first on the cover (New feature 23).
    mediaIds: z.array(ref("media")).optional(),
  },
  tier: "draft",
  why: "A graphic is judged by eye or not at all",
  page: { link: "/design", opens: "Open in Design" },
  run: async (ctx, input) => {
    const { execCreateDesign } = await import("../../routers");
    return execCreateDesign(ctx.biz as never, ctx.userId ?? 0, input as never, ctx.brief ?? ""); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const CHANGE_DESIGN_PICTURE = defineCapability({
  name: "change_design_picture",
  label: "Drawing a new picture",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants the picture changed on a flyer or poster already made.",
  input: {
    designId: anId().optional(),
    instruction: z.string().optional(),
  },
  tier: "draft",
  why: "A graphic is judged by eye or not at all; the old version is kept",
  run: async (ctx, input) => {
    const { execChangeDesignPicture } = await import("../../routers");
    return execChangeDesignPicture(ctx.biz as never, ctx.userId ?? 0, input); // rule4-ok: the turn's user id from request context, not a record value
  },
});

const EDIT_PHOTO = defineCapability({
  name: "edit_photo",
  label: "Editing your photo",
  module: "horizontal",
  crew: "cleo",
  catalog: "Use when the owner wants one of his own photos edited: brighter, cropped, something taken out.",
  input: {
    mediaId: ref("media"),
    instruction: z.string().min(1),
  },
  tier: "draft",
  why: "Saves an edited copy of his photo in his library. Nothing is posted",
  run: async (ctx, input) => {
    const { execEditPhoto } = await import("../../mediaWork");
    return execEditPhoto(ctx.biz as never, input);
  },
});

/** The campaigns group, in catalog order. */
export const CAMPAIGN_CAPABILITIES: Capability[] = [
  CREATE_CAMPAIGN, SEND_CAMPAIGN, RESEND_TO_NON_OPENERS, CREATE_SEQUENCE, ENROL_SEQUENCE, EVENT_PROMOTION_PACK,
  EVENT_SEND, CREATE_AD_PLAN, DRAFT_PRESS_RELEASE, SEND_PRESS_RELEASE,
  OUTREACH, SEND_OUTREACH, REACH_BY_ROLE, EMAIL_PERSON, TEXT_CUSTOMER,
  CREATE_SOCIAL_POST, POST_SOCIAL, HOLD_SOCIAL, GENERATE_POST_IMAGE, CREATE_DESIGN, CHANGE_DESIGN_PICTURE, EDIT_PHOTO,
];
