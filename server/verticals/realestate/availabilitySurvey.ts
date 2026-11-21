/**
 * The Availability Survey, deliverable #2, modelled on a design partner's real
 * document: "Properties for Lease, Presented by Sam Tarrow".
 *
 * A tenant-rep broker's highest-frequency client deliverable: every available space
 * matching a client's criteria, re-presented under the broker's brand. The data is
 * the broker's own (CoStar export, their listings), we never fetch it. Our job is
 * the part that eats the day: normalising, ordering, formatting, and writing the
 * cover note in their voice.
 *
 * Deliberately shares the deliverables engine with the offering memorandum: same
 * table, same share-link route, same voice profile, same "omit what we don't know"
 * rule. A new document type is a composer plus a renderer, nothing more.
 */
import { requirementRows, type ReadCriterion } from "./requirement";
import type { KindFigures, SurveyFigures, UnitRange } from "./documentFigures";
import { readingOfCopy } from "./entities/search";
import { createHash } from "node:crypto";
import { invokeLLM } from "../../_core/llm";
import { formatVoiceProfile, voiceProfileOf, type VoiceColumns } from "../../voiceProfile";
import { FAIR_HOUSING_RULES } from "../../fairHousing";

export type SurveySpace = {
  /** "1st Floor", "2nd Floor, Ste 203", as the broker writes it. */
  label: string;
  sfMin?: number | null;
  sfMax?: number | null;
  /** Free text so "$66.00 /SF/YR", "Negotiable" and "Upon Request" all survive. */
  rate?: string | null;
  /**
   * The rate as figures, per SF, with its unit, from the listing's own columns (Claude's map of the
   * export) or as Claude passed them; never read from `rate`'s words (the owner, 10-05).
   */
  rateMin?: number | null;
  rateMax?: number | null;
  rateUnit?: "month" | "year" | null;
  maxContiguousSf?: number | null;
  leaseType?: string | null;     // Relet, Sublet, New
  dateAvailable?: string | null; // "Now", "30 Days", "10/1/2026"
  serviceType?: string | null;   // Triple Net (NNN), Full Service…
  /** The basis the Services word quotes, as Claude named it at import (the listing's leaseBasis: NNN, Full Service...). */
  basis?: string | null;
  description?: string | null;
};

export type SurveyProperty = {
  address: string;
  status?: string | null;        // Active, Off Market
  propertyDescription?: string | null;
  notes?: string | null;
  /** Its id among his listings, when the survey was made from them: the tour and the page read it back by id. */
  listingId?: string | null;
  /** Its town as his listing states it: the cover note names only these towns (his live run, 10-05). */
  town?: string | null;
  /** The export its row was read from, so the tour, the page and the broker check read that row again. */
  sourceFile?: string | null;
  /** What it meets of the client's needs and its trade-offs, as code worked them out from typed values (shortlistLines.ts, 0185). */
  fits?: string[] | null;
  tradeOffs?: string[] | null;
  /** preferred or backup, as Claude typed it from his words (0199, BUILD-1031 W4). */
  shortlistRole?: "preferred" | "backup" | null;
  /** Whether a held showing of it was on file for the client when the survey was made; absent on a survey made before 0199. */
  toured?: boolean | null;
  /** The day of the report its availability is from, YYYY-MM-DD (the listing's sourceAsOf), read by code. */
  availableAsOf?: string | null;
  spaces: SurveySpace[];
};

export type SurveyInputs = {
  title?: string | null;         // "Properties for Lease"
  presentedBy?: string | null;   // "Sam Tarrow"
  criteria?: string | null;      // what the client asked for, in words typed on the survey's own form (never read for a figure)
  /** The client's needs as their search held them when it was made (typed, 10-16): the cover note's brief. */
  /** The client's needs as it was made: a typed copy of the search's columns (G3.11), or the says one made before kept. */
  requirement?: unknown;
  /** Who it is for, by name: the cover is addressed to them (Bug 122). Absent for a stand-in. */
  clientName?: string | null;
  properties: SurveyProperty[];
  /** The files its places came from, as one line (the one footer, answerFooter.ts, FIX3). */
  basedOn?: string | null;
  /** The client search's open tasks, as shown (0199, W4). */
  followUps?: string[] | null;
  /**
   * The other clients on file, by name. A survey is made for ONE client: a note or a cover
   * sentence naming another ("Calloway Freight' January start" on the contractor's survey)
   * is left out (Bug 60). Not stored with the document.
   */
  otherClients?: string[];
};

/** Whether this text names any of these clients, as a whole name. */
export function namesAnother(text: string, others: string[]): boolean {
  // owner-held: the guard that keeps another client's name out of a survey's cover note; the owner decides
  const t = ` ${(text ?? "").toLowerCase().replace(/[^a-z0-9&']+/g, " ")} `;
  return others.some((o) => {
    // owner-held: the guard that keeps another client's name out of a survey's cover note; the owner decides
    const n = o.toLowerCase().replace(/[^a-z0-9&']+/g, " ").trim();
    // owner-held: the guard that keeps another client's name out of a survey's cover note; the owner decides
    return n.length >= 4 && t.includes(` ${n} `);
  });
}

/** The cover note without any sentence that names another client (Bug 60). */
export function withoutOtherClients(note: string, others: string[]): string {
  if (!others.length || !namesAnother(note, others)) return note;
  // owner-held: the guard that keeps another client's name out of a survey's cover note; the owner decides
  return (note.match(/[^.!?]+[.!?]*\s*/g) ?? [note]).filter((sen) => !namesAnother(sen, others)).join("").trim();
}

export type SurveySections = {
  /**
   * The text the publish gate should read before this is published.
   *
   * Declared by the composer, never guessed at, and with no default: a gate that read the
   * whole document would flag the firm's own standing clauses and be switched off within
   * a week. See server/deliverables/publish.ts.
   */
  checkText: string;
  title: string;
  presentedBy: string | null;
  coverNote: string;
  /** The reports its places rest on (0185); absent on a survey made before. */
  basedOn?: string | null;
  /** The client search's open tasks, as shown (0199); absent on a survey made before. */
  followUps?: string[] | null;
  /**
   * `sizeRange`: the smallest and largest space, never a sum (Bug 70). "103,514 SF total
   * available" added each building's whole availability for a client who needs 8,000 to
   * 14,000 SF. `totalSf` is kept for surveys already stored and is no longer shown.
   */
  summary: {
    propertyCount: number; spaceCount: number; totalSf: number | null; rateRange: string | null; sizeRange?: string | null;
    /** One range per kind of rent, when the spaces ask more than one kind (Bug 269). Absent otherwise. */
    rateKinds?: KindRange[];
    /** How many units the asking rates are quoted in (month, year, or none said), counted by Postgres (L43+). Absent on a survey stored before. */
    rateUnits?: number;
  };
  properties: Array<SurveyProperty & { index: number; spaceSf: number | null }>;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  // parse-only: money format
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};

export type RatePeriod = "mo" | "yr" | "unknown";

/** What a space's rate is quoted in: its typed unit, per SF. An unknown unit prints no period. Pure. */
export function rateUnit(s: Pick<SurveySpace, "rateUnit">): { period: RatePeriod; perSf: boolean } {
  return { period: s.rateUnit === "month" ? "mo" : s.rateUnit === "year" ? "yr" : "unknown", perSf: true };
}

/** The suffix a range is printed with. An unknown period prints no period at all. */
function unitLabel(u: { period: RatePeriod; perSf: boolean }): string {
  const per = u.period === "mo" ? "/MO" : u.period === "yr" ? "/YR" : "";
  return u.perSf ? ` /SF${per}` : per ? ` ${per}` : "";
}

/** One kind of rent on the survey: its name as the export writes it, its range, and who asks it. */
export type KindRange = { kind: string | null; range: string; spaces: number; addresses: string[] };

/** The kind of rent the client's own brief was quoted against ("$2.50 NNN"), when it names one. */
/** `copy`: the client's needs as the survey kept them (a typed copy, or the says one made before kept). */
export function clientRentKind(copy: unknown): string | null {
  const read = readingOfCopy(copy);
  if (!read) return null;
  const c = (read.criteria as ReadCriterion[]).find((x) => (x.attribute === "rentPerSf" || x.attribute === "monthlyBudget") && x.structure);
  return c?.structure ?? null;
}

const KIND_NOT_STATED = "(kind of rent not stated)";

/** A range as the survey prints it, from figures Postgres worked out ("$1.85 to $3.25 /SF/MO"). Pure. */
const rangeSaid = (u: UnitRange): string =>
  (u.lo === u.hi ? `$${fmt(u.lo)}` : `$${fmt(u.lo)} to $${fmt(u.hi)}`) + unitLabel(rateUnit({ rateUnit: (u.unit ?? undefined) as SurveySpace["rateUnit"] }));

/**
 * THE HEADLINE FIGURES FROM THE SURVEY'S STORED ROWS (L43+, the owner's go 10-22): every count, total and range Postgres worked
 * out over the survey's places and spaces as filed (documentFigures.ts surveyFigures); here only the words around them, by the
 * same rules as before: one range per unit, never folded; one range per kind of rent when two or more kinds are asked, the
 * client's own kind first, then the kind most spaces ask, then the order they first appear, spaces naming no kind last. Pure.
 */
export function summaryFrom(f: SurveyFigures, clientKind?: string | null): SurveySections["summary"] {
  const named = f.kinds.filter((k) => k.label);
  const client = (clientKind ?? "").toLowerCase();
  // resolver-ok: the order of a survey's kinds of space for display, not a record
  const rank = (k: KindFigures) => (k.label === null ? 2 : client && k.label.toLowerCase() === client ? 0 : 1);
  const rateKinds: KindRange[] = named.length < 2 ? [] : [...f.kinds]
    .sort((a, b) => rank(a) - rank(b) || b.spaces - a.spaces || a.first - b.first)
    .map((k) => ({ kind: k.label, range: k.units.map((u) => `${rangeSaid(u)} ${k.label ?? KIND_NOT_STATED}`).join(" · "), spaces: k.spaces, addresses: k.addresses }));
  const rateRange = rateKinds.length ? rateKinds.map((k) => k.range).join(" · ") : f.units.length ? f.units.map(rangeSaid).join(" · ") : null;
  const sizeRange = f.smallest == null || f.largest == null ? null : f.smallest === f.largest ? `${fmt(f.smallest)} SF` : `${fmt(f.smallest)} to ${fmt(f.largest)} SF`;
  return { propertyCount: f.propertyCount, spaceCount: f.spaceCount, totalSf: f.totalSf, rateRange, sizeRange, rateUnits: f.units.length, ...(rateKinds.length ? { rateKinds } : {}) };
}


const fmt = (n: number) =>
  n % 1 === 0 ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 2 });

/** "1,238 SF" or "3,000 to 8,086 SF". */
/**
 * How a space with no suite or unit number is kept in a survey's stored sections (surveyWork.ts writes it; the
 * page never prints it: render.ts spaceNamed). One string, so what is written and what is recognised cannot drift.
 */
export const SPACE_NOT_NUMBERED = "space, not numbered";

export function sfLabel(s: SurveySpace): string {
  // The space that fits first, the building's band beside it (tracker 21-25 T2, TRACE item 11b).
  const contig = num(s.maxContiguousSf);
  if (contig) { const band = sfLabel({ ...s, maxContiguousSf: null }); return band && band !== `${fmt(contig)} SF` ? `${fmt(contig)} SF (of ${band})` : `${fmt(contig)} SF`; }
  const lo = num(s.sfMin);
  const hi = num(s.sfMax);
  if (lo && hi && lo !== hi) return `${fmt(lo)} to ${fmt(hi)} SF`;
  if (lo && hi) return `${fmt(lo)} SF`;
  // One end stated: said as that end, never as the size (Rule 4). No size said: the cell is left empty (it held a lone long dash, Bug 281).
  return lo ? `from ${fmt(lo)} SF` : hi ? `up to ${fmt(hi)} SF` : "";
}

/**
 * The client's brief as its facts (size, place, rent), never the owner's sentence (Bug 112).
 * The sentence carried his instructions to us ("tell me how many listings you evaluated"), and
 * the cover told the client "I evaluated a total of 30 listings", which was false.
 */
export function briefOf(copy: unknown): string {
  const read = readingOfCopy(copy);
  if (!read) return "";
  // ITS PLACES AND SIZES ARE NOT HANDED TO THE COVER (B5, the owner's build-1030: survey 1489's cover said "in the San Carlos, Belmont and
  // Redwood City area", the client's towns, while no space on it had a town on file): the cover's places are the survey's own rows'
  // (the cities line), never the client's. By the need's typed attribute.
  const kept = { ...read, criteria: (read.criteria as ReadCriterion[]).filter((c) => c.attribute !== "location" && c.attribute !== "sizeSf") };
  return requirementRows(kept as never, "client").map((r) => `${r.label}${r.value ? ` ${r.value}` : ""}`).join("; ");
}

export function buildCoverPrompt(
  biz: { name: string } & VoiceColumns,
  inputs: SurveyInputs,
  summary: SurveySections["summary"],
): string {
  const voice = voiceProfileOf(biz);
  const seen = new Set<string>();
  const areas: string[] = [];
  for (const p of inputs.properties) {
    // The listing's own town only; a listing with none names no town (Rule 4: never read out of its address text).
    const city = p.town?.trim();
    if (city && !seen.has(city)) { seen.add(city); areas.push(city); }
  }
  // ⚠️ Rates quoted in different units (monthly and yearly) are withheld from the note. Live,
  // given "$1.85 – $3.25 /SF/MO · $18 /SF/YR", the model wrote "rates from $1.85 to $3.25/SF/MO"
  // and dropped the yearly space, which at $1.50 a month sits BELOW the range it claimed. The
  // tile directly under the note shows every range correctly; the note need not restate them.
  const mixedRates = (summary.rateUnits ?? 0) > 1;
  // RENTS OF MORE THAN ONE KIND (Bug 269): each kind's range is given on its own line, with
  // which kind the client's brief is quoted in and which spaces ask the other, and the note
  // may state one kind's range, named, and must say the other is another kind. It was given
  // one range over all of them, and wrote "$1.42 to $16/SF/MO" over a shortlist of triple net
  // rents and one full service rent. The model writes the sentence; the figures are these.
  const kinds = mixedRates ? [] : summary.rateKinds ?? [];
  const clientKind = kinds.length ? clientRentKind(inputs.requirement) : null;
  const street = (address: string) => address.split(",")[0].trim();
  // A street is given only where it tells the spaces apart: at most two buildings on the line,
  // and none of them also on another kind's line (one building can ask both kinds).
  const onLines = new Map<string, number>();
  for (const k of kinds) for (const a of k.addresses) onLines.set(a, (onLines.get(a) ?? 0) + 1);
  const kindLines = kinds.map((k) => `  * ${k.range}: ${k.spaces.toLocaleString("en-US")} space${k.spaces === 1 ? "" : "s"}`
    + `${k.addresses.length <= 2 && k.addresses.every((a) => onLines.get(a) === 1) ? ` (${k.addresses.map(street).join("; ")})` : ""}`
    + `${clientKind && k.kind && k.kind.toLowerCase() === clientKind.toLowerCase() ? "; the kind of rent the client's brief is quoted in" : ""}`);
  const oneRange = summary.rateRange && !mixedRates && !kinds.length;
  // The signer is given to the model, which writes the sign-off itself. Code no longer
  // reads the note to decide whether a sign-off is "hanging" and patch a name into it
  // (Improvement 34): the note stays as written, and the owner reads it before it goes.
  const signer = inputs.presentedBy?.trim() || biz.name;
  return `Write a SHORT cover note for a commercial availability survey from ${biz.name}.

VERIFIED FACTS: use these and nothing else:
- ${summary.propertyCount} properties, ${summary.spaceCount} available spaces
${inputs.clientName?.trim() ? `- The client, by name: ${inputs.clientName.trim()}. Open with "Dear ${inputs.clientName.trim()},"\n` : ""}${oneRange ? `- Asking rates, exactly as written: ${summary.rateRange}\n` : ""}${kinds.length ? `- Asking rates, exactly as written, one line for each KIND of rent. A rent of one kind is not like for like with a rent of another (a gross or full service rent includes costs a NNN rent adds on top):\n${kindLines.join("\n")}\n` : ""}${areas.length ? `- Cities, from the addresses: ${areas.join(", ")}\n` : "- Cities: no town is on file for these spaces; name no city, town or area\n"}
${briefOf(inputs.requirement) ? `CLIENT'S BRIEF: context for tone only. It is NOT a fact about these spaces; do not repeat its sizes: ${briefOf(inputs.requirement)}\n` : ""}
${voice ? `${formatVoiceProfile(voice)}\n` : ""}
RULES: 2-3 sentences, maximum ${kinds.length ? 80 : 60} words. Address the client directly. State what is
enclosed and invite them to flag which spaces to tour. Invent no property, rate or
claim. ${mixedRates ? "Do not state any rates or a rate range; they are listed in the survey. " : ""}${kinds.length ? "Never give one rate range across two lines above. If you state rates, state the range of the first line, with its kind named, and say how many spaces are quoted another way, in the words of their own line (with the street only where one is given above); or state no rates. " : ""}Do not say any space meets, fits, suits or matches the client's needs. Name no
area that is not in the cities above. No bullet points, no headings, no em-dashes.
End with a short sign-off and then, on its own line, exactly this name: ${signer}
Never a placeholder such as [Your Name].

Respond with ONLY the cover note text.`;
}

/**
 * A MARK OF WHAT THE COVER NOTE IS WRITTEN FROM, beside the survey's own rows (Bug 321): who
 * presents it and how he signs and writes. Kept on the survey, so the same ask a moment later
 * can be told from one made after his sign-off changed. The cover is handed no notes (g6-notes).
 * A mark only: sixteen characters of a hash.
 */
export async function coverBasis(biz: { id?: number; name: string } & VoiceColumns, _inputs: SurveyInputs): Promise<string> {
  return createHash("sha256").update(JSON.stringify([biz.name, voiceProfileOf(biz)])).digest("hex").slice(0, 16);
}

export async function composeAvailabilitySurvey(
  biz: { id?: number; name: string } & VoiceColumns,
  inputs: SurveyInputs,
  /** Its figures, worked out by Postgres from the survey as filed (documentFigures.ts surveyFigures; L43+). */
  figures: SurveyFigures,
): Promise<SurveySections> {
  // Each place keeps its position on the survey as filed, for its own SF from the figures.
  const placed = (inputs.properties ?? []).map((p, position) => ({ p, position })).filter(({ p }) => p?.address?.trim());
  const properties = placed.map(({ p }) => p);
  const summary = summaryFrom(figures, clientRentKind(inputs.requirement));

  // The cover is written from the survey's own rows and his sign-off; it is handed no notes (g6-notes).
  const others = inputs.otherClients ?? [];

  // The cover note is Claude's to write. A failed call throws as it is, and a reply that is
  // not a cover note (empty, JSON, too long) is an error too: no survey is built without it.
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: buildCoverPrompt(biz, { ...inputs, properties }, summary) }],
  } as any);
  const raw = (((res as any)?.choices?.[0]?.message?.content ?? "") as string).trim();
  if (!raw || raw.startsWith("{") || raw.length >= 600) {
    throw new Error(`The survey was not made: Claude's reply was not a cover note. Its reply was: ${raw.slice(0, 300) || "(empty)"}`);
  }
  // What the model wrote is kept as written (Improvement 34): no sentence is dropped for
  // "meets your needs" and no sign-off is rewritten. The prompt carries those rules and the
  // signer's name, and the owner reads the note before the survey is sent. The one cut is a
  // sentence naming ANOTHER client, a confidentiality guard matched on the names on file
  // (Bug 60), never on words.
  // owner-held: the guard that keeps another client's name out of a survey's cover note; the owner decides (the fence strip is format)
  const coverNote = withoutOtherClients(raw.replace(/^```.*$/gm, "").trim(), others);

  // The cover note plus every space description the broker supplied: his own words
  // carry the same regulatory risk as ours, and he would rather hear it from us.
  const copyToCheck = [
    coverNote,
    ...properties.flatMap((p) => [p.propertyDescription, p.notes, ...(p.fits ?? []), ...(p.tradeOffs ?? []), ...(p.spaces ?? []).map((sp) => sp.description)]),
  ].filter(Boolean).join("\n\n");
  const checkText = copyToCheck.trim();

  return {
    checkText,
    title: inputs.title?.trim() || "Properties for Lease",
    presentedBy: inputs.presentedBy?.trim() || null,
    coverNote,
    ...(inputs.basedOn ? { basedOn: inputs.basedOn } : {}),
    ...(inputs.followUps?.length ? { followUps: inputs.followUps } : {}),
    summary,
    properties: placed.map(({ p, position }, i) => ({
      ...p,
      index: i + 1,
      spaceSf: figures.spaceSf.get(position) ?? null,
    })),
  };
}
