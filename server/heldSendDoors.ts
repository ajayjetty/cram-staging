/**
 * A HELD MESSAGE'S DOORS (entity contracts, G3.7, 10-17): every write of a message held for his yes, each through
 * HELD_SEND_STORE (entities/horizontal/heldSend.ts), each with its line on the record of changes.
 *
 *  - hold: a round of drafts written on the task they are shown on, in the caller's transaction (the task and its
 *    drafts are both written or neither), each draft's parts in its typed columns and the people it is for as its rows;
 *  - settle: a held message leaves "held" once: sent (a provider confirmed it, with when and the provider's id),
 *    superseded by a newer round, or withdrawn. Asked under its row lock (StoreCtx.onlyIf), so a yes and a withdrawal at
 *    the same moment never both land; one already settled is left as it is;
 *  - move: a merged task's held messages go to the task that stays, still held.
 *
 * Shared code: it names no trade (the trades hold through verticals/<trade>/heldSendStore.ts, which calls these). Every
 * read here throws when it cannot be made.
 */
import { randomUUID } from "node:crypto";
import { inList } from "./inList";
import { heldSendRecipients, heldSends } from "../drizzle/schema";
import { writeChildList, type ChildTable } from "./entities/childRows";
import { HELD_SEND, HELD_SEND_STORE, type HeldSendStatus } from "./entities/horizontal/heldSend";
import { RefusedWrite, rowsOf, type StoreCtx } from "./entities/store";
import { nullsStated } from "./entities/stated";

/** One draft to hold, as its row keeps it: its typed facts, the draft's parts among them, and the people it is for. */
export type HoldRow = {
  draftId: string; kind: string; channel: string; recipient: string; dealId: number | null; documentId: number | null;
  /** The draft's parts as the contract's facts (HELD_DRAFT_FACTS), each only when it has a value. */
  draft: Record<string, unknown>;
  recipients: Array<{ contactId: number | null; name: string; email: string; phone: string | null }>;
};

const RECIPIENT_ROWS: ChildTable = { table: heldSendRecipients, parent: heldSendRecipients.heldSendId, business: heldSendRecipients.businessId, position: heldSendRecipients.position };

/**
 * A ROUND OF DRAFTS HELD ON A TASK, all in one round, each a row with its line. `tx`: the caller's transaction (the task
 * written with them). A refusal is thrown in his words (RefusedWrite) and nothing is written.
 */
export async function holdDrafts(businessId: number, taskId: number, rows: HoldRow[], ctx: StoreCtx = {}): Promise<void> {
  // HELD, AS A LABEL (the owner's general rule, 10-31): the messages held on this task wait for his yes.
  if (rows.length) (await import("./_core/judgmentLabels")).labelJudgment("held", "task", [taskId]);
  const round = randomUUID();
  const heldAt = new Date().toISOString();
  for (const r of rows) {
    // ONE HOLD PER LETTER AND RECIPIENT (fix round 4, item 9): a new email holding the same document for the same address marks the
    // older holds still waiting superseded (rule 5: marked, never deleted), so only the newest waits for his yes.
    const doc = r.documentId ?? (typeof r.draft.attachedDocumentId === "number" ? r.draft.attachedDocumentId : null);
    if (r.channel === "email" && doc != null) {
      const older = await rowsOf<{ id: number; recipient: string; documentId: number | null; attachedDocumentId: number | null }>(HELD_SEND, businessId, { status: ["held"], channel: ["email"] });
      for (const o of older) if ((o.documentId === doc || o.attachedDocumentId === doc) && o.recipient.trim() === r.recipient.trim()) await settle(businessId, o.id, { status: "superseded" }, "supersede");
    }
    const w = await HELD_SEND_STORE.create(businessId, {
      taskId, draftId: r.draftId, round, kind: r.kind, channel: r.channel, recipient: r.recipient.trim(),
      ...(r.dealId != null ? { dealId: r.dealId } : {}), ...(r.documentId != null ? { documentId: r.documentId } : {}),
      ...r.draft, heldAt,
    }, { op: "hold", ...ctx });
    if (!w.ok) throw new RefusedWrite(w.refused);
    await writeChildList(RECIPIENT_ROWS, businessId, w.id, r.recipients);
  }
}

/** The rows of these drafts, by draft id, for the store's writes. Throws when they cannot be read. */
async function idsOf(businessId: number, where: { draftIds?: string[]; taskIds?: number[] }): Promise<number[]> {
  // Through the held message's contract: the tasks by their #ids, the drafts by their own ids on the same table.
  const rows = await rowsOf<{ id: number }>(HELD_SEND, businessId, where.taskIds ? { taskId: where.taskIds } : {},
    { where: where.draftIds ? [inList(heldSends.draftId, where.draftIds)] : [] });
  return rows.map((r) => r.id);
}

/** Only a message still held leaves "held" (the approval rule): one already settled is left as it is. */
const stillHeld = { onlyIf: (c: { facts: Record<string, unknown> }) => (c.facts.status === "held" ? null : "That message is no longer held.") };

/** Write one settling; a refusal other than "no longer held" is thrown. */
async function settle(businessId: number, id: number, patch: Record<string, unknown>, op: string): Promise<boolean> {
  const w = await HELD_SEND_STORE.update(businessId, id, patch, { op, domain: true, ...stillHeld, clear: nullsStated(patch) });
  if (!w.ok && !w.unmet) throw new RefusedWrite(w.refused);
  return w.ok;
}

/** SENT: a provider confirmed it (or found it had already gone), with when and the provider's own id. */
export async function settleSent(businessId: number, sent: Array<{ draftId: string; ref?: string | null }>): Promise<void> {
  // SENT, AS A LABEL (the owner's general rule, 10-31): the held messages marked sent are what went out.
  if (sent.length) (await import("./_core/judgmentLabels")).labelJudgment("sent", "held_send");
  const at = new Date().toISOString();
  for (const s of sent) {
    for (const id of await idsOf(businessId, { draftIds: [s.draftId] })) {
      await settle(businessId, id, { status: "sent", sentAt: at, ...(s.ref ? { providerRef: s.ref.slice(0, 255) } : {}) }, "sent");
    }
  }
}

/**
 * WHAT THE PROVIDER SAID OF IT AFTER IT WENT (2.6 D1, migration 0224): delivered, bounced or marked as spam, on the held message the provider's
 * own id names (providerRef), written by its webhook (resendWebhook.ts), through its store, once each: a word already kept is kept as it was.
 * Only a message that went (status sent) takes one. Returns whether a held message of ours carries that id.
 */
export async function settleDelivery(providerRef: string, word: "delivered" | "bounced" | "complained", at: Date): Promise<boolean> {
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { eq } = await import("drizzle-orm");
  // Found by the provider's id across accounts on purpose (the webhook names no account); each row is written in its own account.
  const rows = await db.select({ id: heldSends.id, businessId: heldSends.businessId, status: heldSends.status, deliveredAt: heldSends.deliveredAt, bouncedAt: heldSends.bouncedAt, complainedAt: heldSends.complainedAt })
    .from(heldSends).where(eq(heldSends.providerRef, providerRef.slice(0, 255)));
  const fact = word === "delivered" ? "deliveredAt" : word === "bounced" ? "bouncedAt" : "complainedAt";
  for (const r of rows) {
    if (r.status !== "sent" || r[fact] != null) continue;
    const { withBusinessScope } = await import("./tenant");
    await withBusinessScope(r.businessId, async () => {
      const w = await HELD_SEND_STORE.update(r.businessId, r.id, { [fact]: at.toISOString() }, { op: "delivery", domain: true });
      if (!w.ok) console.error(`[held send] #${r.id}: the provider's word "${word}" was not kept: ${w.refused}`);
    });
  }
  return rows.length > 0;
}

/** SUPERSEDED OR WITHDRAWN: retired without being sent. */
export async function settleUnsent(businessId: number, draftIds: string[], status: Extract<HeldSendStatus, "superseded" | "withdrawn">): Promise<void> {
  if (!draftIds.length) return;
  for (const id of await idsOf(businessId, { draftIds })) await settle(businessId, id, { status }, status === "withdrawn" ? "withdraw" : "supersede");
}

/** Every message still held on these tasks, withdrawn (a task closed because what it held is no longer true). */
export async function withdrawOnTasks(businessId: number, taskIds: number[]): Promise<void> {
  if (!taskIds.length) return;
  for (const id of await idsOf(businessId, { taskIds })) await settle(businessId, id, { status: "withdrawn" }, "withdraw");
}

/** A MERGED TASK'S HELD MESSAGES go to the task that stays, whatever their status, each with its line. */
export async function moveHeldToTask(businessId: number, fromTaskId: number, toTaskId: number): Promise<void> {
  for (const id of await idsOf(businessId, { taskIds: [fromTaskId] })) {
    const w = await HELD_SEND_STORE.update(businessId, id, { taskId: toTaskId }, { op: "merge", domain: true });
    if (!w.ok) throw new RefusedWrite(w.refused);
  }
}
