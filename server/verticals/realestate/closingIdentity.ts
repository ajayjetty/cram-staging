/**
 * THE CLOSING IDENTITY RULE, THE ONE FUNCTION (identity.ts; RC1, the owner 10-23): a closing is its deal. One open closing per deal; a
 * second is never started beside it (an ended one is kept, and a new one may start after it). Its steps are its own rows, each step's
 * person by their contact's #id (closingSteps.whoContactId). Asked by the one path that starts a closing (closingOps.ts start).
 * Pure: no database here; the caller passes the closings it read.
 */

/** The deal's open closing on file, by the rule; none when there is none. Pure. */
export function openClosingOf<T extends { dealId: number; closed: boolean }>(closings: T[], dealId: number): T | null {
  return closings.find((c) => !c.closed && c.dealId === dealId) ?? null;
}
