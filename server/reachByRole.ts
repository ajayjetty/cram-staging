/**
 * REACHING COMPANIES BY ROLE (New feature 27).
 *
 * A nearby company the owner is tracking (a partnership row, by its #id, from find_partners and
 * track_partners), the person there who holds a role (the office manager, the HR lead, the
 * events coordinator), and a short email written for that role with a brochure or an offer
 * attached by its #id.
 *
 * Free sources only: the person comes from what is on file or a public web search Claude runs
 * (web_research, mode "fact"), never from a people-data vendor; none is connected, and one would
 * be a paid lookup held for the owner's yes. Claude writes the email; code checks the company,
 * the design and the offer are his, and records the person and the draft on the company's row.
 * NOTHING SENDS: the existing send_partner_pitch sends a drafted pitch, held for his yes.
 */
import { getDesignAssetsByBusinessId, getPartnershipsForBusiness, updatePartnership } from "./db";
import { offerRows } from "./offers";
import { ENV } from "./_core/env";
import { couldNotRead } from "./notRead";

export type ReachArgs = {
  companyId?: unknown;
  role?: unknown;
  person?: { name?: unknown; email?: unknown } | null;
  message?: unknown;
  designId?: unknown;
  offerId?: unknown;
};
type Company = {
  id: number; businessId: number; partnerName: string | null; partnerContact: string | null; partnerEmail: string | null;
  partnerWebsite: string | null; partnerAddress: string | null; status: string; proposalSentAt: Date | string | null;
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
// parse-only: our own "#n" id form
const idOf = (v: unknown) => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };

/** The companies this business is tracking (its own rows, not declined), with ids. */
async function companiesOf(businessId: number): Promise<Company[]> {
  const rows = (await getPartnershipsForBusiness(businessId)) as Company[];
  return rows.filter((r) => r.businessId === businessId && r.status !== "declined");
}

// Every company with its #id (bug 5): it stopped at fifteen with no word of more.
const listed = (cs: Company[]) => cs.map((c) => `- #${c.id} ${c.partnerName ? c.partnerName : "(name not on file)" /* Rule 4: a name not on file is said so */}${c.partnerContact ? ` (on file: ${c.partnerContact})` : ""}`).join("\n");

export async function execReachByRole(biz: { id: number; name: string }, args: ReachArgs): Promise<string> {
  let companies: Company[];
  try { companies = await companiesOf(biz.id); }
  catch (e) { console.error(`[reachByRole] biz=${biz.id}: ${(e as Error)?.message}`); return couldNotRead("the companies on your list"); }
  const id = idOf(args.companyId);
  const company = id ? companies.find((c) => c.id === id) : undefined;
  if (!company) {
    if (!companies.length) return "No companies are on file yet. Find nearby businesses first (a map lookup, held for your yes), track the ones you want, then pass one's id.";
    return `${id ? `There is no company #${id} on your list. ` : ""}Which company? Nothing is drafted yet; pass its id:\n${listed(companies)}`;
  }
  const role = text(args.role).slice(0, 80);
  if (!role) return `Which role at ${company.partnerName ?? `#${company.id}` /* Rule 4: no stand-in name; its id */}: the office manager, the HR lead, the owner? Nothing is drafted yet.`;
  if (company.proposalSentAt) return `A pitch already went to ${company.partnerName ?? `#${company.id}`}; nothing was changed. Draft a follow-up when they reply.`;

  const name = text(args.person?.name).slice(0, 120);
  const email = text(args.person?.email).toLowerCase();
  if (!name) {
    return [
      `Who holds the ${role} role at ${company.partnerName ?? `#${company.id}`} is not on file.`,
      `On file: ${[company.partnerWebsite, company.partnerEmail, company.partnerAddress].filter(Boolean).join(" · ") || "only the name"}.`,
      `Look it up with web_research (mode "fact"), "${role} at ${company.partnerName ?? `#${company.id}` /* Rule 4: no stand-in name; its id */}${company.partnerAddress ? `, ${company.partnerAddress}` : ""}": public sources only. No paid people-data source is connected; one would be a paid lookup held for the owner's yes. Nothing was drafted.`,
    ].join("\n");
  }
  // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13).
  const message = text(args.message);
  if (!message) return `Write the email for ${name}, the ${role}, and I'll put it on #${company.id} as a draft. Nothing is drafted yet.`;

  // What goes with it, by its #id, and only his own.
  const attached: string[] = [];
  const designId = idOf(args.designId);
  if (args.designId != null && String(args.designId).trim()) {
    let designs: Awaited<ReturnType<typeof getDesignAssetsByBusinessId>>;
    try { designs = designId ? await getDesignAssetsByBusinessId(biz.id) : []; }
    catch (e) { console.error(`[reachByRole] biz=${biz.id}: ${(e as Error)?.message}`); return couldNotRead("your designs"); }
    const design = designId ? designs.find((d) => d.id === designId) : undefined;
    // parse-only: our own "#n" id form, echoed back
    if (!design) return `There is no design #${String(args.designId).replace(/^#/, "").trim()} of yours. Nothing was drafted.`;
    // parse-only: trailing slash on a URL
    attached.push(`${design.title}: ${(ENV.appUrl || "").replace(/\/$/, "")}/print/${design.id}`);
  }
  const offerId = idOf(args.offerId);
  if (args.offerId != null && String(args.offerId).trim()) {
    let offers: Awaited<ReturnType<typeof offerRows>>;
    try { offers = offerId ? await offerRows(biz.id) : []; }
    catch (e) { console.error(`[reachByRole] biz=${biz.id}: ${(e as Error)?.message}`); return couldNotRead("your offers"); }
    const offer = offerId ? offers.find((o) => o.id === offerId) : undefined;
    // parse-only: our own "#n" id form, echoed back
    if (!offer) return `There is no offer #${String(args.offerId).replace(/^#/, "").trim()} of yours. Nothing was drafted.`;
    attached.push(`${offer.title}${offer.description ? `: ${offer.description}` : ""}`);
  }
  const draft = attached.length ? `${message}\n\n${attached.join("\n")}` : message;
  // parse-only: an email address's format
  const validEmail = email.includes("@") && !email.includes(" ") ? email : "";

  await updatePartnership(company.id, {
    partnerContact: `${name}, ${role}`.slice(0, 255),
    ...(validEmail ? { partnerEmail: validEmail } : {}),
    proposalMessage: draft,
  } as never);

  const to = validEmail || company.partnerEmail;
  return [
    `Drafted for ${name}, the ${role} at ${company.partnerName ?? "not on file"} (#${company.id})${to ? `, to ${to}` : ", with no email on file yet: add one before it can go"}:`,
    "",
    draft,
    "",
    `Nothing is sent. "Send the pitch to #${company.id}" shows who it goes to and what it says, and asks "Go ahead?" first.`,
  ].join("\n");
}
