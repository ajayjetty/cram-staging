/**
 * A SIGNING ON A LISTING, AND ONE THAT FALLS THROUGH (deals rebuilt on the descriptions, 10-18; the gaps of the first pass
 * closed). Written fresh for the deal's op close, on the contracts' stores and the send machinery; nothing here calls the
 * deal tools that came before.
 *
 * A company's deal on a listing closed as won takes the space (dealOps.ts signingTakes closes the others first). Then:
 *  - what was waiting for his yes to the listing's companies is withdrawn (its terms are no longer the latest), and a
 *    "no longer available" still waiting from an earlier signing that no longer stands is withdrawn too;
 *  - the suite's vacancy closes, saying who took it, and the others who enquired about it are released by the vacancy's own
 *    code (leasing.ts, the leasing kind's: their showings ahead cancelled, their messages held);
 *  - on a lease, the company that signed is put on the building as its tenant, tied to the deal whose round holds the agreed
 *    terms, with the agreed rent as the round states it (a rate a square foot, or a figure a month; nothing multiplied);
 *  - the listing's list of what to collect closes;
 *  - a "no longer available" message to each company whose deal the signing closed is drafted and HELD for his yes, never
 *    sent (one with no email waits on Today for their address).
 * A signing that falls through (the deal marked lost, or reopened) gives it all back, each line said.
 *
 * Every line says what it did or what could not be done; a read that fails is said, never taken for "none".
 */
import { resultLine } from "../../../sendResult";
import { isEndedStage, stageNow } from "../../../../shared/dealStage";
import { isWonStage } from "../../../../shared/dealStage";
import { withTrack, withTracks } from "../dealTrackStore";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { aiTasks, deals } from "../../../../drizzle/schema";
import { getBusinessById, getTasksOfKind } from "../../../db";
import { completeTask, reopenTask } from "../../../taskStore";
import { closeHeldStep, heldStepOf, saveHeldStep, type HeldStep } from "../../../heldSteps";
import { registerHoldRefusal } from "../../../holdNotes";
import { byTask, heldRowsOf, insertHeldTask, waitingOf, withdrawHeldOn } from "../heldSendStore";
import type { HeldDraft } from "../heldSend";
import { unitKey } from "../units";
import type { OpenLeasing } from "../leasingRules";
import { readTrack } from "../dealStages";
import { INTAKE_STORE, TENANCY_STORE } from "./index";
import { LISTING } from "./listing";
import { rowsOf } from "../../../entities/store";
import { LISTING_ROLES } from "./vocabularies";
import { standing } from "./dealViews";
import { rentMonthlyShown, rentRateShown } from "../rentWords";
import { safeZone } from "../../../timezone";
import {
  buildingOf, db, dealRec, dealsOnListing, isListingKind, listingKey, listingOwnDeal, partiesOf, roundsOf, said, signingOver,
  trackWrite, type DealRec, type PartyRec,
} from "./dealWrites";

type Biz = { id: number; name: string; email: string | null; timezone: string };
/** The vacancy's own code (the leasing kind's, leasing.ts), loaded when a signing needs it: it is no deal code. */
const vacancies = () => import("../leasingRules");
const dayIn = (at: Date | number, tz: string): string => new Date(at).toLocaleDateString("en-CA", { timeZone: tz });

async function bizOf(businessId: number): Promise<Biz> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; email?: string | null; timezone?: string | null } | undefined;
  if (!b) throw new Error("the business could not be read");
  return { id: b.id, name: b.name, email: b.email ?? null, timezone: safeZone(b.timezone) };
}

/** The company across the table on a deal of a listing (its tenant or buyer), each person by name. */
const companyOn = (d: DealRec, people: PartyRec[]): PartyRec[] => (isListingKind(d.kind) ? people.filter((p) => p.dealId === d.id && p.role === LISTING_ROLES[d.kind as keyof typeof LISTING_ROLES].other) : []);
const namesOf = (ps: PartyRec[]): string => ps.map((p) => p.name ?? "someone").join(" and ");
const how = (d: DealRec) => (d.kind === "listing_sale" ? "sold" : "leased");
const failed = (what: string) => (e: unknown) => { console.error(`[signing] ${what}: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); return null; };

/** The listing as an outsider reads it: the building's street, its suite and its town; the deal's name when it has no building. */
async function listingNamed(businessId: number, d: DealRec): Promise<string> {
  const b = await buildingOf(businessId, d.propertyId);
  if (!b?.address?.trim()) return d.title;
  return [b.address.trim(), d.suite?.trim(), b.city?.trim()].filter(Boolean).join(", ");
}

/** The message to a company whose deal closed because another took the space. It never says who took it. Pure. */
function noLongerAvailable(bizName: string, listing: string, to: string, again: boolean): string {
  const line = again ? `Thank you again for your interest in ${listing}. It has now been taken and is no longer available.` : `Thank you for your interest in ${listing}. It is no longer available.`;
  return [`Hello ${to},`, line, "If something else we have could suit you, I would be glad to show it to you.", bizName].join("\n\n");
}

// ── What waits for his yes on the listing ─────────────────────────────────────────

type HeldOnListing = { id: number; status: string; dealId?: number; sentTo: string[] };

/** The held records of one kind for one listing (by their typed kind and the listing's key), with the addresses already sent to. Throws when unread. */
async function heldOn(businessId: number, kind: "offerReplies" | "taken", key: string): Promise<HeldOnListing[]> {
  // The listing's key and the deal on the task's typed columns (step 6, 10-19).
  const rows = (await getTasksOfKind(businessId, kind)).filter((t) => t.recordKind === kind && t.listingKey === key);
  const sent = byTask(await heldRowsOf(businessId, { taskIds: rows.map((t) => t.id), status: ["sent"] }));
  return rows.map((t) => ({ id: t.id, status: t.status, dealId: t.dealId ?? undefined, sentTo: (sent.get(t.id) ?? []).map((r) => r.draft.to.trim().toLowerCase()) }));
}

/** Withdrawn: the held messages of a record and the record itself done. True when both writes landed. */
const withdraw = (businessId: number, taskId: number) =>
  withdrawHeldOn(businessId, [taskId]).then(() => completeTask(businessId, taskId, "crew", { trade: true })).then(() => true, () => false);

/**
 * THE MESSAGES TO THE LISTING'S COMPANIES STILL WAITING FOR HIS YES ARE WITHDRAWN: a deal on the listing was signed or lost,
 * so their terms are no longer the latest. The line that says so; "" when none waited.
 */
export async function offerRepliesWithdrawn(businessId: number, d: DealRec): Promise<string> {
  if (!isListingKind(d.kind)) return "";
  let waiting: HeldOnListing[];
  try { waiting = (await heldOn(businessId, "offerReplies", listingKey(d))).filter((t) => t.status === "pending"); }
  catch (e) { failed("the offer replies could not be read")(e); return "The messages to the companies on this listing that may be waiting for your yes could not be read just now; each is checked again when it is sent."; }
  let n = 0;
  for (const t of waiting) if (await withdraw(businessId, t.id)) n++;
  const left = waiting.length - n;
  return [
    n ? `The message${n === 1 ? "" : "s"} to the companies on this listing that ${n === 1 ? "was" : "were"} still waiting for your yes ${n === 1 ? "is" : "are"} withdrawn: what ${n === 1 ? "it says" : "they say"} is no longer the latest.` : "",
    left ? `${left} message${left === 1 ? "" : "s"} to the companies on this listing could not be withdrawn just now and ${left === 1 ? "is" : "are"} still waiting for your yes.` : "",
  ].filter(Boolean).join(" ");
}

// ── The vacancy ──────────────────────────────────────────────────────────────────

/** The building's vacancies for the deal's suite (open or closed), as the vacancy's own code reads them; with no suite, the building's only one. Throws when unread. */
async function vacanciesFor(businessId: number, d: DealRec, open: boolean): Promise<{ list: OpenLeasing[]; unclear: number; elsewhere: number }> {
  if (d.propertyId == null) return { list: [], unclear: 0, elsewhere: 0 };
  const all = (await (await vacancies()).leasings(businessId, true)).filter((l) => l.propertyId === d.propertyId && l.closed !== open);
  const suite = unitKey(d.suite);
  if (suite) {
    const list = all.filter((l) => unitKey(l.unit) === suite);
    return { list, unclear: 0, elsewhere: list.length ? 0 : all.length };
  }
  return all.length === 1 ? { list: all, unclear: 0, elsewhere: 0 } : { list: [], unclear: all.length, elsewhere: 0 };
}

// ── The tenancy ──────────────────────────────────────────────────────────────────

/**
 * THE RENT AGREED, AS THE ROUND STATES IT (D11, the owner's yes 10-21: "keep only said values, in columns"; tenancy #42 was given
 * $15,300 a month, $2.55 times 6,000 SF, which nobody said): a rate a square foot goes on the tenancy as its rate, with its unit
 * and basis; a figure a month as its rent a month. Nothing is multiplied. Pure.
 */
export function rentAgreed(f: Record<string, unknown>): { rentRateValue: number; rentRateUnit: string; rentRateBasis?: string } | { rentMonthly: number } | null {
  const v = f.baseRateValue, unit = f.baseRateUnit, basis = f.baseRateBasis;
  if (typeof v !== "number") return null;
  if (unit === "usd_per_sf_month" || unit === "usd_per_sf_year") return { rentRateValue: v, rentRateUnit: unit, ...(typeof basis === "string" && basis ? { rentRateBasis: basis } : {}) };
  if (unit === "usd_per_month") return { rentMonthly: v };
  return null;
}

/** The company that signed a lease on the listing, on the building as its tenant (linked to its contact), with the agreed terms. */
async function tenantAtSigning(businessId: number, d: DealRec, company: PartyRec, today: string, said_: string): Promise<string[]> {
  if (d.kind !== "listing_lease") return [];
  const who = company.name ?? "the company";
  if (d.propertyId == null) return [`No building is on file for **${d.title}**, so ${who} was not put on file as a tenant.`];
  const building = await buildingOf(businessId, d.propertyId);
  if (!building) return [`The building of **${d.title}** could not be read, so ${who} was not put on file as a tenant.`];
  const { agreed } = standing(await roundsOf(businessId, d.id));
  const { rowOfProjection } = await import("../../../records/doors");
  const { TERMS_ROUND } = await import("./termsRound");
  const f = agreed ? rowOfProjection(TERMS_ROUND, agreed).fields : {};
  // The terms agreed stay on the deal's round, typed (dealTerms); the tenancy is tied to the deal (signedDealId).
  const rent = agreed ? rentAgreed(f) : null;
  const unit = d.suite?.trim() || undefined;
  // THE TENANCY IDENTITY RULE (tenancyIdentity.ts; RC1, the owner 10-23): the same company (by its contact) in the same unit, in place
  // or to start, is the tenancy that takes the signing (a signing says no lease start, so a start never differs). Several that may be
  // it are named, and none is chosen for him.
  const found = await TENANCY_STORE.find(businessId, { propertyId: [d.propertyId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  const { sameTenanciesOf } = await import("../tenancyIdentity");
  const rows = found.filter((t) => t.facts.status !== "past").map((t) => ({ id: t.id, propertyId: d.propertyId!, unit: (t.facts.unit as string | null) ?? null, customerId: (t.facts.tenantContactId as number | null) ?? null, tenantName: String(t.facts.tenantName ?? ""), leaseStartOn: (t.facts.leaseStartOn as string | null) ?? null }));
  const m = sameTenanciesOf(rows, { propertyId: d.propertyId, unit: unit ?? null, contactId: company.contactId, tenantName: who, leaseStartOn: null });
  const may = [...m.exact, ...m.blank];
  if (may.length > 1) return [`The signing is recorded. ${may.length} tenancies of ${who} at **${building.address}** may be this lease (${may.map((x) => `#${x.id}${x.unit ? ` ${x.unit}` : ""}`).join(", ")}), so none was chosen: which one is it?`];
  const same = may.length === 1 ? may[0] : undefined;
  let id: number;
  if (same) id = same.id;
  else {
    const w = await TENANCY_STORE.create(businessId, { propertyId: d.propertyId, tenantName: who, tenantContactId: company.contactId, ...(unit ? { unit } : {}), ...(rent ?? {}) }, { op: "sign", said: said_ });
    if (!w.ok) return [`The signing is recorded, and ${who} was not put on the building as its tenant: ${w.refused}`];
    id = w.id;
  }
  const signed = await TENANCY_STORE.update(businessId, id, { signedDealId: d.id, signedOn: today }, { domain: true, op: "sign", said: said_ });
  if (!signed.ok) return [`${who} is on the building, and the signing could not be put on their tenancy: ${signed.refused}`];
  return [
    `${who} ${same ? "was already on file as a tenant at" : "is on file as the tenant at"} **${building.address}**${unit ? `, ${unit}` : ""}${rent ? `, rent ${"rentMonthly" in rent ? rentMonthlyShown(rent.rentMonthly) : rentRateShown(rent.rentRateValue, rent.rentRateUnit, rent.rentRateBasis)} as agreed` : ", with no rent written: the agreed rent is not on file as a figure"}. The lease dates are not on file.`,
    resultLine({ tenancy: { tenancyId: id, propertyId: d.propertyId } }),
  ];
}

/** The tenancy a signing put on file, closed as fallen through (kept, never removed). */
async function tenantFellThrough(businessId: number, d: DealRec, today: string, said_: string): Promise<string[]> {
  if (d.kind !== "listing_lease" || d.propertyId == null) return [];
  const found = await TENANCY_STORE.find(businessId, { propertyId: [d.propertyId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  const out: string[] = [];
  for (const t of found.filter((x) => x.facts.signedDealId === d.id && x.facts.status !== "past")) {
    const w = await TENANCY_STORE.update(businessId, t.id, { status: "past", fellThroughOn: today }, { domain: true, op: "fell_through", said: said_ });
    out.push(w.ok ? `${String(t.facts.tenantName)}'s tenancy, put on file by that signing, is closed as fallen through.` : `The tenancy that signing put on file could not be closed just now: ${w.refused}`);
  }
  return out;
}

// ── The listing's list of what to collect ────────────────────────────────────────

async function intakesClosed(businessId: number, dealIds: number[], signer: DealRec, today: string, said_: string): Promise<string[]> {
  const found = await INTAKE_STORE.find(businessId, { dealId: dealIds });
  if (!Array.isArray(found)) return ["The listing's list of what to collect could not be read just now, so it was not closed: it may still show on Today."];
  const out: string[] = [];
  for (const r of found.filter((x) => x.facts.closedByDealId == null)) {
    const w = await INTAKE_STORE.update(businessId, r.id, { closedByDealId: signer.id, closedOn: today, closedHow: how(signer) }, { domain: true, op: "intake", said: said_ });
    const done = w.ok ? await completeTask(businessId, Number(r.facts.taskId), "crew", { trade: true }).then(() => true, () => false) : false;
    out.push(w.ok && done ? `The listing's list of what to collect for ${String(r.facts.label)} is closed: the space is ${how(signer)}.` : `I could not close the listing's list for ${String(r.facts.label)} just now; it is still open on Today.`);
  }
  return out;
}

async function intakesOpenedAgain(businessId: number, signer: DealRec, said_: string): Promise<string[]> {
  const found = await INTAKE_STORE.find(businessId, { closedByDealId: [signer.id] });
  if (!Array.isArray(found)) return ["The listing's list of what to collect could not be read just now, so it was not opened again."];
  const out: string[] = [];
  for (const r of found) {
    const w = await INTAKE_STORE.update(businessId, r.id, { closedByDealId: null, closedOn: null, closedHow: null }, { clear: ["closedByDealId", "closedOn", "closedHow"], domain: true, op: "intake", said: said_ });
    const back = w.ok ? await reopenTask(businessId, Number(r.facts.taskId)).then(() => true, () => false) : false;
    out.push(w.ok && back ? `The listing's list of what to collect for ${String(r.facts.label)} is open again.` : `I could not open the listing's list for ${String(r.facts.label)} again just now.`);
  }
  return out;
}

// ── A signing ────────────────────────────────────────────────────────────────────

/** A "no longer available" held on Today with no address, waiting for one (its args carry who it is for and which signing). */
type Letdown = { dealId: number; winnerId: number; listingKey: string; company: string };

/**
 * THE SPACE IS TAKEN: everything that follows a company's signing on a listing, after the deal and the others on the listing
 * were closed (`lost`: the companies' deals the signing closed). Lines for the reply; a step that could not be done is said.
 */
export async function signedEffects(businessId: number, d: DealRec, lost: DealRec[], said_: string): Promise<string[]> {
  if (!isListingKind(d.kind)) return [];
  const { enquirerIsCompany, leaseVacancyTo, releaseOthersOn, vacancyLabel } = await vacancies();
  const biz = await bizOf(businessId);
  const today = dayIn(Date.now(), biz.timezone);
  const key = listingKey(d);
  const out: string[] = [];
  out.push(await offerRepliesWithdrawn(businessId, d));
  // A "no longer available" still waiting from an earlier signing that no longer stands is not true either.
  let earlier: HeldOnListing[] = [];
  let earlierRead = true;
  try { earlier = await heldOn(businessId, "taken", key); }
  catch (e) { earlierRead = false; failed("the no longer available messages could not be read")(e); out.push("The \"no longer available\" messages already waiting or sent on this space could not be read just now, so none was withdrawn and no new one was held."); }
  const on = await dealsOnListing(businessId, d);
  const signedNow = new Set(on.filter((x) => isWonStage(x.stage)).map((x) => x.id));
  for (const t of earlier.filter((x) => x.status === "pending" && x.dealId !== d.id && !signedNow.has(/* rule4-ok: an id that matches no record when none is kept, never said */ x.dealId ?? -1))) {
    out.push(await withdraw(businessId, t.id) ? "A \"no longer available\" message still waiting from an earlier signing on this space is withdrawn." : "A \"no longer available\" message from an earlier signing on this space could not be withdrawn just now and is still waiting for your yes.");
  }
  const people = await partiesOf(businessId, [d.id, ...lost.map((x) => x.id)]);
  const signer = companyOn(d, people);
  if (!signer.length) {
    out.push(resultLine({ vacancyNotClosed: { dealId: d.id, why: "no_tenant_or_buyer" } }, [{ job: "change_a_record", kind: "deal_party", ids: { dealId: d.id }, args: { op: "add" } }]));
    return out.filter(Boolean);
  }
  const winner = namesOf(signer);
  const isSigner = (name: string | null | undefined) => signer.some((p) => enquirerIsCompany(p.name, name));
  // The vacancy for the suite closes, saying who took it.
  const leased: OpenLeasing[] = [];
  try {
    const v = await vacanciesFor(businessId, d, true);
    if (v.unclear > 1) out.push(`This building has ${v.unclear} vacancies open and the deal names no suite, so none was closed: say which suite ${winner} took.`);
    if (v.elsewhere) out.push(`No open vacancy for ${d.suite?.trim() || "this suite"} is on this building (${v.elsewhere} other${v.elsewhere === 1 ? " is" : "s are"} open), so none was closed.`);
    for (const l of v.list) {
      const ok = await leaseVacancyTo(businessId, l, winner, d.id, today, (name) => isSigner(name)).then(() => true, () => false);
      out.push(ok ? `The vacancy for ${vacancyLabel(l)} is closed: ${how(d)} to ${winner}.` : `I could not close the vacancy for ${vacancyLabel(l)} just now; mark ${winner} signed on it.`);
      if (ok) leased.push(l);
    }
  } catch (e) { failed("the vacancies could not be read")(e); out.push("The vacancies on this building could not be read just now, so none was closed: the space may still show as available."); }
  // The company that signed a lease is the building's tenant now.
  out.push(...(await tenantAtSigning(businessId, d, signer[0], today, said_).catch((e) => { failed("the tenancy could not be written")(e); return [`I could not put ${winner} on file as the tenant of the building just now.`]; })));
  // The listing's list of what to collect closes.
  out.push(...(await intakesClosed(businessId, on.map((x) => x.id), d, today, said_).catch((e) => { failed("the intake could not be closed")(e); return ["The listing's list of what to collect could not be closed just now; it may still show on Today."]; })));
  // A "no longer available" to each company whose deal this signing closed: held for his yes, never sent.
  const listing = await listingNamed(businessId, d);
  const toldBefore = new Set(earlier.flatMap((t) => t.sentTo));
  const drafts: HeldDraft[] = [];
  const twice: string[] = [];
  const yours: string[] = [];
  const reachedOnVacancy = (company: PartyRec[]) => leased.some((l) => l.prospects.some((p) => p.stage !== "signed" && p.stage !== "lost" && (!!p.email || !!p.phone)
    && company.some((o) => enquirerIsCompany(o.name, p.name) || (!!p.company && enquirerIsCompany(o.name, p.company)))));
  for (const x of earlierRead ? lost : []) {
    const company = companyOn(x, people);
    if (!company.length) continue;
    const who = namesOf(company);
    const first = company.find((p) => p.email?.trim());
    const subject = `${listing.charAt(0).toUpperCase()}${listing.slice(1)} is no longer available`;
    if (first?.email) {
      const again = toldBefore.has(first.email.trim().toLowerCase());
      if (again) twice.push(who);
      drafts.push({
        id: randomUUID(), kind: "offer_reply", title: "No longer available", description: subject, channel: "email", to: first.email, subject,
        body: noLongerAvailable(biz.name, listing, first.name ?? who, again),
        recipients: [{ id: first.contactId, name: first.name ?? who, email: first.email }], held: true,
        rests: { dealId: x.id, stamp: "", winnerId: d.id }, ...(biz.email ? { replyTo: biz.email } : {}),
      });
      continue;
    }
    // A person of theirs on the vacancy who can be reached is told by the vacancy's own release: one message, not two.
    if (reachedOnVacancy(company)) continue;
    const body = noLongerAvailable(biz.name, listing, who, false);
    const letdown: Letdown = { dealId: x.id, winnerId: d.id, listingKey: key, company: who };
    const heldId = await saveHeldStep(businessId, {
      tool: "email_person", args: { to: "", toName: who, subject, body, toProblem: `No email is on file for ${who} yet, so this waits for their address.`, letdown },
      said: `The "no longer available" message to ${who}, from the signing on ${d.title}.`,
      why: `The "no longer available" message to ${who}; no email is on file for them yet`,
      shown: `To ${who} (no email on file yet). Subject: ${subject}. The whole email:\n${body}`,
      fromConversation: false,
    });
    yours.push(heldId != null
      ? `No email is on file for ${who}, so the "no longer available" message to them waits under Waiting for you on Today for their address; it does not go until one is on it.`
      : `No email is on file for ${who}, and the "no longer available" message to them could not be kept just now; nothing was drafted or sent.`);
    if (heldId != null) yours.push(resultLine({ held: { heldId, to: who, address: null } }, [{ job: "email_person", ids: { heldId } }]));
  }
  if (drafts.length) {
    const taskId = await insertHeldTask(businessId, {
      title: `No longer available: ${listing}`.slice(0, 512),
      description: `${listing} was ${how(d)}. A message to each company whose deal on it closed; none says who took it.`,
      recordKind: "taken", listingKey: key, dealId: d.id, dealTitle: d.title,
    }, drafts).catch((e) => { failed("the no longer available messages could not be kept")(e); return null; });
    out.push(taskId != null
      ? `A "no longer available" message to ${drafts.map((x) => x.recipients[0]?.name).join(" and ")} is drafted and held: nothing has been sent; ${drafts.length === 1 ? "it waits" : "they wait"} for your yes, here in chat or under Waiting for you on Today.`
      : "I could not keep the \"no longer available\" messages just now; nothing was drafted or sent.");
    if (taskId != null && twice.length) out.push(`${twice.join(" and ")} ${twice.length === 1 ? "was" : "were"} already sent this message at an earlier signing. If you never told them the space was back, there is no need to send it again.`);
  }
  out.push(...yours);
  // The others who enquired about the vacancy, released by the vacancy's own code (one written to above is not written twice).
  const written = (p: { name: string; company?: string; email?: string }) => drafts.some((x) => !!p.email && x.to.toLowerCase() === p.email.toLowerCase())
    || lost.some((x) => companyOn(x, people).some((o) => enquirerIsCompany(o.name, p.name) || (!!p.company && enquirerIsCompany(o.name, p.company))));
  for (const l of leased) {
    const lines = await releaseOthersOn({ id: biz.id, name: biz.name, email: biz.email, timezone: biz.timezone }, l, d.id, biz.timezone, Date.now(), {
      how: how(d), winner, withSigner: (p) => isSigner(p.name) || isSigner(p.company), toldByDeal: (p, hadShowing) => written(p) && !hadShowing,
    }).catch((e) => { failed("the others on the vacancy could not be released")(e); return [`I could not look at the others who enquired about ${vacancyLabel(l)} just now: check their showings and what is waiting for your yes to them.`]; });
    if (lines.length) out.push(`The others who enquired about ${vacancyLabel(l)} (nothing has been sent to any of them; each message waits for your yes):`, ...lines.map((x) => `- ${x}`));
  }
  return out.filter(Boolean);
}

/**
 * THE SIGNING FELL THROUGH (the won deal marked lost, or reopened): the vacancy opens again with the others who enquired, a
 * "no longer available" still waiting is withdrawn (one that went is said), the tenancy it put on file is closed as fallen
 * through, the listing's list opens again, the listing's own deal goes back to the stage it had, and the deals it closed
 * are named (none is reopened by itself). Lines for the reply.
 */
export async function signingFellThrough(businessId: number, d: DealRec, said_: string): Promise<string[]> {
  if (!isListingKind(d.kind)) return [];
  const { leasings, reopenOthersOn, unleaseVacancy, vacancyLabel } = await vacancies();
  const biz = await bizOf(businessId);
  const today = dayIn(Date.now(), biz.timezone);
  const key = listingKey(d);
  const out: string[] = [];
  const still = await signingOver(businessId, { ...d, stage: "lost" });
  if (still) return [`The space is still taken: **${still.title}** is closed as won on it, so its vacancy stays closed.`];
  try {
    const onBuilding = d.propertyId == null ? [] : (await leasings(businessId, true)).filter((l) => l.propertyId === d.propertyId);
    for (const l of onBuilding.filter((x) => x.closed)) {
      const twin = onBuilding.find((o) => !o.closed && unitKey(o.unit) === unitKey(l.unit));
      if (twin && l.prospects.some((p) => p.stage === "signed" && p.signedDealId === d.id)) { out.push(`The earlier vacancy for ${vacancyLabel(l)} stays closed: one is already open for it.`); continue; }
      const undone = await unleaseVacancy(businessId, l, d.id, today).catch(() => { out.push(`I could not open the vacancy for ${vacancyLabel(l)} again just now; it still reads as let.`); return false; });
      if (!undone) continue;
      out.push(`The vacancy for ${vacancyLabel(l)} is open again.`);
      const back = await reopenOthersOn({ id: biz.id, name: biz.name, email: biz.email, timezone: biz.timezone }, l, d.id, biz.timezone).catch(() => [`I could not look at the others who enquired about ${vacancyLabel(l)} just now: check what is waiting for your yes to them.`]);
      if (back.length) out.push(`The others who enquired about ${vacancyLabel(l)} (nothing was sent to any of them):`, ...back.map((x) => `- ${x}`));
    }
  } catch (e) { failed("the vacancies could not be read")(e); out.push("The vacancies on this building could not be read just now, so none was opened again."); }
  // A "no longer available" that never went is withdrawn; one that went is said.
  try {
    const mine = (await heldOn(businessId, "taken", key)).filter((t) => t.dealId === d.id);
    let n = 0;
    for (const t of mine.filter((x) => x.status === "pending")) {
      if (await withdraw(businessId, t.id)) n++;
      else out.push("A \"no longer available\" message from this signing could not be withdrawn just now and is still waiting for your yes.");
    }
    if (n) out.push(`The "no longer available" message${n === 1 ? "" : "s"} still waiting for your yes ${n === 1 ? "is" : "are"} withdrawn: ${n === 1 ? "it" : "they"} will not be sent.`);
    const told = Array.from(new Set(mine.flatMap((t) => t.sentTo)));
    if (told.length) out.push(`A "no longer available" message already went to ${told.join(" and ")}. They were told the space is gone: you will want to tell them it is back.`);
  } catch (e) { failed("the no longer available messages could not be read")(e); out.push("The \"no longer available\" messages from this signing could not be read just now, so none was withdrawn. Each one waiting is checked again when it is sent."); }
  // One held on Today with no address is withdrawn the same way.
  for (const w of (await letdownsWaiting(businessId)).filter((x) => x.letdown.winnerId === d.id)) {
    out.push(await closeHeldStep(w.id, "rejected", "Withdrawn: the signing fell through, so the space is not taken.")
      ? `The "no longer available" message to ${w.letdown.company} waiting on Today is withdrawn: it will not be sent.`
      : `The "no longer available" message to ${w.letdown.company} could not be withdrawn just now and is still waiting for your yes.`);
  }
  out.push(...(await tenantFellThrough(businessId, d, today, said_).catch((e) => { failed("the tenancy could not be closed")(e); return ["I could not close the tenancy that signing put on file just now."]; })));
  out.push(...(await intakesOpenedAgain(businessId, d, said_).catch((e) => { failed("the intake could not be opened")(e); return ["The listing's list of what to collect could not be opened again just now."]; })));
  // The listing's own deal, closed by that signing, goes back to the stage it had; the ties come off.
  const on = await dealsOnListing(businessId, { ...d, stage: "lost" });
  const own = await listingOwnDeal(businessId, on);
  if (own && own.id !== d.id && isWonStage(own.stage)) {
    const t = readTrack(own.stageTrack);
    if (t.letDealId === d.id) {
      const { writeDeal } = await import("./dealWrites");
      const was = t.closedFrom ? stageNow(own.kind, t.closedFrom) : null;
      // deal-open-ok: the stage word it had before signing, put back when the signing falls through
      const back = was && !isEndedStage(was) ? was : "marketing";
      const { letDealId: _l, ...rest } = t;
      await writeDeal(businessId, own, { stage: back, outcome: null }, "follows", { undo: "his", domain: true, columns: { closedAt: null, stageTrack: rest }, said: said_ });
      out.push(`The listing's own deal **${own.title}** is open again, at ${said(back)} as it was before the signing.`);
    }
  }
  // The deals that signing closed can take terms again; none is reopened by itself.
  const freed: DealRec[] = [];
  for (const x of on) {
    if (x.id === d.id || x.stage !== "lost") continue;
    const fresh = await dealRec(businessId, x.id);
    if (fresh && readTrack(fresh.stageTrack).lostToDealId === d.id) freed.push(fresh);
  }
  if (freed.length) out.push(`${freed.length === 1 ? "One deal was" : `${freed.length} deals were`} closed because of that signing and can take terms again: ${freed.map((x) => `**${x.title}**`).join("; ")}. None is reopened by itself: new terms on one, or op close with outcome reopen, reopen that one.`);
  return out.filter(Boolean);
}

/** The typed ties of a signing: the listing's own deal names the deal that let it (with the stage it had), that deal names the listing's own, and each deal it closed names it. */
export async function tieSigning(businessId: number, signer: DealRec, own: DealRec | null, lost: DealRec[], said_: string): Promise<void> {
  if (own) {
    const o = await dealRec(businessId, own.id);
    if (o) await trackWrite(businessId, o, { ...readTrack(o.stageTrack), letDealId: signer.id }, "follows", said_);
    const s = await dealRec(businessId, signer.id);
    if (s) await trackWrite(businessId, s, { ...readTrack(s.stageTrack), listingId: own.id }, "follows", said_);
  }
  for (const x of lost) {
    const f = await dealRec(businessId, x.id);
    if (f) await trackWrite(businessId, f, { ...readTrack(f.stageTrack), lostToDealId: signer.id }, "follows", said_);
  }
}

// ── Before a signing, and what a signing holds ───────────────────────────────────

/**
 * WHO SIGNED? (the old signing check): the listing's own deal, with no company on it, closed as won while its suite still has
 * a vacancy open: a signing closes the vacancy and the other deals in the name of the company that signed, so it is asked,
 * and nothing is changed. Null when nothing needs asking.
 */
export async function whoSignedAsk(businessId: number, d: DealRec): Promise<string | null> {
  if (!isListingKind(d.kind)) return null;
  const role = LISTING_ROLES[d.kind as keyof typeof LISTING_ROLES].other;
  if (companyOn(d, await partiesOf(businessId, [d.id])).length) return null;
  const v = await vacanciesFor(businessId, d, true);
  if (!v.list.length && !v.unclear) return null;
  return `Who signed? **${d.title}** has no ${role} on it, and a signing closes the space's vacancy in their name. Nothing was changed.\n${resultLine({ listingsOwnDeal: { dealId: d.id, missing: role } }, [{ job: "change_a_record", kind: "deal", args: { op: "close", outcome: "won" } }, { job: "change_a_record", kind: "deal", args: { op: "open_listing" } }, { job: "change_a_record", kind: "deal_party", ids: { dealId: d.id }, args: { op: "add" } }])}`;
}

/** The deals a signing closed on its listing (each names it by its typed tie, lostToDealId), archived ones too. */
export async function closedBySigning(businessId: number, d: DealRec): Promise<DealRec[]> {
  if (!isListingKind(d.kind) || d.propertyId == null) return [];
  const rows = await rowsOf<typeof deals.$inferSelect>(LISTING, businessId, { kind: [d.kind], propertyId: [d.propertyId] });
  // The typed tie is the deal's own column (lostToDealId; step 6).
  return withTracks(businessId, rows.filter((x) => x.id !== d.id && x.stage === "lost" && x.lostToDealId === d.id));
}

/**
 * A SIGNING HOLDS THE DEAL'S KIND AND ITS BUILDING (the old kindChangeBlocked and buildingChangeBlocked): a deal a signing
 * stands over, or the signing itself while deals it closed are on its listing, is not moved to another kind or building
 * (else the signing would no longer stand over the deals it closed, and one could be signed again). The words, or null.
 */
export async function signingHolds(businessId: number, d: DealRec, notDone: string): Promise<string | null> {
  if (!isListingKind(d.kind)) return null;
  if (!isWonStage(d.stage)) {
    const over = await signingOver(businessId, d);
    return over ? `**${d.title}** is on a listing signed with **${over.title}**, which stands over it. ${notDone} while that signing stands: if it fell through, mark **${over.title}** lost first. Nothing was changed.` : null;
  }
  const under = await closedBySigning(businessId, d);
  if (!under.length) return null;
  return `**${d.title}** is the signing on its listing, and ${under.length === 1 ? "one other deal" : `${under.length} other deals`} on it ${under.length === 1 ? "was" : "were"} closed by it: ${under.map((x) => `**${x.title}**${x.outcome === "withdrawn" || x.deletedAt ? " (archived)" : ""}`).join("; ")}. ${notDone} while it stands: if the signing fell through, mark it lost first. Nothing was changed.`;
}

// ── The "no longer available" message held with no address ──────────────────────

/** The "no longer available" messages waiting on Today that a signing held with no address (one may have had it added since). */
async function letdownsWaiting(businessId: number): Promise<Array<{ id: number; step: HeldStep; letdown: Letdown }>> {
  const rows = await (await db()).select().from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval"))).orderBy(desc(aiTasks.id));
  return rows.flatMap((r) => {
    const step = heldStepOf(r.payload);
    const letdown = step?.tool === "email_person" ? (step.args.letdown as Letdown | undefined) : undefined;
    return step && letdown?.company ? [{ id: r.id, step, letdown }] : [];
  });
}

const letdownShown = (who: string, address: string | null, subject: string, body: string) =>
  `To ${address ? `${who} (${address})` : `${who} (no email on file yet)`}. Subject: ${subject}. The whole email:\n${body}`;

/**
 * AN EMAIL TO A COMPANY A SIGNING ALREADY HOLDS A "NO LONGER AVAILABLE" MESSAGE FOR (the old signing's hold check): with
 * heldId naming the one waiting with no address and an address given, the address goes on it, its words unchanged, and
 * nothing new is held; any other email to that address, or to a company whose message waits for its address, is refused,
 * naming the held one. Null when nothing a signing holds is in the way.
 */
async function letdownAlreadyHeld(businessId: number, args: Record<string, unknown>): Promise<string | null> {
  const waiting = await letdownsWaiting(businessId);
  const wanted = Number(String(args.heldId ?? "").trim().split("#").join(""));
  const to = String(args.to ?? "").trim();
  const addressOf = (x: { step: HeldStep }) => String(x.step.args.to ?? "").trim().toLowerCase();
  const w = waiting.find((x) => x.id === wanted) ?? waiting.find((x) => !!to && addressOf(x) === to.toLowerCase());
  if (w) {
    const who = w.letdown.company;
    if (addressOf(w)) return `A "no longer available" message to ${who} is already held, with their address on it, so no second one was drafted.\n${resultLine({ held: { heldId: w.id, to: who, address: true } }, [{ job: "approve_send", ids: { heldId: w.id } }])}`;
    if (w.id === wanted && to && !String(args.toProblem ?? "").trim()) {
      const subject = String(w.step.args.subject ?? "");
      const body = String(w.step.args.body ?? "");
      const { toProblem: _gone, ...rest } = w.step.args;
      const step: HeldStep = { ...w.step, args: { ...rest, to, toName: who }, shown: letdownShown(who, to, subject, body), heldAt: new Date().toISOString() } as HeldStep;
      await (await db()).update(aiTasks).set({ payload: { heldStep: step }, description: `${step.shown}. The "no longer available" message to ${who}. Held for your yes; nothing has run.` } as never)
        .where(and(eq(aiTasks.id, w.id), eq(aiTasks.businessId, businessId)));
      return `The address ${to} is now on the "no longer available" message to ${who}, its words unchanged. It still waits for your yes under Waiting for you on Today; nothing was sent and no second message was drafted.`;
    }
    const why = w.id === wanted ? String(args.toProblem ?? "").trim() || `No address was given for ${who}.` : `A "no longer available" message to ${who} is already held, waiting for their email address, so no second one was drafted.`;
    return `${why}\n${resultLine({ held: { heldId: w.id, to: who, address: null } }, [{ job: "email_person", ids: { heldId: w.id } }])}`;
  }
  if (!to) return null;
  const rows = ((await getTasksOfKind(businessId, "taken")) as unknown as Array<{ id: number; status: string }>).filter((t) => t.status === "pending");
  const held = byTask(await heldRowsOf(businessId, { taskIds: rows.map((t) => t.id), status: ["held"] }));
  for (const t of rows.sort((a, b) => b.id - a.id)) {
    const x = waitingOf(held.get(t.id)).find((y) => y.to.trim().toLowerCase() === to.toLowerCase());
    if (!x) continue;
    const who = x.recipients[0]?.name ?? x.to;
    return `A "no longer available" message to ${who} is already drafted and held, so no second one was drafted.\n${resultLine({ held: { heldId: t.id, to: who } }, [{ job: "approve_send", ids: { heldId: t.id } }])}`;
  }
  return null;
}
registerHoldRefusal("email_person", (businessId, args) => letdownAlreadyHeld(businessId, args), "letdown");
