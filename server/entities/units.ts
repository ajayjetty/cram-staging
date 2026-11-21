/**
 * A FIGURE IN THE FIELD'S UNIT, BY A TYPED TABLE OF UNITS (gap 3, the owner's yes 10-21: only a rent converted by its unit; every
 * other figure kept its bare number and took the field's unit, so a height printed in metres would have been kept as feet, and
 * "11 ft 4 in" was no figure at all).
 *
 * Each unit by its one name (the snake_case names fields carry: ft, inches, sq_ft, amps), with what it measures and its size in
 * that measure's base. A figure converts between two units of one measure; amps and kVA convert only with the volts and the phase
 * the value was given at (three phase: kVA = volts x amps x 1.732 / 1000). Which unit a printed value is in is Claude's to say (the
 * read's label: reportSpaces.ts); this converts the figure it was given. A unit not in the table converts only to itself; anything
 * else is said as not converted, never stored as if it were the field's unit. Pure.
 */

type Measure = "length" | "area" | "volume" | "weight" | "load" | "current" | "apparent_power" | "power" | "voltage" | "time_days" | "time_months" | "count";

/** Each unit: what it measures, and its size in that measure's base unit (metre, square metre, litre, kilogram, kg per square metre, amp, volt-ampere, watt, volt, day, month, one). */
export const UNIT_TABLE: Readonly<Record<string, { measure: Measure; base: number }>> = {
  // Length (base: metre).
  m: { measure: "length", base: 1 }, cm: { measure: "length", base: 0.01 }, mm: { measure: "length", base: 0.001 }, km: { measure: "length", base: 1000 },
  ft: { measure: "length", base: 0.3048 }, inches: { measure: "length", base: 0.0254 }, yards: { measure: "length", base: 0.9144 }, miles: { measure: "length", base: 1609.344 },
  // Area (base: square metre).
  sq_m: { measure: "area", base: 1 }, sq_ft: { measure: "area", base: 0.09290304 }, sq_yd: { measure: "area", base: 0.83612736 },
  acres: { measure: "area", base: 4046.8564224 }, hectares: { measure: "area", base: 10000 },
  // Volume (base: litre).
  liters: { measure: "volume", base: 1 }, gallons: { measure: "volume", base: 3.785411784 }, cubic_ft: { measure: "volume", base: 28.316846592 }, cubic_m: { measure: "volume", base: 1000 },
  // Weight (base: kilogram).
  kg: { measure: "weight", base: 1 }, lbs: { measure: "weight", base: 0.45359237 }, tons: { measure: "weight", base: 907.18474 }, tonnes: { measure: "weight", base: 1000 },
  // Floor load (base: kilogram per square metre).
  kg_per_sq_m: { measure: "load", base: 1 }, pounds_per_sq_ft: { measure: "load", base: 4.882427636 }, kn_per_sq_m: { measure: "load", base: 101.9716213 },
  // Electrical: current, apparent power, real power, voltage.
  amps: { measure: "current", base: 1 },
  va: { measure: "apparent_power", base: 1 }, kva: { measure: "apparent_power", base: 1000 }, mva: { measure: "apparent_power", base: 1_000_000 },
  watts: { measure: "power", base: 1 }, kilowatts: { measure: "power", base: 1000 }, megawatts: { measure: "power", base: 1_000_000 }, horsepower: { measure: "power", base: 745.699872 },
  volts: { measure: "voltage", base: 1 }, kilovolts: { measure: "voltage", base: 1000 },
  // Time, as two measures: days and weeks; months and years (a month is no fixed number of days).
  days: { measure: "time_days", base: 1 }, weeks: { measure: "time_days", base: 7 }, months: { measure: "time_months", base: 1 }, years: { measure: "time_months", base: 12 },
  count: { measure: "count", base: 1 },
};

/** The units a figure may be printed in, said for Claude (the read's instruction). */
export const UNIT_NAMES: readonly string[] = Object.keys(UNIT_TABLE);

/** What the value was given at, for a conversion between amps and kVA: its volts, and its phase. */
export type PowerGiven = { volts?: number | null; phase?: "single" | "three" | null };

const round = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * A FIGURE FROM ONE UNIT TO ANOTHER: the same unit as it is; two units of one measure by their sizes; amps and kVA by the volts and
 * the phase given. Anything else: why not, in plain words, and no figure. Pure.
 */
export function convertUnit(value: number, from: string, to: string, given: PowerGiven = {}): { value: number } | { why: string } {
  if (from === to) return { value };
  const a = UNIT_TABLE[from], b = UNIT_TABLE[to];
  if (!a) return { why: `"${from}" is no unit our table converts` };
  if (!b) return { why: `the field's unit "${to}" is no unit our table converts to` };
  if (a.measure === b.measure) return { value: round((value * a.base) / b.base) };
  const elec = new Set<Measure>(["current", "apparent_power"]);
  if (elec.has(a.measure) && elec.has(b.measure)) {
    if (!given.volts || !given.phase) return { why: `${from} to ${to} needs the volts and the phase it was given at` };
    const k = given.phase === "three" ? Math.sqrt(3) : 1;
    // Volt-amperes = volts x amps x (1.732 on three phase).
    return a.measure === "current"
      ? { value: round((value * given.volts * k) / b.base) }
      : { value: round((value * a.base) / (given.volts * k)) };
  }
  return { why: `${from} and ${to} measure different things` };
}

/** A figure printed in two or more parts ("11 ft 4 in", parts ["ft", "inches"]), each in its own unit, as one figure in `to`. Pure. */
export function convertParts(figures: number[], parts: readonly string[], to: string): { value: number } | { why: string } {
  if (figures.length !== parts.length) return { why: `it prints ${figures.length} figures for ${parts.length} parts` };
  let sum = 0;
  for (let i = 0; i < parts.length; i++) {
    const c = convertUnit(figures[i], parts[i], to);
    if ("why" in c) return c;
    sum += c.value;
  }
  return { value: round(sum) };
}
