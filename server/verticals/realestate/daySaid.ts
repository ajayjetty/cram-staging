import { asPeriod, periodSaid } from "../../entities/datePrecision";

/**
 * The day a page was made, as a person writes it: "October 10, 2026", never "2026-10-10" (the pictures of 10-10:
 * pages his client reads, a memorandum review and an opinion of value, carried the stored form of the date).
 * What is stored is unchanged; anything that is not a stored day is handed back as it came. Pure.
 */
export function daySaid(iso: string): string {
  // A period kept as said ("2029-02", FIX3) is said as said: "February 2029", never a day he did not give.
  const period = asPeriod(String(iso ?? "").trim());
  if (period && period.precision !== "day") return periodSaid(period.day, period.precision);
  const day = String(iso ?? "").slice(0, 10);
  const d = new Date(`${day}T12:00:00Z`);
  if (day.length !== 10 || Number.isNaN(d.getTime())) return String(iso ?? "");
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}
