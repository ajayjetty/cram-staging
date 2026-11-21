/**
 * THE DEALS THIS MESSAGE'S CALLS WORKED ON, WITHIN THE MESSAGE ONLY.
 *
 * Item 2.8 (one resolver + context, MASTER 11-03) deleted every carry this file held between messages: the list printed
 * ("seen"), the tour's stops ("stops"), the filter and the use words behind a ranking ("filter", "uses"), the last deal or
 * search written ("lastWrite"), and the deals of the last turn ("before", dealOfLastTurn). The one carry between messages is
 * the last list shown, kept with the conversation in shownListRows (turnPayload.ts addTurnPrinted) and read by
 * server/resolver.ts. The conversationState rows already stored under those keys are kept as they are and no longer read.
 *
 * What stays: the deals this message's tool calls were given, wrote on or were let through on, cleared when the next message
 * begins (turnBegins). Its readers are within the message: the next steps offered under the reply (workedThisTurn.ts), whose deal
 * a write lands on (whichDealWritten.ts), and the trade's call wrapper (capabilities/call.ts). By ids only; no word of his is read.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { convKey } from "../../conversationState";
import { inTurn } from "../../_core/turnPayload";

type Worked = { now: number[]; /** The deals this message's calls have WRITTEN on or opened. */ wrote: number[]; /** The deals a write of this message was let through on (throughThisTurn). */ through: number[]; /** Which message of this conversation this is, counted. */ turn: number; /** When this message began. */ began: number };
const workedOn = new Map<string, Worked>();

/**
 * ONE CALL OF ONE TOOL, WITH ITS OWN MARKS (the test lane's find, 10-10; the desk's rule): within one call, when the call wrote
 * terms or a paper on a deal, THAT deal is the one worked on, and a deal the call was only given as the way in does not count.
 * When the call wrote on no deal, the deal it was given is the one worked on. A call's marks are held until it ends; marks made
 * outside a live call (a draft finishing behind the chat, a screen's own save) are not the message's work and are not kept.
 */
type CallMarks = { given: number[]; wrote: number | null; done: boolean };
const callScope = new AsyncLocalStorage<CallMarks>();

function addWorked(businessId: number, dealId: number, wrote = false): void {
  const w = workedOn.get(convKey(businessId));
  if (!w) return;
  if (!w.now.includes(dealId)) w.now.push(dealId); // parse-only: a list of deal ids
  if (wrote && !w.wrote.includes(dealId)) w.wrote.push(dealId); // parse-only: a list of deal ids
}

/** Runs one tool call of the trade. When it ends: the deal it wrote on, else the deals it was given, are this message's. */
export async function inCall<T>(businessId: number, run: () => Promise<T>): Promise<{ out: T; wrote: number | null }> {
  const marks: CallMarks = { given: [], wrote: null, done: false };
  // A CALL'S WORK BELONGS TO THE MESSAGE IT BEGAN IN: a draft sent behind the conversation that ends in a later message is no
  // part of that message's work.
  const beganIn = /* rule4-ok: a sort key only, never said or stored */ workedOn.get(convKey(businessId))?.turn ?? 0;
  try {
    const out = await callScope.run(marks, run);
    return { out, wrote: marks.wrote };
  } finally {
    marks.done = true;
    const ids = marks.wrote != null ? [marks.wrote] : marks.given;
    if ((/* rule4-ok: a sort key only, never said or stored */ workedOn.get(convKey(businessId))?.turn ?? 0) === beganIn) for (const id of ids) addWorked(businessId, id, marks.wrote != null);
  }
}
const liveCall = (): CallMarks | null => { const c = callScope.getStore(); return c && !c.done ? c : null; };

/** A tool of this call was given this deal, or found it, by its id. */
export function workedOnDeal(businessId: number, dealId: number | null | undefined): void {
  void businessId;
  if (dealId == null || !Number.isInteger(dealId) || dealId <= 0) return;
  const c = liveCall();
  if (c && !c.given.includes(dealId)) c.given.push(dealId); // parse-only: a list of deal ids
}

/** A tool of this call has just written terms or a paper on this deal: the answer says which deal it was (whichDealWritten.ts). */
export function wroteOnDeal(businessId: number, dealId: number | null | undefined): void {
  void businessId;
  if (dealId == null || !Number.isInteger(dealId) || dealId <= 0) return;
  const c = liveCall();
  if (c) c.wrote = dealId;
}

/**
 * A DOOR OF THE CHAT'S OWN ACTED ON THIS DEAL, OUTSIDE A CALL OF THE TRADE'S (a yes or a no on a held change, a change the shared
 * change tool applied, an undo): inside a call of the trade's it is that call's mark; inside a chat message it is the message's,
 * at once; outside any message (a screen's own save, a job) nothing is kept.
 */
export function turnActedOnDeal(businessId: number, dealId: number | null | undefined, wrote: boolean): void {
  if (dealId == null || !Number.isInteger(dealId) || dealId <= 0) return;
  if (liveCall()) { if (wrote) wroteOnDeal(businessId, dealId); else workedOnDeal(businessId, dealId); return; }
  if (inTurn()) addWorked(businessId, dealId, wrote);
}

/**
 * A call on this deal was refused before anything was read or written for it: this call did not work on it. Never for a deal
 * this message has already written on or been let through on: a write that happened is not undone by a later refusal.
 */
export function notWorkedOnDeal(businessId: number, dealId: number): void {
  const w = workedOn.get(convKey(businessId));
  const c = liveCall();
  if (c?.wrote === dealId || (w?.wrote ?? []).includes(dealId) || (w?.through ?? []).includes(dealId)) return; // parse-only: a list of deal ids
  if (c) c.given = c.given.filter((id) => id !== dealId);
  if (w) w.now = w.now.filter((id) => id !== dealId);
}

/** A new message begins: nothing the last one worked on is carried (item 2.8). Called once a message, where its note is built. */
export function turnBegins(businessId: number): void {
  const k = convKey(businessId);
  workedOn.set(k, { now: [], wrote: [], through: [], began: Date.now(), turn: (/* rule4-ok: a sort key only, never said or stored */ workedOn.get(k)?.turn ?? 0) + 1 });
}

/** The deals this message's own calls have already written on or opened, the call now running among them. */
export function dealsWrittenThisTurn(businessId: number): number[] {
  const wrote = workedOn.get(convKey(businessId))?.wrote ?? [];
  const c = liveCall();
  return c?.wrote != null && !wrote.includes(c.wrote) ? [...wrote, c.wrote] : wrote; // parse-only: a list of deal ids
}

/** Once a write on a deal has gone through in a message, later writes of the same message on that deal are not turned back. */
export function throughThisTurn(businessId: number, dealId: number): void {
  const w = workedOn.get(convKey(businessId));
  if (w && !w.through.includes(dealId)) w.through.push(dealId); // parse-only: a list of deal ids
}

/** Every deal this message's calls worked on so far: given by id, written on, or let through on. */
export function dealsThisTurn(businessId: number): number[] {
  const w = workedOn.get(convKey(businessId));
  return Array.from(new Set([...(w?.now ?? []), ...(w?.wrote ?? []), ...(w?.through ?? [])]));
}

/** When this message began, or null with none begun. */
export function thisTurnBeganAt(businessId: number): number | null {
  return workedOn.get(convKey(businessId))?.began ?? null;
}

/** The deals a write of this message has been let through on. */
export function dealsThroughThisTurn(businessId: number): number[] {
  return workedOn.get(convKey(businessId))?.through ?? [];
}
