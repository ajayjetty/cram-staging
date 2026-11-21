/**
 * THE YEAR'S NNN STATEMENTS (the realtor's account, 10-12, #3524: "individual 2025 NNN reconciliation statements for all
 * three tenants (property's total expenses, the tenant's share, amount already collected, the resulting balance), plus an
 * owner summary"). Made by calculate's nnn_reconciliation when it reconciles by what each tenant paid: one statement for each tenant whose
 * payment is on file, and one summary for the owner of the building. Each is a filed document (kind nnn_statement),
 * private until he publishes it, with Open and the PDF on the card. Every figure is the reconciliation's (nnn.ts); nothing
 * is written by a model. Nothing is sent.
 *
 * Made again for the same building and year while still private, each is the same document at the same link.
 */
import { getDeliverablesByBusinessId } from "../../db";
import { fileDocument, readDocumentValues, rewriteDocument } from "./documentValues";
import type { ListCard } from "../../../shared/cards";
import { absoluteUrl, replyWithCard } from "./cardText";
import { esc } from "./clientPage";
import { documentSlug } from "./docSlug";
import { fmtUsd, settlementWords, tenantSaid, type NnnReconciliation, type TenantLine } from "./nnn";
import { backgroundWriteFailed, couldNotRead } from "../../notRead";

export const NNN_STATEMENT_HELD = "A triple-net statement is shown to you before a tenant or the owner of the building can open it.";

export type NnnStatementSections = {
  audience: "tenant" | "owner";
  title: string;
  property: string;
  period: string;
  expenses: Array<{ category: string; amount: number }>;
  total: number;
  /** The tenant's statement: their share, what they paid, the balance. */
  tenant?: { who: string; sharePct: number; share: number; paid: number; balance: number; said: string };
  /** The owner's summary: every tenant's line, the totals, and what is not on file. */
  tenants?: Array<{ who: string; sharePct: number; share: number; paid: number | null; balance: number | null; said: string }>;
  collected?: number;
  dueFromTenants?: number;
  owedToTenants?: number;
  notOnFile?: string[];
  confidentiality: { needsOwner: true; said: string };
};

const whoOf = (t: Pick<TenantLine, "unit" | "tenant">): string => tenantSaid(t);

/** The statements' contents from the reconciliation. Pure. */
export function nnnStatements(r: NnnReconciliation): NnnStatementSections[] {
  const expenses = r.categories.filter((c) => c.actualAnnual !== null).map((c) => ({ category: c.category, amount: c.actualAnnual as number }));
  const held = { needsOwner: true as const, said: NNN_STATEMENT_HELD };
  const paidOnes = r.tenants.filter((t) => !t.unpaidUnknown);
  const tenantDocs: NnnStatementSections[] = paidOnes.map((t) => ({
    audience: "tenant", title: `${r.periodLabel} NNN reconciliation statement: ${whoOf(t)}, ${r.propertyLabel}`,
    property: r.propertyLabel, period: r.periodLabel, expenses, total: r.actualIncurredTotal,
    tenant: { who: whoOf(t), sharePct: t.sharePct, share: t.incurred, paid: t.collected, balance: -t.difference, said: settlementWords(t) },
    confidentiality: held,
  }));
  const owner: NnnStatementSections = {
    audience: "owner", title: `${r.periodLabel} NNN reconciliation summary: ${r.propertyLabel}`,
    property: r.propertyLabel, period: r.periodLabel, expenses, total: r.actualIncurredTotal,
    tenants: r.tenants.map((t) => ({ who: whoOf(t), sharePct: t.sharePct, share: t.incurred, paid: t.unpaidUnknown ? null : t.collected, balance: t.unpaidUnknown ? null : -t.difference, said: t.unpaidUnknown ? "paid not on file" : settlementWords(t) })),
    collected: r.estimatedCollectedTotal,
    dueFromTenants: Math.round(paidOnes.filter((t) => t.difference < 0).reduce((a, t) => a - t.difference, 0) * 100) / 100,
    owedToTenants: Math.round(paidOnes.filter((t) => t.difference > 0).reduce((a, t) => a + t.difference, 0) * 100) / 100,
    notOnFile: r.missing,
    confidentiality: held,
  };
  return [...tenantDocs, owner];
}

/**
 * A STATEMENT'S KEY (pure): its building and period as printed, and whom it is for (the owner, or the tenant by name), case
 * aside on the building and the tenant. "" for one with no typed building on file. Compared whole, and by its first two
 * parts for a building's period (the run that replaces the earlier ones).
 */
export function statementKeyOf(d: { propertyLabel?: string | null; periodLabel?: string | null; audience?: string | null; audienceName?: string | null } | null | undefined): string {
  if (!d?.propertyLabel || !d.periodLabel) return "";
  // resolver-ok: a statement's own key, record against record, not his words
  return `${d.propertyLabel.toLowerCase()}|${d.periodLabel}|${d.audience === "owner" ? "owner" : String(d.audienceName ?? "").toLowerCase()}`;
}

/** The page, drawn from the sections alone. */
export function renderNnnStatement(s: NnnStatementSections, brand: { businessName: string; accent?: string | null; phone?: string | null; email?: string | null }): string {
  // parse-only: hex colour format
  const accent = typeof brand.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(brand.accent) ? brand.accent : "#1f4e79";
  const contact = [brand.phone, brand.email].filter(Boolean).map((x) => esc(x)).join(" · ");
  const money = (n: number) => esc(fmtUsd(n));
  const balance = (b: number) => (b > 0 ? `${money(b)} due from the tenant` : b < 0 ? `${money(-b)} credit to the tenant` : "Nothing owed either way");
  const expenses = `<section class="card"><h2>${esc(s.period)} operating expenses, ${esc(s.property)}</h2><table>${s.expenses.map((e) => `<tr><td>${esc(e.category.charAt(0).toUpperCase() + e.category.slice(1))}</td><td class="n">${money(e.amount)}</td></tr>`).join("")}<tr class="t"><td>Total</td><td class="n">${money(s.total)}</td></tr></table></section>`;
  const body = s.audience === "tenant" && s.tenant
    ? `${expenses}<section class="card"><h2>${esc(s.tenant.who)}</h2><table>
<tr><td>Share of the building</td><td class="n">${esc(String(s.tenant.sharePct))}%</td></tr>
<tr><td>Share of the ${esc(s.period)} expenses</td><td class="n">${money(s.tenant.share)}</td></tr>
<tr><td>Already paid toward ${esc(s.period)}</td><td class="n">${money(s.tenant.paid)}</td></tr>
<tr class="t"><td>Balance</td><td class="n">${balance(s.tenant.balance)}</td></tr></table></section>`
    : `${expenses}<section class="card"><h2>By tenant</h2><table><tr><th>Tenant</th><th>Share</th><th class="n">Share of expenses</th><th class="n">Paid</th><th class="n">Balance</th></tr>${(s.tenants ?? []).map((t) => `<tr><td>${esc(t.who)}</td><td>${esc(String(t.sharePct))}%</td><td class="n">${money(t.share)}</td><td class="n">${t.paid === null ? "not on file" : money(t.paid)}</td><td class="n">${t.balance === null ? "not given" : balance(t.balance)}</td></tr>`).join("")}</table></section>
<section class="card"><h2>Totals</h2><table>
<tr><td>Total expenses</td><td class="n">${money(s.total)}</td></tr>
<tr><td>Reimbursements collected</td><td class="n">${money(s.collected ?? 0)}</td></tr>
<tr><td>Due from tenants</td><td class="n">${money(s.dueFromTenants ?? 0)}</td></tr>
<tr><td>Credits owed to tenants</td><td class="n">${money(s.owedToTenants ?? 0)}</td></tr></table>
${s.notOnFile?.length ? `<p class="dim">Not on file, so not included: ${esc(s.notOnFile.join("; "))}.</p>` : ""}</section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)} | ${esc(brand.businessName)}</title><meta name="robots" content="noindex,nofollow">
<style>:root{--a:${accent};--ink:#1b1f24;--dim:#5b6470;--line:#e3e7ec}*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:var(--ink);font:14.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{background:var(--a);color:#fff;padding:18px 20px}header .in,main{max-width:820px;margin:0 auto}header .b{font-weight:600;opacity:.9}h1{margin:6px 0 0;font-size:22px}
main{padding:14px 16px 30px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:12px 0}h2{font-size:16px;margin:0 0 8px}
table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left}th{font-size:11.5px;text-transform:uppercase;color:var(--dim)}.n{text-align:right}tr.t td{font-weight:700}
.dim{color:var(--dim);font-size:13px}footer{max-width:820px;margin:0 auto;padding:0 16px 30px;font-size:12.5px;color:var(--dim)}@media print{body{background:#fff}header{-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{break-inside:avoid}}</style></head>
<body><header><div class="in"><div class="b">${esc(brand.businessName)}</div><h1>${esc(s.title)}</h1></div></header>
<main>${body}</main>
<footer><p>Prepared by <b>${esc(brand.businessName)}</b>${contact ? ` · ${contact}` : ""}</p><p>Every figure is from the ${esc(s.period)} expenses, shares and payments on file for ${esc(s.property)}.</p></footer>
</body></html>`;
}

/**
 * Files the statements and hands over their card: one row each, Open (the PDF) for each. Returns the lines for the
 * reply. A statement still private for the same building, year and tenant is written over at its own link.
 */
export async function fileNnnStatements(businessId: number, r: NnnReconciliation, /** The building reconciled, by id: each statement is filed on it (g9b-propertyid). */ propertyId: number): Promise<string[]> {
  const docs = nnnStatements(r);
  // THE LOOK-UP THAT GUARDS THE FILING (G8): unread, nothing is filed. Taken as "none on file", every statement was
  // filed again beside the earlier ones and the stale ones were never taken off the shelf.
  let all: Array<{ id: number; kind: string; status: string; slug: string | null; title?: string; key: string }>;
  try {
    const statements = (await getDeliverablesByBusinessId(businessId)).filter((d) => d.kind === "nnn_statement");
    // Each statement's building, period and audience as printed, from its own typed row (documentValues.ts).
    const values = await readDocumentValues(businessId, statements.map((d) => d.id), ["detail"]);
    all = statements.map((d) => ({ ...d, key: statementKeyOf(values.get(d.id)?.detail) }));
  }
  catch { return [couldNotRead("the statements already on file, so none was filed")]; }
  const existing = all.filter((d) => d.status === "needs_owner" && !!d.slug);
  const filed: Array<{ id?: number; title: string; slug: string; who: string; over: boolean; key: string }> = [];
  // A save that failed (G8): said as not saved, and its earlier statement is left as it is, never taken off the shelf.
  const notSaved: Array<{ who: string; key: string }> = [];
  for (const s of docs) {
    const detail = { propertyLabel: r.propertyLabel, periodLabel: r.periodLabel, audience: s.audience, audienceName: s.audience === "owner" ? null : s.tenant!.who };
    const key = statementKeyOf(detail);
    const values = { detail };
    const earlier = existing.find((d) => d.key === key);
    let slug = earlier?.slug ?? "";
    let ok = false, over = false, id: number | undefined;
    const who = s.audience === "owner" ? "Owner summary" : s.tenant!.who;
    try {
      // False only when the earlier one is no longer private: then a new one is filed. A failed write is thrown.
      if (earlier) { ok = over = await rewriteDocument(businessId, earlier.id, { title: s.title, heldForOwner: true, heldSaid: s.confidentiality.said, sections: s, propertyId, createdAt: new Date() }, values, { ifStatus: "needs_owner" }); if (ok) id = earlier.id; }
      if (!ok) {
        slug = documentSlug("nnn_statement", `${r.propertyLabel} ${r.periodLabel}`);
        const row = await fileDocument({ businessId, kind: "nnn_statement", title: s.title, status: "needs_owner", heldForOwner: true, heldSaid: s.confidentiality.said, sections: s, slug, propertyId }, values) as { id?: number } | null;
        ok = !!row; id = row?.id;
      }
    } catch (e: unknown) {
      console.error(`[nnn] biz=${businessId} statement for ${who} not saved: ${(e as Error)?.message ?? String(e)}`);
      ok = false;
    }
    if (!ok) { notSaved.push({ who, key }); continue; }
    filed.push({ id, title: s.title, slug, who: s.audience === "owner" ? "Owner summary" : s.tenant!.who, over, key });
  }
  if (!filed.length) return ["I could not file the statements just now; nothing was saved. The figures above are from the records. Ask again in a moment for them."];
  // THE EARLIER ONES THIS RUN REPLACES (the realtor's rerun, 10-12, #3538): a statement of the same building and year
  // filed before under another name ("Unit TENANTA") is taken off the shelf, marked as replaced by this run, and can be
  // brought back. One he published is not touched: it is named, for him to take down.
  const yearKey = `${r.propertyLabel.toLowerCase()}|${r.periodLabel}|`;
  const keys = new Set([...filed, ...notSaved].map((f) => f.key));
  // parse-only: our own document key
  const stale = all.filter((d) => d.key.startsWith(yearKey) && !keys.has(d.key));
  const replaced: string[] = [], published: string[] = [], notTakenOff: string[] = [];
  const { withdrawDocument } = await import("./docWork");
  for (const d of stale) {
    if (d.status === "needs_owner") {
      // Taken off or said as still on the shelf (G8): a failed take-off is never left unsaid.
      const done = await withdrawDocument(businessId, d.id).then(() => true, (e: unknown) => {
        console.error(`[nnn] biz=${businessId} #${d.id} not taken off the shelf: ${(e as Error)?.message ?? String(e)}`);
        return false;
      });
      if (done) {
        await rewriteDocument(businessId, d.id, { replacedAt: new Date() }, { links: { replaced_by: filed.map((f) => f.id).filter((n): n is number => !!n) } }, { ifStatus: "withdrawn" })
          .catch((e) => backgroundWriteFailed("the note of which statements replaced an earlier one", e));
        replaced.push(d.title ?? `#${d.id}`);
      } else notTakenOff.push(d.title ?? `#${d.id}`);
    } else if (d.status === "ready") published.push(d.title ?? `#${d.id}`);
  }
  const card: ListCard = {
    kind: "list",
    title: `${r.periodLabel} NNN statements: ${r.propertyLabel}`,
    subtitle: "filed in Library · private until you publish them",
    rows: filed.map((f) => ({ name: f.who, meta: f.title })),
    links: filed.map((f, i) => ({ label: `Open: ${f.who}`, url: absoluteUrl(`/d/${f.slug}.pdf`), ...(i === 0 ? { primary: true } : {}), icon: "open" as const })),
    note: "Each is private: only you can open it until you publish it. Nothing has been sent.",
  };
  const links = replyWithCard(card, []) ?? "";
  const sameLink = filed.filter((f) => f.over).map((f) => f.who);
  return [
    `Filed ${filed.length} document${filed.length === 1 ? "" : "s"} in Library, each private until you publish it: ${filed.map((f) => f.who).join(", ")}. Nothing has been sent.`,
    ...(sameLink.length ? [`${sameLink.join(", ")} ${sameLink.length === 1 ? "is" : "are"} at the same link as before, written over with these figures.`] : []),
    ...(notSaved.length ? [`Not saved, so not filed: ${notSaved.map((n) => n.who).join(", ")}. Ask again in a moment for ${notSaved.length === 1 ? "it" : "them"}.`] : []),
    ...(replaced.length ? [`Replaced by these and taken off the shelf (they can be brought back): ${replaced.join("; ")}.`] : []),
    ...(notTakenOff.length ? [`Could not be taken off the shelf just now, so still there beside these: ${notTakenOff.join("; ")}.`] : []),
    ...(published.length ? [`Still published from before, with the earlier figures, until you take ${published.length === 1 ? "it" : "them"} down: ${published.join("; ")}.`] : []),
    ...(links ? [links] : filed.map((f) => `${f.who}: ${absoluteUrl(`/d/${f.slug}.pdf`)}`)),
  ];
}
