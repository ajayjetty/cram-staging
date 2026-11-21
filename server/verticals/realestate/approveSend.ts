/**
 * The owner says yes, and the held drafts go.
 *
 * This is the step tenant ops v1 could not build: it drafted the vendor dispatch,
 * persisted it in pending-confirmation shape, and then had nowhere to send it from,
 * because the shared confirmation modal lives in server/routers.ts. The answer was not
 * to reach into the router. It was to notice that the approval was never the modal, the
 * approval is the OWNER SAYING SO, and to make that sentence a command like every other
 * command in this module.
 *
 * WHAT THIS WILL NOT DO:
 *   - it will not fire on an ambiguous sentence. Claude reads the yes and calls
 *     approve_send; "send the plumber" without a yes in front of it still means DRAFT one;
 *   - it will not choose between two held things. Two repairs holding drafts and a
 *     sentence that names neither is an ASK. The failure this lane exists to prevent is a
 *     text to the wrong vendor about the wrong building, and a coin flip is that failure;
 *   - it will not say "sent" about anything a provider did not confirm. An unarmed
 *     server, a missing credential and a provider error are three different sentences,
 *     and the hold stays held in all three;
 *   - it will not fire twice. What went is marked by draft id on its own row (heldSendStore.ts),
 *     so a second "send it" answers that there is nothing left waiting;
 *   - it will not fire a draft Claude did not name. What goes is the held record Claude
 *     names by its #id (heldId); no words of his are scored to pick one, and without an
 *     id the held records are listed and nothing goes (the owner's rule, 10-05).
 */
import { backgroundWriteFailed, optionalRead } from "../../notRead";
import { insertFeedItem } from "../../db";
import { completeTask } from "../../taskStore";
import { stampIn, zoneOf } from "./zone";
import { agentTypeFor } from "../../../shared/workOwners";
import { appendToRepair } from "./tenantOps";
import { setRepairStatus } from "./repairStore";
import { outcomeLines, sendHeldDraft, sentBlock, type SendOutcome } from "./heldSend";
import { markResolved, markSent } from "./heldSendStore";
import { heldStepsInLastTurn } from "../../heldSteps";
import { logHeldNotRead } from "./heldLookup";
import { heldRecords, heldLine, nothingHeld, HELD_NOT_READ, WAITING_NOT_READ, type HeldRecord } from "./heldRecords";
import { workedOnDeal } from "./lastList";

type Biz = { id: number; name: string };

/**
 * One held draft, fired by id. The Sent shelf's Send button and the chat's "send it"
 * are the same act on the same record, so the bookkeeping is the same: the outcome is
 * appended, a fully-sent record closes, the feed says what went.
 */
export async function fireHeldById(businessId: number, taskId: number, draftId: string, /** Who pressed Send, signed in on this account. */ by?: number): Promise<{ sent: boolean; reason?: string; note?: string; /** Nothing went NOW: it had already gone. The draft is done. */ already?: boolean }> {
  // Unreadable: not "no longer waiting" (the build lane's sweep, 10-10); nothing is sent, and that is said.
  let records: HeldRecord[];
  try { records = await heldRecords(businessId, true); } catch (e) {
    console.error(`[approve] biz=${businessId}: what is waiting could not be read at a Send press: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { sent: false, reason: WAITING_NOT_READ };
  }
  const record = records.find((r) => r.taskId === taskId);
  const draft = record?.fire.find((d) => d.id === draftId);
  if (!record || !draft) return { sent: false, reason: "That draft is no longer waiting." };
  const result = await sendHeldDraft(businessId, draft, by);
  // The row is the record of what went: marked first, by the draft's id. A mark that cannot be made is logged loudly
  // (the send already happened, and the provider's own once-only claim stops a second copy).
  await markSent(businessId, [result]).catch((e: unknown) => console.error(`[approve] biz=${businessId}: held draft ${draftId} went but could not be marked sent: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`));
  // The record's own log and status: one that could not be written is said with the outcome, never a quiet success (G8b).
  const book = recordBook(businessId, taskId);
  await appendToRepair(businessId, taskId, sentBlock([result], "approved from the Sent shelf", await zoneOf(businessId))).catch(book.failed("its log of what went"));
  if (result.sent) {
    // A message sent after the close leaves the repair closed.
    if (record.isRepair) { if (!draft.afterClose) await setRepairStatus(businessId, taskId, "dispatched").catch(book.failed("its status")); }
    else if (record.fire.length === 1) await completeTask(businessId, taskId, "owner", { trade: true }).catch(book.failed("its status"));
    // A text that had already gone today (Bug 170) closes the draft and is not announced again.
    if (!result.already) await insertFeedItem({
      businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
      // A send that went without its PDF says so here too, not only in a chat reply.
      content: `📤 Sent ${draft.title} to ${draft.recipients[0]?.name ?? draft.to}, on your say-so${result.note ? `, ${result.note}` : ""}.`,
      metadata: { link: "/app/library/sent", cta: "See what went", taskId },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  // The shelf shows the reason on his screen: the paragraph for Claude (heldSend's again()) stays off it.
  // parse-only: our own forClaude paragraph, split off at its opening mark.
  const reason = result.reason?.split("\n\n[For you, not the owner:")[0];
  const note = [result.note, book.line()].filter(Boolean).join(" ");
  return { sent: result.sent, reason, ...(note ? { note } : {}), ...(result.already ? { already: true } : {}) };
}

/** One held draft, skipped: its row marked withdrawn so it stops waiting, never sent, never deleted. */
export async function skipHeldById(businessId: number, taskId: number, draftId: string): Promise<boolean> {
  // A failed read is thrown, never "no longer waiting" (the build lane's sweep, 10-10): the Sent shelf says it.
  const record = (await heldRecords(businessId, true)).find((r) => r.taskId === taskId);
  const draft = record?.fire.find((d) => d.id === draftId);
  if (!record || !draft) return false;
  const stamp = stampIn(await zoneOf(businessId));
  // A skip that cannot be marked is not said as done: it is still waiting.
  await markResolved(businessId, [draftId], "withdrawn");
  // dash-ok: a record block starts with this mark, as every block on a record's log does
  await appendToRepair(businessId, taskId, `Skipped by the owner ${stamp}: ${draft.title}, not sent.`).catch((e) => backgroundWriteFailed(`the skip line on record #${taskId}'s log`, e));
  if (record.fire.length === 1 && !record.isRepair) await completeTask(businessId, taskId, "owner", { trade: true }).catch((e) => backgroundWriteFailed(`closing record #${taskId} after its one draft was skipped`, e));
  return true;
}

/**
 * WHAT GOES IS WHAT CLAUDE NAMES BY ITS #id (Improvement 33, group 5). A send is the one step
 * nobody can take back. The held record Claude names (heldId) goes, and only it: the id decides,
 * no words of his are read to decide it; without one the held records are listed with their ids
 * and nothing goes.
 */
export async function execApproveSend(biz: Biz, _args: Record<string, unknown>, said: string): Promise<string> {
  // WHAT IS HELD, UNREADABLE, IS NOT "NOTHING IS HELD" (the desk, 10-10): softened, his yes was answered "nothing is
  // held" while a message waited. Nothing is sent, and he is told it could not be read.
  let records: Awaited<ReturnType<typeof heldRecords>>;
  try { records = await heldRecords(biz.id, true); }
  catch (e) { logHeldNotRead("approve_send", biz.id, e); return HELD_NOT_READ; }
  // Nothing of the trade's own is held, but a step held in the last turn is (an outreach, a text):
  // this yes runs it (approve_send releases, chatRouter.ts), so "nothing is held" would be false. Said by it.
  // What a yes may run could not be read: this says nothing of its own, and the chat's door, which reads it again
  // for the yes, says it could not be read and runs nothing (chatRouter.ts HELD_NOT_READ).
  if (!records.length) {
    let stepsWait: boolean;
    try { stepsWait = (await heldStepsInLastTurn(biz.id)).length > 0; } catch (e) { optionalRead("the steps held in the last turn (the chat's door reads them again and says so)", e); return ""; }
    return stepsWait ? "" : nothingHeld(biz.id);
  }
  const heldId = _args?.heldId;
  // parse-only: an id as typed (#12) read as a number
  const wanted = heldId != null && String(heldId).trim() ? Number(String(heldId).trim().replace(/^#/, "")) : null;
  const record = wanted != null ? records.find((r) => r.taskId === wanted) : undefined;
  if (!record) {
    return [
      wanted != null ? `Nothing is held as #${wanted}. Nothing was sent.` : "Which one should go? Nothing is sent until its id is passed:",
      ...records.map(heldLine),
    ].join("\n");
  }
  // HIS TYPED YES IS FOR THE MESSAGE HELD IN THIS CHAT (R1 round 3 item 5, the owner 11-04: "a typed yes to a held email counts as the
  // yes"): Claude passes its #id as a typed fact; code checks a hold of it was written in this conversation, by the change lines' thread.
  const shownHere = await heldInThisChat(biz.id, record.taskId);
  if (shownHere === null) return `Whether ${record.label} was held in this chat could not be read just now, so nothing was sent. It is still waiting.`;
  if (!shownHere) return [`That message was not held in this chat, so this yes does not send it. Nothing was sent. It is still waiting:`, heldLine(record)].join("\n");
  // NO EMAIL KEY ON THIS SERVER IS SAID AS THAT, BEFORE ANYTHING IS TRIED (the owner's words: "if there's no email key on local, say so").
  const { ENV } = await import("../../_core/env");
  if (!ENV.resendApiKey && record.fire.some((d) => d.channel !== "sms")) return `There is no email key on this app, so nothing was sent. ${record.label} is still waiting.`;
  // Sequential on purpose: two texts to the same Twilio number in parallel is how one of
  // them silently becomes a rate-limit error nobody reads.
  const results: SendOutcome[] = [];
  // A held message that was written for a deal's paper carries that deal's id: sending it is this turn's work on
  // that deal (lastList.ts; the list of every door that acts on a deal, 10-10).
  for (const draft of record.fire) if (draft.attachedFor) workedOnDeal(biz.id, draft.attachedFor.dealId);
  for (const draft of record.fire) {
    results.push(await sendHeldDraft(biz.id, draft));
  }
  const sent = results.filter((r) => r.sent);
  // Went NOW: a text that had already gone today (Bug 170) is done, and is not said as sent again.
  const wentNow = sent.filter((r) => !r.already);

  // The rows are the record of what went and what the yes retired: marked by the drafts' ids.
  await markSent(biz.id, results).catch((e: unknown) => console.error(`[approve] biz=${biz.id}: held #${record.taskId} went but could not be marked sent: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`));
  await markResolved(biz.id, record.superseded.map((d) => d.id), "superseded").catch((e: unknown) => console.error(`[approve] biz=${biz.id}: earlier rounds on #${record.taskId} could not be marked superseded: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`));
  const book = recordBook(biz.id, record.taskId);
  await appendToRepair(biz.id, record.taskId, sentBlock(results, said, await zoneOf(biz.id), record.superseded)).catch(book.failed("its log of what went"));
  if (sent.length) {
    if (record.isRepair) { if (!record.fire.every((d) => d.afterClose)) await setRepairStatus(biz.id, record.taskId, "dispatched").catch(book.failed("its status")); }
    else if (sent.length === results.length) await completeTask(biz.id, record.taskId, "owner", { trade: true }).catch(book.failed("its status"));
    if (wentNow.length) await insertFeedItem({
      businessId: biz.id,
      feedType: "task_update",
      agentType: agentTypeFor("task_captured"),
      content: `📤 Sent ${wentNow.length} message${wentNow.length === 1 ? "" : "s"} for ${record.label}, on your say-so: ${wentNow.map((r) => r.draft.recipients[0]?.name ?? r.draft.to).join(", ")}.`,
      metadata: { link: "/task-queue", cta: "Open your list", taskId: record.taskId },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }

  const head = sent.length === results.length
    ? wentNow.length ? `Sent. For ${record.label}:` : `Nothing was sent a second time. For ${record.label}:`
    : wentNow.length
      ? `Partly sent. For ${record.label}:`
      : `Nothing went out, and nothing is recorded as sent. For ${record.label}:`;

  // NO SETTING'S NAME IN HIS REPLY (Bug 192). This ended "To let a yes fire from this server: set
  // TENANT_OPS_LIVE_SEND=1, and configure TWILIO_ACCOUNT_SID ...". Each line above already says
  // why it did not go in his words, that it is still held, and that our team was told
  // (heldSend.ts, ourSide); what the server needs is said to our team, not to him.
  return [
    head,
    "",
    ...outcomeLines(results),
    ...(record.superseded.length
      ? ["", `${record.superseded.length} earlier draft${record.superseded.length === 1 ? "" : "s"} on this record ${record.superseded.length === 1 ? "was" : "were"} superseded by the latest round, not sent.`]
      : []),
    ...(book.line() ? ["", book.line()] : []),
  ].join("\n");
}

/** A record's log and status after a send: each write that fails is logged and remembered, and said in one line (G8b). */
function recordBook(businessId: number, taskId: number) {
  const missed: string[] = [];
  return {
    failed: (what: string) => (e: unknown) => {
      // parse-only: our own part names in a list
      if (!missed.includes(what)) missed.push(what);
      console.error(`[approve] biz=${businessId}: record #${taskId}: ${what} could not be written: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    },
    line: () => (missed.length ? `The record could not be updated just now (${missed.join(" and ")}), so it may still show as it was.` : ""),
  };
}

/**
 * WHETHER A HOLD OF THIS HELD RECORD WAS WRITTEN IN THIS CONVERSATION (R1 round 3 item 5): its held messages' change lines (kind held_send)
 * carry the chat they were written in. True when one does; null when they could not be read (never taken as no).
 */
async function heldInThisChat(businessId: number, taskId: number): Promise<boolean | null> {
  try {
    const { threadColumn } = await import("../../_core/threadScope");
    const thread = threadColumn();
    if (thread == null) return false;
    const { rowsOf } = await import("../../entities/store");
    const { HELD_SEND } = await import("../../entities/horizontal/heldSend");
    const held = await rowsOf<{ id: number }>(HELD_SEND as never, businessId, { taskId: [taskId] });
    if (!held.length) return false;
    const { getDb } = await import("../../db");
    const { recordChanges } = await import("../../../drizzle/schema");
    const { and, eq, inArray } = await import("drizzle-orm");
    const db = await getDb();
    if (!db) return null;
    const lines = await db.select({ id: recordChanges.id }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, "held_send"), inArray(recordChanges.recordId, held.map((h) => h.id)), eq(recordChanges.threadId, thread))).limit(1);
    return lines.length > 0;
  } catch (e) {
    console.error(`[approve] biz=${businessId}: whether #${taskId} was held in this chat could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  }
}
