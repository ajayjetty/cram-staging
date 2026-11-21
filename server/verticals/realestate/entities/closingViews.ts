/**
 * THE CLOSINGS' AND WHAT MOVED BETWEEN THE PARTIES' NAMED VIEWS, RUN BY query_records (rebuilt on the descriptions, 10-18): the
 * open closings and what is next on each; one closing in full, each step with its #id; who each open step waits on across
 * every closing, with what is owed between the parties; and, on a deal, everyone on it and what moved between them.
 */
import { z } from "zod";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { forClaude } from "../../../whichOne";
import { notReadWords } from "../notRead";
import { dealRec, partiesOf } from "./dealWrites";
import { WAITS_ON, type WaitsOn } from "./closing";
import { closings, dealNote, isLive, left, nextDated, sayDay, sayOn, sayStep, todayIn, waitingOn, type ClosingStep, type OpenClosing } from "../closingRules";
import { appSent, exchangesOf, itemLine, sayRole, waitingLines } from "../exchangeRules";
import { notDone } from "../../../_core/notDone";

const NOT_READ = "I could not read the closings just now, so I do not know what is open. Ask again in a moment.";

async function openClosings(businessId: number, _row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  let all: OpenClosing[];
  try { all = await closings(businessId); } catch { return { text: notDone(NOT_READ) }; }
  const today = todayIn(ctx.tz, new Date(ctx.nowMs));
  const open = all.filter(isLive);
  const stale = all.filter((c) => !c.closed && !isLive(c));
  const staleLines = stale.length ? [
    `${stale.length === 1 ? "One closing is" : `${stale.length} closings are`} still open on a deal that is not:`,
    ...stale.map((c) => `- #${c.record.recordId} ${c.dealTitle}: ${dealNote(c.dealState)}, ${left(c).length} of ${c.steps.length} left.`),
  ] : [];
  if (!open.length) {
    const finished = all.filter((c) => c.closed).length;
    return { text: [all.length ? `No closing is open${stale.length ? " on a live deal" : ""}.${finished ? ` ${finished} ${finished === 1 ? "is" : "are"} finished.` : ""}` : `No closing is on file.`, ...staleLines].join("\n") };
  }
  return {
    text: [
      `Closings open (${open.length}):`,
      ...open.map((c) => { const n = nextDated(c); return `- #${c.record.recordId} ${c.dealTitle} (deal #${c.dealId}${c.dealState === "won" ? ", its deal is marked won" : ""}): ${left(c).length} of ${c.steps.length} left${n ? `; next by date: ${n.name}, ${sayDay(n.dueOn!)}${n.dueOn! < today ? " (PAST)" : ""}` : "; no step has a date yet"}.`; }),
      ...staleLines,
    ].join("\n"),
  };
}

async function oneClosing(businessId: number, row: RecordRow | null) {
  let all: OpenClosing[];
  try { all = await closings(businessId); } catch { return { text: notDone(NOT_READ) }; }
  const one = all.find((c) => c.record.recordId === row?.id);
  if (!one) return { text: "That closing is not on file." };
  const state = one.ended ? `, ended ${sayDay(one.ended)}${one.endedWhy ? ` (${one.endedWhy})` : ""}` : one.closed ? ", every step done" : `, ${left(one).length} of ${one.steps.length} left`;
  const missing = !one.closed && !one.ended && left(one).length ? `Still missing (${left(one).length}): ${left(one).map((s) => s.name).join("; ")}.` : "";
  return { text: [`The closing for **${one.dealTitle}** (closing #${one.record.recordId}, deal #${one.dealId}, a ${one.kind})${state}${dealNote(one.dealState) ? `; ${dealNote(one.dealState)}` : ""}:`, ...(missing ? [missing] : []), ...one.steps.map((s) => `${sayStep(s)} (#${s.rowId})`)].join("\n") };
}

async function waitingView(businessId: number, _row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  let all: OpenClosing[];
  try { all = await closings(businessId); } catch { return { text: notDone(NOT_READ) }; }
  const today = todayIn(ctx.tz, new Date(ctx.nowMs));
  const open = all.filter(isLive);
  // What someone owes on any live deal, said beside the closing steps; unread is said, never "nobody owes anything".
  let owed: string[];
  try { owed = await waitingLines(businessId, today); }
  catch { owed = [notDone(`What is owed between the parties could not be read just now.`)]; }
  if (!open.length) return { text: [`No closing step is open${all.length ? "" : " (no closing is on file)"}.`, ...owed].join("\n") };
  const line = (r: { deal: string; step: ClosingStep }) => `  - ${r.deal}: ${r.step.name} (#${r.step.rowId})${r.step.who && r.step.waitsOn ? ` (${r.step.who})` : ""}${r.step.dueOn ? `, due ${sayDay(r.step.dueOn)}${r.step.dueOn < today ? ", PAST" : ""}` : ", no date"}`;
  const say = (on: string) => (on === "me" ? "on you" : on === "nobody named" ? "nobody named" : (WAITS_ON as readonly string[]).indexOf(on) >= 0 ? sayOn(on as WaitsOn) : on);
  return {
    text: [
      `Who each open step waits on, across ${open.length} closing${open.length === 1 ? "" : "s"}:`,
      ...waitingOn(open).flatMap((g) => { const on = say(g.on); return [`- ${on.charAt(0).toUpperCase()}${on.slice(1)} (${g.steps.length}):`, ...g.steps.map(line)]; }),
      ...owed,
    ].join("\n"),
  };
}

export const CLOSING_VIEWS: Record<string, ViewSpec> = {
  open: { one: false, describe: "the open closings and what is next on each, and any still open on a deal that is lost or gone", example: { say: "what closings are open?" }, run: openClosings },
  one: { one: true, describe: "one closing in full: every step with its #id, done or to do, its day and who it waits on", example: { say: "where is the Oakmead closing?" }, run: (biz, row) => oneClosing(biz, row) },
  waiting: { one: false, describe: "who he is waiting on: every open closing step by who it waits on, soonest first, with what is owed between the parties on every live deal", example: { say: "who am I waiting on?" }, run: waitingView },
};

// ── Between the parties ──────────────────────────────────────────────────────────

async function dealView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const d = await dealRec(businessId, Number(args.dealId));
  if (!d) return { text: `There is no deal #${args.dealId}.` };
  const today = todayIn(ctx.tz, new Date(ctx.nowMs));
  const notRead: string[] = [];
  const parties = await partiesOf(businessId, [d.id]).catch(() => { notRead.push("who is on it"); return null; });
  const x = (await exchangesOf(businessId).catch(() => { notRead.push("what moved between them"); return null; }))?.find((e) => e.dealId === d.id) ?? null;
  const mine = await appSent(businessId, d.id).catch(() => { notRead.push("what the app emailed for it"); return [] as Array<{ on: string; line: string }>; });
  const rows = [...(x?.items ?? []).map((i) => ({ on: i.on, line: `${itemLine(i, today)}${i.rowId ? ` (item #${i.rowId})` : ""}` })), ...mine].sort((a, b) => a.on.localeCompare(b.on));
  return {
    text: [
      `**${d.title}: everyone on it, and what moved between them**`,
      parties === null ? notDone("Who is on it could not be read just now.") : parties.length ? `On it: ${parties.map((p) => `${p.name ?? "someone"} (#${p.contactId}, ${sayRole(p.role)})`).join(", ")}.` : "Nobody is on it yet.",
      ...(rows.length ? rows.map((r) => `- ${r.line}`) : ["Nothing sent, owed or come back is on file for it yet."]),
      ...(notRead.length ? ["", notReadWords(notRead)] : []),
    ].join("\n"),
  };
}

export const EXCHANGE_VIEWS: Record<string, ViewSpec> = {
  deal: {
    one: false, form: { dealId: z.number().int().positive().describe("The deal's #id.") },
    describe: "everyone on one deal and what moved between them: what went to whom, what is owed and since when, what came back, what was discussed, and what the app emailed for it after his yes",
    example: { say: "everyone on Quillfield and what went between them", args: { dealId: 41 } },
    run: dealView,
  },
};
