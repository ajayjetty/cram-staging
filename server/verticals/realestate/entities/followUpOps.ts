/**
 * AFTER THE CLOSE, A CLIENT FOLLOWED UP, AS OPS OF THE FOLLOW-UP'S DESCRIPTION (New feature 67; rebuilt on the descriptions,
 * 10-18): set up for a client he represented on a deal marked won (op set_up), its timing changed (op change), or ended
 * (op stop). Each check-in, review ask and referral ask comes up on Today on its day (followUpRules.ts followUpTick); nothing
 * is sent to the client by it. With no timing said, a check-in every six months, the review ask 14 days and the referral ask
 * 90 days after the close, and the reply says those are the defaults.
 */
import { resultLine } from "../../../sendResult";
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { saidFields } from "../../../entities/saidFields";
import { PERSON, personOf, type Person } from "../../../personMatch";
import { getBusinessById } from "../../../db";
import { completeTask, taskById } from "../../../taskStore";
import { FOLLOW_UP } from "./followUpRecord";
import { CLIENT_ROLE, type DealKind } from "./vocabularies";
import { dealRec, partiesOf } from "./dealWrites";
import { DEFAULTS, addDays, followUpLine, followUpsOf, planForDeal, savePlan, sayDay, sayEvery, type FollowUpPlan, type PlanTask } from "../followUpRules";
import { safeZone } from "../../../timezone";
import { dealInBook } from "./deal";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });

async function tzOf(businessId: number): Promise<string> {
  return safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | undefined)?.timezone);
}

const DAY = (FOLLOW_UP.updateShape as Record<string, z.ZodTypeAny>).reviewOn;
const TIMING_FORM = {
  everyDays: z.number().int().min(1).max(3660).optional().describe("Days between check-ins: 182 for every 6 months, 91 a quarter."),
  noCheckIns: z.boolean().optional().describe("true when he wants no check-ins."),
  reviewOn: DAY.optional().describe("The day to ask for a review, YYYY-MM-DD."),
  reviewAfterDays: z.number().int().min(0).max(3660).optional().describe("Or the review ask a whole number of days after the close (14 for two weeks)."),
  referralOn: DAY.optional().describe("The day to ask for a referral, YYYY-MM-DD."),
  referralAfterDays: z.number().int().min(0).max(3660).optional().describe("Or the referral ask a whole number of days after the close."),
};
/**
 * The timing he said, fact by fact (provenance): every fact of the follow-up the set-up's form takes (saidFields over its
 * own form, from the contract: a day or an interval), but links; one passed and not stated, or guessed, is asked back.
 */
const SET_UP_PROVENANCE = provenanceForm([[FOLLOW_UP as unknown as EntityContract, saidFields(FOLLOW_UP as unknown as EntityContract, Object.keys(TIMING_FORM))]]);
const SET_UP_FORM = {
  dealId: z.number().int().positive().describe("The won deal's #id."),
  contactId: z.number().int().positive().optional().describe("Who the follow-up is with, by contact #id: someone on the deal. One of contactId, person or party is required."),
  person: PERSON.optional().describe("Or the person named, not by #id: matched to his contacts by email or phone, else by the whole name (several or a different number asked about); they must be on the deal."),
  ...SET_UP_PROVENANCE.shape,
  party: z.enum(["tenant", "landlord", "buyer", "seller"]).optional().describe("Or who the follow-up is with, by their role on the deal. One of contactId, person or party is required: nothing is assumed."),
  ...TIMING_FORM,
};

/** The day an ask comes up: the day he gave, or so many days after the close; never before today. Pure. */
function askOn(day: unknown, after: unknown, closed: string, today: string): string | null {
  if (typeof day === "string") return day < today ? refuse(`${sayDay(day)} has passed, so it is no day for an ask. Nothing was changed.`) : day;
  if (typeof after === "number") { const d = addDays(closed, after); return d < today ? today : d; }
  return null;
}

/** Who is followed up on a deal: the person by contact #id or role on it, else the deal's client; and where. */
async function whoOn(businessId: number, deal: { id: number; kind: string; title: string; propertyId: number | null }, patch: Patch): Promise<{ client: string; contactId: number | null; place: string }> {
  const people = (await partiesOf(businessId, [deal.id])).filter((p) => p.name);
  // WHO IT IS WITH IS SAID, NEVER ASSUMED (#120, the desk 10-22, rule 8: with none passed it took the deal's own client, the
  // landlord on a listing, and the follow-up was made for the wrong party): with no contact, person or party, nothing is set up
  // and the deal's people are named, for Claude to pass the one he means.
  if (typeof patch.contactId !== "number" && typeof patch.party !== "string") {
    refuse(`Who is the follow-up with? Nothing was set up. ${people.length ? `On ${deal.title}: ${people.map((p) => `${p.name} (${p.role.split("_").join(" ")})`).join(", ")}.` : `Nobody is on ${deal.title} yet.`}\n${resultLine({ ask: { which: "contact", onDeal: people.map((p) => p.contactId) } }, [{ job: "change_a_record", kind: "followUp", args: { op: "set_up" } }])}`);
  }
  const role = typeof patch.party === "string" ? patch.party : CLIENT_ROLE[deal.kind as DealKind];
  const mine = typeof patch.contactId === "number" ? people.filter((p) => p.contactId === patch.contactId) : people.filter((p) => p.role === role).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  if (!mine.length) {
    const on = people.length ? ` On it: ${people.map((p) => `#${p.contactId} ${p.name} (${p.role.split("_").join(" ")})`).join(", ")}.` : " Nobody is on it yet.";
    refuse(`${typeof patch.contactId === "number" ? `Contact #${patch.contactId} is not on ${deal.title}` : `No ${role ?? "client"} is on ${deal.title}`}, so there is nobody to follow up with. Nothing was set up.${on}`);
  }
  const { PROPERTY_STORE } = await import("./index");
  const property = deal.propertyId ? await PROPERTY_STORE.get(businessId, deal.propertyId) : null;
  return { client: mine.map((p) => p.name!).join(" and "), contactId: mine[0].contactId, place: String(property?.facts.address ?? "") || deal.title };
}

function planLines(plan: FollowUpPlan, used: string[]): string[] {
  return [
    plan.everyDays && plan.nextCheckIn ? `- Check in every ${sayEvery(plan.everyDays)}, first on ${sayDay(plan.nextCheckIn)}.` : "- No check-ins.",
    plan.reviewOn && !plan.reviewOpened ? `- Ask for a review on ${sayDay(plan.reviewOn)}.` : plan.reviewOpened ? "- The review ask has already come up." : "",
    plan.referralOn && !plan.referralOpened ? `- Ask for a referral on ${sayDay(plan.referralOn)}.` : plan.referralOpened ? "- The referral ask has already come up." : "",
    ...(used.length ? [`These are the defaults, as you said no timing: ${used.join("; ")}. Say your own to change them.`] : []),
    "Each comes up on Today on its day. Nothing is sent to the client by this; the review and the referral each wait for your yes.",
  ].filter(Boolean);
}

async function rowOfPlan(businessId: number, recordId: number | null, fallback: RecordRow): Promise<RecordRow> {
  if (recordId == null) return fallback;
  const { FOLLOW_UP_STORE } = await import("./index");
  const p = await FOLLOW_UP_STORE.get(businessId, recordId);
  return p ? rowOfProjection(FOLLOW_UP, p) : fallback;
}

async function setUp(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const tz = await tzOf(businessId);
  // Only the timing he said is kept; what was passed and not said is asked back, and the default stands for it.
  const gated = gateSaid(SET_UP_PROVENANCE, rawPatch, [], "change_record op change on the follow-up with that timing keeps it.");
  const patch: Patch = { ...gated.patch };
  if (typeof patch.contactId !== "number" && patch.person && typeof patch.person === "object") {
    const who = await personOf(businessId, patch.person as Person, ctx.reason, { again: "op set_up again", idField: "contactId", create: false });
    if ("ask" in who) refuse(who.ask);
    patch.contactId = (who as { id: number }).id;
  }
  const today = todayInZone(tz);
  const d = await dealRec(businessId, inputId(patch.dealId, "dealId"));
  if (!d || !dealInBook(d)) refuse(`There is no deal #${patch.dealId} in the book. Nothing was set up.`);
  const deal = d!;
  if (deal.kind === "management") refuse(`${deal.title} is a management engagement, not a client you represented on a deal. Nothing was set up.`);
  if (deal.outcome !== "won") refuse(`${deal.title} is not marked won yet, and the follow-up is for after the close. Nothing was set up.\n${resultLine({ notWon: { dealId: deal.id } }, [{ job: "change_a_record", kind: "deal", ids: { targetId: deal.id }, args: { op: "close", outcome: "won" } }])}`);
  if (patch.noCheckIns === true && patch.everyDays != null) refuse("Check-ins every so many days, or none? Say one. Nothing was set up.");
  const who = await whoOn(businessId, deal, patch);
  const running = await planForDeal(businessId, deal.id, who.contactId);
  if (running) refuse(`A follow-up for ${running.plan.client} on ${deal.title} is already running (#${running.task.recordId}): ${followUpLine(running.plan)}\n${resultLine({ running: { followUpId: running.task.recordId } }, [{ job: "change_a_record", kind: "followUp", ids: { targetId: running.task.recordId }, args: { op: "change" } }, { job: "change_a_record", kind: "followUp", ids: { targetId: running.task.recordId }, args: { op: "stop" } }])}`);
  const closed = deal.closedAt ? new Date(deal.closedAt).toLocaleDateString("en-CA", { timeZone: tz }) : today;
  const used: string[] = [];
  const everyDays = patch.noCheckIns === true ? null : typeof patch.everyDays === "number" ? patch.everyDays : (used.push(`a check-in every ${sayEvery(DEFAULTS.everyDays)}`), DEFAULTS.everyDays);
  const review = askOn(patch.reviewOn, patch.reviewAfterDays, closed, today) ?? (used.push(`the review ask ${DEFAULTS.reviewAfter} days after the close`), askOn(undefined, DEFAULTS.reviewAfter, closed, today));
  const referral = askOn(patch.referralOn, patch.referralAfterDays, closed, today) ?? (used.push(`the referral ask ${DEFAULTS.referralAfter} days after the close`), askOn(undefined, DEFAULTS.referralAfter, closed, today));
  const start = everyDays ? addDays(closed, everyDays) : null;
  const plan: FollowUpPlan = {
    dealId: deal.id, dealTitle: deal.title, client: who.client, contactId: who.contactId, place: who.place,
    everyDays, nextCheckIn: start ? (start < today ? today : start) : null, reviewOn: review, referralOn: referral,
  };
  if (!(await savePlan(businessId, plan, null))) refuse(`I could not save the follow-up for ${who.client} just now. Nothing was set up.`);
  const made = await planForDeal(businessId, deal.id, who.contactId);
  // WHAT IS ON FILE (rule 5): the plan as its store read it back after the save.
  if (!made) refuse(`The follow-up for ${who.client} could not be read back after it was saved, so it is not said as set up.`);
  const after = await rowOfPlan(businessId, made!.task.recordId ?? null, EMPTY(who.client));
  return { before: EMPTY(after.label), after, changed: [], said: [`Follow-up set up for **${made!.plan.client}** (${made!.plan.place}), #${after.id}:`, ...planLines(made!.plan, used), ...(gated.asked ? ["", gated.asked] : [])].join("\n") };
}

/** The plan a follow-up's #id is, running; refused when it is gone or ended. */
async function planHere(businessId: number, row: RecordRow | null): Promise<{ task: PlanTask; plan: FollowUpPlan }> {
  const hit = (await followUpsOf(businessId)).find((r) => r.task.recordId === row?.id);
  if (!hit) refuse("That follow-up is not on file. Nothing was changed.");
  if (hit!.task.status === "done") refuse(`The follow-up for ${hit!.plan.client} has ended. Nothing was changed; set up a new one (op set_up) if he wants it again.`);
  return hit!;
}

async function change(businessId: number, row: RecordRow | null, patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const tz = await tzOf(businessId);
  const today = todayInZone(tz);
  const { task, plan } = await planHere(businessId, row);
  if (patch.noCheckIns === true && patch.everyDays != null) refuse("Check-ins every so many days, or none? Say one. Nothing was changed.");
  const deal = await dealRec(businessId, plan.dealId);
  const closed = deal?.closedAt ? new Date(deal.closedAt).toLocaleDateString("en-CA", { timeZone: tz }) : today;
  const next: FollowUpPlan = { ...plan };
  let changed = false;
  if (patch.noCheckIns === true) { next.everyDays = null; next.nextCheckIn = null; changed = true; }
  if (typeof patch.everyDays === "number") { next.everyDays = patch.everyDays; const s = addDays(closed, patch.everyDays); next.nextCheckIn = s < today ? today : s; changed = true; }
  const review = askOn(patch.reviewOn, patch.reviewAfterDays, closed, today);
  if (review) { next.reviewOn = review; next.reviewOpened = false; changed = true; }
  const referral = askOn(patch.referralOn, patch.referralAfterDays, closed, today);
  if (referral) { next.referralOn = referral; next.referralOpened = false; changed = true; }
  if (!changed) refuse(`Nothing was changed on the follow-up for ${plan.client}. ${followUpLine(plan)}`);
  if (!(await savePlan(businessId, next, task))) refuse(`The follow-up for ${plan.client} was changed by something else at the same moment, so nothing was recorded. Say it again.`);
  // WHAT IS ON FILE NOW (rule 5): the plan read back after the save.
  const kept = (await followUpsOf(businessId)).find((r) => r.task.recordId === task.recordId)?.plan;
  if (!kept) refuse(`The follow-up for ${plan.client} could not be read back after it was saved, so it is not said as changed.`);
  return { before: row!, after: await rowOfPlan(businessId, task.recordId, row!), changed: [], said: [`The follow-up for **${kept!.client}** (${kept!.place}) is changed, on file now:`, ...planLines(kept!, [])].join("\n") };
}

async function stop(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { task, plan } = await planHere(businessId, row);
  const t = await taskById(businessId, task.id);
  if (!t) refuse("That follow-up's place on your list is gone. Nothing was changed.");
  await completeTask(businessId, task.id, "owner", { trade: true });
  // Marked ended on the record itself (#120): out of the follow-ups listed, kept.
  const ended = await (await import("./index")).FOLLOW_UP_STORE.remove(businessId, row!.id, { said: ctx.reason, op: "stop" });
  if (!ended.ok && !ended.missing) refuse(`The follow-up for ${plan.client} could not be marked ended: ${ended.refused}`);
  return { before: row!, after: row!, changed: [], said: `The follow-up for ${plan.client} is ended. No more check-ins or asks will come up for ${plan.dealTitle}.` };
}

export const FOLLOW_UP_OPS: Record<string, OpSpec> = {
  set_up: {
    effect: "internal", creates: true, fields: [], form: SET_UP_FORM, notOnCard: ["stated", "inferred"],
    describe: "after the close, a person on a won deal (dealId) followed up: who it is with is required, contactId, person (named) or party (nothing is assumed); stated names each timing he said; everyDays (or noCheckIns), reviewOn or reviewAfterDays, referralOn or referralAfterDays; leave out what he did not say (defaults: every 6 months, the review ask 14 and the referral ask 90 days after the close); nothing is sent",
    example: { say: "set up the follow-up for Brightwater Ceramics, check in every quarter", patch: { dealId: 41, party: "tenant", everyDays: 91 } },
    run: (biz, _row, patch, ctx) => setUp(biz, patch, ctx),
  },
  change: {
    effect: "internal", form: TIMING_FORM,
    describe: "change a running follow-up's timing: everyDays (or noCheckIns), reviewOn or reviewAfterDays, referralOn or referralAfterDays",
    example: { say: "ask them for a review in a month instead", patch: { reviewAfterDays: 30 } },
    run: change,
  },
  stop: {
    effect: "internal", soft: true,
    describe: "end a client's follow-up: no more check-ins or asks come up",
    example: { say: "stop the follow-up for Brightwater" },
    run: stop,
  },
};
