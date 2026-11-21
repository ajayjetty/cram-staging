/**
 * WHICH client the owner means, and what each of their searches is CALLED.
 *
 * A brokerage runs several client searches at once, the design partner juggles twelve.
 * The requirement store held exactly one, so every new client silently replaced the last:
 * a plumbing referral taken at nine and a med spa at noon left one active requirement and
 * eleven archived ones, and "score the options" answered the plumbing client with the med
 * spa's criteria without a word of warning. Deals were already plural and resolved by
 * name (dealFocus.ts); prospects were not.
 *
 * This file is the prospect side of that. Two jobs, both deliberately small and pure so
 * they can be tested without a database:
 *
 *   NAMING: every stored search gets a short label. The client Claude heard wins
 *   ("Calloway Freight"), then the use Claude heard ("retail"), then a stable
 *   description of the criteria ("15,000-25,000 SF search"). Since Improvement 34 no
 *   pattern reads the owner's sentence for a name or a trade word: the client and the
 *   use are Claude's typed arguments, kept on the search's typed says (searches.criteria).
 *
 *   RESOLUTION, "score the options for the plumbing client", "what does Calloway need",
 *   "switch to the med spa". The rule is dealFocus's rule, for the same reason: a wrong
 *   match is far worse than no match, because scoring one client's options against
 *   another client's needs looks exactly like a correct answer. One match wins and the
 *   reply names it; several match and we ASK, naming them; none match and we say so.
 */
import type { ReadCriterion, ReadRequirement, Requirement, TypedCriteria } from "./requirement";
import type { RequirementFacts } from "./entities/search";
import { subjectKeyOf } from "../../notes";

/**
 * The prefix every OLD search note was filed under (before the searches table, 10-16). The old
 * notes stay where they are (rule 5); this is how the other note readers keep leaving them out.
 * It was the WHOLE subject label before labels, which is why `subjectKeyOf(REQUIREMENT_SUBJECT)`
 * is a PREFIX of every key and never an exact match, see isRequirementSubjectKey.
 */
export const REQUIREMENT_SUBJECT = "client requirement";

/** The label used when the owner has named nobody and said no criteria yet. */
export const UNNAMED_SEARCH = "client search";

/** A search as it is held in the searches table. `touchedAt` is what "current" means. */
export type StoredSearch = Requirement & {
  id: number;
  /** Short name in the owner's own words: "plumbing", "Calloway Freight". */
  label: string;
  /** When it was last written or switched to. The newest is the current focus. */
  touchedAt: number;
  /** The client's contact, by id, when one is on file for them. */
  clientContactId: number | null;
  /** The deal these needs are for, by id. */
  dealId: number | null;
  /** The requirement as it stands, typed, as its columns hold it (G3.11); absent on a search not read from the store. */
  typed?: RequirementFacts;
  /** Who has it (a login) and who described the client: its bookkeeping, as read with it. */
  assignedTo?: number | null;
  createdBy?: number | null;
};

/**
 * Does this OLD note row hold a client search (kept before the searches table)?
 *
 * subjectKeyOf drops the noise words and joins the rest with spaces, so every labelled
 * search keys as "client requirement <label words>" and an unlabelled one (written
 * before this existed) keys as exactly "client requirement". A prefix test finds both -
 * an equality test, which is what the store used to do, would now find neither.
 */
export function isRequirementSubjectKey(subjectKey: string | null | undefined): boolean {
  const key = subjectKeyOf(REQUIREMENT_SUBJECT);
  const k = (subjectKey ?? "").trim();
  // parse-only: our own label/key built from typed values; grammar
  return k === key || k.startsWith(`${key} `);
}

/** Two labels written the same way: only for giving a NEW search a label no open one has (freshLabel); never to pick one. */
function writtenAlike(a: string, b: string): boolean {
  const key = (s: string) => subjectKeyOf(s ?? "");
  return !!key(a) && key(a) === key(b);
}

/** A search as it is named: its label and its typed says, where Claude's typed client is kept. */
export type SearchName = { label: string; criteria?: Array<TypedCriteria | null> | null };

/** Our own mark on a search filed with no client's name: on its typed says, never read from his words. */
function unnamedOf(criteria: SearchName["criteria"]): boolean {
  return (criteria ?? []).some((c) => !!c?.unnamed);
}

/**
 * One mark of ours on the search's last say, as its own typed value: one typed reading per say,
 * so the words of each say stay beside its reading (requirement.ts wordsOfSays). With no say yet,
 * the mark is the first say, with no words.
 */
function onLastSay(r: Requirement, mark: TypedCriteria): Requirement {
  if (!r.criteria.length) return { ...r, criteria: [mark] };
  const last = r.criteria[r.criteria.length - 1];
  return { ...r, criteria: [...r.criteria.slice(0, -1), { ...(last ?? {}), ...mark }] };
}

/** A search filed with no client's name, carrying our mark that says so, once. */
export function asStandIn(r: Requirement): Requirement {
  return unnamedOf(r.criteria) || clientOf(r.criteria) ? r : onLastSay(r, { unnamed: true });
}

/**
 * Is this search named for its client? From its record, never from how its label looks (the
 * audit, 10-05): a client Claude typed for it is on its typed says (kept when it was opened or
 * renamed); a search filed with no client's name carries our mark, or is labelled by the use
 * Claude typed. Any other label was given as a name and is shown as stored.
 */
export function isNamedSearch(s: SearchName): boolean {
  const l = (s.label ?? "").trim();
  if (!l || l === UNNAMED_SEARCH) return false;
  if (clientOf(s.criteria)) return true;
  if (unnamedOf(s.criteria)) return false;
  return !byUse(l, s.criteria);
}

/** A label that is our own, made from the use Claude heard ("retail", "retail 2"). */
function byUse(l: string, criteria: SearchName["criteria"]): boolean {
  // parse-only: search over stored names; returns candidates with ids, never picks
  const use = fromSays(criteria, "use")?.toLowerCase().replace(/\s+/g, " ").trim();
  // parse-only: our own label/key built from typed values; grammar
  return !!use && (l === use || l.startsWith(`${use} `));
}

/** How a search is spoken back: "Calloway Freight", "the plumbing client", "the 15,000 SF brief". */
export function nameOfSearch(s: SearchName): string {
  const l = (s.label ?? "").trim();
  if (l === UNNAMED_SEARCH) return "the new client";
  if (!l) return "this client";
  if (isNamedSearch(s)) return l;
  return byUse(l, s.criteria) ? `the ${l} client` : `the ${l}`;
}

/** The search with Claude's typed client kept on its last say; a different client is a rename, the name from then on. */
export function withClient(r: Requirement, client: string | null | undefined): Requirement {
  const c = (client ?? "").trim();
  if (!c || clientOf(r.criteria) === c) return r;
  return onLastSay(r, { client: c });
}

// ── Naming a search ─────────────────────────────────────────────────────────────
//
// WHO THE CLIENT IS IS CLAUDE'S TYPED ARGUMENT (Improvement 34, batch C). Claude passes the
// client and the use; the search's op open and op add keep them on its typed says, and this reads them.

/**
 * The client or the use on a search's typed says: the use as first said, where it was
 * introduced; the client as last kept, so a rename (renameSearch) is the name from then on.
 */
function fromSays(criteria: SearchName["criteria"], key: "client" | "use"): string | null {
  const says = (criteria ?? []).filter((c): c is TypedCriteria => c != null);
  for (const t of key === "client" ? [...says].reverse() : says) {
    const v = t[key];
    // Every use said, one after another ("light industrial or flex").
    if (Array.isArray(v) ? v.length : v) return Array.isArray(v) ? v.join(" or ") : v ?? null;
  }
  return null;
}

/** The client Claude named for a search, from its typed says (Improvement 34). Null when none. */
export function clientOf(criteria: SearchName["criteria"]): string | null {
  return fromSays(criteria, "client");
}

const fmtSf = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-US") : String(v ?? ""));

/**
 * The last resort: a description of the criteria themselves, "15,000-25,000 SF search".
 *
 * Stable, so the same client restating the same requirement lands on the same search
 * rather than opening a second one. Built only from figures the reader already cleared
 * against the owner's words, so nothing here can invent one.
 */
function fromCriteria(r: ReadRequirement | undefined): string | null {
  const cs = (r?.criteria ?? []) as ReadCriterion[];
  const size = cs.find(c => c.attribute === "sizeSf");
  if (size?.required != null) {
    return `${fmtSf(size.required)}${size.upTo != null ? `-${fmtSf(size.upTo)}` : ""} SF brief`;
  }
  const loc = cs.find(c => c.attribute === "location");
  if (loc?.required) return `${String(loc.required)} brief`.slice(0, 60);
  const rent = cs.find(c => c.attribute === "rentPerSf");
  if (typeof rent?.required === "number") return `$${rent.required.toFixed(2)}/SF brief`;
  const budget = cs.find(c => c.attribute === "monthlyBudget");
  if (budget?.required != null) return `${String(budget.required).split(",").slice(0, 2).join(",")} brief`.slice(0, 60);
  return null;
}

/**
 * The label a requirement is filed under: the client Claude named, the use Claude heard
 * ("retail", read back as "the retail client"), or the search's own criteria, in that
 * order, and never anything read out of the owner's sentence (Improvement 34).
 */
export function labelForRequirement(r: Requirement, read?: ReadRequirement): string {
  // parse-only: search over stored names; returns candidates with ids, never picks
  const use = fromSays(r.criteria, "use")?.toLowerCase().replace(/\s+/g, " ").trim();
  const label = clientOf(r.criteria) ?? (use || null) ?? fromCriteria(read) ?? UNNAMED_SEARCH;
  return label.slice(0, 60);
}

/**
 * A NEW client's label that is no other client's (Improvement 34). With no name, a search is
 * called by the use Claude heard ("retail") or its criteria, and the same label is the same
 * client to the store: a second retail client would have been written over the first. A new
 * search never replaces another, so a label already open gets a number ("retail 2").
 */
export function freshLabel(r: Requirement, read: ReadRequirement, open: Array<{ label: string }>): string {
  const own = labelForRequirement(r, read);
  // The bare stand-in too (Improvement 45): two clients given with no name, no use and no
  // figure to call them by were both "client search", and the second was written over the first.
  if (!open.some((x) => writtenAlike(x.label, own))) return own;
  for (let n = 2; ; n++) if (!open.some((x) => writtenAlike(x.label, `${own} ${n}`))) return `${own} ${n}`;
}

// ── Which search the owner means ────────────────────────────────────────────────
// By its #id only (item 2.8): resolve_entity finds the search he names (server/resolver.ts); no word of a name is matched here.

