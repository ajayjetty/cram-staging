/**
 * THE ONE UNIT FUNCTION OF THE UPLOAD PIPELINE (UPLOAD-PLAN phase 2, the owner's approval 10-22): a rent to dollars per SF per
 * month, and a day to a date with its precision. Typed in, typed out: the unit and the precision come from Claude's hand-back
 * (handback.ts), never from reading the printed words (rule 4). Pure.
 */
import type { Precision, RentUnit } from "./handback";

/**
 * A rent as dollars per SF per month, from its figure and the unit it was quoted in; a whole space's rent by the space's size.
 * Null when it cannot be: no figure, or a whole space's rent with no size. Rounded to four places, as the listing keeps it.
 */
export function rentToSfMonth(value: number | null, unit: RentUnit | null, sf: number | null): number | null {
  if (value == null || unit == null) return null;
  const r = (x: number) => Math.round(x * 10000) / 10000;
  switch (unit) {
    case "usd_per_sf_per_month": return r(value);
    case "usd_per_sf_per_year": return r(value / 12);
    case "usd_per_month": return sf && sf > 0 ? r(value / sf) : null;
    case "usd_per_year": return sf && sf > 0 ? r(value / 12 / sf) : null;
  }
}

/**
 * A day with how exact it is: the day Claude gave (the first day of the month, quarter or year it names) with its precision;
 * "now" is the document's own day, exact to the day. Null when none is stated.
 */
export function dayOf(value: string | null, precision: Precision | null, documentDay: string): { day: string; precision: Precision } | null {
  if (value == null) return null;
  if (value === "now") return { day: documentDay, precision: "day" };
  return precision ? { day: value, precision } : null;
}

/** An operating charge as dollars per SF per month, from its figure and its unit (per SF a month or a year). Null with none. */
export function chargeToSfMonth(value: number | null, unit: "usd_per_sf_per_month" | "usd_per_sf_per_year" | null): number | null {
  return rentToSfMonth(value, unit, null);
}
