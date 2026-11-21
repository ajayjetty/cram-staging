/**
 * WHAT A TENANCY, A MOVE-IN AND A UNIT TURN SAY OF THEMSELVES, PURE (tenancies rebuilt on the descriptions, 10-18). The
 * words and the small rules every op and view of the tenancy kind, the move-in kind and the building kind shares: money and
 * days as he reads them, where a promise stands, what a balance is made of, the late charge he stated worked out, where a
 * lease ending stands, the checklist a kind of building starts from, the deposit as he gave it, a move-out's next step.
 * Nothing here reads or writes the database.
 */
import { RefusedWrite } from "../../../entities/store";
import { kindOf, moveInItems, turnItems } from "../propertyKinds";
import { sayUnit } from "../units";
import { namePossessive } from "../../../../shared/possessive";
import type { TenancyFacts } from "../tenancyFacts";
import type { MoveIn, MoveInItem, Deposit } from "../moveInStore";

export const DAY_MS = 86_400_000;
/** Whole dollars read as whole; a figure with cents keeps them. */
import { moneySaid as usd } from "../../../entities/display";
import { asPeriod, periodEnd, periodSaid, periodForm } from "../../../entities/datePrecision";
export { usd };
/** A day as he reads it: "October 18, 2026". */
/** A day as he reads it; a period kept as said ("2029-02", FIX3) as said ("February 2029"). Pure. */
export const sayDay = (iso: string) => { const p = asPeriod(String(iso ?? "").trim()); return p && p.precision !== "day" ? periodSaid(p.day, p.precision) : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); };
/** A day short: "Oct 18, 2026". */
export const sayDayShort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / DAY_MS);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const Cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A refusal in his words: nothing of the call is kept. */
export const refuse = (words: string): never => { throw new RefusedWrite(words); };

// ── Rent ─────────────────────────────────────────────────────────────────────────

/** A promise as it stands today: kept, not kept (its day passed with it still owed), or open. Pure. */
export function promiseState(p: { by: string; kept?: boolean }, today: string): "kept" | "not kept" | "open" {
  // A promise by a month is not kept only once the month is over (FIX3): compared through the period's last day.
  const by = asPeriod(p.by);
  return p.kept === true ? "kept" : p.kept === false ? "not kept" : (by ? periodEnd(by.day, by.precision) : p.by) < today ? "not kept" : "open";
}

const CHARGE_SAID: Record<string, string> = { rent: "base rent", nnn: "NNN", other: "other charges" };
export const chargeSaid = (kind: string) => CHARGE_SAID[kind] ?? kind;
/** A balance's charges, as said: "base rent $8,500 due October 1, 2026; NNN $1,200 due October 1, 2026". Pure. */
export function linesSaid(lines: Array<{ kind: string; amount: number; due?: string }>): string {
  return lines.map((l) => `${chargeSaid(l.kind)} ${usd(l.amount)}${l.due ? ` due ${sayDay(l.due)}` : ""}`).join("; ");
}

/**
 * THE LATE CHARGE HE STATED, WORKED OUT ON WHAT IS OWED: once the day after which it applies has passed in the month of the
 * earliest charge due, on the base rent, and on NNN only when he said it covers NNN; when he has not said, the NNN part is
 * named as not on file. Null with no stated charge, no charges, or before its day. Pure.
 */
export function lateChargeSaid(f: TenancyFacts, today: string): string | null {
  const lc = f.lateCharge, lines = f.balance?.lines;
  if (!lc || !lines?.length) return null;
  const first = lines.map((l) => l.due).filter((d): d is string => !!d).sort()[0];
  if (!first) return null;
  const from = `${first.slice(0, 8)}${String(lc.afterDay).padStart(2, "0")}`;
  if (today <= from) return null;
  const rent = lines.filter((l) => l.kind === "rent").reduce((t, l) => t + l.amount, 0);
  const nnn = lines.filter((l) => l.kind === "nnn").reduce((t, l) => t + l.amount, 0);
  const charge = Math.round((rent + (lc.onNnn ? nnn : 0)) * lc.percent) / 100;
  return `late charge ${usd(charge)} (${lc.percent}% of ${lc.onNnn ? "rent and NNN" : "base rent"}, as you stated it, not read from a lease)${nnn > 0 && lc.onNnn === undefined ? `; whether it also covers the NNN (${usd(nnn)}) is not on file: ask` : ""}`;
}

/** Where a lease ending stands, as stored: a notice on file first, then a renewal, else none started. Pure. */
export function endingStands(f: TenancyFacts, day: (iso: string) => string): string {
  if (f.moveOut) return `notice given${f.moveOut.moveOutOn ? `, out ${day(f.moveOut.moveOutOn)}` : ""}`;
  if (f.renewal) return f.renewal.status === "leaving" ? "not renewing, leaving" : `renewal ${f.renewal.status}`;
  return "no renewal started";
}

/** Whether a lease's renewal is still to be settled: none, signed with no new end, or an offer unanswered two weeks. Pure. */
export function renewalOpen(r: TenancyFacts["renewal"], today: string): boolean {
  if (!r) return true;
  if (r.status === "signed") return !r.newEndOn;
  if (r.status === "offered" || r.status === "countered") return daysBetween(r.at.slice(0, 10), today) >= 14;
  return false;
}

/** A tenant's bed, guarantor and certification days, as they read after the lease. Pure. */
export function kindFacts(f: { bed: string | null; guarantorName: string | null; guarantorContact: string | null; certifiedOn: string | null; recertifyBy: string | null }): string {
  const bits = [
    f.bed ? `bed ${f.bed}` : "",
    f.guarantorName ? `guarantor ${f.guarantorName}${f.guarantorContact ? ` (${f.guarantorContact})` : ""}` : "",
    f.certifiedOn ? `certified ${sayDay(f.certifiedOn)}` : "",
    f.recertifyBy ? `recertification due ${sayDay(f.recertifyBy)}` : "",
  ].filter(Boolean);
  return bits.length ? `, ${bits.join(", ")}` : "";
}

// ── The checklist of a move-in or a unit turn ────────────────────────────────────

/** The checklist's own names for the steps a turn acts on (propertyKinds.ts, turnItems), whole and lower case. */
export const WALKTHROUGH = ["move-out walkthrough done, with photos"];
export const KEYS_BACK = ["old tenant's keys returned", "old tenant's keys and access cards returned"];
export const ACCOUNTING = ["deposit accounting sent to the old tenant"];
export const LISTED = ["unit listed, or the next tenant confirmed", "space listed, or the next tenant confirmed"];

const key = (s: string) => s.trim().toLowerCase();
/** The item of the checklist named by one of our own fixed names. Pure. */
// parse-only: our own fixed checklist item names, whole
export const itemOf = (m: Pick<MoveIn, "items">, names: string[]): MoveInItem | undefined => m.items.find((i) => names.includes(key(i.name)));
export const leftOf = (m: Pick<MoveIn, "items">) => m.items.filter((i) => !i.done);
/** Where a turn is: "unit 4B at 1400 Harrison". */
export const placeOf = (m: Pick<MoveIn, "unit" | "propertyLabel">) => `${m.unit ? sayUnit(m.unit) : "the home"} at ${m.propertyLabel}`;
/** What a checklist is called: "Sam Lee's move-in", or "the turn of unit 4B". */
export const nameOfMove = (m: Pick<MoveIn, "turn" | "unit" | "tenant">) => (m.turn ? `the turn of ${m.unit ? sayUnit(m.unit) : "the home"}` : `${namePossessive(m.tenant)} move-in`);
export const whoOfMove = (m: Pick<MoveIn, "turn" | "unit" | "tenant">) => (m.turn ? `Turn of ${m.unit ? sayUnit(m.unit) : "the home"}` : m.tenant);
/** A turn that is a move-out: someone is leaving. */
export const isMoveOut = (m: MoveIn) => !!m.turn && (m.tenancyId != null || !!m.moveOutOn || !!m.noticeOn);

/** The checklist a kind of building starts from (a move-in or a unit turn), with his own items added and the ones he dropped left out. Pure. */
export function checklistFor(propertyType: string | null | undefined, add: string[] = [], drop: string[] = [], turn = false): MoveInItem[] {
  const { family } = kindOf(propertyType);
  const gone = new Set(drop.map(key));
  const names: string[] = [];
  for (const n of [...(turn ? turnItems(family) : moveInItems(family)), ...add.map((a) => a.trim()).filter(Boolean)]) {
    if (!gone.has(key(n)) && !names.some((x) => key(x) === key(n))) names.push(n);
  }
  return names.map((name) => ({ name, done: false }));
}

/** The checklist as he reads it: what is done, what is left. Pure. */
export function sayChecklist(m: Pick<MoveIn, "items">): string[] {
  return m.items.map((i) => `- ${i.done ? "done" : "to do"}: ${i.name}${i.note ? ` (${i.note})` : ""}`);
}

/** Who is leaving and when, in one line; empty for a turn with nobody on it. Pure. */
export function leavingLine(m: MoveIn): string {
  if (!m.tenant) return "";
  return `${m.tenant} is leaving${m.noticeOn ? `: notice ${sayDay(m.noticeOn)}` : ""}${m.moveOutOn ? `${m.noticeOn ? "," : ":"} out ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}` : ""}.`;
}

/** The deposit as he gave it, with the sum worked out each time (never stored): held, less what is kept, goes back. Pure. */
export function depositLines(d: Deposit | undefined): string[] {
  if (!d || (d.held == null && !d.none && !d.deductions?.length && !d.returnBy && !d.returned)) return [];
  const kept = Math.round((d.deductions ?? []).reduce((s, x) => s + x.amount, 0) * 100) / 100;
  const lines: string[] = [];
  if (d.none) {
    lines.push("No deposit was held, so nothing goes back.");
    if (d.deductions?.length) lines.push(`Kept: ${d.deductions.map((x) => `${usd(x.amount)} for ${x.why}`).join("; ")} (${usd(kept)} in all), not covered by a deposit.`);
    return lines;
  }
  lines.push(d.held != null ? `Deposit held: ${usd(d.held)}.` : "The deposit held is not on file yet.");
  if (d.deductions?.length) lines.push(`Kept: ${d.deductions.map((x) => `${usd(x.amount)} for ${x.why}`).join("; ")} (${usd(kept)} in all).`);
  if (d.held != null) {
    lines.push(kept > d.held
      ? `What is kept (${usd(kept)}) is more than the deposit held (${usd(d.held)}), so nothing goes back and ${usd(kept - d.held)} is not covered by it.`
      : `That leaves ${usd(d.held - kept)} to return${d.returnBy ? ` by ${sayDay(d.returnBy)}` : ""}.`);
  } else if (d.returnBy) lines.push(`It goes back by ${sayDay(d.returnBy)}.`);
  if (d.returned) lines.push(`Returned so far: ${usd(d.returned)}.`);
  if (!d.returnBy) lines.push("No return-by day is on file. It depends on the state and the lease, so it is yours to give; I do not work it out.");
  return lines;
}

/** No deposit, no return-by day: the day is moved aside (kept), never wiped. The day moved, or null. Changes `dep`. */
export function noReturnByWithoutDeposit(dep: Deposit): string | null {
  if (!dep.none || !dep.returnBy) return null;
  const was = dep.returnBy;
  dep.returnByBefore = was;
  delete dep.returnBy;
  return was;
}

/** The turn's row on Today, under its title: who is out and when, how much is left, where the deposit stands. Pure. */
export function turnSummary(m: MoveIn): string {
  const acct = itemOf(m, ACCOUNTING);
  const rest = leftOf(m).length;
  return [
    m.tenant ? `${m.tenant}${m.moveOutOn ? ` out ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}` : " leaving"}` : "",
    rest ? `${rest} of ${m.items.length} left` : "everything done",
    acct ? (acct.done ? "deposit accounting sent" : "deposit accounting not sent") : "",
  ].filter(Boolean).join("; ") + ".";
}

/** What a turn adds to its row in a list of move-ins: who is out and when. Pure. */
export function turnRowExtra(m: MoveIn): string {
  return m.turn && m.tenant ? `, ${m.tenant}${m.moveOutOn ? ` out ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}` : " leaving"}` : "";
}

/** A building's turns that have someone leaving, for its line in the portfolio. Pure. */
export function turningBit(openMoves: MoveIn[]): string {
  const turning = openMoves.filter((m) => m.turn && m.tenant);
  if (!turning.length) return "";
  return `turning: ${turning.map((m) => `${m.unit ? sayUnit(m.unit) : "the home"} (${m.tenant}${m.moveOutOn ? ` out ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}` : ""}, ${leftOf(m).length} left)`).join("; ")}`;
}

/**
 * THE NEXT STEP FOR A UNIT BEING TURNED, from its record, in the order a turn goes: the walkthrough, the keys, the deposit
 * accounting, the open repairs, the listing. Null when none is waiting. `needs` is what only his word moves on. Pure.
 */
export type MoveOutStep = { label: string; say: string; why: string; tool: string; needs: string | null };
export function moveOutStep(m: MoveIn, today: string, openRepairs = 0): MoveOutStep | null {
  const walk = itemOf(m, WALKTHROUGH), keys = itemOf(m, KEYS_BACK), acct = itemOf(m, ACCOUNTING), listed = itemOf(m, LISTED);
  const where = placeOf(m);
  if (walk && !walk.done) {
    return {
      label: "The move-out walkthrough", say: `The walkthrough at ${where} is done`, why: "the walkthrough is not marked done", tool: "change_record",
      needs: m.moveOutOn && m.moveOutOn > today ? `it is on or after ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}; what it finds goes on the checklist` : "the walkthrough is not marked done; what it found goes on the checklist",
    };
  }
  if (keys && !keys.done) return { label: "The keys", say: `The keys for ${where} are back`, why: "the keys are not back", tool: "change_record", needs: `the keys are not marked back${m.tenant ? `; ${m.tenant} stays a current tenant until then` : ""}` };
  if (acct && !acct.done) {
    return {
      label: "The deposit accounting", say: `The deposit accounting for ${where} has been sent`, why: "the deposit accounting is not sent", tool: "change_record",
      needs: m.deposit?.none ? "there was no deposit; the accounting is not marked sent or not needed"
        : m.deposit?.held != null ? `${m.deposit.returnBy ? `due back by ${sayDay(m.deposit.returnBy)}: ` : ""}it is not marked sent`
        : "the deposit held (or that there was none), what is kept and why, and the day it must go back by are not on file",
    };
  }
  if (openRepairs > 0) return { label: "Open repairs", say: `What repairs are open at ${m.propertyLabel}?`, why: `${openRepairs === 1 ? "a repair" : `${openRepairs} repairs`} from this turn still open`, tool: "query_records", needs: null };
  if (listed && !listed.done) return { label: `List ${m.unit ? sayUnit(m.unit) : "the unit"}`, say: `List ${where} for lease`, why: "it is not listed and no next tenant is confirmed", tool: "change_record", needs: null };
  return null;
}
