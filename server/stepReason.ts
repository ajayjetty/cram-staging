/**
 * A NEXT STEP'S REASON, FROM WHAT IS STORED (L143, the owner 10-24: a button read "Send Maya the confirmation, she still has the old
 * Tuesday time", and the Tuesday confirmation had been held and withdrawn, never sent: Maya had no time at all). Claude names the record
 * a step is about, typed (`on`: its kind and #id); the line under the button is the record as it is on file (its stated facts, through
 * the one display path) and every message held for it, each with where it stands (held, sent, withdrawn, replaced) and its day. Claude's
 * own words never make this line; no word of Claude's is read here. A record not on file gives no line.
 */
import type { EntityContract } from "./entities/defineEntity";
import * as STEP_ACTIONS_REF from "./stepActions";

type Held = { id: number; status: string; heldAt: Date | string; sentAt: Date | string | null; title: string | null; kind: string | null; appointmentStartsAt: Date | string | null; appointmentWhich: string | null };

/** Where a held message stands, in his words, by its typed status. Pure. */
export const HELD_STATE_SAID: Record<string, string> = { held: "waiting for your yes", sent: "sent", withdrawn: "withdrawn, never sent", superseded: "replaced by a newer one, never sent" };

/** The messages held for a record, one clause each, newest first; none: "nothing sent yet" when the record says nothing went either. Pure. */
export function sendsSaid(held: Held[], daySaid: (at: Date | string) => string | null): string[] {
  return held.slice().sort((a, b) => new Date(b.heldAt).getTime() - new Date(a.heldAt).getTime()).map((h) => {
    // An appointment's message by its typed kind and the time it named (confirmation, reminder); any other by its title.
    const what = h.appointmentWhich && h.appointmentStartsAt ? `${h.appointmentWhich} for ${daySaid(h.appointmentStartsAt) ?? "a time"}` : (h.title ?? "").trim() || "a message";
    const forTime = "";
    const when = h.status === "sent" && h.sentAt ? ` ${daySaid(h.sentAt) ?? ""}`.trimEnd() : ` (held ${daySaid(h.heldAt) ?? ""})`.replace(" ()", "");
    return `${what}${forTime}: ${HELD_STATE_SAID[h.status] ?? h.status}${when}`;
  });
}

/** The line: the record as stored, then its messages; nothing sent to it at all is said when no message went and the record has none. Pure. */
export function reasonLine(recordLine: string, sends: string[], nothingWent: boolean): string {
  return [recordLine, ...sends, ...(nothingWent ? ["nothing sent yet"] : [])].filter((x) => x.trim()).join(" · ");
}

/** The reason line for a step about one record (its kind and #id), from what is on file; "" when the record is not found. */

/** A step's line in its parts: the record's values, the newest held message's clause and that message's #id (R1 P1 7). */
export type ReasonParts = { values: string[]; state: string[]; heldId: number | null };
/** The line from its parts; `heldShown`: that held message is already on an earlier row, so this row says only its record. Pure. */
export function reasonOf(r: ReasonParts, heldShown: boolean): string {
  const values = r.values;
  const state = heldShown ? [] : r.state;
  return [...values.slice(0, 2 - state.length), ...state].join(" · ");
}
/**
 * ONE ROW PER HELD MESSAGE (R1 P1 7, the owner 11-04: one held email listed twice under Next): the lines of a list of steps, in order, each
 * held message's clause on the first row that names it only, by its #id. Pure.
 */
/** A step's parts for its own action: where a message stands is said only on a message's row (R1 round 3 item 4: "Move <name>" read
 *  "nothing sent yet"). Pure. */
export function forAction(r: ReasonParts | null, action: string | undefined): ReasonParts | null {
  if (!r) return r;
  const { STEP_ACTIONS } = STEP_ACTIONS_REF;
  return action && STEP_ACTIONS[action]?.message ? r : { ...r, state: [], heldId: null };
}
export function reasonsOnce(parts: Array<ReasonParts | null>): string[] {
  const shown = new Set<number>();
  return parts.map((r) => {
    if (!r) return "";
    const seen = r.heldId != null && shown.has(r.heldId);
    if (r.heldId != null) shown.add(r.heldId);
    return reasonOf(r, seen);
  });
}

/** The parts of the reason line for a step about one record (its kind and #id), from what is on file; null when the record is not found. */
export async function stepReason(businessId: number, on: { type: string; id: number }): Promise<ReasonParts | null> {
  // THE ACCOUNT'S OWN ZONE, READ HERE (R1 P1 6, the owner 11-04: "held ... 10:14 PM" at 2:14 PM): never left to a caller to pass.
  const tz = await (await import("./zone")).zoneOfId(businessId);
  const { allEntities } = await import("./entities/registry");
  const reg = await allEntities();
  const c = reg.get(on.type) as EntityContract | undefined;
  if (!c) return null;
  const { shownOf } = await import("./entities/displayLinks");
  const { momentSaid } = await import("./entities/display");
  const shown = await shownOf(businessId, c, on.id, tz);
  if (!shown) return null;
  // The messages held for it, by the typed link each keeps (an appointment's, a deal's, a document's), through the held message's contract.
  const { heldSends } = await import("../drizzle/schema");
  const col = on.type === "appointment" ? heldSends.appointmentId : on.type === "deal" ? heldSends.dealId : on.type === "document" ? heldSends.documentId : null;
  let held: Held[] = [];
  if (col) {
    const { HELD_SEND } = await import("./entities/horizontal/heldSend");
    const { rowsOf } = await import("./entities/store");
    const { eq } = await import("drizzle-orm");
    held = await rowsOf<Held>(HELD_SEND as never, businessId, {}, { where: [eq(col, on.id)] });
  }
  const day = (at: Date | string) => momentSaid(at, tz, { time: true });
  // Nothing went: no message held for it was sent, and (an appointment) the record keeps no confirmation sent and no time told.
  const { storeOf } = await import("./entities/store");
  const f = ((await storeOf(c).get(businessId, on.id)) as { facts?: Record<string, unknown> } | null)?.facts ?? {};
  const recordSaysSent = on.type === "appointment" && (f.confirmationSentAt != null || f.toldStartsAt != null);
  const nothingWent = (on.type === "appointment" || held.length > 0) && !held.some((h) => h.status === "sent") && !recordSaysSent;
  // AT MOST TWO FACTS, IN PLAIN WORDS (L151, the owner 10-25: "space size: · kind of deal: · stage: · building: · suite: · listing:"): the
  // record's own card values (or its stated values), never a field's name, and where a message was held for it, that message's state.
  // A record with no card values gives only the stated values that say themselves (their label is "": a name, an address), never a bare
  // value whose meaning is its label (the owner's LOI test 10-26: "Email <client> · 0 · yes"); none, no values at all.
  const values = (shown.card?.length ? shown.card.map((x) => x.text) : shown.stated.filter((s) => !s.label).map((s) => s.value)).map((v) => String(v ?? "").trim()).filter(Boolean);
  const sends = sendsSaid(held, day);
  const state = sends.length ? [sends[0]] : nothingWent ? ["nothing sent yet"] : [];
  const newest = held.slice().sort((x, y) => new Date(y.heldAt).getTime() - new Date(x.heldAt).getTime())[0];
  return { values, state, heldId: sends.length && newest ? newest.id : null };
}
