/**
 * THE LETTER'S CLASS, BUG 11-02 b (the owner: "fix each one as a mechanism, with a check that fails the build if any instance is missed").
 * A build check ($0, no database, no model): fails with what it found.
 *  1. Every field a template blank maps to is savable on that deal's kind: a lease form's blanks go only on a lease round's terms, a sale
 *     form's on a purchase round's (generate.ts letterBlankFieldsFor), and the round's kind check reads the same two lists
 *     (dealOps.ts kindFitRefusal). The offer's expiry is a lease term too.
 *  2. One refused or empty field never stops a draft: the letter's own lines are never turned back by kind (loiWork.ts loiStart), and a
 *     term of the other kind stops only itself, the rest recorded and the refused one listed (dealOps.ts newRound, correctRound).
 *  3. Code never prints a value nobody gave: every place the letter's fill sets a printed value is listed below with the record it comes
 *     from; a new one fails until it is read and listed. No date arithmetic in the fill (the old "a week from today" expiry), and a count
 *     of days, months or years prints in place of his words only for a span of time (SPAN_TERMS).
 *  4. The pull-up says when the letter is older than the deal's terms, by the rounds and by the letter's own typed mark (outOfDateAt).
 *  5. Past rounds are read only: every write on a round already recorded is listed with what it writes; its terms are written only on
 *     the deal's latest round (op correct through latestOf; the undo of a correction through pastRoundRefusal).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
// parse-only: our own source files' text, read by this build check only
const src = (p: string) => readFileSync(p, "utf8");
const has = (p: string, s: string, why: string) => { if (src(p).indexOf(s) < 0) fails.push(`${p}: ${why}`); };
const hasNot = (p: string, s: string, why: string) => { if (src(p).indexOf(s) >= 0) fails.push(`${p}: ${why}`); };

// 1. Every blank's field is savable on its deal's kind.
const { LEASE_TERMS, PURCHASE_TERMS, TERM_KEYS, SPAN_TERMS } = await import("../server/verticals/realestate/entities/termsRound");
const { letterBlankFieldsFor, LETTER_BLANK_FIELDS } = await import("../server/verticals/realestate/generate");
const terms = new Set<string>(TERM_KEYS as readonly string[]);
for (const [form, own] of [["loi_lease", LEASE_TERMS], ["lease", LEASE_TERMS], ["loi_purchase", PURCHASE_TERMS]] as const) {
  const can = new Set<string>(own as readonly string[]);
  const off = letterBlankFieldsFor(form).filter((f) => terms.has(f) && !can.has(f));
  if (off.length) fails.push(`a ${form} form's blank can be placed on ${off.join(", ")}, which a round of its deal's kind cannot keep`);
}
if (letterBlankFieldsFor("other").length !== LETTER_BLANK_FIELDS.length) fails.push("a form filed for either kind no longer takes every field");
if ((LEASE_TERMS as readonly string[]).indexOf("offerExpires") < 0) fails.push("the offer's expiry is not a lease term: a lease letter's expiry line cannot be kept");
const D = "server/verticals/realestate/entities/dealOps.ts", G = "server/verticals/realestate/generate.ts", L = "server/verticals/realestate/loiWork.ts";
has(D, "const fits = new Set<string>(purchase ? PURCHASE_TERMS : LEASE_TERMS);", "the round's kind check does not read the round's own two lists");
has(G, "const blankFields = letterBlankFieldsFor(confirmRow?.kind);", "the draft places blanks without the form's kind");
has("server/verticals/realestate/formCheck.ts", "[...letterBlankFieldsFor(tpl.kind), NOTHING_FITS]", "the form check places blanks without the form's kind");

// 2. One field never stops a draft.
hasNot(L, "termsKindAsk", "the letter's lines are turned back by kind again: one line stops the whole draft");
hasNot("server/verticals/realestate/kindFits.ts", "export async function termsKindAsk", "the turn-back of a letter by its lines' kind is back");
hasNot(D, "if (fit) refuse(fit)", "a term of the other kind refuses the whole round again");
if ((src(D).match(/if \(fit\) withoutTerms\(patch, fit\.off\);/g) ?? []).length !== 2) fails.push(`${D}: op propose and op correct do not both take off only the terms of the other kind`);
has(D, "...(fit ? [fit.said] : [])", "a round that took off a term of the other kind does not say which");

// 3. No value nobody gave. Every place the fill sets a printed value, by its line as written, with the record it comes from.
const VALUE_SITES: Record<string, string> = {
  "values[p.token] = agency;": "the other side's firm, from the building's listings on file",
  "values[p.token] = v;": "the blank's field: a term of the round, or the deal's, the account's or the building's own field",
  "context.$otherBroker = otherBroker ?": "the deal's co-broker party, with their firm on file",
  "context.$otherBrokerName = otherBroker || undefined;": "the deal's co-broker party",
  "if (!context.$recipientName && !forOwner && listingBroker) context.$recipientName = listingBroker;": "the listing broker on the market listing the deal is on",
  "if (listingBroker && context.$recipientName === listingBroker) context.$recipientCompany = String(onListing?.leasingCompany ?? \"\").trim() || undefined;": "the leasing company on the market listing the deal is on, when the letter goes to its broker (2.5, 1u)",
  "if (input.clientSide) context.$clientName = input.clientSide === \"landlord\" ? context.$landlordName : context.$tenantName;": "the deal's landlord or tenant party",
  "terms.premises = [suiteLine, f.spaceSf ?": "the listing's suite and size",
  "termParts.premises = { $suite: suiteLine, $spaceSf: f.spaceSf ?": "the listing's suite and size",
  "if (!terms.rentalCommencement && deal.kind === \"listing_lease\" && f.availableOn) terms.rentalCommencement = daySaid(String(f.availableOn));": "the listing's available day",
  "if (!terms.listingStarts && f.agreementStart) terms.listingStarts = daySaid(String(f.agreementStart));": "the listing agreement's start day",
  "if (!terms.listingEnds && f.agreementEnd) terms.listingEnds = daySaid(String(f.agreementEnd));": "the listing agreement's end day",
  "if (suite || sized) { terms.premises = [suite, sized].filter(Boolean).join(\", \");": "the rep deal's suite and its space's size",
  "if (size) context.$spaceSf = size.toLocaleString(\"en-US\");": "the rep deal's space's size",
  "context.$rentBasis = String(figuresOf(": "the round's base rate basis",
  "if (!terms.premises && sizeIsThis && Number.isFinite(sf) && sf > 0) { terms.premises =": "the building's size",
  "if (said) terms.use = `${said.charAt(0).toUpperCase()}${said.slice(1)}`;": "the client's search's use, as said",
  "if (homes.other) terms.other = homes.other;": "the round's terms with no line of their own",
  "if (p.field === \"$suite\" && lead && v.toLowerCase().startsWith(`${lead.toLowerCase()} `)) values[p.token] = v.slice(lead.length + 1).trim();": "the deal's suite, the form's own word taken off",
  "values[p.token] = unit.streetBare;": "the building's street, its unit printed elsewhere",
  "values[p.token] = value;": "the building's address, its town or unit printed elsewhere",
};
const gen = src(G).split("\n").map((l) => l.trim());
// parse-only: an assignment to a printed value in our own fill code
const SITE = /(terms|context|values|termParts)(\.\$?[A-Za-z]+|\[[^\]]+\])\s*(=[^=]|\?\?=|\|\|=)/;
const seen = new Set<string>();
for (const [i, line] of gen.entries()) {
  if (!SITE.test(line) || line.startsWith("//") || line.startsWith("*")) continue;
  const key = Object.keys(VALUE_SITES).find((k) => line.startsWith(k));
  if (!key) { fails.push(`${G}:${i + 1} sets a printed value not yet read: "${line.slice(0, 120)}" (list it with the record it comes from)`); continue; }
  seen.add(key);
}
for (const k of Object.keys(VALUE_SITES)) if (!seen.has(k)) fails.push(`${G}: listed but gone: "${k.slice(0, 80)}" (take it off the list)`);
// The letter's context: each of its fields, from a record.
const CONTEXT: Record<string, string> = {
  $clientName: "the client party or company", $clientCompany: "the lead's company", $otherPartyName: "the other side's party",
  $propertyAddress: "the building's address", $propertyStreet: "the building's street", $propertyCity: "the building's city", $suite: "the deal's suite",
  $landlordName: "the landlord or seller party", $tenantName: "the tenant or buyer party", $brokerName: "the account's name",
  $today: "the day the letter is made (its date line)", $recipientName: "the deal's parties, by its rule", $agentName: "the signer on file",
  $agentOfBusiness: "the signer on file, of the account", $agentAddress: "the account's profile", $agentPhone: "the account's profile",
  $agentEmail: "the account's profile", $otherAgency: "the building's listings on file",
};
const ctx = src(G).slice(src(G).indexOf("const context: LetterContext = {"), src(G).indexOf("const context: LetterContext = {") + 6000);
const ctxEnd = ctx.indexOf("\n  };");
// parse-only: the field names of our own context object literal
for (const m of ctx.slice(0, ctxEnd).matchAll(/^\s{4}(\$[A-Za-z]+):/gm)) if (!CONTEXT[m[1]]) fails.push(`${G}: the letter's ${m[1]} is set from what? (list it with its record)`);
// No date made by arithmetic in the fill (the "a week from today" expiry, removed 10-29).
// parse-only: date arithmetic in our own fill code
for (const [i, line] of gen.entries()) if (/Date\.now\(\)\s*[+-]|getTime\(\)\s*[+-]|86_?400_?000|\.setDate\(/.test(line) && !line.startsWith("//")) fails.push(`${G}:${i + 1} works a date out by arithmetic: "${line.slice(0, 100)}"`);
has(G, "if (f.unit !== \"usd\" && SPAN_TERMS.indexOf(field as TermKey) < 0) continue;", "a count of days, months or years prints in place of his words for a term that is no span of time");
if ((SPAN_TERMS as readonly string[]).indexOf("securityDeposit") >= 0) fails.push("a deposit is listed as a span of time: \"one month's base rent\" would print as \"1 month\"");

// 4. The pull-up says the letter is older than the deal's terms.
has(L, "outOfDateAt: deliverables.outOfDateAt,", "the pull-up does not read the letter's own out-of-date mark");
has(L, "const stale = me?.stale ?? (checked && markedAt ?", "the pull-up does not take the letter's own mark when the rounds say nothing");
has(L, "label: \"Older than the deal's terms\"", "the pull-up's card does not say the letter is older than the deal's terms");
has(L, "is older than the deal's terms.** It was drafted on", "the pull-up's words do not say the letter is older than the deal's terms, with its days");

// 5. Past rounds are read only: every write on a round already recorded, with what it writes.
const ROUND_WRITES: Record<string, string> = {
  "server/verticals/realestate/dealTerms.ts|{ status }": "its status, by the round's own lifecycle",
  "server/verticals/realestate/dealTerms.ts|{ acceptedOn: iso }": "the day it was agreed",
  "server/verticals/realestate/dealTerms.ts|{ status: WITHDRAWN, note:": "withdrawn, with its mark",
  "server/verticals/realestate/dealTerms.ts|Object.fromEntries(fields.map((f) => [f, ch.before[f] ?? null])": "terms: the undo of a correction, on the latest round only (pastRoundRefusal)",
  "server/verticals/realestate/entities/dealOps.ts|{ status: \"declined\" }": "declined",
  "server/verticals/realestate/entities/dealOps.ts|{ status: \"accepted\",": "agreed, with its day",
  "server/verticals/realestate/entities/dealOps.ts|{ dealId: k.id, version: top + Number(r.facts.version) }": "moved with its deal's merge, terms as they are",
  "server/verticals/realestate/entities/dealOps.ts|{ status: \"superseded\" }": "overtaken by a later round",
  "server/verticals/realestate/entities/dealOps.ts|{ status: \"withdrawn\" }": "withdrawn",
  "server/verticals/realestate/entities/dealOps.ts|{ status: was }": "its status put back by a withdrawal's undo",
  "server/verticals/realestate/entities/dealOps.ts|{ authoredBy: patch.authoredBy }": "whose round it is",
  "server/verticals/realestate/entities/dealOps.ts|patch": "terms: op correct, on the latest round only (latestOf)",
};
const writesSeen = new Set<string>();
for (const f of ["server/verticals/realestate/dealTerms.ts", "server/verticals/realestate/entities/dealOps.ts"]) {
  // parse-only: each write on a stored round in our own code, its second argument as written
  for (const m of src(f).matchAll(/TERMS_STORE\.update\(businessId, [^,]+, ([\s\S]{0,160}?)(, \{ (?:clear|domain|op)|\), \{|, \{\s*domain)/g)) {
    const arg = m[1].trim();
    const key = Object.keys(ROUND_WRITES).find((k) => k.startsWith(`${f}|`) && arg.startsWith(k.slice(f.length + 1)));
    if (!key) { fails.push(`${f}: a write on a stored round not yet read: ${arg.slice(0, 90)} (list it; a past round's terms are never written)`); continue; }
    writesSeen.add(key);
  }
}
for (const k of Object.keys(ROUND_WRITES)) if (!writesSeen.has(k)) fails.push(`listed but gone: ${k} (take it off the list)`);
has("server/verticals/realestate/dealTerms.ts", "const past = await pastRoundRefusal(businessId, ch.recordId);", "the undo of a correction can write a past round's terms");
has(D, "const { round, deal } = await latestOf(businessId, row, \"corrected in place\");", "op correct is not held to the deal's latest round");

if (fails.length) { console.error(`check-letter-class-1102b: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-letter-class-1102b: PASS. Blanks on lease and sale forms go only on terms their deals keep; no field stops a draft; ${seen.size} value sites and ${Object.keys(CONTEXT).length} letter fields each from a record, no date by arithmetic; the pull-up says a letter is older than its deal's terms; ${writesSeen.size} writes on stored rounds, terms only on the latest.`);
process.exit(0);
