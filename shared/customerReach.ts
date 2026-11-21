/**
 * WHETHER A CONTACT CAN BE EMAILED OR TEXTED, AS HE IS SHOWN IT (Bug 542, a tester 10-08: the Customers screen
 * read "21 customers · 21 can be emailed · 21 can be texted" when 4 had an email and 6 a phone; Bug 547: a
 * contact's card read "can email: yes, can text: yes" with neither on file). Saying yes to being contacted is
 * not the same as there being anywhere to send it: a contact can be reached only with an address or a number on
 * file AND their yes. One rule for the count, the card, the web and the phone. Pure.
 */
const onFile = (v: string | null | undefined): boolean => !!String(v ?? "").trim();

export const canEmail = (c: { email?: string | null; optInEmail?: boolean | null }): boolean => onFile(c.email) && !!c.optInEmail;
export const canText = (c: { phone?: string | null; optInSms?: boolean | null }): boolean => onFile(c.phone) && !!c.optInSms;

/** The card's word for email: why not, when not. */
export function emailReach(c: { email?: string | null; optInEmail?: boolean | null }): string {
  return !onFile(c.email) ? "No email on file" : c.optInEmail ? "Yes" : "No";
}
/** The card's word for texts: why not, when not. */
export function textReach(c: { phone?: string | null; optInSms?: boolean | null }): string {
  return !onFile(c.phone) ? "No phone on file" : c.optInSms ? "Yes" : "No";
}
