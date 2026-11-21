/**
 * A LISTING'S SPECS, AS HE STATED THEM (the realtor's live turn #3742, 10-15: asking for a flyer he gave the space's
 * kind, 16 ft clear, one grade-level roll-up door, eight parking spaces, 200 amps 120/208V three-phase, one private
 * restroom, about 600 SF office and 2,600 SF warehouse; no write ran, so they were kept nowhere). Claude passes each as
 * a typed fact on the deal's update op (entities/listing.ts LISTING_SPEC_FACTS); each is its own typed column on the listing
 * deal (step 6, 10-19; they were one JSON value, deals.specs, until migration 0052). This says them back and the flyer
 * prints them. Nothing here reads his words for a figure.
 */
import { LISTING_SPEC_FACTS } from "./entities/listing";
import { resultLine } from "../../sendResult";
import { DOOR_KIND_WORDS, RESTROOM_KIND_WORDS } from "./listingSpecKinds";
import { DOOR_KINDS, type DoorKind } from "./entities/vocabularies";

export type CountOf = { count: number; kind?: string };
/** The specs as one shape, for saying them and for the phone (router.ts listingSpecs): assembled from the typed columns. */
export type ListingSpecs = {
  spaceType?: string; clearHeightFt?: number; doors?: CountOf[]; parkingSpaces?: number;
  power?: { amps?: number; volts?: number[]; phase?: string }; restrooms?: CountOf; officeSf?: number; warehouseSf?: number;
};

/** The column of each door kind's count on the listing deal (entities/listing.ts). */
const DOOR_COLUMN: Record<DoorKind, "spaceDoorsDockHigh" | "spaceDoorsGradeLevel" | "spaceDoorsDriveIn" | "spaceDoorsRail"> = {
  dock_high: "spaceDoorsDockHigh", grade_level: "spaceDoorsGradeLevel", drive_in: "spaceDoorsDriveIn", rail: "spaceDoorsRail",
};
/** The typed spec columns as a deal row (or a listing's projection facts, the same names) carries them. */
export type SpecColumns = {
  spaceType?: string | null; clearHeightFt?: number | null; spaceDoorsDockHigh?: number | null; spaceDoorsGradeLevel?: number | null;
  spaceDoorsDriveIn?: number | null; spaceDoorsRail?: number | null; spaceDoorsKindNotSaid?: number | null; parkingSpaces?: number | null;
  powerAmps?: number | null; powerVolts?: number[] | null; powerPhase?: string | null; restroomCount?: number | null; restroomKind?: string | null;
  officeSf?: number | null; warehouseSf?: number | null;
};

/** The specs kept on a listing deal, from its typed columns; {} when none are. Pure. */
export function dealSpecs(deal: SpecColumns | Record<string, unknown> | null | undefined): ListingSpecs {
  const d = (deal ?? {}) as SpecColumns;
  const n = (v: unknown): number | undefined => (v == null || v === "" ? undefined : Number(v));
  const out: ListingSpecs = {};
  if (d.spaceType) out.spaceType = d.spaceType;
  if (n(d.clearHeightFt)) out.clearHeightFt = n(d.clearHeightFt);
  const doors: CountOf[] = [];
  for (const k of DOOR_KINDS) { const c = n(d[DOOR_COLUMN[k]]); if (c) doors.push({ count: c, kind: k }); }
  if (n(d.spaceDoorsKindNotSaid)) doors.push({ count: n(d.spaceDoorsKindNotSaid)! });
  if (doors.length) out.doors = doors;
  if (n(d.parkingSpaces)) out.parkingSpaces = n(d.parkingSpaces);
  const power = { ...(n(d.powerAmps) ? { amps: n(d.powerAmps) } : {}), ...(d.powerVolts?.length ? { volts: d.powerVolts.map(Number) } : {}), ...(d.powerPhase ? { phase: d.powerPhase } : {}) };
  if (Object.keys(power).length) out.power = power;
  if (n(d.restroomCount)) out.restrooms = { count: n(d.restroomCount)!, ...(d.restroomKind ? { kind: d.restroomKind } : {}) };
  if (n(d.officeSf)) out.officeSf = n(d.officeSf);
  if (n(d.warehouseSf)) out.warehouseSf = n(d.warehouseSf);
  return out;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const sfOf = (n: number) => `${Math.round(n).toLocaleString("en-US")} SF`;

/** A kept kind in words, from its list. Pure. */
const kindWords = (words: Record<string, string>, k: string | undefined): string => (k ? (Object.prototype.hasOwnProperty.call(words, k) ? words[k] : k) : "");

/** Each spec said, figures first ("16 ft clear height", "1 grade-level door"). Pure. */
export function specLines(s: ListingSpecs): string[] {
  // The phase is one of its list (POWER_PHASES), said in words.
  const phase = s.power?.phase ? `${s.power.phase} phase` : "";
  const volts = s.power?.volts?.length ? `${s.power.volts.join("/")}V` : "";
  const power = s.power ? [s.power.amps ? `${s.power.amps} amps` : "", volts, phase].filter(Boolean).join(", ") : "";
  return [
    s.spaceType ? s.spaceType.charAt(0).toUpperCase() + s.spaceType.slice(1) : "",
    s.clearHeightFt ? `${s.clearHeightFt} ft clear height` : "",
    ...(s.doors ?? []).map((d) => { const k = kindWords(DOOR_KIND_WORDS, d.kind); return plural(d.count, `${k ? `${k} ` : ""}door`, `${k ? `${k} ` : ""}doors`); }),
    s.parkingSpaces ? plural(s.parkingSpaces, "parking space", "parking spaces") : "",
    power ? `Power: ${power}` : "",
    s.restrooms ? (() => { const k = kindWords(RESTROOM_KIND_WORDS, s.restrooms!.kind); return plural(s.restrooms!.count, `${k ? `${k} ` : ""}restroom`, `${k ? `${k} ` : ""}restrooms`); })() : "",
    s.officeSf ? `${sfOf(s.officeSf)} office` : "",
    s.warehouseSf ? `${sfOf(s.warehouseSf)} warehouse` : "",
  ].filter(Boolean);
}

/** For Claude, on a listing: the specs he states go in by the deal's update op, and the flyer prints them. */
/** Where a listing's specs are kept, as data (2.10): the deal's own spec facts (entities/listing.ts LISTING_SPEC_FACTS, the one list), and its update next. Pure. */
export const specsForClaude = (dealId: number): string => resultLine({ specFields: Object.keys(LISTING_SPEC_FACTS) }, [{ job: "change_a_record", kind: "deal", ids: { targetId: dealId }, args: { op: "update" } }]);
