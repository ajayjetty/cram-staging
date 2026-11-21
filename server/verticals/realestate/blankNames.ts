/**
 * WHAT EACH BLANK IN A LETTER WANTS (Improvement 16).
 *
 * A blank is shown by its plain name and, with it, what goes in it: "Premises" alone was read
 * as the suite when the letter wants the size. Every place a blank is named (the reply, the
 * card, the boxes that fill it, and what Claude reads about the deal) uses these lines.
 *
 * No example names or figures: "the client is Sam Lee" read as a suggestion for THIS deal
 * (bug 52). The owner says the value in his own words.
 */
import { isPurchaseKind } from "../../../shared/dealWords";
export const BLANK_NAME: Record<string, { name: string; say: string }> = {
  // Whoever he acts for: the tenant or the buyer, or on a listing the landlord or the seller (Bug 179).
  $clientName: { name: "Client", say: "the legal name of the client you act for" },
  // The party across the table from his client: on a listing the tenant or buyer, on a tenant's deal the landlord, on a buyer's the seller.
  // Named by the deal's side wherever a list is written (blankNameFor, otherPartyNamed); this is its name with no deal at all.
  $otherPartyName: { name: "Landlord or tenant", say: "the legal name of the party across the table" },
  $recipientName: { name: "Dear line", say: "the person the letter is addressed to" },
  $landlordName: { name: "Landlord", say: "the landlord's legal name" },
  // The tenant by its own side (letter-party-sides, 10-13): named, never left as "1 more blank".
  $tenantName: { name: "Tenant", say: "the tenant's legal name" },
  $propertyAddress: { name: "Property address", say: "the property's street address" },
  $suite: { name: "Suite", say: "the suite, as on the deal" },
  $asking: { name: "Asking", say: "the listing's asking rent or price" },
  $listingType: { name: "Type of listing", say: "whether the listing is a lease or a sale" },
  $agentName: { name: "Your name for the signature", say: "your name as it signs the letter" },
  $agentOfBusiness: { name: "Your name for the signature", say: "your name as it signs the letter" },
  $agentAddress: { name: "Your firm's address", say: "your firm's address, from your profile" },
  $agentPhone: { name: "Your firm's phone", say: "your firm's phone, from your profile" },
  $agentEmail: { name: "Your firm's email", say: "your firm's email, from your profile" },
  baseRate: { name: "Base rent", say: "the rent per square foot and how it is quoted" },
  term: { name: "Term", say: "how long the lease runs, in months or years" },
  freeRent: { name: "Free rent", say: "how many months of free rent" },
  tiAllowance: { name: "TI allowance", say: "the tenant improvement allowance per square foot" },
  securityDeposit: { name: "Security deposit", say: "the security deposit amount" },
  operatingExpenses: { name: "Operating expenses", say: "who pays operating expenses and how" },
  optionPeriod: { name: "Option to renew", say: "the renewal options: how many, and how long each" },
  rentalCommencement: { name: "Rent starts", say: "the commencement date, when rent starts" },
  deliveryOfPremises: { name: "Delivery of the premises", say: "the date the space is handed over" },
  premises: { name: "Premises", say: "the size in square feet, and the suite" },
  use: { name: "Use", say: "what the space will be used for" },
  other: { name: "Other terms", say: "any other terms, or none" },
  purchasePrice: { name: "Price", say: "the purchase price" },
  inspectionDays: { name: "Inspection period", say: "the inspection period, in days" },
  closingDays: { name: "Closing", say: "the closing date, or days to close" },
  earnestMoney: { name: "Earnest money", say: "the earnest money deposit amount" },
  commissions: { name: "Commission", say: "the commission and who pays it" },
  // EVERY TERM A BLANK CAN BE PLACED ON HAS A PLAIN NAME (Bug 508, the test lane 10-09: a purchase form's
  // exclusivity blank was listed as "4) EXCLUSIVITY: Seller shall not market the property for a period in which",
  // the words of its line, where every blank beside it had a plain name). The names are the ones the deal's own
  // panel calls these terms (dealTerms.ts LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS; blankNames.test.ts holds them equal).
  optionRate: { name: "Option rate", say: "the rent in the option period" },
  lessorWork: { name: "Lessor work", say: "the work the landlord does" },
  conditionOfPremises: { name: "Condition of premises", say: "the condition the space is handed over in" },
  annualIncrease: { name: "Annual increase", say: "the yearly increase in rent" },
  assignment: { name: "Assignment and subletting", say: "the assignment and subletting terms" },
  equipment: { name: "Equipment", say: "the equipment that comes with the space" },
  titleAndSurvey: { name: "Title and survey", say: "the title and survey terms" },
  closingCost: { name: "Closing cost", say: "who pays the closing costs" },
  earnestMoneyIncreased: { name: "Increased deposit", say: "the increased deposit amount" },
  titleCompany: { name: "Title company", say: "the title company" },
  exclusivityDays: { name: "Exclusivity period", say: "the exclusivity period, in days" },
  // A listing agreement's own (the open bug #14, 10-13).
  commissionPaidBy: { name: "Commission paid by", say: "who pays the commission" },
  listingStarts: { name: "Listing starts", say: "the day the listing starts" },
  listingEnds: { name: "Listing ends", say: "the day the listing ends" },
  commission: { name: "Commission", say: "the commission and who pays it" },
  offerExpires: { name: "Offer expires", say: "the day the offer expires" },
};

/**
 * ON A SALE THE OTHER OWNER IS THE SELLER (B3 on the bridge, 10-06: a buyer's purchase offer named its
 * missing seller "Landlord: the landlord's legal name"). The names a blank takes on a sale deal, by the
 * deal's stored kind (isPurchaseKind); every other blank as BLANK_NAME.
 */
export const SALE_BLANK_NAME: Record<string, { name: string; say: string }> = {
  $landlordName: { name: "Seller", say: "the seller's legal name" },
  $tenantName: { name: "Buyer", say: "the buyer's legal name" },
};

/**
 * THE DEAL A LIST OF BLANKS IS FOR: its stored kind when the caller has it ("buyer_rep", "listing_lease"), or only
 * whether it is a sale. With the kind, the party across the table is named as a realtor would name them.
 */
export type ForDeal = boolean | string | null | undefined;
const saleOf = (d: ForDeal): boolean => (typeof d === "boolean" ? d : isPurchaseKind(d));
/** Whether he acts for the owner on it, by the deal's kind; not known from a yes or no of sale alone. */
const forOwnerOf = (d: ForDeal): boolean | undefined => (typeof d === "string" && d ? d.startsWith("listing") : undefined);

/**
 * THE PARTY ACROSS THE TABLE, BY THE DEAL'S SIDE (the desk's word, 10-10: never "Other party" on a still-blank
 * list). On a buyer's deal the seller, on a tenant's the landlord, on a listing for sale the buyer, on a listing
 * for lease the tenant. With only sale or lease known, both of that deal's parties are said, which is still true.
 */
export const OTHER_PARTY_NAMES: Array<{ name: string; say: string }> = [
  { name: "Seller", say: "the seller's legal name" }, { name: "Landlord", say: "the landlord's legal name" },
  { name: "Buyer", say: "the buyer's legal name" }, { name: "Tenant", say: "the tenant's legal name" },
  { name: "Seller or buyer", say: "the legal name of the party across the table" }, { name: "Landlord or tenant", say: "the legal name of the party across the table" },
];
export function otherPartyNamed(deal: ForDeal): { name: string; say: string } {
  const sale = saleOf(deal), forOwner = forOwnerOf(deal);
  const name = forOwner === undefined ? (sale ? "Seller or buyer" : "Landlord or tenant") : forOwner ? (sale ? "Buyer" : "Tenant") : sale ? "Seller" : "Landlord";
  return OTHER_PARTY_NAMES.find((n) => n.name === name)!;
}

/** A blank's plain name and what goes in it, on a sale deal or a lease deal, and by the deal's side when its kind is given. */
export function blankNameFor(field: string | null | undefined, deal: ForDeal): { name: string; say: string } | undefined {
  const f = String(field ?? "");
  if (f === "$otherPartyName") return otherPartyNamed(deal);
  return (saleOf(deal) ? SALE_BLANK_NAME[f] : undefined) ?? BLANK_NAME[f];
}

/**
 * A BLANK IS CALLED WHAT THE FORM CALLS IT (FIX4 D, the owner's yes 11-01: the held email said "Offer expires" where the proposal prints
 * "Proposal valid until"): its own label as the form's map keeps it (the words of its line, or the name its map gave it), when that label
 * holds a word; a blank whose label is only its mark ("[    ]", "____") has no words of the form's own and is called by its plain name.
 * Pure.
 */
// parse-only: whether a form's own label holds a letter at all (a mark alone holds none); nothing is read for meaning
export const formLabelOf = (r: { label?: string | null }): string => (/[A-Za-z]/.test(String(r.label ?? "")) ? String(r.label).replace(/[:\s]+$/, "").trim() : "");

/**
 * EACH BLANK ON A LIST BY A NAME OF ITS OWN (the test lane, 10-09: a purchase form with an "Addressed to ..." blank
 * and a "Dear ..." blank, both the addressee, and the drafted offer's list read "Dear line: Still blank" twice).
 * A blank on a known field is called by its plain name; where two blanks of the list share that name, each is
 * called by the words of its own line on the form ("Addressed to" line, "Dear" line). The form's own words, as
 * written; nothing is read for meaning. One name a row, in the rows' order. Pure.
 */
export function namesOnList(rows: Array<{ field?: string | null; label: string }>, sale: ForDeal): string[] {
  const plain = rows.map((r) => formLabelOf(r) || (r.field && blankNameFor(r.field, sale)?.name) || r.label);
  const times = new Map<string, number>();
  for (const n of plain) times.set(n, (times.get(n) ?? 0) + 1);
  return rows.map((r, i) => {
    const own = r.label.trim();
    return (times.get(plain[i]) ?? 0) > 1 && !!r.field && !!own && own !== plain[i] ? `"${own}" line` : plain[i];
  });
}

/**
 * THE SAME, FOR A LIST THAT NAMES A PLAIN NAME ONCE (a lease letter's reply, a packet's): a row's own-line name,
 * or null when it keeps its plain name. Only two blanks on the SAME FIELD are split by their lines; one plain
 * name that two different fields share ("Your name for the signature") is still said once, as those lists do
 * on purpose. Null too when its line gives it no words of its own. One entry a row. Pure.
 */
export function ownLineNames(rows: Array<{ field?: string | null; label: string }>, sale: ForDeal): Array<string | null> {
  const own = namesOnList(rows, sale);
  const onField = new Map<string, number>();
  for (const r of rows) if (r.field) onField.set(r.field, (onField.get(r.field) ?? 0) + 1);
  return rows.map((r, i) => {
    if (!r.field || (onField.get(r.field) ?? 0) < 2) return null;
    const plain = blankNameFor(r.field, sale)?.name || r.label;
    return own[i] !== plain ? own[i] : null;
  });
}

const SAY_BY_NAME = new Map([...OTHER_PARTY_NAMES, ...Object.values(BLANK_NAME), ...Object.values(SALE_BLANK_NAME)].map((b) => [b.name, b.say] as const));

/** What a blank shown by its plain name wants, or null for a template's own unnamed blank. */
export function sayForBlank(name: string): string | null {
  return SAY_BY_NAME.get(name) ?? null;
}

/** "Premises (the size in square feet)", or the name alone when nothing is known of it. */
export function blankWithSay(name: string): string {
  const say = sayForBlank(name);
  return say ? `${name} (${say})` : name;
}

/** Each blank's line, for the boxes that fill them. */
export function blankHints(names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, sayForBlank(n)]).filter((e): e is [string, string] => !!e[1]));
}
