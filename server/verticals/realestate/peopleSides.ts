/**
 * PEOPLE AND SIDES (Improvement 7, the owner; Next Phase - Planning Phase/
 * PLAN-improvement-7-people-and-sides.md).
 *
 * WHO SOMEONE IS. An email or a phone number decides: the contact that has it is the person,
 * whatever name was said. A name alone is only a name: one contact with it is them, several
 * are asked about, and one whose email or phone differs from what was said is asked about
 * ("the same Dana Okafor, or a different one?"). Nothing on file is overwritten by a guess.
 *
 * WHICH SIDE THEY ARE ON. A deal has our side (deals.side, set from its kind). A person on it
 * is "your client" (the role of our side; for management, the owner) or "the other side"
 * (the opposite role). A co-broker, attorney, lender or vendor is neither.
 *
 * BOTH SIDES. Two open deals on the same building, on opposite sides of the same
 * transaction (landlord and tenant, seller and buyer), put the firm on both sides of it:
 * dual agency, which needs both parties' written consent. It is found in code, said
 * wherever the deal is, and nothing on the deal is emailed until consent is recorded
 * (the deal's op consent writes the day on both deals).
 */

import { isNull } from "drizzle-orm";
import { deals } from "../../../drizzle/schema";
import { forClaude } from "../../whichOne";
import { dealOpen } from "./entities/deal";

// ── Who someone is ──────────────────────────────────────────────────────────────

export type Contact = { id: number; name: string; email?: string | null; phone?: string | null };

// ── Which side they are on ──────────────────────────────────────────────────────

export const OPPOSITE: Record<string, string> = { landlord: "tenant", tenant: "landlord", seller: "buyer", buyer: "seller" };

/** A person's side on a deal, from where the firm sits. Pure. */
export function partySide(dealSide: string | null | undefined, role: string): "your client" | "the other side" | null {
  if (!dealSide) return null;
  const ours = dealSide === "manager" ? "landlord" : dealSide;
  if (role === ours) return "your client";
  if (OPPOSITE[ours] === role) return "the other side";
  return null;
}

// ── Both sides ──────────────────────────────────────────────────────────────────

type DealRow = { id: number; title: string; side: string | null; propertyId: number | null; kind: string | null; stage: string; consentedOn?: string | null; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; };
const OPEN = (d: DealRow) => dealOpen(d);

/** The open deal that puts the firm on the other side of this one's building, if any. Pure. */
function otherSideDeal(deal: DealRow, all: DealRow[]): DealRow | null {
  if (!deal.propertyId || !deal.side || !OPEN(deal)) return null;
  const opposite = OPPOSITE[deal.side];
  if (!opposite) return null;
  return all.find((d) => d.id !== deal.id && d.propertyId === deal.propertyId && d.side === opposite && OPEN(d)) ?? null;
}

/**
 * BOTH PARTIES' CONSENT IS A TYPED DAY ON THE DEAL (g9a, rule 14, 10-17): deals.consentedOn, written on both deals by
 * the deal's op consent and read from there. It was a line in the deal's notes, read back by its words, and editing the notes
 * could lose it. The day as he reads it ("October 16, 2026"), or null when none is recorded. Pure.
 */
function consentSaid(consentedOn: string | null | undefined): string | null {
  if (!consentedOn) return null;
  return new Date(`${consentedOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

type BothSides = { other: { id: number; title: string; side: string }; consented: string | null };

/**
 * Whether this deal puts the firm on both sides, with the other deal and any consent on file.
 * ALWAYS STRICT (the desk, 10-10; G8 10-17): a failed read once came back as "not on both sides" and no caller's
 * own catch ever heard of it. No database, or a read that fails, is thrown; every caller handles it.
 */
export async function bothSidesFor(businessId: number, dealId: number): Promise<BothSides | null> {
  // Every deal not deleted, through the deals' contracts (the chat's read).
  const { dealRowsOf } = await import("./deals");
  // deal-open-ok: deleted rows left out of the read; which are open is dealOpen's (OPEN above)
  const all = (await dealRowsOf(businessId, {}, [isNull(deals.deletedAt)])).sort((a, b) => a.id - b.id);
  const deal = all.find((d) => d.id === dealId);
  if (!deal) return null;
  const other = otherSideDeal(deal as DealRow, all as DealRow[]);
  if (!other) return null;
  return { other: { id: other.id, title: other.title, side: other.side ?? "" }, consented: consentSaid(deal.consentedOn) ?? consentSaid(other.consentedOn) };
}

/** What is said wherever the deal is. Pure. */
export function bothSidesLine(dealTitle: string, dealSide: string, b: BothSides): string {
  const both = `You represent the ${dealSide} on ${dealTitle} and the ${b.other.side} on ${b.other.title}, the same building`;
  return b.consented
    ? `**Both sides:** ${both}; both parties' consent is recorded (${b.consented}).`
    : `**Both sides:** ${both}. That is dual agency: it needs both parties' written consent, and nothing on either deal is emailed until it is recorded.\n\n${forClaude(`change_record {"kind":"deal","targetId":<the #id of ${dealTitle}>,"op":"consent"} records it once he says both parties consented in writing.`)}`;
}
