/**
 * AN OWNER STATEMENT MADE IN CHAT FROM HIS RECORDS (the T4 questions, 10-13: "Build the owner statement for last month" was
 * sent to the web's form; nothing was built from the tenancies on file). For one building and one month (YYYY-MM, as
 * Claude typed it from his words), each unit is read from his tenancies:
 *   - a tenant in place on the month's first day owes the rent on file (rentMonthly, the typed figure), said as due;
 *   - what is still owed FOR that month (the balance's own lines, each with its due day) comes off what was due, and
 *     the rest is collected; a balance with no lines is said as owed now and not split by month, and collected is not
 *     said for that unit (never guessed);
 *   - a unit with no tenant in place that day is vacant.
 * The fee is the owner's own rate on file (the building's op owner, feePercent or feeFlat), else none and said. It is made and filed as
 * the desk's statement is (deliverablesRouter.ts fileLandlordReport), so the management fees view counts it. Nothing is sent.
 */
import { getBusinessById } from "../../db";
import { ENV } from "../../_core/env";
import type { DiffCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { replyWithCard } from "./cardText";
import { resultLine, resultText } from "../../sendResult";
import { listProperties } from "./deals";
import { propertyForWrite } from "./tenantOps";
import { leaseState } from "./leaseDay";
import { tenancyFacts, type TenancyFacts } from "./tenancyFacts";
import type { Tenancy as TenancyRow } from "./tenancyStore";
import { sayUnit } from "./units";
import type { LandlordReportInputs, UnitRow } from "./landlordReport";

type Biz = { id: number; name: string };
/** `balance`: what they owe now, with its charges, from their typed facts (tenancyFacts.ts). */
type Tenancy = { id?: number; tenantName: string; unit: string | null; status: string; balance?: TenancyFacts["balance"]; rentMonthly?: number | string | null; leaseStartOn?: string | null; leaseEndOn?: string | null };

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A month as Claude typed it, YYYY-MM, and its first and last days. Null when not that shape. Pure. */
export function monthOf(v: unknown): { key: string; label: string; first: string; last: string } | null {
  const s = String(v ?? "").trim();
  // parse-only: a YYYY-MM month format
  if (!/^\d{4}-\d{2}$/.test(s)) return null;
  const [y, m] = s.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { key: s, label: `${MONTHS[m - 1]} ${y}`, first: `${s}-01`, last: `${s}-${String(last).padStart(2, "0")}` };
}

/**
 * Each unit for the month, from the tenancies: due, collected when it can be said, and what is said beside it. Pure.
 */
export function unitsForMonth(tenancies: Tenancy[], month: { key: string; first: string }, /** Units with an open vacancy on file (leasing.ts): vacant when no tenant was in place (the test lane, 10-13: unit C was left off). */ vacancies: string[] = []): Array<UnitRow & { said: string }> {
  const byUnit = new Map<string, Tenancy[]>();
  for (const t of tenancies) {
    const u = (t.unit ?? "").trim() || "(no unit)";
    (byUnit.get(u) ?? byUnit.set(u, []).get(u)!).push(t);
  }
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const v of vacancies) if (v.trim() && !Array.from(byUnit.keys()).some((u) => same(u, v))) byUnit.set(v.trim(), []);
  const rows: Array<UnitRow & { said: string }> = [];
  for (const [unit, ts] of Array.from(byUnit.entries())) {
    const here = ts.find((t) => {
      if (leaseState(t, month.first) !== "current") return false;
      const end = t.leaseEndOn ?? null;
      return !end || end >= month.first;
    });
    if (!here) { rows.push({ unit, tenant: null, rentDue: null, rentPaid: null, status: "vacant", said: `${sayUnit(unit)}: vacant` }); continue; }
    const due = here.rentMonthly != null ? Number(here.rentMonthly) : null;
    if (due == null) { rows.push({ unit, tenant: here.tenantName, rentDue: null, rentPaid: null, status: "occupied", said: `${sayUnit(unit)}, ${here.tenantName}: no rent on file` }); continue; }
    const bal = here.balance;
    const lines = bal?.lines ?? [];
    let paid: number | null;
    let note = "";
    if (!bal || !(bal.amount > 0)) paid = due;
    else if (lines.length) {
      const owedForMonth = lines.filter((l) => (l.due ?? "").startsWith(month.key)).reduce((a, l) => a + l.amount, 0);
      paid = Math.max(0, due - owedForMonth);
      if (owedForMonth) note = `, ${usd(owedForMonth)} of it still owed`;
    } else { paid = null; note = `; ${usd(bal.amount)} is owed now, not split by month, so what came in is not said`; }
    rows.push({ unit, tenant: here.tenantName, rentDue: due, rentPaid: paid, status: "occupied", said: `${sayUnit(unit)}, ${here.tenantName}: ${usd(due)} due${paid != null ? `, ${usd(paid)} collected` : ""}${note}` });
  }
  return rows;
}

export async function execOwnerStatement(biz: Biz, args: Record<string, unknown>): Promise<string> {
  const month = monthOf(args.month);
  if (!month) return `No statement was made: the month did not come through.\n${resultLine({ notKept: { field: "month", came: String(args.month ?? ""), takes: "YYYY-MM" } }, [{ job: "owner_statement" }])}`;
  let properties: Awaited<ReturnType<typeof listProperties>>;
  try { properties = await listProperties(biz.id); }
  catch { return "Your buildings could not be read just now, so no statement was made."; }
  if (!properties.length) return "There is no building on file yet, so no statement was made.";
  const picked = propertyForWrite(properties as Array<{ id: number; address: string }>, args.propertyId, typeof args.property === "string" ? args.property : "");
  if ("ask" in picked) return picked.ask;
  const building = picked.found as { id: number; address: string; city?: string | null; ownerContactId?: number | null };
  let tenancies: Tenancy[];
  try {
    const rows = (await (await import("./propertyWork")).tenanciesOf(biz.id, building.id)) as TenancyRow[];
    const facts = await tenancyFacts(biz.id, rows);
    tenancies = rows.map((t) => ({ ...t, balance: facts.get(t.id)?.balance }));
  }
  catch { return `The tenants at ${building.address} could not be read just now, so no statement was made.`; }
  // The building's open vacancies, so a unit with no tenancy on file is still on the statement as vacant.
  let vacancies: string[];
  try { vacancies = (await (await import("./leasingRules")).leasings(biz.id, true)).filter((l) => !l.closed && l.propertyId === building.id).map((l) => l.unit); }
  catch { return `The vacancies at ${building.address} could not be read just now, so no statement was made.`; }
  if (!tenancies.length && !vacancies.length) return `No tenant or unit is on file at ${building.address}, so there is nothing to put on a statement for ${month.label}.`;
  const units = unitsForMonth(tenancies, month, vacancies);

  // The owner and their fee, from their own file; none is said, never assumed.
  let landlordName: string | null = null;
  let feePct: number | null = null, feeFlat: number | null = null;
  if (building.ownerContactId) {
    try {
      const { readOwnerFile } = await import("./ownerStore");
      const { contactsRead } = await import("../../contactsRead");
      const f = await readOwnerFile(biz.id, building.ownerContactId);
      feePct = f.feePercent ?? null; feeFlat = f.feeFlat ?? null;
      landlordName = (await contactsRead<{ id: number; name: string }>(biz.id)).find((c) => c.id === building.ownerContactId)?.name ?? null;
    } catch { return `The owner's file for ${building.address} could not be read just now, so no statement was made.`; }
  }
  let business: Awaited<ReturnType<typeof getBusinessById>>;
  try { business = await getBusinessById(biz.id); }
  catch { return "Your business could not be read just now, so no statement was made."; }
  if (!business) return "Your business is not on file, so no statement was made.";
  const inputs: LandlordReportInputs = {
    propertyName: building.address, address: [building.address, building.city].filter(Boolean).join(", "), periodLabel: month.label,
    landlordName, managerName: biz.name,
    units: units.map(({ said: _s, ...u }) => u),
    managementFeePct: feePct, managementFeeFlat: feeFlat,
  } as LandlordReportInputs;
  let made: Awaited<ReturnType<typeof import("./deliverablesRouter").fileLandlordReport>>;
  try { made = await (await import("./deliverablesRouter")).fileLandlordReport(business as never, inputs, building.id); }
  catch (e) { return `The ${month.label} statement for ${building.address} could not be made: ${(e as Error)?.message ?? String(e)}. Nothing was sent.`; }
  const f = made.financials;
  const feeLine = f.managementFee != null ? `your fee ${usd(f.managementFee)}` : `no fee, since no management fee rate is on file${landlordName ? ` for ${landlordName}` : ""}`;
  // ITS CARD, TO OPEN IT FROM THE CHAT (the test lane on T4, 10-13: the statement was made and nothing on the turn opened
  // it). Open and Download, as a flyer's card has; the figures beside them.
  // parse-only: trailing slash on a URL
  const pdf = `${ENV.appUrl.replace(/\/+$/, "")}/d/${made.slug}.pdf`;
  const card: DiffCard = {
    kind: "diff",
    title: `${building.address}: ${month.label}`,
    subtitle: landlordName ? `Owner statement for ${landlordName}` : "Owner statement",
    status: { label: "Made, not sent", tone: "good" },
    changes: [
      { field: "Rent due", after: usd(f.rentDue) },
      { field: "Collected", after: usd(f.rentCollected) },
      { field: "Management fee", after: f.managementFee != null ? usd(f.managementFee) : "no rate on file" },
      { field: "Net to owner", after: usd(f.netToOwner) },
    ],
    links: [
      { label: "Open", url: pdf, primary: true, icon: "open" },
      { label: "Download PDF", url: `${pdf}?download=1`, icon: "download" },
    ],
    // The earlier one it replaces, by its number, on the card too (the test lane on T4, 10-13: only the reply said it).
    note: `${made.replaced?.length ? `Replaces ${made.replaced.map((r) => `#${r.id}`).join(", ")}, kept as replaced. ` : ""}Nothing has been sent.`,
    agent: agentTypeFor("monthly_landlord_report"),
  };
  const lines = [
    `**The ${month.label} statement for ${building.address} is made, from your records**: rent due ${usd(f.rentDue)}, collected ${usd(f.rentCollected)}${f.arrears ? `, ${usd(f.arrears)} not collected` : ""}; ${feeLine}; net to the owner ${usd(f.netToOwner)}. Nothing has been sent.`,
    ...units.map((u) => `- ${u.said}`),
    ...(made.replacedNote ? [made.replacedNote] : []),
  ];
  const said = replyWithCard(card, lines) ?? [...lines, pdf].join("\n");
  return [
    said,
    "",
    resultLine({ documentId: made.id, ...(f.managementFee == null && building.ownerContactId ? { feeOnFile: false } : {}) }, [
      ...(f.managementFee == null && building.ownerContactId ? [{ job: "change_a_record", kind: "property", ids: { targetId: building.id, contactId: building.ownerContactId }, args: { op: "owner", fields: ["feePercent", "feeFlat"] } }, { job: "fill_document", kind: "owner_statement" }] : [])]),
  ].join("\n");
}
