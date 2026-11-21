/**
 * A LEASE'S RENT YEAR BY YEAR, WORKED OUT FROM ITS STORED STEPS (moved here from leaseTerms.ts, 10-18, so the tenancy's lease
 * view says it as the old lease read did; leaseTerms.ts and its letters import it from here). Pure arithmetic on the typed
 * steps (their days and figures); no words are read.
 */
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";

/** A rent step as the arithmetic reads it: its words, its day as said and typed, whether replaced, its typed figures. */
export type YearStep = { value: string; from: string; fromOn?: string; replacedBy?: string; figures?: { amount: number; per: "month" | "year"; yearlyRisePct?: number } };
/** The terms the arithmetic reads: the steps and the lease's typed end. */
export type YearTerms<S extends YearStep = YearStep> = { end?: { on?: string }; rentSteps?: S[] };
/** One lease year: its first day, its rent as figures or the step's words, and for a worked-out year the step and the rises. */
export type RentYear<S extends YearStep = YearStep> = { year: number; on: string; amount?: number; per?: "month" | "year"; words?: string; worked?: { from: S; rises: number; pct: number } };

/** Rent steps in the order of their typed days; a step with no day keeps its place at the end. */
export const byDay = <T extends { from: string; fromOn?: string }>(steps: T[]): T[] => [...steps].sort((a, b) => {
  const x = a.fromOn, y = b.fromOn;
  return x && y ? x.localeCompare(y) : x ? -1 : y ? 1 : 0;
});

/**
 * EACH LEASE YEAR'S RENT BY ARITHMETIC (the realtor's #3544: "the rent for each later year isn't on file, only the 3%
 * rule"). From the last step in force with typed figures and a yearly increase, a year at a time from its day until the
 * lease's end: the amount times one plus the increase, compounded, to the cent. Nothing is read from words; with no
 * figures, no increase, or a day or an end that cannot be read, nothing is worked out. Pure.
 */
export function rentByYear<S extends YearStep>(t: YearTerms<S>): string[] {
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return rentYears(t).map((y) => `year ${y.year} from ${leaseDaySaid(y.on)}: ${y.amount != null ? `${money(y.amount)}/${y.per}` : y.words}`);
}

/**
 * The same lease years as rentByYear, typed: each year's first day, its rent as stored figures or words, and, for a year
 * worked out from the yearly rise, the step it was worked from and how many rises on. Pure.
 */
export function rentYears<S extends YearStep>(t: YearTerms<S>): Array<RentYear<S>> {
  const step = [...(t.rentSteps ?? [])].filter((s) => !s.replacedBy && s.figures?.yearlyRisePct).pop();
  const from = step?.fromOn ?? null, end = t.end?.on ?? null;
  if (!step?.figures?.yearlyRisePct || !from || !end) return [];
  const { amount, per, yearlyRisePct } = step.figures;
  // THE STEPS IN FORCE BEFORE THE YEARLY RISE COME FIRST (the test lane on stable-38, 10-12: after an amendment moved the
  // increase to January 1, 2028, the schedule began there and the $7,800 from December 1, 2026 was gone). Each one,
  // in the order of its day, as its own figures say, or as its words say with none; the years then count on.
  const out: Array<RentYear<S>> = [];
  for (const s of byDay((t.rentSteps ?? []).filter((x) => !x.replacedBy && x !== step))) {
    const day = s.fromOn;
    if (!day || day >= from) continue;
    out.push({ year: out.length + 1, on: day, ...(s.figures?.amount ? { amount: s.figures.amount, per: s.figures.per } : { words: s.value }) });
  }
  const before = out.length;
  // A STEP STORED FOR A YEAR'S OWN DAY WINS OVER THE WORKED-OUT RISE (the test lane's retest, 10-15: an amendment's $4,300
  // from November 1, 2027 sat beside the worked $4,223.00 for the same day). By the two stored days; its figures, else its words.
  const later = (t.rentSteps ?? []).filter((x) => !x.replacedBy && x !== step);
  for (let n = 0; n < 50; n++) {
    const day = `${Number(from.slice(0, 4)) + n}${from.slice(4)}`;
    if (day > end) break;
    const own = n > 0 ? later.find((x) => x.fromOn === day) : undefined;
    if (own) { out.push({ year: before + n + 1, on: day, ...(own.figures?.amount ? { amount: own.figures.amount, per: own.figures.per } : { words: own.value }) }); continue; }
    const rent = Math.round(amount * Math.pow(1 + yearlyRisePct! / 100, n) * 100) / 100;
    out.push({ year: before + n + 1, on: day, amount: rent, per, ...(n > 0 ? { worked: { from: step, rises: n, pct: yearlyRisePct! } } : {}) });
  }
  return out;
}
