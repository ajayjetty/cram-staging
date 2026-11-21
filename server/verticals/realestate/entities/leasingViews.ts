/**
 * THE VACANCIES' NAMED VIEWS, RUN BY query_records (the leasing tools rebuilt on the descriptions, 10-18): who is on each
 * vacancy, who is hot, who went quiet, whose next step is due, one vacancy in full; and the web enquiries not yet on a
 * vacancy. Read through the vacancy's stores; every filter of a prospect is its contract's own search, run in SQL.
 */

import { z } from "zod";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { forClaude } from "../../../whichOne";
import { formatInZone } from "../../../timezone";
import { optionalRead } from "../../../notRead";
import { noneOf, searchWhere, searchedFacts } from "../../../entities/store";
import { LEASING_PROSPECT } from "./leasing";
import { ENQUIRY_DAYS, DAY_MS, HOT_SHOWING_DAYS, QUIET_DAYS, dayIn, isDue, isHot, isOpen, isQuiet, leasings, sayDay, sayProspect, vacancyLabel, type OpenLeasing, type Prospect } from "../leasingRules";
import { dealOpen } from "./deal";

const PROSPECTS_FORM = {
  show: z.enum(["all", "hot", "quiet", "due"]).optional().describe("all (the default: everyone open), hot (touring, applied, negotiating, or a showing within the days), quiet (no touch in the days, no showing ahead), due (a next step today or overdue)."),
  days: z.number().int().min(1).max(3660).optional().describe("The window he said: quiet after, or hot within, this many days (7 when he says none)."),
  vacancyId: z.number().int().positive().optional().describe("One vacancy in full (everyone on it, their showings and notes), by its #id."),
  propertyId: z.number().int().positive().optional().describe("The vacancies at one building, by its #id."),
  filters: z.record(z.string(), z.unknown()).optional().describe("Any of a prospect's own filters, by the kind leasingProspect's own filter names (stage[], addedOn.., lastTouchOn.., nextStepOn.., ...)."),
};

async function prospectsView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const { tz, nowMs } = ctx;
  const today = dayIn(nowMs, tz);
  const all = await leasings(businessId, true);
  const open = all.filter((l) => !l.closed);
  const show = String(args.show ?? "all");
  const days = typeof args.days === "number" ? args.days : null;
  const quietDays = days ?? QUIET_DAYS, hotDays = days ?? HOT_SHOWING_DAYS;
  // A search of the prospects' own facts: one with none of a fact it was filtered by is named under what it lacks.
  const filter = (args.filters as Record<string, unknown> | undefined) ?? {};
  let matched: Set<number> | null = null;
  const lacking = new Map<string, number[]>();
  if (Object.keys(filter).length) {
    const where = searchWhere(LEASING_PROSPECT, filter, { orMissing: true });
    if ("refused" in where) return { text: where.refused };
    const { LEASING_PROSPECT_STORE } = await import("./index");
    const found = await LEASING_PROSPECT_STORE.find(businessId, filter, { orMissing: true });
    if (!Array.isArray(found)) return { text: found.refused };
    const searched = searchedFacts(LEASING_PROSPECT, filter, where.given);
    matched = new Set<number>();
    for (const row of found) {
      const lacks = searched.find((x) => noneOf(x, row.facts));
      if (!lacks) { matched.add(row.id); continue; }
      const t = lacks.target;
      const what = t.day ? `no ${t.short ?? t.label} date on file` : `no ${t.label} on file`;
      lacking.set(what, [...(lacking.get(what) ?? []), row.id]);
    }
  }
  const isMatch = (p: Prospect) => matched == null || (p.rowId != null && matched.has(p.rowId));
  const lackingLines = (scope: OpenLeasing[]) => Array.from(lacking.entries()).flatMap(([what, ids]) => {
    const who = scope.flatMap((l) => l.prospects.filter((p) => p.rowId != null && ids.indexOf(p.rowId) >= 0).map((p) => `${p.name} on ${vacancyLabel(l)} (#${p.rowId})`));
    return who.length ? [`Not counted, ${what}: ${who.join("; ")}.`] : [];
  });
  let scope = matched ? all : open;
  const vacancyId = typeof args.vacancyId === "number" ? args.vacancyId : null;
  if (vacancyId != null) {
    scope = all.filter((l) => l.recordId === vacancyId);
    if (!scope.length) return { text: [`There is no vacancy #${vacancyId}. The open ones:`, ...open.map((l) => `- #${l.recordId} ${vacancyLabel(l)}`)].join("\n") };
  } else if (typeof args.propertyId === "number") {
    scope = (matched ? all : open).filter((l) => l.propertyId === args.propertyId);
    if (!scope.length) return { text: `No vacancy is open at building #${args.propertyId}.` };
  }
  if (!scope.length) return { text: `No vacancy is open.` };
  const everyone = (vacancyId != null || matched != null) && show === "all";
  const want = (p: Prospect) => isMatch(p) && (show === "hot" ? isHot(p, nowMs, hotDays) : show === "quiet" ? isQuiet(p, today, nowMs, quietDays) : show === "due" ? isDue(p, today) : everyone || isOpen(p));
  const blocks = scope.map((l) => ({ l, rows: l.prospects.filter(want) })).filter((b) => (show === "all" && matched == null) || b.rows.length);
  if (!blocks.length && matched) return { text: ["No prospect on file matches that.", ...lackingLines(scope)].join("\n") };
  if (!blocks.length) {
    return { text: show === "hot" ? `Nobody is hot right now: no one is touring, has applied or is negotiating, and no showing is booked in the next ${hotDays} days.`
      : show === "quiet" ? `Nobody has gone quiet: every open prospect was touched in the last ${quietDays} days or has a showing ahead.` : "No next step is due today." };
  }
  const head = show === "hot" ? `Hot (touring, applied, negotiating, or a showing in the next ${hotDays} days):` : show === "quiet" ? `Gone quiet (no touch in ${quietDays} days, no showing ahead):` : show === "due" ? "Next steps due today or overdue:" : "";
  const count = (rows: Prospect[]) => {
    if (!rows.length) return "no open prospect";
    if (show !== "all") return `${rows.length} ${show}`;
    const openN = rows.filter(isOpen).length;
    return everyone && openN !== rows.length ? `${rows.length} in all, ${openN} open` : `${rows.length} open`;
  };
  // Only which deal the conversation is on (as the old list did): unread, the conversation stays where it was.
  await vacancyWorksOnItsListing(businessId, blocks.map((b) => b.l.propertyId)).catch((e) => optionalRead("the listing deals of the vacancy's building", e));
  return {
    text: [
      ...(head ? [head] : []),
      ...blocks.flatMap(({ l, rows }) => [
        `**${vacancyLabel(l)}** (vacancy #${l.recordId}${l.closed ? ", leased" : ""}): ${count(rows)}`,
        ...rows.map((p) => `${sayProspect(p, tz, nowMs)} (#${p.rowId})`),
        ...(vacancyId != null ? rows.flatMap((p) => [
          ...p.showings.map((sh) => `  - ${p.name}, showing #${sh.rowId}: ${formatInZone(new Date(sh.at), tz)}, ${sh.status.split("_").join(" ")}${sh.access ? `, access: ${sh.access}` : ""}${sh.feedback ? `, they said: ${sh.feedback}` : ""}`),
          ...p.notes.map((n) => `  - ${p.name}, note ${sayDay(n.on)}: ${n.text}`),
        ]) : []),
      ]),
      ...lackingLines(scope),
    ].join("\n"),
  };
}

/**
 * WHAT THE TURN WORKED ON (lastList.ts; the old prospects list did the same): the prospects read are all at one building and
 * that building has exactly one open listing (its open listing deals of one kind and suite), so that listing's deal is this
 * turn's work, and "it" next turn points there. None, or several: nothing is marked. By ids only; reads only.
 */
async function vacancyWorksOnItsListing(businessId: number, propertyIds: number[]): Promise<void> {
  const buildings = Array.from(new Set(propertyIds));
  if (buildings.length !== 1) return;
  const { deals } = await import("../../../../drizzle/schema");
    const { LISTING } = await import("./listing");
  const { rowsOf } = await import("../../../entities/store");
  const { suiteKey } = await import("../listingDeals");
  const { turnActedOnDeal } = await import("../lastList");
  const rows = (await rowsOf<typeof deals.$inferSelect>(LISTING, businessId, { propertyId: [buildings[0]] }))
    .filter((d) => dealOpen(d));
  const listings = new Set(rows.map((d) => `${d.kind}|${suiteKey(d.suite)}`));
  if (listings.size !== 1) return;
  turnActedOnDeal(businessId, Math.min(...rows.map((d) => d.id)), false);
}

async function enquiriesView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const days = typeof args.days === "number" ? args.days : ENQUIRY_DAYS;
  const all = await leasings(businessId, true);
  const placed = new Set(all.flatMap((l) => l.prospects.map((p) => p.leadId).filter((n): n is number => n != null)));
  const { getLeadsByBusinessId } = await import("../../../db");
  const recent = ((await getLeadsByBusinessId(businessId)) as Array<{ id: number; name: string | null; email: string | null; phone: string | null; message: string | null; createdAt: Date | string }>)
    .filter((x) => !placed.has(x.id) && ctx.nowMs - new Date(x.createdAt).getTime() <= days * DAY_MS)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  if (!recent.length) return { text: `No web enquiry from the last ${days} days is waiting to be placed on a vacancy.` };
  return {
    text: [
      `${recent.length} web enquir${recent.length === 1 ? "y" : "ies"} from the last ${days} days ${recent.length === 1 ? "is" : "are"} not on a vacancy yet:`,
      ...recent.map((x) => `- enquiry #${x.id}, ${formatInZone(new Date(x.createdAt), ctx.tz)}: ${x.name ?? "no name"}${x.phone ? `, ${x.phone}` : ""}${x.email ? `, ${x.email}` : ""}${x.message ? `: "${x.message}"` : ""}`),
    ].join("\n"),
  };
}

export const LEASING_VIEWS: Record<string, ViewSpec> = {
  prospects: {
    one: false, form: PROSPECTS_FORM,
    describe: "who is on each vacancy and where they stand: everyone open, who is hot, who went quiet, whose next step is due; one vacancy in full with showings and notes",
    example: { say: "who is hot on 1290 Raywood?", args: { show: "hot", propertyId: 12 } },
    run: prospectsView,
  },
  enquiries: {
    one: false, form: { days: z.number().int().min(1).max(3660).optional().describe("How far back, in days (14 when he says none).") },
    describe: "the web-form enquiries from the last days not yet on a vacancy",
    example: { say: "any new enquiries?" },
    run: enquiriesView,
  },
};
