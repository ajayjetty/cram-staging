/**
 * WHAT TENANCIES, BUILDINGS AND MOVE-INS ARE, READ, DECLARED AS VIEWS ON THEIR DESCRIPTIONS (tenancies rebuilt on the
 * descriptions, 10-18). query_records runs them by name (types.ts ViewSpec): who is behind on rent, the leases ending and the
 * recertifications due, one lease as read, every tenant on the book; one building as it stands, the portfolio of the
 * buildings he manages, the owners he manages for, the management fees over a stretch; one move-in or turn in full, and the
 * open ones. Each reads the typed rows through their stores and says them figures first, in his words; nothing here writes.
 */
import { periodForm } from "../../../entities/datePrecision";
import { stageLabel } from "../../../../shared/dealStage";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { businessDocuments, deliverables } from "../../../../drizzle/schema";
import { rowsOf } from "../../../entities/store";
import { UPLOAD } from "../../../entities/horizontal/upload";
import { getDb } from "../../../db";
import type { RecordRow, ViewOnly, ViewSpec } from "../../../records/types";
import { dateWindow, EXACT_DATES, monthWindow } from "../../../records/dates";
import type { ListCard } from "../../../../shared/cards";
import { agentTypeFor } from "../../../../shared/workOwners";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import { contactsRead } from "../../../contactsRead";
import { forClaude } from "../../../whichOne";
import { replyWithCard } from "../cardText";
import { dayIn, inPlace, leaseState } from "../leaseDay";
import { keptFor, kindOf, marketUse } from "../propertyKinds";
import { rentMonthlyShown, tenancyRentShown } from "../rentWords";
import { periodKey, statementKey } from "../statementKey";
import { sayUnit } from "../units";
import { currentTenancies, pastTenancies, tenancyById, tenancyRows, type Tenancy } from "../tenancyStore";
import { askingRentsLine } from "../askingRents";
import { tenancyFacts, type TenancyFacts } from "../tenancyFacts";
import { heldRowsOf } from "../heldSendStore";
import { readVacancies } from "../leasingStore";
import { readOwnerFile } from "../ownerStore";
import { TENANCY } from "./tenancy";
import { rentByYear, type YearTerms } from "./leaseYears";
import { COULD_NOT_READ, unreadLeaseFiles, buildingFacts, buildingsOf, checklistWithRepairs, describePortfolio, linkedRepairs, moveInById, moveIns, owedLine, quoteWaitsRule, repairsSeen, statementsOf, summarise, untiedLine } from "./tenancyReads";
import { Cap, daysBetween, depositLines, kindFacts, lateChargeSaid, leavingLine, leftOf, linesSaid, nameOfMove, plural, promiseState, sayChecklist, sayDay, turnRowExtra, usd, whoOfMove } from "./tenancyShared";
import { ownerPageUrl } from "./propertyOps";
import { factsLine } from "../../../entities/display";
import { notDone } from "../../../_core/notDone";
import { dealInBook } from "./deal";

const DAY = TENANCY.schemaOf("leaseStartOn");
type Building = Awaited<ReturnType<typeof buildingsOf>>[number];
const whereOf = (t: Pick<Tenancy, "propertyId" | "unit">, buildings: Building[]) => `${buildings.find((b) => b.id === t.propertyId)?.address ?? "a building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`; // rule4-ok: names a building whose address is not on file in our line
const todayIn = (tz: string, nowMs: number) => dayIn(tz, new Date(nowMs));

// ── Who is behind on rent ────────────────────────────────────────────────────────

/** Who is behind, counted from the rows: each tenant, and the total at risk per building and in all. Pure. */
export function lateRentLines(rows: Array<{ t: Tenancy; f: TenancyFacts }>, buildings: Building[], today: string, sent: ReadonlySet<number>, tz: string): string[] {
  const dayOf = (iso: string) => (iso.length > 10 ? new Date(iso).toLocaleDateString("en-CA", { timeZone: tz }) : iso);
  const behind = rows.filter((x) => x.f.balance?.amount != null && x.f.balance.amount > 0).sort((a, b) => b.f.balance!.amount - a.f.balance!.amount);
  if (!behind.length) return [];
  const out = [`${behind.length} tenant${behind.length === 1 ? " is" : "s are"} behind, ${usd(behind.reduce((s, x) => s + x.f.balance!.amount, 0))} in all:`];
  for (const { t, f } of behind) {
    const days = f.balance!.since ? daysBetween(f.balance!.since, today) : null;
    const lastTold = [...(f.told ?? [])].pop();
    // A message is "told" only once it has gone: drafted and held, the tenant has heard nothing.
    const wasSent = (id: number | undefined) => id != null && sent.has(id);
    const toldLine = !lastTold ? "not told yet"
      : wasSent(lastTold.heldTaskId) || lastTold.heldTaskId == null ? `last told ${sayDay(dayOf(lastTold.at))} (a ${lastTold.kind})`
      : `a ${lastTold.kind} drafted ${sayDay(dayOf(lastTold.at))}, held and not sent, so not told yet`;
    const ordered = [...(f.promises ?? [])].sort((a, b) => a.by.localeCompare(b.by));
    const live = ordered.filter((p) => p.kept !== true);
    const promises = (live.length ? live : ordered).map((p) => (p.heldTaskId != null && p.kept === undefined && !wasSent(p.heldTaskId)
      ? `${usd(p.amount)} by ${sayDay(p.by)} is in a plan not sent yet`
      : `promised ${usd(p.amount)} by ${sayDay(p.by)}: ${promiseState(p, today)}${promiseState(p, today) === "not kept" && p.kept === undefined ? ", as far as the records say" : ""}`));
    const lines = f.balance!.lines;
    const linesSum = lines?.length ? Math.round(lines.reduce((x, y) => x + y.amount, 0) * 100) / 100 : null;
    const late = lateChargeSaid(f, today);
    out.push(`- #${t.id} ${t.tenantName} at ${whereOf(t, buildings)}: ${usd(f.balance!.amount)} behind as of ${sayDay(f.balance!.asOf)}${lines?.length ? (Math.abs(linesSum! - f.balance!.amount) < 0.01 ? ` (${linesSaid(lines)})` : ` (the charges on file add to ${usd(linesSum!)}: ${linesSaid(lines)})`) : ""}${days != null && days > 0 ? `, ${days} day${days === 1 ? "" : "s"} now` : ""}${t.rentMonthly != null ? `; rent ${rentMonthlyShown(t.rentMonthly)}` : ""}; ${toldLine}${promises.length ? `; ${promises.join("; ")}` : ""}${late ? `; ${late}` : ""}.`);
  }
  const by = new Map<number, number>();
  for (const { t, f } of behind) by.set(t.propertyId, (by.get(t.propertyId) ?? 0) + f.balance!.amount);
  out.push("At risk by building: " + Array.from(by, ([pid, amt]) => `${buildings.find((b) => b.id === pid)?.address ?? "a building"} ${usd(amt)}`).join("; ") + "."); // rule4-ok: names a building whose address is not on file in our line
  return out;
}

async function lateRent(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number; only?: ViewOnly }) {
  const propertyId = typeof args.propertyId === "number" ? args.propertyId : null;
  // NARROWED BY ANY FACT OF A TENANCY (the view's filters, ViewSpec.filtered: the tenancy's whole generated search form, run
  // in SQL through its store): only the tenancies they kept; one with none of a filtered fact is named under the list.
  const only = ctx.only;
  const inSearch = (t: Tenancy) => !only || only.ids.has(t.id);
  const noneLines = only ? only.none.map((n) => `Not counted, ${n.what}: ${n.records.map((r) => `#${r.id} ${r.label}`).join(", ")}.`) : [];
  const narrowed = only ? " of the tenants that search finds" : "";
  const [all, buildings] = [await currentTenancies(businessId), await buildingsOf(businessId)];
  const mine = all.filter((t) => (propertyId == null || t.propertyId === propertyId) && inSearch(t));
  const factsBy = await tenancyFacts(businessId, mine);
  const rows = mine.map((t) => ({ t, f: factsBy.get(t.id) ?? {} }));
  // Which of the held messages have gone: only those count as told. A failed read is thrown, never "nobody was told".
  const heldIds = Array.from(new Set(rows.flatMap((x) => [...(x.f.told ?? []).map((e) => e.heldTaskId), ...(x.f.promises ?? []).map((p) => p.heldTaskId)]).filter((n): n is number => n != null)));
  const sent = new Set<number>(heldIds.length ? (await heldRowsOf(businessId, { taskIds: heldIds, status: ["sent"] })).map((r) => r.taskId) : []);
  const lines = lateRentLines(rows, buildings, todayIn(ctx.tz, ctx.nowMs), sent, ctx.tz);
  // Who has moved out and still owes is behind too, under a line of their own (and a lease that fell through, apart).
  const gone = (await pastTenancies(businessId)).filter((t) => (propertyId == null || t.propertyId === propertyId) && inSearch(t) && t.balanceAmount != null && t.balanceAmount > 0);
  const group = (xs: Tenancy[], lead: string) => (xs.length ? [`${lead} (${usd(xs.reduce((s, x) => s + Number(x.balanceAmount), 0))}):`, ...xs.map((x) => `- #${x.id} ${x.tenantName} at ${whereOf(x, buildings)}: ${usd(Number(x.balanceAmount))}`)] : []);
  const goneLines = [...group(gone.filter((x) => !x.fellThroughOn), "Moved out and still owing"), ...group(gone.filter((x) => !!x.fellThroughOn), "Lease fell through before it started, with money still recorded as owed")];
  const searched = only?.said.length ? [`Searched: ${only.said.join("; ")}.`] : [];
  if (!lines.length) {
    if (goneLines.length) return { text: [`Nobody who is a tenant now${narrowed} is on file as behind on rent${propertyId != null ? " at that building" : ""}.`, ...goneLines, ...noneLines, ...searched].join("\n") };
    return { text: [all.length ? `Nobody${narrowed} is on file as behind on rent${propertyId != null ? " at that building" : ""}. A balance goes on file when you say it ("Sam Lee is $4,500 behind"); it is not read from a rent roll yet.` : "No tenant is on file yet, so there is no rent to be behind on.", ...noneLines, ...searched].join("\n") };
  }
  return { text: [...lines, ...(goneLines.length ? ["", ...goneLines] : []), ...(noneLines.length ? ["", ...noneLines] : []), ...searched].join("\n") };
}

// ── Leases ending, and recertifications ──────────────────────────────────────────

async function renewals(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const today = todayIn(ctx.tz, ctx.nowMs);
  const toDate = typeof args.toDate === "string" ? args.toDate : null;
  const asked = typeof args.withinDays === "number" ? args.withinDays : null;
  // The window he asked for: any whole number of days, or the stretch to the day he named; 180 when none.
  const within = asked ?? (toDate ? Math.max(0, daysBetween(today, toDate)) : 180);
  const windowSaid = toDate && asked == null ? `by ${sayDay(toDate)}` : `in the next ${within} days`;
  const propertyId = typeof args.propertyId === "number" ? args.propertyId : null;
  const [all, buildings] = [await currentTenancies(businessId), await buildingsOf(businessId)];
  if (!all.length) return { text: "No tenant is on file yet, so there is no lease to renew." };
  const mine = all.filter((t) => propertyId == null || t.propertyId === propertyId);
  const factsBy = await tenancyFacts(businessId, mine);
  const rows = mine.map((t) => ({ t, f: factsBy.get(t.id) ?? {}, end: t.leaseEndOn }));
  const due = rows.filter((x) => x.end && daysBetween(today, x.end) <= within).sort((a, b) => a.end!.localeCompare(b.end!));
  const unread = rows.filter((x) => !x.end);
  // What his exports ask, by town and kind of space, once each (askingRents.ts: the listing's typed filters, in its store).
  const asking = new Map<string, string>();
  for (const { t } of due) {
    const b = buildings.find((x) => x.id === t.propertyId);
    const key = `${b?.city ?? ""}|${marketUse(b?.propertyType) ?? ""}`;
    if (asking.has(key)) continue;
    try { asking.set(key, await askingRentsLine(businessId, b?.city, marketUse(b?.propertyType))); }
    catch (e) {
      console.error(`[renewals] biz=${businessId}: the asking rents could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      asking.set(key, notDone("The asking rents in your exports could not be read just now."));
    }
  }
  const signed = due.length ? await (await import("../compsStore")).compsNear(businessId, { kind: "lease" }) : [];
  const out: string[] = [];
  const line = ({ t, end, f }: (typeof due)[number]): void => {
    const b = buildings.find((x) => x.id === t.propertyId);
    const left = daysBetween(today, end!);
    const r = f.renewal;
    const here = b?.city ? signed.filter((c) => (c.town ?? "").trim().toLowerCase() === b.city!.trim().toLowerCase() && c.rentYear != null) : [];
    const comps = here.length ? ` Signed leases in your comps for ${b!.city}: ${here.length}, the newest ${here[0].address} at $${here[0].rentYear!.toFixed(2)}/SF/yr${here[0].leaseType ? ` ${here[0].leaseType}` : ""}, signed ${here[0].dealDate ? sayDay(here[0].dealDate) : "a day the file does not give"}.` : "";
    out.push(`- #${t.id} ${t.tenantName} at ${whereOf(t, buildings)}: ${left < 0 ? `ended ${sayDay(end!)}, ${-left} ${-left === 1 ? "day" : "days"} ago` : `ends ${sayDay(end!)}, ${left} days left`}${tenancyRentShown(t) ? `; rent ${tenancyRentShown(t)}` : "; no rent on file"}; ${f.moveOut ? `notice given${f.moveOut.moveOutOn ? `, out ${sayDay(periodForm(f.moveOut.moveOutOn, f.moveOut.moveOutOnPrecision))}` : ""}` : `renewal ${r ? `${r.status}${r.newRentMonthly != null ? ` at ${rentMonthlyShown(r.newRentMonthly)}` : ""} (${sayDay(new Date(r.at).toLocaleDateString("en-CA", { timeZone: ctx.tz }))})${r.status === "signed" ? ", but the new end is not on the lease: say the day it now runs to" : ""}` : "not started"}`}. ${asking.get(`${b?.city ?? ""}|${marketUse(b?.propertyType) ?? ""}`) ?? ""}${comps}`);
  };
  // An ended lease is said as ended, on its day, under its own heading, the longest ago first; nothing says holding over.
  const ended = due.filter((x) => daysBetween(today, x.end!) < 0);
  const coming = due.filter((x) => daysBetween(today, x.end!) >= 0);
  if (ended.length) { out.push(`Leases that have ended, with the tenant still on file (${ended.length}), the longest ago first:`); ended.forEach(line); }
  if (!coming.length) out.push(`No lease ends ${windowSaid}.`);
  else { out.push(`Leases ending ${windowSaid} (${coming.length}), soonest first:`); coming.forEach(line); }
  if (unread.length) out.push(`Lease end not on file as a day, so not counted: ${unread.map((x) => `#${x.t.id} ${x.t.tenantName}`).join("; ")}.`);
  // Recertifications (affordable housing): each household whose day falls inside the window or has passed; the day is his.
  const recert = rows.filter((x) => x.f.recertifyBy && daysBetween(today, x.f.recertifyBy) <= within).sort((a, b) => a.f.recertifyBy!.localeCompare(b.f.recertifyBy!));
  const affordable = new Set(buildings.filter((b) => kindOf(b.propertyType).family === "affordable").map((b) => b.id));
  const none = rows.filter((x) => affordable.has(x.t.propertyId) && !x.f.recertifyBy);
  if (recert.length) {
    out.push(`Recertifications due in the next ${within} days or past (${recert.length}), soonest first:`);
    for (const { t, f } of recert) {
      const left = daysBetween(today, f.recertifyBy!);
      out.push(`- #${t.id} ${t.tenantName} at ${whereOf(t, buildings)}: due ${sayDay(f.recertifyBy!)}, ${left < 0 ? `${-left} days ago (PAST DUE)` : `${left} days left`}${f.certifiedOn ? `; last certified ${sayDay(f.certifiedOn)}` : "; no certification day on file"}.`);
    }
  }
  if (none.length) out.push(`In affordable housing with no recertification day on file, so not counted: ${none.map((x) => `#${x.t.id} ${x.t.tenantName}`).join("; ")}. I do not work a due date out; say the day the program gives.`);
  return { text: out.join("\n") };
}

// ── One lease, as read ───────────────────────────────────────────────────────────

type Quoted = { value?: string; quote?: string; page?: number; source?: string; signed?: boolean; origin?: string; readOn?: string };
const quoted = (x: Quoted) => `${x.quote ? ` ("${x.quote}"${x.page ? `, page ${x.page}` : ""}${x.source === "amendment" ? ", from the amendment" : ""})` : ""}${x.signed ? ", signed" : x.origin === "chat" ? ", agreed, not signed yet" : ""}`;

async function leaseRead(businessId: number, row: RecordRow | null) {
  const t = await tenancyById(businessId, row!.id);
  if (!t) return { text: "That tenant is not on file." };
  const b = (await buildingsOf(businessId)).find((x) => x.id === t.propertyId);
  const head = `${t.tenantName} at ${b?.address ?? "their building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}: lease ${t.leaseStartOn ? `from ${sayDay(t.leaseStartOn)}` : "start not on file"}, ${t.leaseEndOn ? `to ${sayDay(t.leaseEndOn)}` : "end not on file"}; rent ${t.rentMonthly != null ? `${usd(Number(t.rentMonthly))} a month` : tenancyRentShown(t) || "not on file"}${kindFacts(t)}.`; // rule4-ok: names a building whose address is not on file in our line
  const kept = (t.terms ?? null) as { terms?: Record<string, unknown>; readOn?: string; amendments?: number[]; proposed?: unknown[] } | null;
  // THE NOTES HE KEPT ON THIS TENANT, said with the lease (the old lease read's, the realtor's #3762); unread, that is said.
  const { linkedNotes } = await import("../noteLinks");
  const notes = await linkedNotes(businessId, { tenancyId: t.id }).catch((e: unknown) => {
    console.error(`[lease view] biz=${businessId}: the notes on tenancy ${t.id} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  const notesLine = notes === null ? [notDone(`The notes kept on ${t.tenantName} could not be read just now.`)] : notes.length ? [`Notes kept on ${t.tenantName}: ${notes.map((n) => `"${n.body}"`).join("; ")}.`] : [];
  if (!kept?.terms) {
    // A lease file on file and not read into any tenancy yet is said, so it is never told as missing.
    const waiting = await unreadLeaseFiles(businessId).then((f) => (f.length ? `${f.length === 1 ? "A file named as a lease is" : `${f.length} files named as a lease are`} on file and not yet read into a tenancy: ${f.map((x) => x.fileName).join("; ")}.` : ""), (e: unknown) => {
      console.error(`[lease view] biz=${businessId}: whether a lease file is waiting could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return notDone("Whether a lease is already among your files could not be read just now.");
    });
    return { text: [head, `No lease has been read for ${t.tenantName}.`, ...notesLine, ...(waiting ? ["", waiting] : [])].join("\n") };
  }
  const k = kept.terms as Record<string, Quoted & Record<string, unknown>> & { rentSteps?: Array<Quoted & { from?: string; replacedBy?: string }>; options?: Array<Quoted & { kind?: string; noticeBy?: string; noticeDays?: number }>; repairs?: Array<Quoted & { item?: string; who?: string }>; replaced?: Array<{ term: string; was: Quoted; on: string }> };
  const one = (label: string, x: (Quoted & Record<string, unknown>) | undefined, more = "") => (x ? [`- ${label}: ${leaseDaySaid(String(x.value ?? ""))}${more}${quoted(x)}`] : []);
  const yearly = rentByYear(k as unknown as YearTerms);
  const lines = [
    `${head}`,
    `The lease as read${kept.readOn ? ` on ${sayDay(kept.readOn)}` : ""}${kept.amendments?.length ? `, with ${plural(kept.amendments.length, "amendment")} read into it` : ""}:`,
    ...one("Start", k.start), ...one("End", k.end),
    ...(k.rentSteps ?? []).map((s) => `- Rent from ${leaseDaySaid(String(s.from ?? ""))}: ${s.value ?? ""}${quoted(s)}${s.replacedBy ? `, replaced by the amendment's step from ${leaseDaySaid(s.replacedBy)} (kept as history, not in force)` : ""}`),
    // Each lease year's rent, worked out from the stored steps and their yearly rise (leaseYears.ts), said as worked out.
    ...(yearly.length ? [`- Rent each lease year, worked out from the terms (not written in the lease): ${yearly.join("; ")}`] : []),
    ...(k.options ?? []).map((o) => `- Option to ${o.kind ?? "act"}: ${o.value ?? ""}${o.noticeBy ? `, notice by ${sayDay(o.noticeBy)}` : o.noticeDays ? `, notice ${o.noticeDays} days before the end` : ""}${quoted(o)}`),
    ...one("Triple net", k.nnn, k.nnn?.cap ? `, cap ${String(k.nnn.cap)}` : ""), ...one("Deposit", k.deposit),
    ...one("Insurance", k.insurance, k.insurance?.renewBy ? `, renewed by ${sayDay(String(k.insurance.renewBy))}` : ""),
    ...(k.repairs ?? []).map((r) => `- Repairs, ${r.item ?? ""}: the ${r.who ?? ""}${quoted(r)}`),
    ...one("Premises", k.premises, typeof k.premises?.sf === "number" ? `, ${k.premises.sf.toLocaleString("en-US")} SF` : ""), ...one("Lease dated", k.dated),
    ...(k.replaced ?? []).map((r) => `- Replaced: the ${r.term} was ${r.was.value ?? ""}${r.on ? ` (replaced ${leaseDaySaid(r.on)})` : ""}${quoted(r.was)}`),
    ...(kept.proposed?.length ? [`${plural(kept.proposed.length, "unsigned amendment")} kept beside it as proposed; nothing in ${kept.proposed.length === 1 ? "it" : "them"} is in force.`] : []),
    ...notesLine,
  ];
  return { text: lines.join("\n") };
}

// ── Every tenant on the book ─────────────────────────────────────────────────────

async function allTenants(businessId: number, _row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const [rows, props] = [await tenancyRows(businessId), await buildingsOf(businessId)];
  const open = (await readVacancies(businessId)).filter((x) => !x.closed);
  const today = todayIn(ctx.tz, ctx.nowMs);
  const live = rows.filter((t) => leaseState(t, today) !== "past");
  if (!live.length) return { text: "No tenants on file." };
  const byId = new Map(props.map((p) => [p.id, p] as const));
  const where = (id: number) => { const p = byId.get(id); return p ? p.address + (p.city ? `, ${p.city}` : "") : "a building"; };
  const sorted = [...live].sort((a, b) => where(a.propertyId).localeCompare(where(b.propertyId)) || (a.unit ?? "").localeCompare(b.unit ?? "", undefined, { numeric: true }));
  const shown = sorted;
  const buildings = new Set(live.map((t) => t.propertyId)).size;
  const meta = (t: Tenancy) => leaseState(t, today) === "future"
    ? `not in place yet: ${t.leaseStartOn ? `starts ${leaseDaySaid(t.leaseStartOn)}` : "the lease has not started"}${t.leaseEndOn ? `, to ${leaseDaySaid(t.leaseEndOn)}` : ""}`
    : [t.leaseStartOn ? `from ${leaseDaySaid(t.leaseStartOn)}` : "", t.leaseEndOn ? `to ${leaseDaySaid(t.leaseEndOn)}` : ""].filter(Boolean).join(" ") || "lease dates not on file";
  const card: ListCard = {
    kind: "list", title: "Your tenants",
    subtitle: `${live.length} tenant${live.length === 1 ? "" : "s"} in ${buildings} building${buildings === 1 ? "" : "s"}${open.length ? `; ${open.length} space${open.length === 1 ? "" : "s"} vacant` : ""}`,
    rows: [
      ...shown.map((t) => ({ name: `${t.unit ? `${t.unit} · ` : ""}${t.tenantName}`, meta: `${where(t.propertyId)} · ${meta(t)}`, right: tenancyRentShown(t) ? `rent ${tenancyRentShown(t)}` : "rent not on file" })),
      ...open.map((v) => ({ name: `${v.unit.trim() ? `${v.unit.trim()} · ` : ""}vacant`, meta: `${where(v.propertyId)} · open for lease, ${v.prospects.length} enquir${v.prospects.length === 1 ? "y" : "ies"}`, right: "vacant" })),
    ],
    total: live.length + open.length,
    links: [{ label: "Property Management", link: "/app/management", icon: "open" }],
    agent: agentTypeFor("deal_opened"),
  };
  const lines: string[] = [`**Your tenants**: ${card.subtitle}.`];
  let at = -1;
  for (const t of shown) {
    if (t.propertyId !== at) { at = t.propertyId; lines.push(`${where(at)} (#${at}):`); }
    lines.push(`- #${t.id} ${t.unit ? `${t.unit} ` : ""}${t.tenantName}: ${meta(t)}${tenancyRentShown(t) ? `, rent ${tenancyRentShown(t)}` : ""}.`);
  }
  if (open.length) {
    lines.push(`Vacant, open for lease (${open.length}):`);
    for (const v of open) lines.push(`- ${where(v.propertyId)}${v.unit.trim() ? `, ${sayUnit(v.unit)}` : ", the building"}: ${v.prospects.length} enquir${v.prospects.length === 1 ? "y" : "ies"} on it.`);
  }
  return { text: replyWithCard(card, lines) ?? lines.join("\n") };
}

export const TENANCY_VIEWS: Record<string, ViewSpec> = {
  late: {
    describe: "who is behind on rent: each tenant's balance, what it is made of, how long, what they were told and promised, the late charge he stated; who moved out still owing", one: false,
    form: { propertyId: z.number().int().positive().optional().describe("One building, by its #id.") },
    filtered: true,
    example: { say: "who is behind on rent?" },
    run: lateRent,
  },
  renewals: {
    describe: "the leases ending within a window (default 180 days) or already ended, with where each renewal stands and what his exports ask in that town; recertifications due", one: false,
    form: {
      withinDays: z.number().int().positive().max(3650).optional().describe("The number of days he asked about: 60, 90, 548."),
      toDate: DAY.optional().describe("The last day of the stretch he named (YYYY-MM-DD): \"this year\" is December 31."),
      propertyId: z.number().int().positive().optional().describe("One building, by its #id."),
    },
    example: { say: "which leases end in the next 90 days?", args: { withinDays: 90 } },
    run: renewals,
  },
  lease: {
    describe: "one tenant's lease: its days and rent on file, the lease as read term by term with the lease's own words, its rent each lease year worked out from its steps, and the notes he kept on the tenant", one: true,
    example: { say: "what does Sam's lease say?" },
    run: (biz, row) => leaseRead(biz, row),
  },
  all_tenants: {
    describe: "every tenant on the book, building by building, with lease dates and rent, and the vacant spaces", one: false,
    example: { say: "who are my tenants and when does each lease end?" },
    run: allTenants,
  },
};

// ── One building as it stands ────────────────────────────────────────────────────

async function buildingStatus(businessId: number, row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const p = (await buildingsOf(businessId)).find((x) => x.id === row!.id);
  if (!p) return { text: "That building is not on file." };
  const { PROPERTY_STORE } = await import("./index");
  const proj = await PROPERTY_STORE.get(businessId, p.id);
  const today = todayIn(ctx.tz, ctx.nowMs);
  const tenants = (await tenancyRows(businessId, { propertyId: [p.id] })).sort((a, b) => (a.unit ?? "￿").localeCompare(b.unit ?? "￿")); // rule4-ok: sort key, a tenancy with no unit goes last
  const current = tenants.filter((t) => inPlace(t, today));
  const starting = tenants.filter((t) => leaseState(t, today) === "future");
  // The files on the building through the upload's contract (none taken off), newest first.
  const docs = await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, { propertyId: [p.id] });
  const { withTracks } = await import("../dealTrackStore");
  const { dealRowsOf } = await import("../deals");
  const onDeals = await withTracks(businessId, (await dealRowsOf(businessId, { propertyId: [p.id] })).filter((d) => dealInBook(d)));
  const { byStanding, dealName, dealStanding, GROUP_HEAD } = await import("../dealStanding");
  const kind = kindOf(p.propertyType);
  const when = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: ctx.tz }) : "");
  const card: ListCard = {
    kind: "list",
    title: p.address + (p.city ? `, ${p.city}` : ""),
    subtitle: [kind.label, p.buildingSf ? `${p.buildingSf.toLocaleString("en-US")} sf` : "", p.managed ? "managed by you" : ""].filter(Boolean).join(" · ") || undefined,
    rows: [
      ...current.map((t) => ({ name: `${t.unit ? `${t.unit} · ` : ""}${t.tenantName}`, meta: [t.leaseStartOn ? `from ${leaseDaySaid(t.leaseStartOn)}` : "", t.leaseEndOn ? `to ${leaseDaySaid(t.leaseEndOn)}` : ""].filter(Boolean).join(" ") || "lease dates not on file", right: tenancyRentShown(t) ? `rent ${tenancyRentShown(t)}` : "rent not on file" })),
      ...starting.map((t) => ({ name: `${t.unit ? `${t.unit} · ` : ""}${t.tenantName}`, meta: `not in place yet: ${t.leaseStartOn ? `starts ${leaseDaySaid(t.leaseStartOn)}` : "the lease has not started"}${t.leaseEndOn ? `, to ${leaseDaySaid(t.leaseEndOn)}` : ""}`, right: tenancyRentShown(t) || "starting" })),
      // parse-only: a typed deal-kind key shown with spaces
      ...onDeals.map((x) => ({ name: dealName(x.title, { id: x.id, address: p.address }), meta: `${String(x.kind).split("_").join(" ")} · ${stageLabel(String(x.kind), String(x.stage)).toLowerCase()}`, right: "deal" })),
      ...docs.map((x) => ({ name: x.label ?? x.fileName, meta: `${x.fileName} · ${when(x.createdAt)}`, right: "document" })),
    ],
    total: current.length + starting.length + onDeals.length + docs.length,
    links: [{ label: "Property Management", link: "/app/management", icon: "open" }],
    note: current.length || starting.length ? undefined : "No tenants on file. A tenant can be added here, or an AppFolio rent roll imported.",
    agent: agentTypeFor("deal_opened"),
  };
  // What is coming up at it includes its repairs: those open here, and its repeat jobs with their next day.
  // Its repairs and its notes are parts: one that cannot be read is said as that in its place, never as none.
  const every = (j: { everyDays: number; everyMonths?: number | null }) => (j.everyMonths ? `every ${j.everyMonths === 1 ? "month" : `${j.everyMonths} months`}` : `every ${j.everyDays} days`);
  let repairLines: string[];
  try {
    const repairs = (await repairsSeen(businessId)).filter((x) => x.r.propertyId === p.id && x.r.status !== "done");
    const repeats = (await (await import("../repairRules")).repeatJobs(businessId)).filter((j) => j.propertyId === p.id).sort((a, b) => a.next.localeCompare(b.next));
    repairLines = [
      repairs.length ? `Open repairs (${repairs.length}): ${repairs.map(({ r }) => `#${r.taskId} ${r.issue} (${r.status === "dispatched" ? "someone sent" : "nobody sent yet"}${r.urgency === "emergency" ? ", urgent" : ""})`).join("; ")}.` : "No repair is open here.",
      repeats.length ? `Coming up (repeat jobs): ${repeats.map((j) => `${j.what}, ${every(j as never)}, next ${leaseDaySaid(j.next)}`).join("; ")}.` : "",
    ];
  } catch (e) {
    console.error(`[building status] biz=${businessId} building ${p.id}: repairs not read: ${(e as Error)?.message ?? String(e)}`);
    repairLines = [notDone("The repairs here could not be read just now.")];
  }
  const { linkedNotes } = await import("../noteLinks");
  let notesRead = true;
  const notesMissed = (e: unknown) => { notesRead = false; console.error(`[building status] biz=${businessId} building ${p.id}: notes not read: ${(e as Error)?.message ?? String(e)}`); return [] as Array<{ id: number; body: string }>; };
  const onBuilding = await linkedNotes(businessId, { propertyId: p.id }).catch(notesMissed);
  const onTenants = (await Promise.all([...current, ...starting].map(async (t) => ({ t, n: await linkedNotes(businessId, { tenancyId: t.id }).catch(notesMissed) })))).filter((x) => x.n.length);
  // The building's figures as the display projection says them, from its contract (the deal's panel says the same).
  const figures = proj ? factsLine(PROPERTY_STORE.contract, proj, ["askingPrice", "buildingSf", "lotSf", "tenantCount", "grossRentYear", "dockHighDoors"]) : null;
  const noGuarantor = current.filter((t) => !t.guarantorName);
  const noRecert = current.filter((t) => !t.recertifyBy);
  const lines = [
    `**${card.title}** (#${p.id})${card.subtitle ? ` (${card.subtitle})` : ""}.`,
    kind.kind ? `Kind: ${kind.label}. Kept for it: ${keptFor(kind.family)}.` : "No kind is on file for this building.",
    `${figures ? `The building: ${figures}.` : ""}${p.buildingSf ? "" : `${figures ? " " : ""}Its size is not on file.`}`,
    current.length ? `Tenants: ${current.map((t) => `#${t.id} ${t.unit ? `${t.unit} ` : ""}${t.tenantName}${t.leaseEndOn ? ` (lease to ${leaseDaySaid(t.leaseEndOn)})` : ""}${tenancyRentShown(t) ? `, rent ${tenancyRentShown(t)}` : ""}${kindFacts(t)}`).join("; ")}.` : (starting.length ? "No tenant is in place yet." : "No tenants on file."),
    starting.length ? `Not in place yet: ${starting.map((t) => `#${t.id} ${t.unit ? `${t.unit} ` : ""}${t.tenantName}, ${t.leaseStartOn ? `starts ${leaseDaySaid(t.leaseStartOn)}` : "the lease has not started"}${t.leaseEndOn ? ` (lease to ${leaseDaySaid(t.leaseEndOn)})` : ""}${tenancyRentShown(t) ? `, rent ${tenancyRentShown(t)}` : ""}`).join("; ")}.` : "",
    kind.family === "student" && noGuarantor.length ? `No guarantor on file: ${noGuarantor.map((t) => t.tenantName).join("; ")}.` : "",
    kind.family === "affordable" && noRecert.length ? `No recertification day on file: ${noRecert.map((t) => t.tenantName).join("; ")}.` : "",
    onDeals.length ? `Deals (${onDeals.length}), by where each stands: ${byStanding(onDeals).map((g) => `${GROUP_HEAD[g.group]}: ${g.rows.map((x) => `#${x.id} ${dealName(x.title, { id: x.id, address: p.address })} (${dealStanding(x).say})`).join("; ")}.`).join(" ")}` : "",
    docs.length ? `Documents: ${docs.map((x) => `#${x.id} ${x.label ?? x.fileName}`).join("; ")}.` : "No documents filed under it yet.",
    ...repairLines,
    onBuilding.length ? `Notes kept on this building: ${onBuilding.map((n) => `"${n.body}"`).join("; ")}.` : "",
    ...onTenants.map((x) => `Notes kept on ${x.t.tenantName}: ${x.n.map((n) => `"${n.body}"`).join("; ")}.`),
    notesRead ? "" : notDone("The notes kept on this building and its tenants could not be read just now."),
  ].filter(Boolean);
  return { text: replyWithCard(card, lines) ?? lines.join("\n") };
}

// ── The portfolio, the owners, the fees ──────────────────────────────────────────

async function managedView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const today = todayIn(ctx.tz, ctx.nowMs);
  let all: Awaited<ReturnType<typeof buildingFacts>>, untied: number;
  try { all = await buildingFacts(businessId); untied = (await statementsOf(businessId)).untied; } catch { return { text: COULD_NOT_READ }; }
  const waits = await quoteWaitsRule();
  if (typeof args.propertyId === "number") {
    const one = all.filter((x) => x.building.id === args.propertyId);
    if (!one.length) return { text: `That building is not among the ones you manage, so there is nothing to count for it.` };
    return { text: describePortfolio(one, today, ctx.nowMs, ctx.tz, waits) };
  }
  return { text: `${describePortfolio(all, today, ctx.nowMs, ctx.tz, waits)}${all.length ? untiedLine(untied) : ""}` };
}

async function byOwnerView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  let all: Awaited<ReturnType<typeof buildingFacts>>;
  try { all = await buildingFacts(businessId); } catch { return { text: COULD_NOT_READ }; }
  const contacts = await contactsRead<{ id: number; name: string }>(businessId);
  const nameOf = (id: number, missing: string) => contacts.find((c) => c.id === id)?.name ?? missing;
  const owned = all.filter((b) => b.building.ownerContactId != null);
  if (!owned.length) {
    // An owner on a building he does not manage is still on file, said as what it is.
    const elsewhere = (await buildingsOf(businessId)).filter((b) => b.ownerContactId != null && b.managed !== true);
    if (!elsewhere.length) return { text: "No building has an owner on file yet." };
    return { text: ["No building you manage has an owner on file.", "Owners on file for buildings not marked as ones you manage:", ...elsewhere.map((b) => `- ${nameOf(b.ownerContactId!, "An owner whose contact is not on file")} owns ${b.address} (#${b.id}).`)].join("\n") };
  }
  const only = typeof args.contactId === "number" ? args.contactId : null;
  const ids = Array.from(new Set(owned.map((b) => b.building.ownerContactId as number))).filter((id) => only == null || id === only);
  if (!ids.length) return { text: "That contact owns no building you manage." };
  const { ownerStillAsked, quoteWaits } = await import("../repairRules");
  const today = todayIn(ctx.tz, ctx.nowMs);
  const out: string[] = [];
  for (const id of ids) {
    const theirs = owned.filter((b) => b.building.ownerContactId === id);
    const file = await readOwnerFile(businessId, id);
    // What waits on them: a quote over their limit on a repair still open, asked of them and not paid since.
    const waiting = theirs.flatMap((b) => b.repairs.filter(({ r, f }) => r.status !== "done" && f.quote?.owner?.contactId === id && ownerStillAsked(f.quote, f.cost)).map(({ r, f }) => `the ${usd(f.quote!.amount)} quote for the ${r.issue} at ${b.building.address}`));
    out.push(
      `**${nameOf(id, "An owner")}** (contact #${id}): ${plural(theirs.length, "building")}; ${file.approvalOver != null ? `anything over ${usd(file.approvalOver)} needs their approval` : "no approval limit on file"}; ${waiting.length ? `WAITING ON THEM: ${waiting.join("; ")}` : "nothing is waiting on them"}; ${file.slug ? `their page: ${ownerPageUrl(file.slug)}` : "no page made yet"}.`,
      ...theirs.map((b) => summarise(b, today, ctx.nowMs, ctx.tz, (f) => quoteWaits(f.quote, f.cost)).line),
      "",
    );
  }
  return { text: out.join("\n").trimEnd() };
}

async function managementFees(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const range = dateWindow(args.fromDate, args.toDate, ctx.nowMs, ctx.tz);
  if (range === "unreadable" || range === null) return { text: `I could not tell which stretch of time to add up. Nothing was read.` };
  // Each statement's building and month as printed and its fee as computed, from its own typed row (deliverableStatements).
  // Each statement's own values through its store (2.10 B, documents), beside its document's row.
  const docs = await db.select({ id: deliverables.id, title: deliverables.title, status: deliverables.status, createdAt: deliverables.createdAt })
    .from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "property_report")));
  const ofDoc = await (await import("./documentParts")).statementsBy(businessId, docs.map((d) => d.id));
  const rows = docs.map((d) => { const s = ofDoc.get(d.id); return { ...d, address: s?.address ?? null, periodLabel: s?.periodLabel ?? null, managementFee: s?.managementFee ?? null }; });
  // In the window: the statement's own period (read as the month it names), else when it was made.
  const inRange = (r: (typeof rows)[number]): boolean => {
    const k = periodKey(String(r.periodLabel ?? "").trim().toLowerCase());
    const period = k.length === 7 && k[4] === "-" ? monthWindow(Number(k.slice(0, 4)), Number(k.slice(5)), ctx.nowMs, ctx.tz) : null;
    const at = period ? period.fromMs : new Date(r.createdAt as never).getTime();
    return at >= range.fromMs && at < range.toMs;
  };
  // Only a READY statement, one per building and period (the newest); those waiting on his yes in the window are said.
  const newest = new Map<string, (typeof rows)[number]>();
  let held = 0;
  for (const r of rows) {
    if (r.status === "needs_owner" && inRange(r)) held++;
    if (r.status !== "ready") continue;
    const i = r;
    const k = statementKey(String(i.address ?? "").trim() || `title:${String(r.title ?? "").trim()}`, i.periodLabel) ?? `row:${r.id}`;
    const had = newest.get(k);
    if (!had || new Date(r.createdAt as never).getTime() > new Date(had.createdAt as never).getTime()) newest.set(k, r);
  }
  const heldLine = held ? ` ${plural(held, "statement")} for ${range.label} ${held === 1 ? "is" : "are"} waiting for your yes and not counted.` : "";
  // The owners of buildings he manages with no fee rate on file: said and asked.
  const managed = (await buildingsOf(businessId)).filter((b) => b.managed === true && b.ownerContactId != null);
  const ownerIds = Array.from(new Set(managed.map((b) => b.ownerContactId as number)));
  const missing: number[] = [];
  for (const id of ownerIds) { const f = await readOwnerFile(businessId, id); if (f.feePercent == null && f.feeFlat == null) missing.push(id); }
  const contacts = missing.length ? await contactsRead<{ id: number; name: string }>(businessId) : [];
  const noRate = missing.length ? `\n\nNo management fee rate is on file for ${missing.map((id) => contacts.find((c) => c.id === id)?.name ?? `contact #${id}`).join(", ")}, so no fee can be worked out for their buildings. What do you charge: a percent of rent collected, or a flat amount a month?` : "";
  const inWindow = Array.from(newest.values()).filter(inRange);
  if (!inWindow.length) return { text: (held ? `No owner statement is ready for ${range.label}, so there are no management fees to add up.${heldLine}` : `No owner statements on file for ${range.label}, so there are no management fees to add up.`) + noRate };
  let total = 0;
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const lines = inWindow.map((r) => {
    const fee = r.managementFee;
    if (typeof fee === "number") { total += fee; return `- #${r.id} ${r.title}: ${money(fee)}`; }
    return `- #${r.id} ${r.title}: no fee terms on file for it, so no fee is counted`;
  });
  return { text: [`**Management fees, ${range.label}: ${money(total)}**, from ${plural(inWindow.length, "owner statement")}.${heldLine}`, ...lines].join("\n") + noRate };
}

export const PROPERTY_VIEWS: Record<string, ViewSpec> = {
  status: {
    describe: "one building as it stands: its kind and figures, tenants in place and starting, its deals, documents, open repairs and repeat jobs, notes", one: true,
    example: { say: "what's at 1400 Harrison?" },
    run: buildingStatus,
  },
  managed: {
    describe: "every building he manages counted from the records: tenants, occupancy, rent roll, what is owed, leases ending, repairs, move-ins, vacancies, income from his owner statements", one: false,
    form: { propertyId: z.number().int().positive().optional().describe("One building, by its #id.") },
    example: { say: "give me the whole portfolio" },
    run: managedView,
  },
  by_owner: {
    describe: "each owner he manages for: their buildings counted, their approval limit, his fee for them, what waits on them, their page", one: false,
    form: { contactId: z.number().int().positive().optional().describe("One owner, by their contact #id.") },
    example: { say: "show me my owners" },
    run: byOwnerView,
  },
  fees: {
    describe: "what his management fees came to over a stretch, from the ready owner statements in it", one: false,
    form: { fromDate: DAY.describe("The stretch's first day, YYYY-MM-DD, worked out from today."), toDate: DAY.describe("Its last day, YYYY-MM-DD, included.") },
    example: { say: "what did the management fees come to this quarter?", args: { fromDate: "2026-10-01", toDate: "2026-12-31" } },
    run: managementFees,
  },
};

// ── Move-ins and unit turns ──────────────────────────────────────────────────────

async function moveInFull(businessId: number, row: RecordRow | null) {
  const m = await moveInById(businessId, row!.id);
  if (!m) return { text: "That move-in is not on file." };
  const left = leftOf(m).length;
  const header = `${Cap(nameOfMove(m))} at ${m.propertyLabel}${m.unit && !m.turn ? `, ${sayUnit(m.unit)}` : ""}${m.moveInOn ? `, ${m.turn ? "ready by " : ""}${sayDay(m.moveInOn)}` : ""}${m.closed ? (m.fellThrough ? ` (closed when the lease fell through, ${sayDay(m.fellThrough)}${left ? `, with ${left} left` : ""})` : left ? ` (closed with ${left} left)` : " (closed, everything done)") : ""} (move-in #${m.recordId}):`;
  if (!m.turn) return { text: [header, ...sayChecklist(m)].join("\n") };
  const linked = await linkedRepairs(businessId, m);
  const t = m.tenancyId ? await tenancyById(businessId, m.tenancyId) : null;
  return { text: [header, leavingLine(m), ...(t ? [`${t.tenantName} is ${t.status === "past" ? "a past tenant (the keys are back)" : "still a current tenant"}.`] : []), ...checklistWithRepairs(m, linked), ...depositLines(m.deposit), ...(owedLine(t) ? [owedLine(t)] : [])].filter(Boolean).join("\n") };
}

async function moveInsOpen(businessId: number) {
  const all = await moveIns(businessId);
  const open = all.filter((m) => !m.closed);
  // A move-in closed when its lease fell through is said as that, never as finished.
  const fell = all.filter((m) => !!m.fellThrough).length, finished = all.length - fell;
  if (!open.length) return { text: all.length ? `No move-in or unit turn is open.${finished ? ` ${finished} ${finished === 1 ? "is" : "are"} finished.` : ""}${fell ? ` ${fell} ${fell === 1 ? "was" : "were"} closed when the lease fell through.` : ""}` : "No move-in is on file." };
  return { text: [`${open.some((m) => m.turn) ? "Move-ins and unit turns" : "Move-ins"} open (${open.length}):`, ...open.map((m) => `- #${m.recordId} ${whoOfMove(m)} at ${m.propertyLabel}${m.unit && !m.turn ? `, ${sayUnit(m.unit)}` : ""}${m.moveInOn ? `, ${m.turn ? "ready by" : "moving in"} ${sayDay(m.moveInOn)}` : ""}${turnRowExtra(m)}: ${leftOf(m).length} of ${m.items.length} left: ${leftOf(m).map((i) => i.name).join("; ")}.`)].join("\n") };
}

export const MOVE_IN_VIEWS: Record<string, ViewSpec> = {
  full: {
    describe: "one move-in or unit turn in full: its checklist (each item's repair and its state), who is leaving and when, the deposit as he gave it with what goes back, what the tenant still owes", one: true,
    example: { say: "what's left on Sam's move-in?" },
    run: (biz, row) => moveInFull(biz, row),
  },
  open: {
    describe: "every open move-in and unit turn with what is left on each", one: false,
    example: { say: "what move-ins are open?" },
    run: (biz) => moveInsOpen(biz),
  },
};
