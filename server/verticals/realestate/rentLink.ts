/**
 * "Text the tenant a payment link for the October rent."
 *
 * The design partner was blunt about what the texting line is for: everybody gets a
 * text, there is no tenant app, and the same thread that carries a leak can carry a
 * link to pay a bill. This is that second half, a message the owner composes by
 * saying one sentence, HELD in the same shape a dispatch is held (heldSend.ts), fired
 * by the same yes.
 *
 * THE FIGURE IS THE ONE CLAUDE TYPED OR IT DOES NOT EXIST (the audit, 10-05): the amount, the
 * month and the unit are Claude's typed fields, said back in the draft. There is no recorded monthly rent anywhere in this product to
 * fall back on (a deal's terms hold a rate per square foot, which is not a rent
 * cheque), so a sentence with no amount is ANSWERED WITH A QUESTION rather than a
 * number somebody's tenant would be asked to pay.
 *
 * THE LINK. There is a Stripe client in this repo (server/stripe.ts) and it is the
 * wrong one: it is the platform's own billing account, hard-wired to the $99/month
 * subscription, and money taken through it lands in OUR account, not the landlord's.
 * Collecting rent needs a Stripe Connect account per business, which this product does
 * not have and which is not a dependency to add in a tenant-ops lane. So there are
 * exactly two honest sources for a link, both of them the owner's own:
 *
 *   1. a link in the sentence itself ("send unit 110 my Stripe link https://…"), which
 *      is also RECORDED against the property so it need not be repeated; and
 *   2. a link recorded that way earlier, read back out of the notes table.
 *
 * With neither, the draft is still composed, the owner can see the words and the
 * amount, but the link is the UNRESOLVED_LINK_MARKER placeholder, and sendHeldDraft
 * REFUSES to fire a body carrying it. A tenant texted a broken payment link is worse
 * than a tenant texted nothing.
 */
import { numberArg } from "./typedArgs";
import { randomUUID } from "node:crypto";
import { digits10 } from "./tenantOps";
import { UNRESOLVED_LINK_MARKER, type HeldDraft } from "./heldSend";
import { sayUnit } from "./units";

/** No dash in what the owner reads (the house rule). Written only: a rent link's row is found by its kind, "rentLink". */
export const RENT_LINK_TITLE_PREFIX = "Rent payment link: ";

/** What a held rent link is, kept typed on its row (record.rentLink, g10a): what the waiting list says it is. */
export type RentLinkRecord = { amount: number; periodLabel: string | null; propertyLabel: string; unit: string | null };
/** "$2,400 for October at 88 Elm St, unit 4". Pure. */
export const rentLinkSaid = (r: RentLinkRecord): string =>
  `${fmtRent(r.amount)}${r.periodLabel ? ` for ${r.periodLabel}` : ""} at ${r.propertyLabel}${r.unit ? `, ${sayUnit(r.unit)}` : ""}`;

export const PLACEHOLDER_LINK =
  `${UNRESOLVED_LINK_MARKER}, no payment provider is connected to this account]`;

// ── What Claude passes ──────────────────────────────────────────────────────────

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type RentAsk = {
  /** The amount, a number of dollars, as Claude passes it. Null when none was given. */
  amount: number | null;
  unit: string | null;
  /** The month being paid, said back ("October 2026"). */
  periodLabel: string | null;
  /** A link the owner gave. */
  url: string | null;
  /** A phone number the owner gave. */
  phone: string | null;
};

/**
 * What the owner asked for, as Claude passes it (the owner, 10-05: no pattern code reads his words):
 * `amount` a number of dollars, `month` YYYY-MM, `unit`, `url` and `phone` as he gave them. Code checks
 * only the shape: a positive amount, a real month, a link that starts http, ten digits for a phone. Pure.
 */
export function readRentAsk(args: Record<string, unknown>): RentAsk {
  const n = numberArg(args.amount) ?? NaN;
  const month = /^(\d{4})-(\d{2})$/.exec(String(args.month ?? "").trim());
  const mo = month ? Number(month[2]) : 0;
  const url = String(args.url ?? "").trim();
  const phone = String(args.phone ?? "").trim();
  return {
    amount: Number.isFinite(n) && n > 0 ? n : null,
    unit: String(args.unit ?? "").trim() || null,
    periodLabel: month && mo >= 1 && mo <= 12 ? `${MONTH_NAMES[mo - 1]} ${month[1]}` : null,
    // parse-only: URL syntax
    url: /^https?:\/\/\S+$/i.test(url) ? url : null,
    phone: phone && digits10(phone).length === 10 ? phone : null,
  };
}

/** "$2,400" from 2400, the figure as it will be read by the person paying it. */
export function fmtRent(n: number): string {
  const whole = Number.isInteger(n);
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

// ── The held draft ──────────────────────────────────────────────────────────────

export type RentLinkInput = {
  bizName: string;
  propertyLabel: string;
  unit: string | null;
  /** How the recipient is named back to the owner. */
  tenantLabel: string;
  to: string;
  amount: number;
  periodLabel: string | null;
  /** The real link, or null to compose with the refusing placeholder. */
  url: string | null;
  /** Where the link came from, for the read-back. */
  linkSource: string | null;
};

export function buildRentLinkDraft(i: RentLinkInput): HeldDraft {
  const where = `${i.propertyLabel}${i.unit ? `, ${sayUnit(i.unit)}` : ""}`;
  const what = i.periodLabel ? `the ${i.periodLabel} rent` : "your rent";
  const link = i.url ?? PLACEHOLDER_LINK;
  return {
    id: randomUUID(),
    kind: "rent_link",
    title: `${RENT_LINK_TITLE_PREFIX}${rentLinkSaid({ amount: i.amount, periodLabel: i.periodLabel, propertyLabel: i.propertyLabel, unit: i.unit })}`,
    description: `Text ${i.tenantLabel} a link to pay ${what} for ${where}: ${fmtRent(i.amount)}.`,
    channel: "sms",
    to: i.to,
    body:
      `Hi, this is ${i.bizName}. Here's the link to pay ${what} for ${where}: ` +
      `${fmtRent(i.amount)}: ${link}`,
    recipients: [{ id: 0, name: i.tenantLabel, email: "", phone: i.to }],
    held: true,
  };
}
