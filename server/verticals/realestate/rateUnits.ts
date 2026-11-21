import { namePossessive } from "../../../shared/possessive";
/**
 * A RATE A YEAR BESIDE A RATE A MONTH (Improvement 82), from Claude's figures (termFigures.ts; the
 * owner 10-05: no unit is read from a rate's words). Each figure carries its own unit, so each company's
 * rate is shown in both units when they differ. Nothing is converted silently. Pure.
 */
export type Unit = "year" | "month";

export type RatedRow = { dealId: number; who: string; rate: number; said: string; unit: Unit | null };

/** Two rates on one listing about ten times apart (eight or more), with a unit not known on either. Pure. */
export function needsUnit(rows: RatedRow[]): RatedRow[] {
  const known = rows.filter((r) => r.rate > 0);
  for (const a of known) {
    for (const b of known) {
      if (a === b || a.rate < b.rate * 8) continue;
      if (!a.unit || !b.unit) return [a, b];
    }
  }
  return [];
}

const money = (n: number) => `$${n.toFixed(2)}`;
// parse-only: possessive of a name ending in s
const poss = (who: string) => (/s$/i.test(who) ? `${who}'` : `${namePossessive(who)}`);

/** The lines under the side by side: a rate in another unit shown in both, or the one question. Pure. */
export function unitLines(rows: RatedRow[]): string[] {
  const ask = needsUnit(rows);
  if (ask.length) {
    const [hi, lo] = ask[0].rate >= ask[1].rate ? ask : [ask[1], ask[0]];
    return [
      `${poss(hi.who)} rate (${hi.said}) and ${poss(lo.who)} (${lo.said}) are about ${Math.round(hi.rate / lo.rate)} times apart: one may be a foot a year and the other a foot a month. Which is each? Say, for example, "${poss(hi.who)} rate is a year", and I will keep it on the deal.`,
    ];
  }
  const units = new Set(rows.filter((r) => r.unit).map((r) => r.unit));
  if (units.size < 2) return [];
  return [
    "Each rate in both units, so they can be compared:",
    ...rows.filter((r) => r.unit).map((r) => r.unit === "year"
      ? `- ${r.who}: ${money(r.rate)} a foot a year is ${money(r.rate / 12)} a foot a month`
      : `- ${r.who}: ${money(r.rate)} a foot a month is ${money(r.rate * 12)} a foot a year`),
  ];
}
