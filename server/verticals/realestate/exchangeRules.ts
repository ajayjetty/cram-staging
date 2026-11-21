/**
 * EVERYONE ON AN ASSIGNMENT, AND WHAT MOVES BETWEEN THEM (New feature 74; the realtor's own
 * list of core workflows, 10-01, second pass: the work involves clients, brokers, landlords,
 * attorneys, vendors, cities, title and escrow, and the system must keep continuity as
 * information moves between them).
 *
 *   who            the people on the deal with their roles: dealParties, as the party add op keeps
 *                  them. A person named here who is not on the deal yet is put on it, with
 *                  the role he says (escrow and city are roles now too).
 *   what moved     one record per deal, its task "Between parties: <deal>" on his list, its
 *                  items typed rows (G3.5 R3: exchangeRecords, exchangeItems; exchangeStore.ts):
 *                  what went to whom and when, what each one owes and since when (or what he
 *                  owes them), and what came back and when.
 *   the app's own  a document the app emailed for the deal after his yes is read from that
 *                  email's own record and shown with the rest; nothing is copied.
 *   waiting        "who am I waiting on" is the closings' view: it adds every item still owed on a
 *                  live deal, beside the closing steps.
 *
 * Its operations are on its description (entities/exchangeOps.ts: an item added, an item come back), its reads its
 * views; a person is named by their contact #id. Only what the owner said is kept. Nothing is sent to anyone.
 * Mail coming in is not filed by itself: that is New feature 29 (each account's own import
 * address) and New feature 82 (a deal's emails, forwarded or from his connected mailbox).
 */

import { listDeals } from "./deals";
import { completeTask, createTask, reopenTask, tasksByIds, writeTask } from "../../taskStore";
import { dealValues } from "../../taskTies";
import { inOneTransaction } from "../../tenant";
import { exchangeRecords, insertExchange, saveExchangeRows, type ExchangeRecord, type ItemRow } from "./exchangeStore";
import { heldRowsOf } from "./heldSendStore";
import { namePossessive } from "../../../shared/possessive";
import { dealOpen } from "./entities/deal";


export const EXCHANGE_PREFIX = "Between parties: ";
const DAY_MS = 86_400_000;

/**
 * One thing that moved, typed (exchangeItems): the person as the deal lists them and their role; what went to them; what
 * is owed and by whom (`by`: they owe it, or he owes it to them); the day it went or the owing began, and the day it is
 * due; when it was written and came back (the order within one day, the test lane on #3608, 10-13); what came back and
 * when (the item is done); whose side they act for (break 59, 10-05); and WHAT THEY SAID OR ASKED, A DISCUSSION AND NEVER
 * AN OFFER (the realtor's flow 2 on the test lane, 10-12): not a round, and no term reads it.
 */
export type ExchangeItem = ItemRow;
export type Exchange = { dealId: number; dealTitle: string; items: ExchangeItem[] };
/** A record as read with its task: `record` is its rows as read (the version guard for the write back), never changed by a reader. */
export type OpenExchange = Exchange & { taskId: number; status: string; record: ExchangeRecord };

// ── Pure ─────────────────────────────────────────────────────────────────────────

export const isOwed = (i: ExchangeItem) => !!i.owes && !i.backOn;
export const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
export const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
// parse-only: a typed role key shown with spaces; A role not on file (no party on the deal, BUILD-1031 rule 5) is said as that, never a guess.
export const sayRole = (role: string) => (!role ? "role not on file" : role === "co_broker" ? "other broker" : role.replace(/_/g, " "));

/** One item, as he reads it. Pure. */
export function itemLine(i: ExchangeItem, today: string): string {
  const who = `${i.who} (${i.forSide ? `the ${namePossessive(i.forSide)} ` : ""}${sayRole(i.role)})`;
  const parts: string[] = [];
  if (i.sent) parts.push(`${sayDay(i.on)}: sent ${i.sent} to ${who}`);
  if (i.owes) {
    const since = i.sent ? "" : ` since ${sayDay(i.on)}`;
    // Who owes as kept; not kept is said so, never taken as theirs (build-1031 Rule 4).
    const owing = i.by === "me" ? `you owe ${who} ${i.owes}${since}` : i.by === "them" ? `${i.sent ? "they owe" : `${who} owes`} ${i.owes}${since}` : `${i.owes} is owed between you and ${who}, who owes it not on file${since}`;
    parts.push(i.backOn
      ? `${owing}: ${i.by === "me" ? "done" : "came back"} ${sayDay(i.backOn)}${i.back ? ` (${i.back})` : ""}, after ${days(i.on, i.backOn)} day${days(i.on, i.backOn) === 1 ? "" : "s"}`
      : `${owing}${i.dueOn ? `, due ${sayDay(i.dueOn)}${i.dueOn < today ? " (PAST)" : ""}` : ""}, ${days(i.on, today)} day${days(i.on, today) === 1 ? "" : "s"} so far`);
  } else if (i.backOn) {
    parts.push(`came back ${sayDay(i.backOn)}${i.back ? `: ${i.back}` : ""}`);
  }
  if (i.discussed) parts.push(`${sayDay(i.on)}: discussed with ${who}, not an offer: ${i.discussed}`);
  if (!i.sent && !i.owes && !i.backOn && !i.discussed) parts.push(`${sayDay(i.on)}: ${who}`);
  return parts.join("; ");
}

/** Every item still owed on the deals given, by person, what he owes first, then the longest waiting. Pure. */
export function owedByPerson(all: Exchange[], today: string): Array<{ who: string; mine: boolean; rows: Array<{ deal: string; item: ExchangeItem }> }> {
  const groups = new Map<string, { who: string; mine: boolean; rows: Array<{ deal: string; item: ExchangeItem }> }>();
  for (const x of all) {
    for (const i of x.items.filter(isOwed)) {
      const mine = i.by === "me";
      const key = mine ? "me" : i.contactId != null ? `c${i.contactId}` : `n${i.who.toLowerCase()}`;
      const g = groups.get(key) ?? { who: mine ? "you" : `${i.who} (${i.forSide ? `the ${namePossessive(i.forSide)} ` : ""}${sayRole(i.role)})`, mine, rows: [] };
      g.rows.push({ deal: x.dealTitle, item: i });
      groups.set(key, g);
    }
  }
  const oldest = (g: { rows: Array<{ item: ExchangeItem }> }) => g.rows.map((r) => r.item.on).sort()[0];
  return Array.from(groups.values())
    .map((g) => ({ ...g, rows: g.rows.sort((a, b) => (a.item.dueOn ?? "9999").localeCompare(b.item.dueOn ?? "9999") || a.item.on.localeCompare(b.item.on)) })) // rule4-ok: sort key, an undated item goes last
    .sort((a, b) => Number(b.mine) - Number(a.mine) || oldest(a).localeCompare(oldest(b)));
}

// ── Rows ─────────────────────────────────────────────────────────────────────────

/**
 * Every exchange on file, read from its own rows (exchangeStore.ts), each with its task's status (a task taken off his
 * list takes its record with it). A failed read is thrown, always: a caller would otherwise state "nobody owes anything"
 * as a fact.
 */
export async function exchangesOf(businessId: number): Promise<OpenExchange[]> {
  const recs = await exchangeRecords(businessId);
  if (!recs.length) return [];
  const tasks = new Map((await tasksByIds(businessId, recs.map((r) => r.taskId))).filter((t) => t.removedAt == null).map((t) => [t.id, t] as const));
  return recs.filter((r) => tasks.has(r.taskId)).map((r) => ({
    dealId: r.dealId, dealTitle: r.dealTitle, items: structuredClone(r.items), taskId: r.taskId, status: String(tasks.get(r.taskId)!.status), record: structuredClone(r),
  }));
}

/** Each record of the business by its task's id, for Today's rows (read once for them all). Throws when unread. */
export async function exchangesByTask(businessId: number): Promise<Map<number, Exchange>> {
  return new Map((await exchangeRecords(businessId)).map((r) => [r.taskId, { dealId: r.dealId, dealTitle: r.dealTitle, items: r.items }] as const));
}

/** The items still owed on live deals, for the closings' view of who he is waiting on. A failed read is thrown. */
export async function owedOnLiveDeals(businessId: number): Promise<Exchange[]> {
  const all = await exchangesOf(businessId);
  if (!all.length) return [];
  const live = new Set((await listDeals(businessId)).filter((d) => dealOpen(d)).map((d) => d.id));
  return all.filter((x) => live.has(x.dealId) && x.items.some(isOwed));
}

/** The lines the closings' waiting view adds. Empty when nothing is owed. */
/**
 * A READ THAT FAILS HERE IS THROWN (notRead.ts; the desk, 10-10): it answered with no lines, as when nobody owes
 * anything, so "who am I waiting on" could name nobody while someone owed him a thing. The closings list says
 * it could not be read.
 */
export async function waitingLines(businessId: number, today: string): Promise<string[]> {
  const groups = owedByPerson(await owedOnLiveDeals(businessId), today);
  if (!groups.length) return [];
  const count = groups.reduce((n, g) => n + g.rows.length, 0);
  return [
    `What is owed between the parties, on ${count === 1 ? "one item" : `${count} items`}:`,
    ...groups.flatMap((g) => [
      `- ${g.mine ? "You owe" : `${g.who.charAt(0).toUpperCase()}${g.who.slice(1)} owes`} (${g.rows.length}):`,
      ...g.rows.map((r) => `  - ${r.deal}: ${r.item.owes}${g.mine ? ` to ${r.item.who} (${sayRole(r.item.role)})` : ""}, since ${sayDay(r.item.on)}${r.item.dueOn ? `, due ${sayDay(r.item.dueOn)}${r.item.dueOn < today ? ", PAST" : ""}` : ""}`),
    ]),
  ];
}

/**
 * THE RECORD WRITTEN, WITH ITS TASK, AS ONE CHANGE (G3.5 R3): a new deal's record and its task made together; one on file
 * written back only if it is still at the version read (false: another write came first, nothing written). The task's
 * title follows the deal's name kept on the record (set again only when it changed: he may rename the row), and its
 * status follows what is owed by the task's own doors: open while anything is owed, so it sits on Today; done (through
 * completeTask) when nothing is. All in one transaction.
 */
export async function saveExchange(businessId: number, x: Exchange, existing: OpenExchange | null, said: string): Promise<boolean> {
  const title = `${EXCHANGE_PREFIX}${x.dealTitle}`.slice(0, 512);
  const owed = x.items.some(isOwed);
  const ctx = { op: "exchange", said };
  return inOneTransaction(businessId, async () => {
    if (!existing) {
      await insertExchange(businessId, async () => (await createTask(businessId, {
        title, description: "What went between the people on this deal: what was sent, what is owed and since when, what came back.",
        status: owed ? "pending" : "done", recordKind: "exchange", ...dealValues({ id: x.dealId, title: x.dealTitle }),
      }, ctx)).id, x, ctx);
      return true;
    }
    const r = await saveExchangeRows(businessId, existing.record, { dealTitle: x.dealTitle, items: x.items }, ctx);
    if (!r.ok) return false;
    if (existing.record.dealTitle !== x.dealTitle) await writeTask(businessId, existing.taskId, { title, ...dealValues({ id: x.dealId, title: x.dealTitle }) }, { op: "rename" });
    if (owed && existing.status === "done") await reopenTask(businessId, existing.taskId);
    else if (!owed && existing.status !== "done") await completeTask(businessId, existing.taskId, "owner", { trade: true, said });
    return true;
  });
}

/**
 * The documents the app emailed for this deal after his yes: the held messages' rows for this deal marked sent
 * (heldSendStore.ts), dated by when the provider confirmed each (its sentAt), never by the task's last edit. A failed
 * read is thrown: each caller says or softens it.
 */
export async function appSent(businessId: number, dealId: number): Promise<Array<{ on: string; line: string }>> {
  const rows = await heldRowsOf(businessId, { dealId, status: ["sent"] });
  const out: Array<{ on: string; line: string }> = [];
  for (const r of rows) {
    if (r.draft.kind !== "document" || r.documentId == null) continue;
    const doc = r.draft.subject || "a document"; // rule4-ok: names a draft with no subject generically in our line
    const to = r.draft.recipients[0]?.name ?? r.draft.to;
    const on = r.sentAt ? r.sentAt.toISOString().slice(0, 10) : "";
    out.push({ on, line: `${on ? `${sayDay(on)}: ` : ""}emailed ${doc}${to ? ` to ${to}` : ""} (sent by the app after your yes)` });
  }
  return out;
}

/**
 * What the deal page shows: the items, newest first, each one line. Read only.
 *
 * A READ THAT FAILS HERE IS THROWN (the desk, 10-10). Both reads were softened inside, so the page's own way of
 * naming a part it could not read (router.ts `part("between")`, the page's `notRead`) never heard of a failure
 * and the page showed a deal on which nothing had moved.
 */
export async function exchangeForScreen(businessId: number, dealId: number, tz: string): Promise<Array<{ on: string; line: string; owed: boolean }>> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const x = (await exchangesOf(businessId)).find((e) => e.dealId === dealId);
  const mine = await appSent(businessId, dealId);
  // NEWEST FIRST WITHIN A DAY TOO (the test lane on #3608, 10-13: same-day items kept their stored order, oldest first,
  // and a status showing the first five left out the newest, what was still owed among them). By the latest thing that
  // happened to each item: the day it came back, else the day it went; then the time it was written or came back, kept
  // since this change; for items kept before, the later item number.
  const rows = [
    ...(x?.items ?? []).map((i) => ({ on: i.on, last: i.backOn ?? i.on, ms: i.backAt ?? i.at ?? 0, n: i.n, line: itemLine(i, today), owed: isOwed(i) })), // rule4-ok: the item's latest own day, back else sent, for order
    ...mine.map((m) => ({ ...m, last: m.on, ms: 0, n: 0, owed: false })),
  ].sort((a, b) => b.last.localeCompare(a.last) || b.ms - a.ms || b.n - a.n);
  return rows.map(({ on, line, owed }) => ({ on, line, owed }));
}

/** Each deal's discussions (not offers), by deal id, oldest first: the listing's activity report shows them. */
export async function discussionsByDeal(businessId: number): Promise<Map<number, Array<{ on: string; who: string; said: string }>>> {
  const out = new Map<number, Array<{ on: string; who: string; said: string }>>();
  for (const x of await exchangesOf(businessId)) {
    const d = x.items.filter((i) => !!i.discussed).map((i) => ({ on: i.on, who: i.who, said: i.discussed! })).sort((a, b) => a.on.localeCompare(b.on));
    if (d.length) out.set(x.dealId, d);
  }
  return out;
}

/** A deal's row on Today: what is still owed, from its record read for Today (exchangesByTask). Pure. */
export function exchangeTodayLine(x: Exchange | null | undefined, today: string): string | null {
  if (!x) return null;
  const owed = x.items.filter(isOwed);
  if (!owed.length) return null;
  return `${x.dealTitle}: ${owed.map((i) => `${i.by === "me" ? `you owe ${i.who} ${i.owes}` : i.by === "them" ? `${i.who} ${i.owes}` : `${i.owes} owed between you and ${i.who} (who owes it not on file)`}${i.dueOn ? ` (due ${sayDay(i.dueOn)}${i.dueOn < today ? ", past" : ""})` : ""}`).join("; ")}`;
}
