/**
 * THE REPAIRS' NAMED VIEWS, RUN BY query_records (the repair tools rebuilt on the descriptions, 10-18): his repair list as
 * it stands (each open repair with how long it has been open, who has it, the day, the quote and whether it waits for his
 * yes, the cost and whether it is paid, and the repeat jobs with their next day), done or all, one building, the ones open
 * a while, and what repairs cost. Read from the repairs' own rows and their tasks; every filter of a repair is its
 * contract's own search, run in SQL.
 */
import { z } from "zod";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { REPAIR } from "./repair";
import { factsOf, repairSearch, repairTaskRows, RefusedSearch } from "../repairStore";
import { repairOf } from "../tenantOps";
import { theIssue } from "../repairWords";
import { forClaude } from "../../../whichOne";
import { costsByBuilding, daysOpen, everySaid, quoteWaits, repairLine, repeatJobs, sayDay, todayIn, usd, yearCostTotal } from "../repairRules";

const BOOK_FORM = {
  status: z.enum(["open", "done", "all"]).optional().describe("open (the default), done, or all."),
  olderThanDays: z.number().int().min(1).optional().describe("Open at least this many days."),
  since: (REPAIR.updateShape as Record<string, z.ZodTypeAny>).paidOn.optional().describe("YYYY-MM-DD: only repairs whose cost was recorded, or that were reported, on or after this day."),
  costs: z.boolean().optional().describe("true for what repairs cost: each cost and the total (the year's, or since the day given)."),
  propertyId: z.number().int().positive().optional().describe("One building, by its #id."),
  filters: z.record(z.string(), z.unknown()).optional().describe("Any of a repair's own filters, by the kind repair's own filter names (trade[], urgency[], vendorId[], quote.., cost.., paid?, nnn?, ...)."),
};

async function repairBook(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }): Promise<{ text: string }> {
  const filter = (args.filters as Record<string, unknown> | undefined) ?? {};
  let found: Awaited<ReturnType<typeof repairSearch>> | null = null;
  try { found = Object.keys(filter).length ? await repairSearch(businessId, filter) : null; } catch (e) {
    if (e instanceof RefusedSearch) return { text: e.words };
    throw e;
  }
  const noneLines = found ? Array.from(found.none.entries()).map(([what, rs]) => `Not counted, ${what}: ${rs.map((r) => `#${r.id} ${theIssue(r.issue)} at ${r.propertyLabel}`).join("; ")}.`) : [];
  const rows = (await repairTaskRows(businessId)).map(({ task, row, held }) => ({ id: row.id, r: repairOf(task, row, held), f: factsOf(row) }))
    .filter((x) => !found || found.taskIds.has(x.r.taskId));
  const status = String(args.status ?? "open");
  const older = typeof args.olderThanDays === "number" ? args.olderThanDays : null;
  const propertyId = typeof args.propertyId === "number" ? args.propertyId : null;
  let shown = rows.filter((x) => (status === "all" ? true : status === "done" ? x.r.status === "done" : x.r.status !== "done"));
  if (propertyId != null) shown = shown.filter((x) => x.r.propertyId === propertyId);
  if (older != null) shown = shown.filter((x) => (daysOpen(x.r, ctx.nowMs) ?? 0) >= older);
  const since = typeof args.since === "string" ? args.since : null;
  const dayOf = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: ctx.tz });
  // rule4-ok: a cost kept before it carried its own day is of the day it was recorded (rule 18: old rows still read)
  if (since) shown = shown.filter((x) => { const at = x.f.cost?.at || x.r.createdAt; return !!at && dayOf(at) >= since; });
  const sinceWords = since ? ` since ${sayDay(since, ctx.tz)}` : "";
  const filtered = found ? " matching that" : "";
  const out: string[] = [];
  if (!shown.length) {
    const done = rows.filter((x) => x.r.status === "done").length;
    out.push(older != null ? `No repair has been open ${older} days or more${filtered}.`
      : status !== "open" || since || found ? `No ${status === "done" ? "done " : ""}repair${filtered} is on file${sinceWords}.`
        : rows.length ? `Nothing open at your properties right now.${done ? ` ${done} repair request${done === 1 ? " is" : "s are"} marked done.` : ""}`
          : `There are no repair requests on file. When a tenant texts one to a property's line it lands on your list.`);
  } else {
    const waiting = shown.filter((x) => x.r.status !== "done" && quoteWaits(x.f.quote, x.f.cost)).length;
    out.push(`${older != null ? `Open ${older} days or more` : status === "done" ? "Done" : status === "all" ? "Every repair" : "Open repair requests"} at your properties${filtered}${sinceWords} (${shown.length})${waiting ? `; ${waiting} wait${waiting === 1 ? "s" : ""} for your yes on a quote` : ""}:`);
    out.push(...shown.map((x) => repairLine(x.r, x.f, ctx.nowMs, x.id)));
  }
  out.push(...noneLines);
  // The done ones are on file too: a cost he states for one already done goes on it by its #id.
  const doneHidden = status === "open" ? rows.filter((x) => x.r.status === "done" && (propertyId == null || x.r.propertyId === propertyId)).length : 0;
  if (doneHidden) out.push("", `${doneHidden} done repair${doneHidden === 1 ? " is" : "s are"} not in this list.`);
  if (args.costs === true && since) {
    const costed = shown.filter((x) => x.f.cost?.amount);
    const sum = Math.round(costed.reduce((n, x) => n + Number(x.f.cost!.amount), 0) * 100) / 100;
    const none = shown.filter((x) => !x.f.cost?.amount && x.r.status === "done").map((x) => `${theIssue(x.r.issue)} at ${x.r.propertyLabel}`);
    out.push("", costed.length ? `Total of the costs on file${sinceWords}: ${usd(sum)} across ${costed.length} repair${costed.length === 1 ? "" : "s"}.` : `No repair has a cost on file${sinceWords}.`);
    if (none.length) out.push(`Not counted, no cost on file: ${none.join("; ")}.`);
  } else if (args.costs === true) {
    const year = Number(todayIn(ctx.tz).slice(0, 4));
    const lines = costsByBuilding(rows, year, ctx.tz);
    out.push("", lines.length ? `What repairs cost in ${year}, by building:` : `No repair has a cost recorded for ${year}.`, ...lines);
    const total = yearCostTotal(rows, year, ctx.tz);
    if (total.count) out.push(`Total of the costs on file for ${year}: ${usd(total.sum)} across ${total.count} repair${total.count === 1 ? "" : "s"}.`);
    if (total.notCounted.length) out.push(`Not counted, no cost on file: ${total.notCounted.join("; ")}.`);
  }
  const repeats = found ? [] : await repeatJobs(businessId);
  if (repeats.length) out.push("", "Repeat jobs:", ...repeats.map((j) => `- #${j.id} ${j.what} at ${j.propertyLabel}, ${everySaid(j)}; next ${sayDay(j.next, ctx.tz)}.`));
  return { text: out.join("\n") };
}

export const REPAIR_VIEWS: Record<string, ViewSpec> = {
  book: {
    one: false, form: BOOK_FORM,
    describe: "his repair list as it stands: each repair with how long it has been open, who has it, the day, the quote and whether it waits for his yes, the cost and whether it is paid; and the repeat jobs with their next day. Open by default, done or all; one building; open a while; and what repairs cost (the year's, or since a day)",
    example: { say: "what did repairs cost this year?", args: { status: "all", costs: true, since: "2026-01-01" } },
    run: repairBook,
  },
};
