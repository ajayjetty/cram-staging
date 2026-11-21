/**
 * THE LEADS' NAMED VIEWS, RUN BY query_records (the lead tool rebuilt on the descriptions, 10-18): the open leads with their
 * step, last touch and next step, due ones first; the ones gone quiet; and who sends him work. Read through the lead's
 * stores; the open ones by the contract's own step filter, in SQL.
 */
import { z } from "zod";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { forClaude } from "../../../whichOne";
import { LEAD_STEPS } from "./lead";
import { dealRowsOf } from "../deals";
import { OPEN_STEPS, leadRows, type Lead } from "../leadStore";
import { LEAD_QUIET_DAYS, isDueLead, isOpenLead, isQuietLead, leadLine, referralsFrom } from "../leadRules";

const todayIn = (tz: string, nowMs: number) => new Date(nowMs).toLocaleDateString("en-CA", { timeZone: tz });

async function openLeads(businessId: number, _row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const today = todayIn(ctx.tz, ctx.nowMs);
  const open = (await leadRows(businessId, { step: OPEN_STEPS })).filter((l) => isOpenLead(l));
  if (!open.length) return { text: `There are no open leads.` };
  const rank = (l: Lead) => (isDueLead(l, today) ? 0 : isQuietLead(l, today) ? 2 : 1);
  const sorted = [...open].sort((a, b) => rank(a) - rank(b) || LEAD_STEPS.indexOf(b.step) - LEAD_STEPS.indexOf(a.step));
  return { text: [`**${open.length} open lead${open.length === 1 ? "" : "s"}:**`, ...sorted.map((l) => `- #${l.id} ${leadLine(l, today)}${isDueLead(l, today) ? " (due)" : ""}`)].join("\n") };
}

async function quietLeads(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const today = todayIn(ctx.tz, ctx.nowMs);
  const quietDays = typeof args.quietDays === "number" ? args.quietDays : LEAD_QUIET_DAYS;
  const open = (await leadRows(businessId, { step: OPEN_STEPS })).filter((l) => isOpenLead(l));
  const quiet = open.filter((l) => isQuietLead(l, today, quietDays)).sort((a, b) => a.lastTouchOn.localeCompare(b.lastTouchOn));
  if (!quiet.length) return { text: `No open lead has gone ${quietDays} days without a touch.${open.length ? ` ${open.length} open lead${open.length === 1 ? "" : "s"}, all touched more recently.` : " There are no open leads."}` };
  return { text: [`**${quiet.length} lead${quiet.length === 1 ? " has" : "s have"} gone quiet** (no touch in ${quietDays} days or more), oldest first:`, ...quiet.map((l) => `- #${l.id} ${leadLine(l, today)}`)].join("\n") };
}

async function referrals(businessId: number) {
  const all = await leadRows(businessId);
  const won = new Set((await dealRowsOf(businessId, { outcome: ["won"] })).map((d) => d.id));
  const rows = referralsFrom(all, won);
  if (!rows.length) return { text: `No lead on file says who referred it yet.` };
  return { text: [`**Who sends you work** (${rows.length} referrer${rows.length === 1 ? "" : "s"}):`,
    ...rows.map((r) => `- ${r.name}: ${r.sent.length} lead${r.sent.length === 1 ? "" : "s"} (${r.sent.join(", ")}), ${r.signed} signed, ${r.won} won`)].join("\n") };
}

export const LEAD_VIEWS: Record<string, ViewSpec> = {
  open: {
    one: false, describe: "the open leads, each with its step, who referred it, the last touch and the next step, the due ones first",
    example: { say: "what leads do I have going?" },
    run: openLeads,
  },
  quiet: {
    one: false, form: { quietDays: z.number().int().min(1).max(3660).optional().describe("Days with no touch, when he says them; 14 when he does not.") },
    describe: "the open leads gone quiet: no touch in 14 days, or the days he says, oldest first",
    example: { say: "which leads have gone quiet in the last month?", args: { quietDays: 30 } },
    run: quietLeads,
  },
  referrals: {
    one: false, describe: "who sends him work: each referrer, the leads they sent, how many signed, how many were won",
    example: { say: "who sends me referrals?" },
    run: (biz) => referrals(biz),
  },
};
