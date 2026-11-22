import { backgroundWriteFailed } from "../notRead";
import { draftCampaign } from "../campaigns";
import { canEmail, canText } from "../../shared/customerReach";
import { isDuplicateRow } from "../_core/dbError";
import { cellNumber } from "../../shared/rowCells";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getCustomersByBusinessId,
  getReferralsByBusinessId,
  optOutsHeldByRemoved,
  createBusinessEvent,
  getBusinessEventsByBusinessId,
  updateBusinessEvent,
  insertFeedItem,
  updateBusiness,
} from "../db";
import { appointmentRows } from "../appointmentBook";
import { invokeLLM } from "../_core/llm";
import { extractJsonObject, industryLabel } from "../businessContext";
// Persona classification lives in segments.ts (a leaf module) so the audience matcher
// and this CRM view classify contacts identically. Re-export for existing importers.
import { computePersona, isLapsed, labelAgainstDates } from "../segments";
import { addContact, changeContact, contactRow, ContactRefused, holderOf, mergeContacts, removeContact, CONTACT, type ContactInput } from "../contacts";
import { ENV } from "../_core/env";
import { lineKey, sameLine } from "../phoneFormat";
import { heldByRemoved, heldByRemovedSay, removedAddresses } from "../removedContact";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { safeZone } from "../timezone";
import { shownMany } from "../records/shown";
export { computePersona };

/** An email as the contact's contract checks one (G3.4): the one check every door makes. */
const emailChecks = (email: string): boolean => CONTACT.schemaOf("email").safeParse(email).success;

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

// Starter tags per trade, so an owner isn't staring at a blank tag box. Chosen by the business's typed vertical or
// industry key, exactly; no word of its name or industry text is searched (the owner's rule 14).
const TAG_SETS: Record<string, string[]> = {
  music: ["VIP", "Rock", "Jazz", "Hip-hop", "Student", "Event Attendee", "Season Pass"],
  dental: ["VIP", "Whitening", "Invisalign", "New Patient", "Checkup Due", "Family"],
  medical: ["VIP", "New Patient", "Follow-up", "Chronic Care", "Annual Physical"],
  legal: ["VIP", "Estate Planning", "Family Law", "Consultation", "Corporate", "Referral"],
  realestate: ["Buyer", "Seller", "Investor", "First-time", "Luxury", "Renter"],
  restaurant: ["VIP", "Regular", "Birthday", "Vegan", "Large Party", "Happy Hour"],
  dispensary: ["VIP", "Flower", "Edibles", "Concentrates", "Medical", "First-time"],
  retail: ["VIP", "Loyalty", "Sale Shopper", "Online", "Wholesale"],
  generic: ["VIP", "Regular", "New", "Referral", "Newsletter"],
};
function suggestTagsForBusiness(biz: { industry?: string | null; vertical?: string | null; name?: string | null }): string[] {
  const own = (k: string | null | undefined) => (k && Object.prototype.hasOwnProperty.call(TAG_SETS, k) ? TAG_SETS[k] : null);
  return own(biz.vertical) ?? own(biz.industry) ?? TAG_SETS.generic;
}

// ── Win-back: who's lapsed, and the comeback email ───────────────────────────
type WinbackCandidate = { id: number; name: string; email: string | null; phone: string | null; lastVisit: string; totalVisits: number; daysSince: number };

/**
 * The lapsed customers for a win-back, using the OWNER's threshold (business.winbackLapseDays).
 *
 * "Last visit" is the more recent of the stored `lastVisitDate` and their latest real (past,
 * non-cancelled) appointment, so it stays current as visits happen without anyone editing a
 * column. Excludes: anyone with an upcoming appointment (already coming back), anyone with no
 * visit on record (that's a "never converted" play, not win-back), and anyone we can't reach.
 * Ranked best-regulars-first, a lapsed regular is a bigger loss than a lapsed one-timer.
 */
/**
 * The bookings could not be read, so who has lapsed is NOT SAID (piece 3 of the sweep; the desk, 10-10; his rule of
 * 10-08). The read was caught as "no bookings": someone with a booking next week then read as lapsed, was listed
 * to win back, and a win-back email was drafted to them. Its message is plain words: a route says it as it is,
 * and a tool that catches it answers in its own sentence.
 */
export class BookingsNotRead extends Error {
  constructor(readonly fault: unknown) { super("Your bookings could not be read just now, so who has lapsed cannot be said."); this.name = "BookingsNotRead"; }
}

export async function computeWinback(biz: { id: number; winbackLapseDays?: number | null }) {
  // Rule 4 (BUILD-1031): a lapse window not on file is never 90 days; no win-back is worked out or sent on it.
  if (biz.winbackLapseDays == null) throw new Error("Your win-back lapse window is not set: set how many days makes a customer lapsed, then run the win-back. Nothing was sent.");
  const thresholdDays = biz.winbackLapseDays;
  const [customers, appts] = await Promise.all([
    getCustomersByBusinessId(biz.id),
    appointmentRows(biz.id).catch((e: unknown) => {
      console.error(`[winback] biz=${biz.id} the bookings could not be read, so who has lapsed is not said: ${(e as Error)?.message ?? String(e)}`);
      throw new BookingsNotRead(e);
    }),
  ]);
  const now = Date.now();
  const lastVisitMs = new Map<number, number>();
  const visitCount = new Map<number, number>();
  const hasUpcoming = new Set<number>();
  for (const a of appts) {
    if (a.customerId == null) continue;
    const t = new Date(a.startsAt as unknown as string).getTime();
    if (Number.isNaN(t)) continue;
    if (a.status === "cancelled") continue;
    if (t > now) { hasUpcoming.add(a.customerId); continue; }
    if (a.status === "no_show") continue; // a no-show isn't a visit
    lastVisitMs.set(a.customerId, Math.max(lastVisitMs.get(a.customerId) ?? 0, t));
    visitCount.set(a.customerId, (visitCount.get(a.customerId) ?? 0) + 1);
  }
  const candidates: WinbackCandidate[] = [];
  /** Customers he marked by hand whose label and the dates disagree, said once (the desk on night #26). */
  const markedOtherwise: string[] = [];
  for (const c of customers) {
    if (hasUpcoming.has(c.id)) continue;
    const colMs = c.lastVisitDate ? new Date(c.lastVisitDate as unknown as string).getTime() : 0;
    const effMs = Math.max(Number.isNaN(colMs) ? 0 : colMs, lastVisitMs.get(c.id) ?? 0);
    if (!effMs) continue; // never visited → not a win-back
    const days = (now - effMs) / 86_400_000;
    // A GROUP HE SET BY HAND DECIDES (the desk on night #26): marked lapsed is lapsed, marked anything else is not,
    // whatever the dates say; where they disagree it is said once.
    const against = labelAgainstDates({ persona: c.persona, lastVisitDate: new Date(effMs) }, thresholdDays);
    if (against) markedOtherwise.push(`${c.name} (${against})`);
    if (!isLapsed({ persona: c.persona, lastVisitDate: new Date(effMs) }, thresholdDays)) continue; // his label, else his window
    if (!((c.email && c.optInEmail) || (c.phone && c.optInSms))) continue; // unreachable
    candidates.push({
      id: c.id, name: c.name, email: c.email ?? null, phone: c.phone ?? null,
      lastVisit: new Date(effMs).toISOString(),
      totalVisits: Math.max(/* rule4-ok: the visits recorded are counted; a count not kept adds none */ c.totalVisits ?? 0, visitCount.get(c.id) ?? 0),
      daysSince: Math.round(days),
    });
  }
  candidates.sort((a, b) => b.totalVisits - a.totalVisits || b.daysSince - a.daysSince);
  return { thresholdDays, candidates, markedOtherwise };
}

/**
 * A short, warm win-back email with a {customer_name} token and a spot for the owner's offer.
 * A failed call throws its own error, and a reply with no body says so; no stand-in email is
 * drafted (the owner, 10-05).
 */
async function buildWinbackEmail(biz: { name: string; vertical?: string | null; industry?: string }): Promise<{ title: string; content: string }> {
  const name = biz.name;
  const vertical = biz.vertical || (biz.industry ? industryLabel(biz.industry) : "business");
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You write short, warm win-back emails for a local business. Output STRICT JSON only." },
      { role: "user", content: `Write a win-back email for ${name} (${vertical}) to customers who haven't visited in a while. Warm and brief (3-4 short sentences): acknowledge it's been a while, invite them back, and leave a clear "[add your offer here]" spot for a comeback offer. Address the reader with the literal token {customer_name}. Sign off as ${name}.

Return JSON: {"title":"<short internal campaign name>","body":"<email body, plain text, with {customer_name} and [add your offer here]>"}` }],
    response_format: { type: "json_object" },
  });
  const text = String(resp.choices[0]?.message?.content ?? "");
  const obj = extractJsonObject(text) as any;
  const body = typeof obj?.body === "string" ? obj.body.trim() : "";
  if (!body) throw new Error(`The win-back email was not written: the AI's reply had no email body in it: ${text.slice(0, 300) || "(empty)"}`);
  const title = (typeof obj?.title === "string" && obj.title.trim()) || `Win-back: ${name}`;
  return { title, content: body };
}

export const retentionRouter = router({
  // ── Contacts (the CRM spine) ──────────────────────────────────────────────
  listContacts: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const rows = await getCustomersByBusinessId(biz.id);
    // Who referred whom rides on the row, so the Customers place can filter on it.
    // A READ OF IT THAT FAILS IS NOT "NOBODY WAS REFERRED" (piece 3 of the sweep). The contacts still come, as a
    // phone already installed expects (it takes a failed list as no customers), and each row NAMES the part that
    // could not be read (`notRead`), which an older phone ignores and the web says in that part's place.
    let referralsRead = true;
    const refs = await getReferralsByBusinessId(biz.id).catch((e: unknown) => {
      referralsRead = false;
      console.error(`[contacts] biz=${biz.id} who referred whom could not be read: ${(e as Error)?.message ?? String(e)}`);
      return [] as Awaited<ReturnType<typeof getReferralsByBusinessId>>;
    });
    const nameOf = new Map(rows.map((c) => [c.id, c.name] as const));
    const referrerOf = new Map<number, string>();
    for (const r of refs) if (r.refereeCustomerId) referrerOf.set(r.refereeCustomerId, nameOf.get(r.referrerCustomerId) ?? "someone");
    // `persona` = what to DISPLAY (manual override if set, else the auto rule).
    // `personaOverride` = the raw stored value, so the UI can show "Auto" vs a manual pick.
    // A TRADE THAT KEEPS ITS OWN DAYS SAYS THEM, NOT VISITS (the test lane's Flow 6, 10-15: a brokerage's past clients read
    // "never visited"). With the trade's days (reviewAudience `since`: the day a deal closed), no persona is worked out from
    // visits; one he set by hand stays, and `lastDeal` ("deal closed Sep 18") is said when there is one. An added field.
    // UNREAD IS SAID, NEVER THE VISIT WORDING IN ITS PLACE (the desk, 10-15): `notRead: ["standing"]` and no group from visits.
    let standingRead = true;
    const tradeDays = await (await import("../verticalModule")).reviewAudienceFor(biz.id).then((a) => a?.since ?? null).catch((e: unknown) => {
      standingRead = false;
      console.error(`[contacts] biz=${biz.id} the trade's days could not be read: ${(e as Error)?.message ?? String(e)}`);
      return null;
    });
    const byVisits = standingRead && !tradeDays;
    const tz = safeZone((biz as { timezone?: string | null }).timezone);
    const dealOn = (id: number) => { const at = tradeDays?.get(id); return at == null ? null : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }); };
    // `visitsApply` (an added field, the desk and the build lane, 10-15): false when the trade keeps its own days or they
    // could not be read; the list and the detail then show no visit date and no visit count, on the web and the phone.
    // Their companies or entities, or the people a company belongs to (contactTies, step 6), where the screens read them.
    const ties = await (await import("../contactEntities")).tiesOf(biz.id, rows.map((c) => c.id));
    // Each contact whole, as the display says it (rule 1 display, rule 10): the screens list these lines and pick none.
    const shown = await shownMany(biz.id, CONTACT, rows.map((c) => c.id), safeZone(biz.timezone || undefined));
    // WHAT EACH IS TO HIM, IN PLAIN WORDS (Stable 1.0 item 1, 10-28): from their typed roles (contactCard.ts contactTypes), an added
    // field the list shows and filters by. Unread, it is named in `notRead` ("type"), never shown as no type.
    let typesRead = true;
    const types = await (await import("../verticals/registry")).tradeHook("contactTypes")(biz.id).catch((e: unknown) => {
      typesRead = false;
      console.error(`[contacts] biz=${biz.id} what each contact is could not be read: ${(e as Error)?.message ?? String(e)}`);
      return new Map<number, null>();
    });
    return rows.map(({ oldEntities: _e, oldTags: _t, ...c }) => ({ ...c, type: types.get(c.id) ?? null, ...(typesRead ? {} : { typeNotRead: true }), shown: shown.get(c.id) ?? null, entities: ties.get(c.id) ?? [], personaOverride: c.persona ?? null, persona: c.persona ?? (byVisits ? computePersona(c, biz.winbackLapseDays) : null), visitsApply: byVisits,
      ...(tradeDays ? { lastDeal: dealOn(c.id) ? `deal closed ${dealOn(c.id)}` : null, lastDealOn: dealOn(c.id) } : {}), referredBy: referrerOf.get(c.id) ?? null, ...(referralsRead && standingRead ? {} : { notRead: [...(referralsRead ? [] : ["referredBy"]), ...(standingRead ? [] : ["standing"])] }) }));
  }),

  /**
   * ONE PERSON'S CARD (Stable 1.0 item 1, 10-28): who they are, permission to contact, what they need, deals, tasks, documents and
   * history, from his records, no model call (server/contactCard.ts). The web's Customers and Clients panels and the phone draw it.
   */
  contactCard: protectedProcedure.input(z.object({ contactId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    const card = await (await import("../verticals/registry")).tradeHook("contactCard")(biz.id, input.contactId, safeZone(biz.timezone || undefined));
    if (!card) throw new TRPCError({ code: "NOT_FOUND", message: "That person is not on file." });
    return card;
  }),

  // Tag suggestions to help owners start tagging: the tags they already use (reuse
  // beats sprawl), then trade-specific starters they haven't used yet.
  suggestedTags: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const rows = await getCustomersByBusinessId(biz.id);
    const used = Array.from(new Set(rows.flatMap((r) => (Array.isArray(r.tags) ? (r.tags as string[]) : []))));
    const seen = new Set(used.map((t) => t.toLowerCase()));
    const merged = [...used];
    for (const t of suggestTagsForBusiness(biz)) {
      if (!seen.has(t.toLowerCase())) { merged.push(t); seen.add(t.toLowerCase()); }
    }
    return merged;
  }),

  stats: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { total: 0, personas: {}, optedInSms: 0, optedInEmail: 0, canEmail: 0, canText: 0, withEmail: 0, withPhone: 0 };
    const rows = await getCustomersByBusinessId(biz.id);
    const personas: Record<string, number> = { new: 0, regular: 0, occasional: 0, lapsed: 0, lost: 0, "never visited": 0 };
    let sms = 0, email = 0, reachEmail = 0, reachText = 0, withEmail = 0, withPhone = 0;
    for (const c of rows) {
      personas[c.persona ?? computePersona(c, biz.winbackLapseDays)]++; // respect a manual override, else auto (his lapse window, night #26)
      if (c.optInSms) sms++;
      if (c.optInEmail) email++;
      // CAN BE EMAILED OR TEXTED: their yes AND an address or number on file (Bug 542: every contact was counted,
      // since a new contact says yes by default and most had neither on file). shared/customerReach.ts.
      if (canEmail(c)) reachEmail++;
      if (canText(c)) reachText++;
      // WHAT IS ON FILE, NOT A PERMISSION (Stable 1.0 item 1, the desk 10-28: "267 can be emailed" claimed a yes nobody gave; no permission
      // record exists until consent is built): an email address on file, a phone number on file. Added fields; the others stay for older phones.
      if (String(c.email ?? "").trim()) withEmail++;
      if (String(c.phone ?? "").trim()) withPhone++;
    }
    return { total: rows.length, personas, optedInSms: sms, optedInEmail: email, canEmail: reachEmail, canText: reachText, withEmail, withPhone };
  }),

  // ── Win-back ────────────────────────────────────────────────────────────────
  // Who's lapsed for THIS business's owner-set window, plus the current threshold.
  winback: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { thresholdDays: 90, count: 0, candidates: [] as WinbackCandidate[] };
    const { thresholdDays, candidates } = await computeWinback(biz);
    return { thresholdDays, count: candidates.length, candidates };
  }),

  // The owner picks their lapse window, a gym 14 days, a dentist 180, a mechanic 365.
  setWinbackThreshold: protectedProcedure
    .input(z.object({ days: z.number().int().min(1).max(3650) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      await updateBusiness(biz.id, { winbackLapseDays: input.days });
      return { ok: true, days: input.days };
    }),

  // Draft the comeback email and hand back a send-confirmation (the existing recipient-picker
  // modal). Recomputed server-side so the send targets exactly today's lapsed, opted-in set.
  draftWinback: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await requireBiz(ctx.user.id);
    const { candidates } = await computeWinback(biz);
    const emailable = candidates.filter((c) => !!c.email);
    if (!emailable.length) return { pending: null };
    const { title, content } = await buildWinbackEmail(biz);
    const campaignId = await draftCampaign(biz.id, { name: title, channel: "email", words: content, goal: "win back lapsed customers" });
    await insertFeedItem({
      businessId: biz.id,
      feedType: "campaign_draft",
      agentType: "marketer",
      content: `✍️ Drafted a win-back email for ${emailable.length} lapsed customer${emailable.length === 1 ? "" : "s"}: "${title}".`,
      metadata: { campaignType: "email", campaignId, link: `/marketer?focus=${campaignId}`, cta: "Review & send" },
    }).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return {
      pending: {
        id: `winback-${campaignId}`,
        kind: "send_campaign" as const,
        title,
        description: `Win-back email to ${emailable.length} lapsed customer${emailable.length === 1 ? "" : "s"}`,
        campaignId,
        recipients: emailable.map((c) => ({ id: c.id, name: c.name, email: c.email as string })),
      },
    };
  }),

  addContact: protectedProcedure
    .input(z.object({
      name: z.string().min(1), email: z.string().optional(), phone: z.string().optional(),
      tags: z.array(z.string()).optional(), notes: z.string().optional(),
      // Optional visit history so the contact can be segmented on entry (not just "new").
      lastVisitDate: z.string().optional(), totalVisits: z.number().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const { lastVisitDate, email: rawEmail, phone: rawPhone, ...rest } = input;
      // Normalized; email and phone are unique within a business (the table's rule backs it).
      const email = rawEmail?.trim().toLowerCase() || null;
      const phone = rawPhone?.trim() || null;
      // The email is checked by the contact's own contract (G3.4): one check for every door.
      if (email && !emailChecks(email)) throw new TRPCError({ code: "BAD_REQUEST", message: "That doesn't look like a valid email address." });
      const existing = await getCustomersByBusinessId(biz.id);
      // The number however it was written: "408 555 0199" and "+14085550199" are one line (Bug 237).
      const held = holderOf(existing, { email, phone });
      if (held) throw new TRPCError({ code: "CONFLICT", message: held.holds === "email" ? "A contact with this email already exists." : "A contact with this phone number already exists." });
      // Held by someone taken off the list: said as that, until the table lets it be taken (Bug 236).
      // Read strictly (the desk, 10-10): a failed read of who he took off his list is never "nobody holds it".
      const gone = await heldByRemoved(biz.id, email, phone);
      if (gone) throw new TRPCError({ code: "CONFLICT", message: heldByRemovedSay(gone) });
      try {
        // Through the one door (server/contacts.ts): the trade's tie follows the add (Bug 289).
        return await addContact(biz.id, { ...rest, email, phone, ...(lastVisitDate ? { lastVisitDate: new Date(lastVisitDate) } : {}) }, { source: "manual" });
      } catch (e) {
        if (isDuplicateRow(e)) throw new TRPCError({ code: "CONFLICT", message: "A contact with this email or phone already exists." });
        if (e instanceof ContactRefused) throw new TRPCError({ code: "BAD_REQUEST", message: e.words });
        throw e;
      }
    }),

  /**
   * A CONTACT FILE IN, ROW BY ROW THROUGH THE CONTACT'S STORE (G3.14b, 10-17): each row is one contact made by the one
   * door (addContact: the contract checks it, one transaction with its line on the record of changes), all or nothing.
   * A row that is not written is NAMED with why, in his words (`notImported`), never only counted; a value the row gives
   * that cannot be typed (a day that is no day, a visit count that is no number) refuses that row whole and says so, never
   * written in part and never dropped in silence. `skipped` stays the count of them, for the screens that show only it.
   */
  importContacts: protectedProcedure
    .input(z.object({ rows: z.array(z.object({
      name: z.string().min(1), email: z.string().optional(), phone: z.string().optional(),
      // Optional columns → real segmentation on import (last visit drives lapsed/lost).
      lastVisitDate: z.string().optional(),
      // A count as the file wrote it, or as a number: typed here, and a row whose count is no number is named.
      totalVisits: z.union([z.number(), z.string()]).optional(),
      // A member list arrives as a spreadsheet with a renewal column, import it rather
      // than making the owner set 200 dates by hand.
      membershipEndsAt: z.string().optional(),
    })) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // Duplicate email/phone (vs DB and within the batch) are not written again, and named.
      const existing = await getCustomersByBusinessId(biz.id);
      const seenEmail = new Set(existing.filter((c) => c.email).map((c) => c.email!.toLowerCase()));
      // A number is compared as one line however it was written (Bug 237): by its key, and as typed.
      const keyOf = (p: string) => lineKey(p, ENV.twilioPhoneNumber) || p;
      const seenPhone = new Set(existing.filter((c) => c.phone).map((c) => keyOf(c.phone!.trim())));
      // A person he took off his list does not come back through a file: a row with a removed
      // contact's email or number is not written, as the table itself skipped it before migration 0017.
      // Read strictly (the desk, 10-10): with this unreadable the file brought back, opted in, people he had taken off his list.
      const removed = await removedAddresses(biz.id);
      let imported = 0;
      const notImported: Array<{ row: number; name: string; why: string }> = [];
      // An imported contact is never tied to a trade's record for its name (G3.15); one he names is tied by its id.
      {
        for (let i = 0; i < input.rows.length; i++) {
          const r = input.rows[i];
          const named = (why: string) => notImported.push({ row: i + 1, name: r.name, why });
          const email = r.email?.trim().toLowerCase() || null;
          const phone = r.phone?.trim() || null;
          if (email && !emailChecks(email)) { named(`"${r.email}" is not an email address`); continue; }
          if ((email && seenEmail.has(email)) || (phone && seenPhone.has(keyOf(phone)))) { named("already on file"); continue; }
          if ((email && removed.emails.has(email)) || (phone && removed.lines.has(keyOf(phone)))) { named("taken off your list before"); continue; }
          const typed = contactRowValues(r);
          if ("why" in typed) { named(typed.why); continue; }
          try {
            await addContact(biz.id, { name: r.name, email, phone, ...typed.values }, { source: "csv_import", tie: "none" });
            if (email) seenEmail.add(email);
            if (phone) seenPhone.add(keyOf(phone));
            imported++;
          } catch (e) {
            // A row the contract or the table refuses is named with the refusal; any other failure stops the file.
            if (e instanceof ContactRefused) { named(e.code === "23505" ? "already on file" : e.words); continue; }
            if (isDuplicateRow(e)) { named("already on file"); continue; }
            throw e;
          }
        }
      }
      return { imported, skipped: notImported.length, notImported };
    }),

  updateContact: protectedProcedure
    .input(z.object({
      id: z.number(), tags: z.array(z.string()).optional(), notes: z.string().optional(),
      optInSms: z.boolean().optional(), optInEmail: z.boolean().optional(),
      lastVisitDate: z.string().optional(), totalVisits: z.number().optional(),
      // Editable identity fields, empty string clears the (nullable) email/phone.
      name: z.string().min(1).optional(),
      email: z.string().email().or(z.literal("")).optional(),
      phone: z.string().optional(),
      // Their address, whole, as typed (Bug 397); an empty string clears it.
      address: z.string().optional(),
      // Manual persona override; pass null to clear it and fall back to the auto rule.
      persona: z.enum(["new", "regular", "occasional", "lapsed", "lost"]).nullable().optional(),
      // When this contact's membership/plan ends, the ONE input the renewal radar
      // (server/goalActions/venue.ts, catalog row 130) reads. It is never inferred from a
      // first visit: a membership the owner has not dated is not a membership we can chase.
      // null (or "") clears it and the contact drops out of the radar.
      membershipEndsAt: z.string().nullable().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const existing = await contactRow(biz.id, input.id);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });
      const { id, lastVisitDate, membershipEndsAt, email, phone, address, ...rest } = input;
      // THE SAME RULES AS ADDING ONE (the reader, 10-01: the edit had none of them). Only for an
      // email or a number that CHANGED: one number however it is written (Bug 237); an address a
      // removed contact still holds is said as that (Bug 236); and a removed contact's opt-out
      // goes with the address (server/contacts.ts), whatever the form sent for the choice in the same save.
      const newEmail = email !== undefined && email.trim().toLowerCase() !== (existing.email ?? "").trim().toLowerCase() ? email.trim().toLowerCase() : "";
      const newPhone = phone !== undefined && phone.trim() !== (existing.phone ?? "").trim() ? phone.trim() : "";
      if (newPhone && holderOf(await getCustomersByBusinessId(biz.id), { phone: newPhone }, id))
        throw new TRPCError({ code: "CONFLICT", message: "Another contact already has this phone number." });
      const carried: Record<string, boolean> = {};
      if (newEmail || newPhone) {
        // Both read strictly (the desk, 10-10): a failed read of an opt-out is never taken as none.
        const gone = await heldByRemoved(biz.id, newEmail || null, newPhone || null, id);
        if (gone) throw new TRPCError({ code: "CONFLICT", message: heldByRemovedSay(gone, false) });
        const out = await optOutsHeldByRemoved(biz.id, newEmail || null, newPhone || null, id);
        if (out.email) carried.optInEmail = false;
        if (out.sms) carried.optInSms = false;
      }
      try {
        await changeContact(biz.id, id, {
          ...rest,
          ...carried,
          ...(email !== undefined ? { email: email.trim().toLowerCase() || null } : {}),
          ...(phone !== undefined ? { phone: phone.trim() || null } : {}),
          ...(address !== undefined ? { address: address.trim() || null } : {}),
          ...(lastVisitDate ? { lastVisitDate: new Date(lastVisitDate) } : {}),
          ...(membershipEndsAt !== undefined ? { membershipEndsAt: membershipEndsAt ? new Date(membershipEndsAt) : null } : {}),
        });
      } catch (e) {
        if (isDuplicateRow(e)) throw new TRPCError({ code: "CONFLICT", message: "Another contact already has this email or phone." });
        if (e instanceof ContactRefused) throw new TRPCError({ code: "BAD_REQUEST", message: e.words });
        throw e;
      }
      return { ok: true };
    }),

  deleteContact: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // His own tap on his own screen is his word: taken off the list, and off what the trade keeps them on (their roles
      // on deals), the one removal every door makes (server/contacts.ts). Marked, never deleted (Bug 380): they can come back.
      const r = await removeContact(biz.id, input.id, { anyway: true });
      if (!r.ok) throw new TRPCError({ code: "NOT_FOUND" });
      return { ok: true };
    }),

  /** Two entries, one person. Everything on the duplicate moves to the kept one; the duplicate is marked merged, never deleted. */
  mergeContacts: protectedProcedure
    .input(z.object({ keepId: z.number(), dropId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      if (input.keepId === input.dropId) throw new TRPCError({ code: "BAD_REQUEST", message: "Those are the same contact." });
      try {
        return { ok: true, ...(await mergeContacts(biz.id, input.keepId, input.dropId)) };
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: (e as Error).message });
      }
    }),

  // Apply one change to many contacts at once, categorize a freshly imported list in a
  // single action (set when they were last seen → persona follows, tag them, or delete).
  bulkUpdate: protectedProcedure
    .input(z.object({
      ids: z.array(z.number()).min(1),
      persona: z.enum(["new", "regular", "occasional", "lapsed", "lost"]).nullable().optional(),
      lastVisitDate: z.string().nullable().optional(),
      // Renewals come in cohorts, a tier renews on one date, so this is a bulk field too.
      membershipEndsAt: z.string().nullable().optional(),
      addTag: z.string().optional(),
      delete: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const mine = new Map((await getCustomersByBusinessId(biz.id)).map((r) => [r.id, r]));
      const ids = input.ids.filter((id) => mine.has(id)); // ownership guard
      if (!ids.length) return { updated: 0, message: "No matching contacts." };
      const n = ids.length;
      const plural = n === 1 ? "contact" : "contacts";
      if (input.delete) {
        // The one removal (server/contacts.ts), on his own tap: off the list and the trade's records, never deleted (Bug 380).
        for (const id of ids) await removeContact(biz.id, id, { anyway: true });
        return { updated: n, message: `Deleted ${n} ${plural}.` };
      }
      for (const id of ids) {
        const patch: Record<string, unknown> = {};
        if (input.persona !== undefined) patch.persona = input.persona; // null clears the override
        if (input.lastVisitDate !== undefined) patch.lastVisitDate = input.lastVisitDate ? new Date(input.lastVisitDate) : null;
        if (input.membershipEndsAt !== undefined) patch.membershipEndsAt = input.membershipEndsAt ? new Date(input.membershipEndsAt) : null;
        if (input.addTag) {
          const cur = Array.isArray(mine.get(id)!.tags) ? (mine.get(id)!.tags as string[]) : [];
          patch.tags = cur.some((t) => t.toLowerCase() === input.addTag!.toLowerCase()) ? cur : [...cur, input.addTag];
        }
        if (Object.keys(patch).length) await changeContact(biz.id, id, patch as ContactInput);
      }
      return { updated: n, message: `Updated ${n} ${plural}.` };
    }),

  // ── Events (→ auto 3-message campaign) ────────────────────────────────────
  listEvents: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getBusinessEventsByBusinessId(biz.id);
  }),

  createEvent: protectedProcedure
    .input(z.object({ name: z.string().min(1), eventDate: z.string().optional(), description: z.string().optional(), autoGenerate: z.boolean().default(true) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const fields = {
        businessId: biz.id, name: input.name, description: input.description,
        eventDate: input.eventDate ? new Date(input.eventDate) : null,
      };
      // The campaign is drafted BEFORE the event is saved: a failed draft throws its own error
      // and saves no event and no campaign (the owner, 10-05).
      const messages = input.autoGenerate ? await draftEventCampaign(biz, fields) : null;
      const event = await createBusinessEvent(fields as any);
      const campaigns = messages ? await saveEventCampaign(biz, event, messages) : [];
      return { event, campaigns };
    }),

  // Regenerate / generate the 3-message campaign for an existing event.
  generateEventCampaign: protectedProcedure
    .input(z.object({ eventId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const events = await getBusinessEventsByBusinessId(biz.id);
      const event = events.find((e) => e.id === input.eventId);
      if (!event) throw new TRPCError({ code: "NOT_FOUND" });
      const campaigns = await generateEventCampaign(biz, event);
      return { campaigns };
    }),
});

// Draft a 3-message email campaign for an event (announcement → reminder →
// day-of) and park each as a draft the owner reviews/sends in the Marketer (HITL).
export async function generateEventCampaign(biz: any, event: any): Promise<Array<{ id: number; title: string }>> {
  return saveEventCampaign(biz, event, await draftEventCampaign(biz, event));
}

export type EventMessage = { label: string; subject?: string; body?: string };

/**
 * Claude's three messages for an event, written and checked, with NOTHING saved: a caller that
 * makes the event saves it only after this returns (the owner, 10-05). Throws the call's own
 * error, or says the reply held no message.
 */
export async function draftEventCampaign(biz: any, event: { name: string; description?: string | null; eventDate?: Date | string | null }): Promise<EventMessage[]> {
  const when = event.eventDate ? new Date(event.eventDate).toLocaleDateString("en-US") : "the upcoming date";
  const prompt = `Write a 3-message email campaign for a ${biz.vertical || industryLabel(biz.industry)} promoting this event.

Business: ${biz.name}
Event: ${event.name}${event.description ? ", " + event.description : ""}
Date: ${when}
Tone: ${biz.brandTone || "not on file"}

Three messages: (1) ANNOUNCEMENT (~1 week out), (2) REMINDER (~1 day out), (3) DAY-OF.
Each email starts the body with the literal token {customer_name} (e.g. "Hi {customer_name},"). Sign off as ${biz.name}. No bracket placeholders other than {customer_name}.

Return STRICT JSON only:
{"messages":[{"label":"Announcement","subject":"...","body":"..."},{"label":"Reminder","subject":"...","body":"..."},{"label":"Day-of","subject":"...","body":"..."}]}`;

  // A failed call throws its own error; a reply with no usable message says so. No stand-in
  // emails are drafted (the owner, 10-05).
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You are an expert email marketer for local businesses. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const text = String(resp.choices[0]?.message?.content ?? "");
  const parsed = extractJsonObject(text) as any;
  const messages: EventMessage[] = (Array.isArray(parsed?.messages) ? parsed.messages : [])
    .filter((m: any) => m && typeof m.body === "string" && m.body.trim());
  if (!messages.length) throw new Error(`The event campaign was not written: the AI's reply had no messages in it: ${text.slice(0, 300) || "(empty)"}`);
  return messages;
}

/** The drafted messages, saved as campaign drafts on the event, and the owner told in the feed. */
export async function saveEventCampaign(biz: any, event: any, messages: EventMessage[]): Promise<Array<{ id: number; title: string }>> {
  const created: Array<{ id: number; title: string }> = [];
  for (const m of messages) {
    const title = `${event.name}: ${m.label}`;
    const content = m.subject ? `Subject: ${m.subject}\n\n${m.body ?? ""}` : (m.body ?? "");
    const id = await draftCampaign(biz.id, { name: title, channel: "email", words: content });
    created.push({ id: id as any, title });
  }
  if (created.length) {
    await updateBusinessEvent(event.id, { autoCampaignId: created[0].id } as any);
    try {
      await insertFeedItem({
        businessId: biz.id, feedType: "campaign", agentType: "marketer",
        content: `Drafted a ${created.length}-message campaign for "${event.name}": review and send ${created.length === 1 ? "it" : "them"} from the Marketer.`,
      } as any);
    } catch { /* non-fatal */ }
  }
  return created;
}

/**
 * A CONTACT FILE'S ROW, ITS VALUES TYPED (G3.14b): a day as a day, a visit count as a whole number. A value given that is
 * none of these is the row's refusal, in his words, so the row is named and not written in part. Pure.
 */
export function contactRowValues(r: { lastVisitDate?: string; totalVisits?: number | string; membershipEndsAt?: string }):
  { values: Pick<ContactInput, "lastVisitDate" | "totalVisits" | "membershipEndsAt"> } | { why: string } {
  const values: Pick<ContactInput, "lastVisitDate" | "totalVisits" | "membershipEndsAt"> = {};
  const day = (v: string | undefined, what: string): Date | string | null => {
    const t = (v ?? "").trim();
    if (!t) return null;
    const d = new Date(t);
    return isNaN(d.getTime()) ? `their ${what} "${t}" is not a date` : d;
  };
  const last = day(r.lastVisitDate, "last visit");
  if (typeof last === "string") return { why: last };
  if (last) values.lastVisitDate = last;
  const ends = day(r.membershipEndsAt, "plan end");
  if (typeof ends === "string") return { why: ends };
  if (ends) values.membershipEndsAt = ends;
  if (r.totalVisits != null && String(r.totalVisits).trim() !== "") {
    const n = typeof r.totalVisits === "number" ? r.totalVisits : cellNumber(r.totalVisits);
    if (n == null || !Number.isInteger(n) || n < 0) return { why: `their visits "${String(r.totalVisits).trim()}" is not a whole number` };
    values.totalVisits = n;
  }
  return { values };
}
