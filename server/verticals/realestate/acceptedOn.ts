/**
 * A ROUND'S OWN "ACCEPTED ON" DATE (Bug 433, the second half; the owner, 10-08: "ye add the column").
 *
 * A round carried one stamp, the moment it was typed in here, and every screen and tool said it as the day
 * the deal was agreed: a purchase agreement effective May 15 and entered on October 6 read "accepted Oct 6".
 * The day a round was entered now says so; this is the other half: the day the two sides accepted is kept on
 * the round itself (dealTerms.acceptedOn), set by Claude from the signed agreement or from his own words,
 * never worked out and never guessed. Where it is not known the round has none, and is said as entered only.
 *
 * The signatures' op record (entities/signaturesDoor.ts) takes the day he gives, and its description says so.
 */
import { forClaude } from "../../whichOne";

/**
 * The date Claude typed, as YYYY-MM-DD, or null when it is not one. Format parsing only: four digits, two,
 * two, and a day that exists on the calendar ("2026-02-30" is refused). Nothing is read from a sentence. Pure.
 */
export function readAcceptedOn(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/); // parse-only: the date's own format
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? m[0] : null;
}

/** The stored date as it is said: "May 15, 2026". A calendar day, so no time zone moves it. Pure. */
export function sayAccepted(iso: string | null | undefined): string {
  const ok = readAcceptedOn(iso);
  return ok ? new Date(`${ok}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
}

/** The stored date as the signatures list says it, the month in full: "October 3, 2026". Pure. */
export function sayAcceptedLong(iso: string | null | undefined): string {
  const ok = readAcceptedOn(iso);
  return ok ? new Date(`${ok}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
}

/** Put the date on one round of this business, through the round's store (G3.10). True when the round took it. */
export async function setAcceptedOn(businessId: number, roundId: number, iso: string): Promise<boolean> {
  return (await import("./dealTerms")).setRoundAcceptedOn(businessId, roundId, iso);
}
