/**
 * THE LEAD IDENTITY RULE, THE ONE FUNCTION (identity.ts; RC1, the owner 10-23): a lead is its contact and its company, each by the
 * contact's #id. His open lead of the same person and company is the lead he means: a second is never opened beside it (his newDeal
 * says it is another deal). A company left blank on a side never differs; a lead of a person is never a lead of no person. With no
 * person and no company id on a side there is nothing to tell two leads apart by: none is the same. Asked by the one path that opens
 * a lead (leadOps.ts openLead). Pure: no database here; the caller passes the open leads it read.
 */

/** What a lead is told apart by: its person's and its company's contact #ids. */
export type LeadKey = { contactId?: number | null; companyContactId?: number | null };

/** Whether two leads are one by the rule. Pure. */
export function sameLead(a: LeadKey, b: LeadKey): boolean {
  const p1 = a.contactId ?? null, p2 = b.contactId ?? null;
  const c1 = a.companyContactId ?? null, c2 = b.companyContactId ?? null;
  if ((p1 == null) !== (p2 == null)) return false;
  if (p1 != null && p1 !== p2) return false;
  if (c1 != null && c2 != null) return c1 === c2;
  // A company blank on a side never differs, but only a person then tells them apart.
  return p1 != null;
}

/** The open lead on file that is the one given, by the rule; none when none is. Pure. */
export function sameLeadOf<T extends LeadKey>(open: T[], given: LeadKey): T | null {
  return open.find((l) => sameLead(l, given)) ?? null;
}
