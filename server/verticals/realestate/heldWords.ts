/**
 * THE TRADE'S HELD STEPS IN PLAIN WORDS (Flow 4, 10-14; his rule of 10-09: the screen says what, never how).
 *
 * A lease's terms read from one of his files and held for his yes (New feature 96) showed on Today as
 * 'Something waiting for your yes: "COMMERCIAL LEASE 412 ..."', the file's first words, as if he had said them.
 * Here a held lease_terms says what it would keep, figures first, from the step's own saved details: the
 * figures and days as the call typed them (as the lease writes them). Pure: nothing is read from the records,
 * so a tenant known only by its record's number is not named, and no number of a record is shown.
 */
import type { PlainWords } from "../../heldPlainWords";

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** A term as the call passes it: {"value": "...", ...}, or the words alone. */
const valueOf = (v: unknown): string => (v && typeof v === "object" && !Array.isArray(v) ? text((v as Record<string, unknown>).value) : text(v));
const items = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const yes = (v: unknown): boolean => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase())); // parse-only: coercing a typed boolean-ish arg

/** A rent step, figure first: "$6,350.00 a month from December 1, 2026". The typed amount only when no words were passed. */
function rentStep(s: Record<string, unknown>): string {
  const amount = typeof s.amount === "number" && Number.isFinite(s.amount) ? s.amount : null;
  const per = text(s.per) === "year" ? " a year" : text(s.per) === "month" ? " a month" : "";
  const figure = text(s.value) || (amount != null ? `$${amount.toLocaleString("en-US")}${per}` : "");
  const from = text(s.from);
  return figure ? `${figure}${from ? ` from ${from}` : ""}` : "";
}

const OPTION: Record<string, string> = { renew: "a renewal option", expand: "an expansion option", terminate: "an early termination option", purchase: "a purchase option" };

/** What a held lease_terms would keep, figures first, in sentences. Pure. */
export function leaseTermsGoes(a: Record<string, unknown>): string {
  const parts: string[] = [];
  const steps = items(a.rentSteps).map(rentStep).filter(Boolean);
  if (steps.length) parts.push(`Rent ${steps.join(", then ")}`);
  const start = valueOf(a.start), end = valueOf(a.end);
  if (start && end) parts.push(`From ${start} to ${end}`);
  else if (start) parts.push(`Starts ${start}`);
  else if (end) parts.push(`Ends ${end}`);
  const premises = a.premises && typeof a.premises === "object" ? (a.premises as Record<string, unknown>) : null;
  const sf = premises && typeof premises.sf === "number" && Number.isFinite(premises.sf) ? `${premises.sf.toLocaleString("en-US")} SF` : "";
  const space = valueOf(a.premises);
  if (sf || space) parts.push(`The space ${[sf, space].filter(Boolean).join(", ")}`);
  const deposit = valueOf(a.deposit);
  if (deposit) parts.push(`Deposit ${deposit}`);
  const options = items(a.options).map((o) => {
    const days = typeof o.noticeDays === "number" && Number.isFinite(o.noticeDays) ? `, notice ${o.noticeDays} days ahead` : "";
    const what = OPTION[text(o.kind).toLowerCase()] ?? "an option";
    return `${what}${text(o.value) ? ` (${text(o.value)})` : ""}${days}`;
  });
  if (options.length) parts.push(`With ${options.join("; ")}`);
  const repairs = items(a.repairs).map((r) => {
    const who = text(r.who).toLowerCase();
    return text(r.item) ? `${text(r.item)}${who === "landlord" || who === "tenant" ? ` by the ${who}` : ""}` : "";
  }).filter(Boolean);
  if (repairs.length) parts.push(`Repairs ${repairs.join(", ")}`);
  const kept = parts.length ? `${parts.join(". ")}. ` : "";
  return `${kept}Kept on ${text(a.tenant) ? `${text(a.tenant)}'s` : "the tenant's"} ${yes(a.amendment) ? "lease, as its amendment" : "lease"}, with the lease's own words beside each.`;
}

/** A held lease_terms in plain words: declared on its capability (capabilities/propertyManagement.ts heldWords). */
export const LEASE_TERMS_HELD_WORDS: PlainWords = {
  title: (a) => `${yes(a.amendment) ? "A lease amendment's terms" : "A lease's terms"} to keep${text(a.tenant) ? ` for ${text(a.tenant)}` : ""}`,
  goes: leaseTermsGoes,
};
