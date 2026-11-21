import { forClaude } from "../../whichOne";
/**
 * Reading a completed rental application.
 *
 * The owner receives these as PDFs and retypes the useful parts into whatever they use
 * to track applicants. That is the work to take off them: read the form, pull out what
 * the decision actually turns on, and say what is missing before anyone chases it.
 *
 * WHAT THIS DELIBERATELY DOES NOT KEEP, AND WHY
 *
 * A rental application asks for things a landlord may not decide on. Date of birth, who
 * else will live there and how old they are, whether anyone needs an accommodation,
 * where the applicant was born, and in many states where their income comes from. That
 * information is on the form for legitimate reasons, and a screening decision that turns
 * on any of it is unlawful in every state.
 *
 * The exposure is not hypothetical and it is not about intent. Once we extract those
 * fields into a record the crew can read, we have built a system that pattern-matches on
 * protected characteristics, and the firm gets to explain that to a regulator. Even a
 * decision made for entirely proper reasons becomes hard to defend when the file shows
 * the data was sitting there, extracted and formatted, at the moment it was made.
 *
 * So they are set aside, named, and not stored. Named rather than silently dropped,
 * because an owner who cannot see what we skipped has to go and read the form anyway,
 * and the point was to save them that. The original document is untouched: the firm
 * needs it for their own records and it is theirs, and it is not ours to censor.
 *
 * Source of income is set aside too. It is protected in a growing number of states and
 * cities and not federally, which means the answer depends on where the building is;
 * a national default of "keep it" is wrong in California and a national default of
 * "drop it" loses nothing anywhere. So it goes to the owner, who knows their jurisdiction.
 */

export type ApplicationField = {
  key: string;
  /** What the owner calls it. */
  label: string;
  value: string;
};

export type SetAside = {
  label: string;
  /** Why it is not in the extract, in a sentence the owner can act on. */
  why: string;
};

export type ReadApplication = {
  fields: ApplicationField[];
  /** Asked for on the form and not answered. */
  missing: string[];
  /** Present on the form, deliberately not extracted. */
  setAside: SetAside[];
};

type Pull = { key: string; label: string };

const money = (s: string) => s.replace(/\s+/g, "").replace(/^\$?/, "$"); // parse-only: money format
const tidy = (s: string) => s.replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks

/**
 * What a screening decision legitimately turns on. Every one of these is about the
 * applicant's ability to meet the lease, which is the only question the landlord is
 * entitled to answer.
 */
const PULLS: Pull[] = [
  { key: "applicantName", label: "Applicant" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "employer", label: "Employer" },
  { key: "jobTitle", label: "Position" },
  { key: "monthlyIncome", label: "Monthly income" },
  { key: "desiredUnit", label: "Unit applied for" },
  { key: "moveInDate", label: "Desired move-in" },
  { key: "currentAddress", label: "Current address" },
  { key: "currentLandlord", label: "Current landlord" },
  { key: "pets", label: "Pets" },
  { key: "vehicles", label: "Vehicles" },
];

/**
 * Fields that appear on the form and are set aside.
 *
 * Each `why` is written for the owner, not for a lawyer. They are the one who has to
 * decide what to do next, and "protected characteristic" is not an instruction.
 */
const SET_ASIDE: Array<{ label: string; why: string }> = [
  {
    label: "Date of birth",
    why: "Age is on the form for the credit check. It is not something the decision can rest on, so I have left it there rather than bringing it over.",
  },
  {
    label: "Occupants and their ages",
    why: "Who else will live there, and how old they are, is familial status. Keep the occupancy count for the lease itself and out of the screening.",
  },
  {
    label: "Accommodation or accessibility needs",
    why: "A request for an accommodation is handled on its own and never as part of whether to approve. I have not put it in the summary.",
  },
  {
    label: "Marital status",
    why: "Marital status is protected in most states and is not something the lease turns on.",
  },
  {
    label: "Place of birth or citizenship",
    why: "National origin is federally protected. Right to rent is checked the same way for everyone or not at all.",
  },
  {
    label: "Race, religion or sex",
    why: "These are on some forms for reporting purposes. They have no place in the decision, so they are not in the extract.",
  },
  {
    label: "Source of income",
    why: "The income figure is here. Where it comes from is protected in a growing number of states and not federally, so whether you can consider it depends on where the building is. That is your call, not mine.",
  },
  {
    label: "Criminal history",
    why: "Most states now limit when this can be looked at and require an individual assessment. It is not something to fold into a first pass.",
  },
];

/** What a complete application answers. Anything absent is worth chasing before deciding. */
const EXPECTED = [
  "applicantName", "phone", "employer", "monthlyIncome", "moveInDate", "currentAddress",
];

/** The keys Claude passes for what it read off an application, with what the owner calls each. */
export const APPLICATION_FIELDS: ReadonlyArray<{ key: string; label: string }> = PULLS.map(({ key, label }) => ({ key, label }));

/** The kinds of set-aside information Claude says are on the form (never their values), by key. */
export const SET_ASIDE_KEYS: Record<string, string> = {
  dateOfBirth: "Date of birth",
  occupants: "Occupants and their ages",
  accommodation: "Accommodation or accessibility needs",
  maritalStatus: "Marital status",
  nationalOrigin: "Place of birth or citizenship",
  raceReligionSex: "Race, religion or sex",
  sourceOfIncome: "Source of income",
  criminalHistory: "Criminal history",
};

const keyOf = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, ""); // parse-only: key format

/**
 * AN APPLICATION AS CLAUDE READ IT (the owner, 10-05). Claude reads the form in the turn and
 * passes what the decision turns on as typed fields ({applicantName, phone, employer,
 * monthlyIncome, desiredUnit, moveInDate, ...}), and which set-aside kinds the form asks for
 * (onForm: ["dateOfBirth", "sourceOfIncome"], never their values). No pattern reads the form.
 * Forgiving: a key or its label, case and spaces aside; a set-aside kind by its key or its label.
 * A value Claude passes for a set-aside kind is never taken. Pure.
 */
export function applicationFromFields(input: { fields?: unknown; onForm?: unknown }): ReadApplication {
  const given = (input.fields && typeof input.fields === "object" && !Array.isArray(input.fields) ? input.fields : {}) as Record<string, unknown>;
  const byKey = new Map<string, { key: string; label: string }>();
  for (const f of APPLICATION_FIELDS) { byKey.set(keyOf(f.key), f); byKey.set(keyOf(f.label), f); }
  const fields: ApplicationField[] = [];
  const seen = new Set<string>();
  for (const [k, v] of Object.entries(given)) {
    const f = byKey.get(keyOf(k));
    const value = typeof v === "number" ? String(v) : typeof v === "string" ? tidy(v) : "";
    if (!f || !value || seen.has(f.key)) continue;
    seen.add(f.key);
    fields.push({ key: f.key, label: f.label, value: f.key === "monthlyIncome" ? money(value) : value });
  }
  fields.sort((a, b) => APPLICATION_FIELDS.findIndex((f) => f.key === a.key) - APPLICATION_FIELDS.findIndex((f) => f.key === b.key));
  const missing = EXPECTED.filter((k) => !seen.has(k)).map((k) => APPLICATION_FIELDS.find((f) => f.key === k)?.label ?? k);
  const kinds = new Map<string, string>();
  for (const [k, label] of Object.entries(SET_ASIDE_KEYS)) { kinds.set(keyOf(k), label); kinds.set(keyOf(label), label); }
  const on = new Set((Array.isArray(input.onForm) ? input.onForm : []).map((x) => kinds.get(keyOf(String(x)))).filter((x): x is string => !!x));
  const setAside = SET_ASIDE.filter((s) => on.has(s.label)).map(({ label, why }) => ({ label, why }));
  return { fields, missing, setAside };
}

/** What the owner reads. The set-aside list is part of it, never a footnote. */
export function describeApplication(r: ReadApplication): string {
  if (!r.fields.length && !r.setAside.length) {
    return `I could not read this as an application, so it is not filed as one.\n\n${forClaude("change_record kind upload op name on this file's #id, with the kind he says it is, files it.")}`;
  }

  const out = [
    r.fields.length ? "From the application:" : "I could not pull any of the usual details off this form.",
    ...r.fields.map(f => `  - ${f.label}: ${f.value}`),
  ];

  if (r.missing.length) {
    out.push("", `Not answered: ${r.missing.join(", ")}. Worth asking before you decide.`);
  }
  if (r.setAside.length) {
    out.push("", "On the form and left out of this summary on purpose:");
    out.push(...r.setAside.map(s => `  - ${s.label}. ${s.why}`));
  }
  return out.join("\n");
}
