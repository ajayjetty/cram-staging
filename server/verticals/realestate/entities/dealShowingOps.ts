/**
 * A SHOWING ON A COMPANY'S OWN DEAL ON HIS LISTING, AS AN OP OF THE DEAL'S DESCRIPTION (R11; rebuilt on the descriptions,
 * 10-18): held (a day past, or no day said) or ahead (a day to come), recorded on the deal by its #id, never on a vacancy.
 * One ahead with its time goes on the calendar (no email, no number on it); a held one moves the deal on to touring, forward
 * only. A showing already on the deal, by its number, is given its day; who attends is by contact #id, each one of the deal's
 * people or a person tied to a company on it. Nothing is sent.
 *
 * Kept on the deal's stage record (deals.stageTrack, dealStages.ts DealShowing), written through the deal's store as
 * bookkeeping beside its facts (dealWrites.ts writeDeal).
 */
import { resultLine } from "../../../sendResult";
import { stageAfter, stageLabel } from "../../../../shared/dealStage";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { RefusedWrite } from "../../../entities/store";
import { getBusinessById } from "../../../db";
import { formatInZone, safeZone } from "../../../timezone";
import { readTrack, type DealShowing } from "../dealStages";
import { attendeesFrom, sayDealShowing, showingFrom, showingWhen } from "../dealShowings";
import { dealRec, dealRow, stagesOf, writeDeal } from "./dealWrites";
import { dealInBook } from "./deal";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const STANDS: Record<DealShowing["status"], string> = { held: "held", booked: "ahead", cancelled: "cancelled", no_show: "missed" };

const SHOWING_FORM = {
  when: z.string().trim().min(10).max(16).optional().describe("Its local date and time, YYYY-MM-DDTHH:MM, or YYYY-MM-DD when only the day was said; omit when he did not say when it was held."),
  held: z.boolean().optional().describe("true when it took place."),
  feedback: z.string().trim().min(1).optional().describe("What they said, in his words."),
  showingId: z.number().int().positive().optional().describe("A showing already on the deal, by its number: the day of one recorded with its day not known, said now."),
  another: z.boolean().optional().describe("true when it is a tour not already on the deal."),
  attendees: z.array(z.number().int().positive()).optional().describe("Who attends, each by contact #id: the deal's people or people tied to a company on it."),
  minutes: z.number().int().min(10).max(240).optional().describe("How long, for one ahead on the calendar."),
};

async function recordShowing(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; email?: string | null; timezone?: string | null } | undefined;
  const tz = safeZone(b?.timezone);
  const deal = row ? await dealRec(businessId, row.id) : null;
  if (!deal || !dealInBook(deal)) refuse("That deal is not in the book. Nothing was recorded.");
  const d = deal!;
  const before = await dealRow(businessId, d.id, d.kind);
  const stored = readTrack(d.stageTrack ?? null);
  const had = stored.showings ?? [];
  const people = await attendeesFrom(businessId, d.id, patch.attendees);
  if (!people.ok) refuse(people.ask);
  const list = (people as { list: NonNullable<DealShowing["attendees"]> }).list;
  const joined = (was: DealShowing["attendees"]) => { const m = new Map((was ?? []).map((a) => [a.contactId, a])); for (const a of list) m.set(a.contactId, a); return m.size ? { attendees: Array.from(m.values()) } : {}; };
  const write = async (showings: DealShowing[]) => writeDeal(businessId, d, {}, "showing", { undo: "his", domain: true, columns: { stageTrack: { ...stored, showings } }, said: ctx.reason });
  const done = async (said: string): Promise<Applied> => ({ before, after: await dealRow(businessId, d.id, d.kind), changed: [], said });
  // A showing already on the deal, given its day now (or who attends, or what they said): nothing new is recorded.
  if (typeof patch.showingId === "number") {
    const was = had.find((x) => x.id === patch.showingId);
    if (!was) refuse(`${d.title} has no showing ${patch.showingId}. Nothing was changed.\n${resultLine({ showings: had.map((x) => ({ showingId: x.id, said: sayDealShowing(x, tz) })) })}`);
    const w = was!;
    const keep = typeof patch.when !== "string" && !!list.length;
    const again = keep
      ? { ok: true as const, s: { on: w.on, status: w.status, ...(w.at ? { at: w.at } : {}), ...(w.day ? { day: w.day } : {}), ...(typeof patch.feedback === "string" ? { feedback: patch.feedback } : {}) } }
      : showingFrom({ when: patch.when, held: w.status === "held" ? "yes" : patch.held, feedback: patch.feedback }, tz, new Date());
    if (!again.ok) refuse(again.ask);
    const s = (again as { s: Omit<DealShowing, "id"> }).s;
    const dated: DealShowing = {
      id: w.id, on: w.on, status: s.status, ...(s.at ? { at: s.at } : {}), ...(s.day ? { day: s.day } : {}),
      ...((w.feedback || s.feedback) ? { feedback: [w.feedback, s.feedback].filter(Boolean).join(" ") } : {}),
      ...(w.appointmentId ? { appointmentId: w.appointmentId } : {}), ...joined(w.attendees),
    };
    await write(had.map((x) => (x.id === w.id ? dated : x)));
    return done(`On **${d.title}**: showing ${w.id} was ${showingWhen(w, tz)}, ${STANDS[w.status]}; it is now ${sayDealShowing(dated, tz)}. No new showing was recorded. Nothing was sent to anyone.`);
  }
  const read = showingFrom({ when: patch.when, held: patch.held, feedback: patch.feedback }, tz, new Date());
  if (!read.ok) refuse(read.ask);
  const s0 = (read as { s: Omit<DealShowing, "id"> }).s;
  // A tour held with its day, while one held with no day or one booked is on the deal: which it is, is his to say.
  const open = had.filter((x) => (x.status === "held" && !x.at && !x.day) || x.status === "booked");
  if (s0.status === "held" && [s0.at, s0.day].some(Boolean) && open.length && patch.another !== true) {
    refuse(`Nothing was recorded yet: ${d.title} already has ${open.map((x) => `showing ${x.id} (${sayDealShowing(x, tz)})`).join(" and ")}.\n${resultLine({ ask: { which: "showing", showings: open.map((x) => x.id) } }, [{ job: "change_a_record", kind: "deal", args: { op: "showing", field: "showingId" } }, { job: "change_a_record", kind: "deal", args: { op: "showing", another: true } }])}`);
  }
  const s: DealShowing = { id: Math.max(0, ...had.map((x) => x.id)) + 1, ...s0, ...joined(undefined) };
  if (s.at && had.find((x) => x.at === s.at)) refuse(`${d.title} already has a showing on ${formatInZone(new Date(s.at), tz)}. Nothing new was recorded.`);
  if (s.status === "booked" && s.at) {
    // WHO THE TOUR IS WITH, BY THEIR CONTACT'S #ID (RC1, widened to bookings: the calendar entry kept the deal's title as its name and no
    // contact): the company on a listing's deal, the client on a rep deal; the deal's title only when it has none.
    const { partiesOf } = await import("./dealWrites");
    const { LISTING_ROLES } = await import("./vocabularies");
    const parties = await partiesOf(businessId, [d.id]);
    // By the one rule on each role (documentRecords.ts): a rep deal's client (clientOfDeal); a listing's company on its other side
    // (partyOfDeal: its one primary, else its only one). With none, the deal's title, as before.
    const rules = await import("../documentRecords");
    const withId = d.kind === "listing_lease" || d.kind === "listing_sale"
      ? (await rules.partyOfDeal(businessId, d.id, LISTING_ROLES[d.kind as "listing_lease" | "listing_sale"].other)).contactId
      : (await rules.clientOfDeal(businessId, d.id)).contactId;
    const withWho = withId != null ? parties.find((party) => Number(party.contactId) === withId) ?? null : null;
    const { appt } = await (await import("../../../routers/appointments")).bookAppointment({ id: businessId, name: b?.name ?? "", email: b?.email ?? null }, {
      // On its deal by #id (RC1, L76), so the deal's view reads its calendar entry.
      dealId: d.id, ...(withWho ? { customerId: withWho.contactId } : {}), customerName: (withWho?.name ?? d.title).slice(0, 255), service: `Showing: ${d.title}`.slice(0, 255), startsAt: new Date(s.at), durationMin: typeof patch.minutes === "number" ? patch.minutes : 30, status: "scheduled", sendConfirmation: false,
    }, { said: ctx.reason }).catch(() => refuse(`I could not record the showing on ${d.title} just now. Nothing was recorded.`));
    s.appointmentId = appt.id;
  }
  await write([...had, s]);
  // A tour held moves the deal on to touring, forward only, through the deal's own op.
  let moved = "";
  if (s.status === "held") {
    // The one stage moves by the event (L29, shared/dealStage.ts stageAfter "showing"), forward only.
    const to = stageAfter(d.kind, d.stage, "showing");
    if (to) {
      const { dealOpOnItsDoor } = await import("./dealOps");
      await dealOpOnItsDoor(businessId, d.id, "set_stage", { stage: to }, ctx.reason);
      // resolver-ok: a stage label said in lower case for display
      moved = (await dealRec(businessId, d.id))?.stage === to ? ` The deal is at ${stageLabel(d.kind, to).toLowerCase()} now.` : " Its stage could not be moved just now.";
    }
  }
  const all = [...had, s];
  const undated = all.filter((x) => x.status === "held" && !x.at && !x.day);
  return done([
    `Recorded on **${d.title}**: a showing, ${sayDealShowing(s, tz)}.${s.appointmentId ? " It is on the calendar." : ""}${moved}`,
    `${all.filter((x) => x.status === "held").length} held on this deal. Nothing was sent to anyone.`,
    ...(undated.length ? [`\n${resultLine({ undated: undated.map((x) => x.id), dealId: d.id }, [{ job: "change_a_record", kind: "deal", ids: { targetId: d.id }, args: { op: "showing", field: "showingId" } }])}`] : []),
  ].join("\n"));
}

/** The deal's own op for a showing on a company's own deal (added to the deal's door beside its other ops). */
/**
 * ONE TOUR RECORD (fix round 4, item 2): a planned tour's stop is written as the same showing "book a tour" writes, through this door
 * (recordShowing), on the client's deal, booked at its time, with its calendar entry. The calendar entry's #id, or a refusal's words.
 */
export async function bookTourStop(businessId: number, dealId: number, whenLocal: string, minutes: number | null, reason: string): Promise<{ appointmentId: number } | { refused: string }> {
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  try {
    return await inChangeSet(businessId, changeKeyFor(null), async () => {
      const d = await dealRec(businessId, dealId);
      if (!d) return { refused: `There is no deal #${dealId}.` };
      const row = await dealRow(businessId, d.id, d.kind);
      await recordShowing(businessId, row, { when: whenLocal, ...(minutes != null ? { minutes } : {}), another: true }, { turnId: "", reason, idempotencyKey: "", actor: "owner" });
      const after = readTrack((await dealRec(businessId, dealId))?.stageTrack ?? null).showings ?? [];
      const made = after.filter((x) => x.appointmentId != null).sort((x, y) => y.id - x.id)[0];
      if (made?.appointmentId == null) return { refused: "the tour's calendar entry could not be read back" };
      return { appointmentId: made.appointmentId };
    });
  } catch (e) {
    if (e instanceof RefusedWrite) return { refused: e.message };
    throw e;
  }
}

export const DEAL_SHOWING_OPS: Record<string, OpSpec> = {
  showing: {
    effect: "internal", form: SHOWING_FORM,
    describe: "a showing on a company's own deal on his listing, held or ahead (recorded on that deal, never on a vacancy): when, held, feedback, attendees by contact #id; showingId dates one already on it, another true records a different tour",
    example: { say: "the restaurant toured yesterday, they liked the patio", patch: { held: true, when: "2026-10-17", feedback: "they liked the patio" } },
    run: recordShowing,
  },
};
