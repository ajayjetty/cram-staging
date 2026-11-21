/**
 * CO-MARKETING FROM THE CHAT, START TO FINISH (New feature 20).
 *
 * The whole engine already lived on the old Co-Marketing page (server/routers/coMarketing.ts).
 * These are its steps as typed tools in the one loop, each running the engine's own function:
 *
 *   find_partners         the five nearby, numbered P1 to P5 and kept (server/partnerPicks.ts)
 *   track_partners        {ids}: the picked ones, by their ids, saved as proposed partners, pitch drafted
 *   send_partner_pitch    {partnerId}: that partner's pitch sent, after the owner's yes
 *   record_partner_deal   {partnerId, weOffer, theyOffer, launchAt?}: the exchange in his
 *                         words, the partnership agreed, his half of the joint offer drafted
 *   share_partner_offer   {campaignId}: his half to HIS OWN customers who take his email,
 *                         after the owner's yes; a launch date schedules it instead
 *
 * Safely means: each business sends only to its own customers who take its email. No customer
 * list ever crosses; the partner's customers reach him only by acting on the offer themselves.
 *
 * Which partner, which pick and which offer are Claude's typed ids and numbers (Improvement 34);
 * nothing here reads the owner's sentence to decide. His sentence is used for one thing: the
 * terms as Claude passed them. Shared code: it names no trade.
 */
import { printSaid } from "./records/renderRecords";
import { DRAFT_LOOKS } from "./entities/horizontal/draft";
import { campaignOf } from "./campaigns";
import {
  addPartnerAndDraftFor, confirmPartnershipFor, generateJointCampaignFor, inviteLinkFor,
  offerPartnerStanding, PARTNERSHIP_NOT_READ, partnershipFor, prepareOfferForCustomers, sendPartnerPitchFor, standDownJointCampaigns,
} from "./routers/coMarketing";

// Asked from here and from the tests; it lives with the send it guards.
export { offerPartnerStanding };
import {
  getBusinessById, getPartnerBusinessById, getChatHistory, getCoMarketingCampaignsForBusiness,
  getCustomersByBusinessId, getPartnershipsForBusiness, updateCoMarketingCampaign,
} from "./db";
import { addTurnCard } from "./_core/turnPayload";
import { partnerPickIds, pickPartners, type PartnerPick } from "./partnerPicks";
import { registerHoldArgs, registerHoldNote, registerHoldRefusal } from "./holdNotes";
import { formatInZone, HOW_TO_TYPE_A_DAY, resolveDueAt } from "./timezone";
import { forClaude } from "./whichOne";
import { couldNotRead } from "./notRead";
import { namePossessive } from "../shared/possessive";

type Biz = { id: number; name: string; email?: string | null; phone?: string | null; timezone?: string | null };

/** A record's #id as Claude typed it: 12, "12" or "#12". */
/**
 * A partnership he can act on: his own, or one proposed to him that was actually sent. The
 * other side's unsent draft is theirs, never his to confirm or record (the review of 09-30).
 */
async function visiblePartnership(biz: Biz, id: number): Promise<Awaited<ReturnType<typeof partnershipFor>>> {
  const p = await partnershipFor(biz, id);
  if (!p) return undefined;
  return p.businessId === biz.id || p.initiatedBy === biz.id || !!p.proposalSentAt ? p : undefined;
}

/** What a send tool did: its words, and whether anything went out (or was armed to). */
export type SendOutcome = { text: string; sent: boolean };
const sentOk = (text: string): SendOutcome => ({ text, sent: true });

export function idOf(v: unknown): number | null {
  // parse-only: our own "#n" id form
  const n = Number(String(v ?? "").trim().replace(/^#/, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
}

const errText = (e: unknown): string => String((e as { message?: string })?.message ?? e ?? "").trim();

/**
 * WHO TAKES HIS EMAIL: his own customers with an address, opted in to email, not taken off the
 * list. Unsubscribing turns optInEmail off, so an unsubscribed customer is never here. The same
 * rule the scheduled send applies (campaignSend.ts contactRecipients), written down once for the
 * count the owner approves and the list the send goes to.
 */
export function whoTakesHisEmail<T extends { email?: string | null; optInEmail?: boolean | null; deletedAt?: Date | string | null }>(customers: T[]): T[] {
  return customers.filter((c) => !!c.email && String(c.email).trim() !== "" && c.optInEmail === true && !c.deletedAt);
}

/** The other business in a partnership, by name, and its id when it is on Cram. */
async function otherSide(biz: Biz, p: { businessId: number; partnerBusinessId: number | null; partnerName: string | null }): Promise<{ id: number | null; name: string }> {
  const otherId = p.businessId === biz.id ? p.partnerBusinessId : p.businessId;
  if (otherId) {
    // A failed read is thrown, never "not on Cram" (G8): who the partner is decides where a pitch goes.
    const other = await getPartnerBusinessById(otherId);
    if (other) return { id: other.id, name: other.name };
  }
  return { id: null, name: (p.partnerName ?? "").trim() || "your partner" };
}

// ── track_partners ──────────────────────────────────────────────────────────────────

/** The businesses a held step was saved with (holdArgsFor): each needs at least its name. */
function pickedAtHold(v: unknown): PartnerPick[] {
  if (!Array.isArray(v)) return [];
  return v.filter((p): p is PartnerPick => !!p && typeof p === "object" && typeof (p as PartnerPick).name === "string" && !!(p as PartnerPick).name.trim()
    && Number.isInteger((p as PartnerPick).n));
}

/**
 * Save the picked businesses from the list on screen as proposed partners, each through
 * addPartnerAndDraftFor: the duplicate check, their phone and website from Google, an email
 * from their own site when it publishes one, and a drafted pitch. Nothing is sent.
 * With whether anything was saved: "nothing was saved" is not done (the review of 09-30).
 */
export async function trackPartners(biz: Biz, args: { ids?: unknown; picked?: unknown }): Promise<SendOutcome> {
  const r = await trackInner(biz, args);
  return typeof r === "string" ? { text: r, sent: false } : r;
}

/** The ids Claude passed (each business's id from find_partners' list), as a list. Pure. */
const idsOf = (args: { ids?: unknown }): unknown[] => (Array.isArray(args?.ids) ? args.ids : args?.ids != null ? [args.ids] : []);

async function trackInner(biz: Biz, args: { ids?: unknown; picked?: unknown }): Promise<string | SendOutcome> {
  const raw = idsOf(args);
  // A step held for his yes carries the businesses it named when it was held: the yes saves
  // exactly those, whatever list is on screen by then (none after a restart, another after a
  // second search).
  const atHold = pickedAtHold(args?.picked);
  if (!raw.length && !atHold.length) return `Nothing was saved: no businesses were named.`;
  let found: PartnerPick[] = atHold;
  let notOnList = "";
  if (!atHold.length) {
    const picked = pickPartners(biz.id, raw);
    if (!picked.list) {
      return `The list of nearby businesses is no longer on hand. Nothing was saved.`;
    }
    notOnList = picked.unknown.length
      ? `${picked.unknown.length === 1 ? "One business named is" : `${picked.unknown.length} businesses named are`} not on the list of nearby businesses.`
      : "";
    found = picked.found;
  }
  if (!found.length) return `${notOnList} Nothing was saved.`;

  const saved: Array<{ n: number; id: number; name: string; email: string | null; phone: string | null; already: boolean }> = [];
  const failed: string[] = [];
  for (const p of found) {
    try {
      const r = await addPartnerAndDraftFor(biz, {
        partnerName: p.name,
        partnerContact: p.category || undefined,
        seedIdea: p.offer || undefined,
        placeId: p.placeId || undefined,
        partnerAddress: p.address || undefined,
      });
      const row = r.partnership as { id?: number; partnerEmail?: string | null; partnerPhone?: string | null } | null;
      if (!row?.id) { failed.push(`P${p.n} ${p.name}`); continue; }
      saved.push({
        n: p.n, id: row.id, name: p.name,
        email: r.partnerEmail ?? row.partnerEmail ?? null,
        phone: r.phone ?? row.partnerPhone ?? null, // rule4-ok: one partner's own phone, read from the result or its stored row
        already: !!r.alreadyExisted,
      });
    } catch (e) {
      console.warn(`[track_partners] biz=${biz.id} P${p.n} ${p.name}: ${errText(e)}`);
      failed.push(`P${p.n} ${p.name}`);
    }
  }

  const reach = (s: (typeof saved)[number]) => s.email
    ? `email found (${s.email})`
    : s.phone ? `no email published; phone ${s.phone}` : "no email or phone published";
  if (saved.length) {
    addTurnCard({
      kind: "list",
      title: `Tracking ${saved.length} partner${saved.length === 1 ? "" : "s"}`,
      rows: saved.map((s) => ({ name: s.name, meta: `P${s.n} · ${reach(s)}`, right: s.already ? "already tracked" : "pitch drafted" })),
      total: saved.length,
      actions: saved.filter((s) => s.email && !s.already).slice(0, 2).map((s) => ({ label: `Send the pitch to ${s.name}`, prompt: `Send the pitch to ${s.name}` })),
      note: "Each pitch is drafted, not sent. Sending one waits for your yes.",
      agent: "co_marketing",
    });
  }
  const lines = saved.map((s) =>
    `- P${s.n} ${s.name} is partner #${s.id}: ${reach(s)}. ${s.already ? "It was already on your list, so nothing new was drafted." : "Pitch drafted."}`);
  const text = [
    saved.length ? `Tracking ${saved.length} partner${saved.length === 1 ? "" : "s"}. Nothing was sent.` : "Nothing was saved.",
    ...lines,
    notOnList,
    failed.length ? `${failed.join(", ")} could not be saved just now.` : "",
  ].filter(Boolean).join("\n");
  // The partners kept are printed by code (plan 11-03, 2.3).
  printSaid("partner", text);
  return { text, sent: saved.length > 0 };
}

// Which businesses the ids are is fixed when the step is held, and shown to him by name.
registerHoldArgs("track_partners", (businessId, args) => {
  const { found } = pickPartners(businessId, idsOf(args));
  return found.length ? { ...args, picked: found } : args;
});
registerHoldNote("track_partners", async (businessId, args) => {
  const { found, unknown } = pickPartners(businessId, idsOf(args));
  if (!found.length) return "None of those businesses is on the list of nearby businesses, so nothing would be saved";
  return `Saves ${found.map((p) => p.name).join(", ")} as partners, each with a drafted pitch; nothing is sent`
    + (unknown.length ? ` (${unknown.length} not on the list)` : "");
});

// ── send_partner_pitch ──────────────────────────────────────────────────────────────

/**
 * Send one partner the pitch drafted for them (sendPartnerPitchFor, after the owner's yes).
 * With no email on file nothing is sent: it says so and hands over the invite link for the
 * owner to pass on himself. An on-platform partner gets it in the two-sided thread.
 * With whether it went: a "nothing was sent" is not done (the review of 09-30).
 */
export async function sendPartnerPitch(biz: Biz, args: { partnerId?: unknown }, approval: import("./sendDoor").SendApproval): Promise<SendOutcome> {
  const r = await pitchInner(biz, args, approval);
  return typeof r === "string" ? { text: r, sent: false } : r;
}

async function pitchInner(biz: Biz, args: { partnerId?: unknown }, approval: import("./sendDoor").SendApproval): Promise<string | SendOutcome> {
  const id = idOf(args?.partnerId);
  if (!id) return "Which partner? Pass their id. Nothing was sent.";
  const p = await visiblePartnership(biz, id);
  if (!p) return `There is no partner #${id}. Nothing was sent.`;
  const { name } = await otherSide(biz, p);
  if (p.businessId !== biz.id) return `${name} (#${id}) proposed this to you, so there is no pitch of yours to send. Nothing was sent.`;
  if (p.status === "declined") return `${name} (#${id}) is marked declined. Nothing was sent.`;
  if (p.status === "active") return `You and ${name} have already agreed, so there is no pitch to send. Nothing was sent.\n\n${forClaude(`record_partner_deal with partnerId ${id}, weOffer and theyOffer records what each side gives.`)}`;
  if (p.proposalSentAt) return `The pitch to ${name} already went on ${formatInZone(p.proposalSentAt, biz.timezone)}. Nothing was sent again.`;
  const pitch = (p.proposalMessage ?? "").trim();
  if (!pitch) return `There is no pitch drafted for ${name} (#${id}) yet, so nothing was sent.`;

  if (!p.partnerBusinessId && !p.partnerEmail) {
    // The invite link is an extra on the card: one that could not be made is said, never left off silently (G8).
    let linkUnmade = false;
    const link = await inviteLinkFor(biz, id).catch((e: unknown) => { console.error(`[partner pitch] biz=${biz.id} partner ${id}: the invite link could not be made: ${(e as Error)?.message ?? e}`); linkUnmade = true; return null; });
    addTurnCard({
      kind: "draft",
      look: DRAFT_LOOKS.email,
      title: `Pitch to ${name}, not sent`,
      subtitle: "A partner of yours",
      body: pitch,
      ...(link ? { links: [{ label: "Your invite link", url: link, primary: true }] } : {}),
      note: linkUnmade ? `No email on file for ${name}, so nothing was sent. Your invite link could not be made just now.` : `No email on file for ${name}, so nothing was sent. Pass the link on yourself.`,
      agent: "co_marketing",
    });
    return [
      `I have no email for ${name}${p.partnerWebsite ? ` (their site, ${p.partnerWebsite}, publishes none)` : ""}, so nothing was sent.`,
      p.partnerPhone ? `Their phone is ${p.partnerPhone}.` : "",
      link ? `Here is your invite link to pass on yourself, by text, their contact form or in person: ${link}. It opens your proposed deal and lets them join you on Cram.` : linkUnmade ? "Your invite link could not be made just now; ask me for it again in a moment." : "",
      `The pitch to use with it:\n\n${pitch}`,
    ].filter(Boolean).join(" ");
  }

  try {
    const r = await sendPartnerPitchFor(biz, id, approval);
    const onPlatform = !!p.partnerBusinessId;
    addTurnCard({
      kind: "outbound", state: "sent",
      title: `Pitch to ${name}`, what: "Partnership pitch",
      to: [{ name, detail: onPlatform ? "on Cram" : (r.to ?? p.partnerEmail ?? "") }], // rule4-ok: r.to is this partner's own stored email, sent to
      total: 1, preview: pitch, sentAt: formatInZone(new Date(), biz.timezone),
      note: onPlatform
        ? `The first message in your thread with them${r.emailed ? ", and a copy to their inbox" : ""}.`
        : `From ${biz.name}; ${biz.email ? `replies come to ${biz.email}` : "your reply address is not on file"}.`, // Rule 4: no business email is said as not on file
      agent: "co_marketing",
    });
    return sentOk(onPlatform
      ? `Sent the pitch to ${name} on Cram: it is the first message in your thread with them${r.emailed ? ", and a copy went to their inbox" : ""}.`
      : `Sent the pitch to ${name} at ${r.to ?? p.partnerEmail /* rule4-ok: r.to is this partner's own stored email */}, from ${biz.name}. ${biz.email ? `Replies come straight to ${biz.email}.` : "Your reply address is not on file."}`); // Rule 4
  } catch (e) {
    return `${errText(e) || "That did not go through."} Nothing was sent.`;
  }
}

registerHoldNote("send_partner_pitch", async (businessId, args) => {
  const id = idOf(args.partnerId);
  if (!id) return "";
  const biz = await getBusinessById(businessId);
  if (!biz) return "";
  const p = await visiblePartnership(biz, id);
  if (!p) return `There is no partner #${id}`;
  const { name } = await otherSide(biz, p);
  const pitch = (p.proposalMessage ?? "").trim();
  // Every word of it: what he approves is what goes (the owner's rule 1, 10-13).
  const quote = pitch ? `: "${pitch}"` : "";
  if (p.partnerBusinessId) return `The pitch to ${name} goes into your thread with them on Cram and to their inbox${quote}`;
  if (p.partnerEmail) return `The pitch goes to ${name} at ${p.partnerEmail}, from ${biz.name}, ${biz.email ? `replies to ${biz.email}` : "your reply address is not on file"}${quote}`; // Rule 4
  return `There is no email on file for ${name}, so nothing can be emailed; the answer hands you the invite link to pass on yourself`;
});

// ── record_partner_deal ─────────────────────────────────────────────────────────────


/**
 * What each side gives, in his words (the quote guard: a term he did not say is not recorded),
 * the partnership agreed (confirmPartnershipFor: both sides for a partner not on Cram),
 * and his half of the joint offer drafted for his own customers, in his voice
 * (generateJointCampaignFor with the terms locked). Nothing is sent.
 */
export async function execRecordPartnerDeal(
  biz: Biz,
  args: { partnerId?: unknown; weOffer?: unknown; theyOffer?: unknown; launchAt?: unknown },
  said: string,
): Promise<string> {
  const id = idOf(args?.partnerId);
  if (!id) return "Which partner? Pass their id. Nothing was recorded.";
  const p = await visiblePartnership(biz, id);
  if (!p) return `There is no partner #${id}. Nothing was recorded.`;
  const { id: otherId, name } = await otherSide(biz, p);
  if (p.status === "declined") return `${name} (#${id}) is marked declined, so there is no deal to record. Nothing was recorded.`;

  // parse-only: collapses whitespace
  const weOffer = String(args?.weOffer ?? "").replace(/\s+/g, " ").trim();
  // parse-only: collapses whitespace
  const theyOffer = String(args?.theyOffer ?? "").replace(/\s+/g, " ").trim();
  if (!weOffer || !theyOffer) {
    return `Nothing was recorded: ${weOffer ? "theyOffer" : "weOffer"} is missing.\n\n${forClaude(`record_partner_deal takes weOffer (what ${biz.name} gives ${namePossessive(name)} customers) and theyOffer (what ${name} gives his), as he says them.`)}`;
  }

  const launchSaid = String(args?.launchAt ?? "").trim();
  let launch: Date | null = null;
  let launchLine = "";
  if (launchSaid) {
    // The launch day Claude typed, ISO in his zone (the hardcoding audit, 10-05): no reader of his words.
    const when = resolveDueAt(launchSaid, biz.timezone);
    if (!when) launchLine = `The launch day could not be understood, so no launch date is set.\n\n${forClaude(`launchAt came as "${launchSaid.slice(0, 80)}". Pass the day like 2026-10-14 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call record_partner_deal again now for this deal with that launchAt.`)}`;
    else if (when.getTime() <= Date.now()) launchLine = `${formatInZone(when, biz.timezone)} has passed, so no launch date is set.`;
    else { launch = when; launchLine = `Launch: ${formatInZone(when, biz.timezone)}.`; }
  }

  // THE EARLIER OFFERS ARE READ BEFORE ANYTHING IS WRITTEN (G8): a new deal stands down the older unsent joint offers
  // with this partner, so an old scheduled send cannot go out on old terms. Unread, nothing is recorded or drafted.
  type Older = { id: number; partnerBusinessId: number | null; partnershipId: number | null; status: string; sentCampaignId: number | null };
  const olderUnsent: Older[] = [];
  try {
    const all = ((await getCoMarketingCampaignsForBusiness(biz.id)) as Older[])
      .filter((c) => c.status !== "archived"
        // Its joint offers by the partnership's #id, or by the business on Cram's id (G3.15: never by a name).
        && (c.partnershipId === p.id || (otherId != null && c.partnerBusinessId === otherId)));
    for (const c of all) {
      const went = c.sentCampaignId ? (await campaignOf(biz.id, c.sentCampaignId))?.status === "sent" : false;
      if (!went) olderUnsent.push(c);
    }
  } catch {
    return couldNotRead(`your earlier joint offers with ${name}`);
  }

  let active = p.status === "active";
  if (!active) {
    try {
      active = (await confirmPartnershipFor(biz, id)).active;
    } catch (e) {
      return `${errText(e) || "That partnership could not be marked agreed."} Nothing was recorded.`;
    }
  }

  // The terms exactly as he said them; the model writes only his half's email around them.
  const fixedOffer = `${name} gives ${namePossessive(biz.name)} customers: ${theyOffer}. ${biz.name} gives ${namePossessive(name)} customers: ${weOffer}.`;
  const focus = `A cross-promotion with ${name}: ${namePossessive(biz.name)} customers get ${theyOffer} at ${name}, and ${namePossessive(name)} customers get ${weOffer} at ${biz.name}.`;
  const camp = await generateJointCampaignFor(biz, {
    partnershipId: p.id,
    type: "cross_offer", focus, fixedOffer, launchAt: launch,
  });
  const message = String(camp.sharedMessage ?? "").trim();
  // A new deal replaces the terms: older joint offers with this partner not yet sent are stood
  // down, so an old scheduled send cannot go out with the old terms (the review of 09-30).
  const unsent = olderUnsent.filter((c) => c.id !== camp.id);
  // Stood down is said only for the ones whose stand-down was written (G8); one that failed is named as still live.
  const notStood: typeof unsent = [];
  const stood: typeof unsent = [];
  if (unsent.length) {
    const sendsDown = await standDownJointCampaigns(unsent).then(() => true, (e: unknown) => { console.error(`[joint offer] biz=${biz.id}: the earlier sends could not be stood down: ${(e as Error)?.message ?? e}`); return false; });
    for (const c of unsent) {
      const ok = sendsDown && await updateCoMarketingCampaign(biz.id, c.id, { status: "archived" } as never).then(() => true, (e: unknown) => { console.error(`[joint offer] biz=${biz.id}: offer #${c.id} could not be stood down: ${(e as Error)?.message ?? e}`); return false; });
      (ok ? stood : notStood).push(c);
    }
  }
  const replaced = [
    stood.length ? `The earlier offer${stood.length === 1 ? "" : "s"} with ${name} (${stood.map((c) => `#${c.id}`).join(", ")}) ${stood.length === 1 ? "is" : "are"} stood down, and ${stood.length === 1 ? "its" : "their"} send${stood.length === 1 ? "" : "s"} with ${stood.length === 1 ? "it" : "them"}.` : "",
    notStood.length ? `The earlier offer${notStood.length === 1 ? "" : "s"} with ${name} (${notStood.map((c) => `#${c.id}`).join(", ")}) could not be stood down just now and ${notStood.length === 1 ? "is" : "are"} still live; ask me again to stand ${notStood.length === 1 ? "it" : "them"} down.` : "",
  ].filter(Boolean).join(" ");

  addTurnCard({
    kind: "draft",
    look: DRAFT_LOOKS.email,
    title: String(camp.title ?? `${biz.name} and ${name}`),
    subtitle: `Joint offer with ${name}`,
    body: [
      `**You give their customers:** ${weOffer}`,
      `**They give yours:** ${theyOffer}`,
      ...(launch ? [`**Launch:** ${formatInZone(launch, biz.timezone)}`] : []),
      "",
      "**Your half, to your own customers:**",
      "",
      message || "(The email could not be written just now; the terms above are recorded.)",
    ].join("\n"),
    note: "Nothing was sent. Sharing it with your customers waits for your yes.",
    // His sentence names the offer by its title, never its #id (rule 9: the phone puts it in his message box).
    actions: [{ label: "Share it with my customers", prompt: `Share the joint offer "${String(camp.title ?? `${biz.name} and ${name}`)}" with my customers` }],
    agent: "co_marketing",
  });

  const head = [
    `Recorded the deal with ${name} (partner #${id}): you give their customers ${weOffer}; they give yours ${theyOffer}.`,
    active ? `You and ${name} are partners now.` : p.proposalSentAt ? `Your side is confirmed; ${name} still has to confirm on Cram.` : `Your side is confirmed; ${name} has not seen the proposal yet: send the pitch (partner #${id}) so they can confirm.`,
    launchLine,
    replaced,
  ].filter(Boolean).join(" ");
  const foot = [
    "Nothing was sent.",
    otherId && active ? `${name} gets their own half, in their voice, to review; your lists never cross.` : "",
  ].filter(Boolean).join(" ");
  return [
    head,
    `I drafted your half, joint offer #${camp.id}, for your own customers in your voice:`,
    message || "(The email could not be written just now; the terms are recorded.)",
    foot,
    forClaude(`share_partner_offer with campaignId ${camp.id} sends it to his own customers, on his yes.`),
  ].join("\n\n");
}

// ── share_partner_offer ─────────────────────────────────────────────────────────────

export type SendNow = (campaignId: number, recipientEmails: string[]) => Promise<{ sent: number; failed: number }>;

/**
 * His half of a joint offer to HIS OWN customers who take his email, after the owner's yes.
 * The campaign is read from his own rows only (getCoMarketingCampaignsForBusiness is scoped to
 * the business), so the partner's half, and the partner's list, can never be sent from here.
 * prepareOfferForCustomers makes the send: with a launch date still ahead it is armed on the
 * scheduler for that date; otherwise `sendNow` sends it at once to exactly those customers.
 * With whether it went or was armed: a "nothing was sent" is not done.
 */
export async function sharePartnerOffer(biz: Biz, args: { campaignId?: unknown }, sendNow: SendNow): Promise<SendOutcome> {
  const r = await shareInner(biz, args, sendNow);
  return typeof r === "string" ? { text: r, sent: false } : r;
}

async function shareInner(biz: Biz, args: { campaignId?: unknown }, sendNow: SendNow): Promise<string | SendOutcome> {
  const id = idOf(args?.campaignId);
  if (!id) return "Which joint offer? Pass its id (record_partner_deal gives it). Nothing was sent.";
  const camp = (await getCoMarketingCampaignsForBusiness(biz.id)).find((c) => c.id === id);
  if (!camp) return `There is no joint offer #${id} of yours. Nothing was sent.`;
  const partner = (camp.partnerName ?? "").trim() || "your partner";
  if (camp.status === "archived") return `Joint offer #${id} with ${partner} was stood down (a newer deal, or the partnership ended). Nothing was sent.`;
  // A FAILED READ OF THE PARTNERSHIP IS SAID AS THAT (the desk, 10-10): it read as "not agreed yet", a reason
  // that was not true. Nothing goes either way.
  let standing: Awaited<ReturnType<typeof offerPartnerStanding>>;
  try { standing = await offerPartnerStanding(biz.id, camp, true); }
  catch (e) {
    console.error(`[joint offer] biz=${biz.id} offer ${id}: whether the partnership stands could not be read, so IT WAS NOT SENT: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return `Joint offer #${id} was not sent: ${PARTNERSHIP_NOT_READ}. Nothing went out; ask again in a moment.`;
  }
  if (standing !== "agreed") {
    return `Your partnership with ${partner} is ${standing === "declined" ? "declined" : "not agreed yet"}, so joint offer #${id} is not shared. Nothing was sent.`;
  }
  if (camp.sentCampaignId) {
    // Whether it already went guards a second send: a failed read is thrown, never "not sent yet" (G8).
    const sent = await campaignOf(biz.id, camp.sentCampaignId);
    if (sent && sent.status === "sent") return `Joint offer #${id} already went to your customers. Nothing was sent again.`;
  }
  const recipients = whoTakesHisEmail(await getCustomersByBusinessId(biz.id));
  if (!recipients.length) {
    return "None of your customers take your email (opted in, with an address), so there is no one to send it to. Nothing was sent.";
  }

  let prepared: Awaited<ReturnType<typeof prepareOfferForCustomers>>;
  try {
    prepared = await prepareOfferForCustomers(biz, id);
  } catch (e) {
    return `${errText(e) || "That offer could not be prepared."} Nothing was sent.`;
  }

  // The joint offer marked active, or said that it was not (G8b).
  const markActive = () => updateCoMarketingCampaign(biz.id, id, { status: "active" } as never).then(() => "", (e: unknown) => {
    console.error(`[joint offer] biz=${biz.id} #${id} could not be marked active: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return ` Joint offer #${id} could not be marked active just now, so your joint offers may still show it as not started.`;
  });
  if (prepared.scheduledFor) {
    const notActive = await markActive();
    const when = formatInZone(prepared.scheduledFor, biz.timezone);
    addTurnCard({
      kind: "work", state: "queued",
      title: `Joint offer with ${partner}`,
      line: `Your half goes to your own customers who take your email (${recipients.length} today), never ${namePossessive(partner)} list.`,
      when,
      agent: "co_marketing",
    });
    return sentOk(`Scheduled: your half of joint offer #${id} goes on ${when} to your own customers who take your email (${recipients.length} today). Never ${namePossessive(partner)} list; their customers hear from ${partner}.${notActive}`);
  }

  const r = await sendNow(prepared.campaignId, recipients.map((c) => String(c.email)));
  if (!r.sent) {
    return `It could not be sent just now${r.failed ? ` (${r.failed} failed)` : " (email is not set up for sending)"}. It waits as a draft in your campaigns. Nothing went out.`;
  }
  const notActive = await markActive();
  addTurnCard({
    kind: "outbound", state: "sent",
    title: `Joint offer with ${partner}`,
    what: "Joint offer, your half",
    to: recipients.map((c) => ({ name: String((c as { name?: string | null }).name ?? c.email) })),
    total: r.sent,
    sentAt: formatInZone(new Date(), biz.timezone),
    note: `Only your own customers who take your email. ${namePossessive(partner)} list was never used.`,
    agent: "co_marketing",
  });
  const passed = prepared.notScheduled === "date_passed" ? " The launch date had passed, so it went now." : "";
  return sentOk(`Sent your half of joint offer #${id} to ${r.sent} of your own customers who take your email${r.failed ? ` (${r.failed} failed)` : ""}.${passed} ${namePossessive(partner)} customers get nothing from you; they hear from ${partner}.${notActive}`);
}

/**
 * A JOINT OFFER THAT WILL NOT GO IS REFUSED, NEVER HELD (the desk, 10-10): one that is not his, one stood down
 * and one whose partnership is not agreed were each held with "It will not go" as the hold's note. The reason,
 * or null when it can go.
 */
export async function partnerOfferCannotGo(businessId: number, args: Record<string, unknown>): Promise<string | null> {
  const id = idOf(args.campaignId);
  if (!id) return null;
  const camp = (await getCoMarketingCampaignsForBusiness(businessId)).find((c) => c.id === id);
  if (!camp) return `There is no joint offer #${id} of yours. Nothing is held for your yes.`;
  let standing: Awaited<ReturnType<typeof offerPartnerStanding>>;
  try { standing = await offerPartnerStanding(businessId, camp, true); }
  catch { return `Joint offer #${id} cannot go just now: ${PARTNERSHIP_NOT_READ}. Nothing is held for your yes and nothing was sent.`; }
  if (camp.status !== "archived" && standing === "agreed") return null;
  return `It will not go: ${camp.status === "archived" ? `joint offer #${id} was stood down` : `your partnership with ${(camp.partnerName ?? "").trim() || "the partner"} is ${standing}`}. Nothing is held for your yes and nothing was sent.`;
}
registerHoldRefusal("share_partner_offer", partnerOfferCannotGo);
registerHoldRefusal("send_partner_pitch", async (businessId, args) => {
  const id = idOf(args.partnerId);
  if (!id) return null;
  const biz = await getBusinessById(businessId);
  if (!biz) return null;
  return (await visiblePartnership(biz, id)) ? null : `There is no partner #${id}. Nothing is held for your yes and nothing was sent.`;
});

registerHoldNote("share_partner_offer", async (businessId, args) => {
  const id = idOf(args.campaignId);
  if (!id) return "";
  const camp = (await getCoMarketingCampaignsForBusiness(businessId)).find((c) => c.id === id);
  if (!camp) return `There is no joint offer #${id} of yours`;
  // Strictly: a failed read leaves this note out (holdNotes.ts) rather than say a reason that is not true.
  const standing = await offerPartnerStanding(businessId, camp, true);
  if (camp.status === "archived" || standing !== "agreed") {
    return `It will not go: ${camp.status === "archived" ? `joint offer #${id} was stood down` : `your partnership with ${(camp.partnerName ?? "").trim() || "the partner"} is ${standing}`}`;
  }
  const biz = await getBusinessById(businessId);
  const n = whoTakesHisEmail(await getCustomersByBusinessId(businessId)).length;
  const launch = camp.launchAt ? new Date(camp.launchAt) : null;
  const when = launch && launch.getTime() > Date.now() ? `on ${formatInZone(launch, biz?.timezone)}` : "now";
  const partner = (camp.partnerName ?? "").trim() || "the partner";
  return `Your half of "${camp.title}" goes ${when} to ${n} of your own customer${n === 1 ? "" : "s"} who take your email; never ${namePossessive(partner)} list`;
});
