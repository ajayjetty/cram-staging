/**
 * A HELD MESSAGE'S OWN ROW (g10b-heldsends, the owner's rule 14, 10-17: values are typed columns).
 *
 * Every draft held for the owner's yes is one row in `heldSends`, keyed to the task it is shown on, holding the
 * draft as it was written (what the yes fires), each of its parts in a typed column and the people it is for as rows of
 * heldSendRecipients (step 6, 10-19; draftFacts writes them, draftOf reads them back), its kind, channel and recipient,
 * the deal and document it is for, and where it stands: held, sent, superseded or withdrawn. A yes reads the row by its draft id and marks it; the
 * task's description keeps a readable log only, and nothing reads it back. Never deleted (rule 5).
 *
 * Every read here throws when it cannot be made: a failed read is never "nothing is held".
 */
import { and, eq } from "drizzle-orm";
import { inList } from "../../inList";
import { heldSendRecipients, heldSends, tasks } from "../../../drizzle/schema";
import { byParent } from "../../entities/childRows";

import { getDb } from "../../db";
import { inOneTransaction } from "../../tenant";
import { rowsOf as contractRows } from "../../entities/store";
import type { HeldDraft, SendOutcome } from "./heldSend";
import type { TaskValues } from "../../taskStore";
import { holdDrafts, settleSent, settleUnsent, withdrawOnTasks, type HoldRow } from "../../heldSendDoors";

export type HeldStatus = "held" | "sent" | "superseded" | "withdrawn";

/** One held message as its row has it. */
export type HeldRow = {
  taskId: number;
  draftId: string;
  round: string;
  status: HeldStatus;
  heldAt: Date;
  sentAt: Date | null;
  providerRef: string | null;
  dealId: number | null;
  documentId: number | null;
  draft: HeldDraft;
};

async function dbOrThrow() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

/** The deal and the document a draft is for, from its own typed fields. Pure. */
export function typedOf(d: HeldDraft): { dealId: number | null; documentId: number | null } {
  return {
    dealId: d.attachedFor?.dealId ?? d.rests?.dealId ?? null,
    documentId: d.attachedFor?.documentId ?? d.shareOnSend?.documentId ?? null,
  };
}

/** Words kept as the contract takes them: none when there are none (the draft reads them back as empty). Pure. */
const words = (v: string | undefined): string | undefined => (v != null && v.trim() ? v : undefined);

/** A draft's parts as the held message's typed facts (HELD_DRAFT_FACTS), each only when it has a value. Pure. */
export function draftFacts(d: HeldDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {
    title: words(d.title), description: words(d.description), body: words(d.body), subject: words(d.subject), replyTo: words(d.replyTo),
    attachmentUrl: words(d.attachment?.url), attachmentFilename: words(d.attachment?.filename),
    attachedDealId: d.attachedFor?.dealId, attachedDocumentId: d.attachedFor?.documentId,
    shareDocumentId: d.shareOnSend?.documentId, shareBy: d.shareOnSend?.by,
    afterClose: d.afterClose, ownWords: d.ownWords,
    restsDealId: d.rests?.dealId, restsStamp: words(d.rests?.stamp), restsWinnerId: d.rests?.winnerId,
    takenVacancyId: d.taken?.vacancyId, takenProspectId: d.taken?.prospectId,
    appointmentId: d.appointment?.id, appointmentStartsAt: d.appointment?.startsAt, appointmentWhich: d.appointment?.which,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined && v !== null));
}

/** The drafts as the held-message doors take them: each draft's parts typed, beside its kind, channel and recipient. Pure. */
function rowsOf(drafts: HeldDraft[]): HoldRow[] {
  return drafts.map((d) => ({
    draftId: d.id, kind: d.kind, channel: d.channel, recipient: d.to.trim(), ...typedOf(d), draft: draftFacts(d),
    recipients: d.recipients.map((r) => ({ contactId: r.id > 0 ? r.id : null, name: r.name, email: r.email, phone: r.phone ?? null })),
  }));
}

type SendRow = typeof heldSends.$inferSelect;
type RecipientRow = typeof heldSendRecipients.$inferSelect;

/** THE DRAFT AS WRITTEN, from its row's typed columns and its recipients' rows: what the yes fires. Pure. */
export function draftOf(r: SendRow, recipients: RecipientRow[]): HeldDraft {
  return {
    id: r.draftId, kind: r.kind as HeldDraft["kind"], title: r.title ?? "", description: r.description ?? "",
    channel: r.channel as HeldDraft["channel"], to: r.recipient, body: r.body ?? "", held: true,
    recipients: recipients.map((x) => ({ id: /* rule4-ok: an id that matches no record when none is kept, never said */ x.contactId ?? 0, name: x.name, email: x.email, ...(x.phone != null ? { phone: x.phone } : {}) })),
    ...(r.subject != null ? { subject: r.subject } : {}),
    ...(r.replyTo != null ? { replyTo: r.replyTo } : {}),
    ...(r.attachmentUrl != null ? { attachment: { url: r.attachmentUrl, filename: r.attachmentFilename ?? "" } } : {}),
    ...(r.attachedDealId != null && r.attachedDocumentId != null ? { attachedFor: { dealId: r.attachedDealId, documentId: r.attachedDocumentId } } : {}),
    ...(r.shareDocumentId != null && r.shareBy != null ? { shareOnSend: { documentId: r.shareDocumentId, by: r.shareBy } } : {}),
    ...(r.afterClose != null ? { afterClose: r.afterClose } : {}),
    ...(r.ownWords != null ? { ownWords: r.ownWords } : {}),
    ...(r.restsDealId != null ? { rests: { dealId: r.restsDealId, stamp: r.restsStamp ?? "", ...(r.restsWinnerId != null ? { winnerId: r.restsWinnerId } : {}) } } : {}),
    ...(r.takenVacancyId != null && r.takenProspectId != null ? { taken: { vacancyId: r.takenVacancyId, prospectId: r.takenProspectId } } : {}),
    ...(r.appointmentId != null && r.appointmentStartsAt != null && r.appointmentWhich != null
      ? { appointment: { id: r.appointmentId, startsAt: new Date(r.appointmentStartsAt as never).toISOString(), which: r.appointmentWhich as "confirmation" | "reminder" } } : {}),
  };
}

/** A task as a holding writer makes it. */
export type HeldTaskValues = {
  title: string; description: string; status?: string; priority?: string | null;
  assignedTo?: number | null; dueAt?: Date | null;
  /** The kind of record the task keeps (g10a), beside the held rows; the record's own values are typed columns (step 6). */
  recordKind?: string | null;
  /** What the task is on, by #id: typed refs on the task (G3.5). */
  dealId?: number | null; dealTitle?: string | null; propertyId?: number | null; tenancyId?: number | null; contactId?: number | null;
} & Pick<TaskValues, "searchId" | "checkClient" | "checkedAt" | "listingKey" | "replyBy" | "unit" | "rentAmount" | "rentPeriodLabel" | "propertyLabel"
  | "documentId" | "documentTitle" | "toName" | "toEmail">;

/**
 * The task on his list and its held messages, written together: both or neither. Returns the task's id, the one the
 * insert returned (never found again by its title or its words).
 */
export async function insertHeldTask(businessId: number, task: HeldTaskValues, drafts: HeldDraft[]): Promise<number> {
  const { createTask } = await import("../../taskStore");
  return inOneTransaction(businessId, async () => {
    const taskId = (await createTask(businessId, { ...task, title: task.title.slice(0, 512), status: (task.status ?? "pending") as never, priority: task.priority as never, recordKind: task.recordKind as never })).id;
    if (drafts.length) { await holdDrafts(businessId, taskId, rowsOf(drafts)); await waitingOnPhone(businessId, taskId, task.title); }
    return taskId;
  });
}

/**
 * Messages held on a task ring his phone when held outside his own chat turn (push.ts pushWaiting: kind waiting, by the task's
 * id), once the rows are committed: a hold rolled back never rings.
 */
async function waitingOnPhone(businessId: number, taskId: number, what: string): Promise<void> {
  const [{ pushWaiting }, { inTurn }, { afterCommit }] = await Promise.all([import("../../push"), import("../../_core/turnPayload"), import("../../tenant")]);
  const outsideHisTurn = !inTurn();
  afterCommit(() => { void pushWaiting(businessId, { held: "send", heldId: taskId, what, outsideHisTurn }); });
}

/**
 * More messages held on a task already on his list: the readable block added to the end of its log and the rows
 * written, in one transaction. `fields` changes the task too (a title, a status), in the same write.
 */
export async function holdOnTask(businessId: number, taskId: number, drafts: HeldDraft[], logBlock: string, fields: { title?: string; status?: "pending" | "in_progress" | "escalated" } = {}): Promise<void> {
  const { writeTask } = await import("../../taskStore");
  await inOneTransaction(businessId, async () => {
    const tx = await dbOrThrow();
    const [t] = await tx.select({ description: tasks.description }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.businessId, businessId))).for("update").limit(1);
    if (!t) throw new Error(`Task #${taskId} is not this business's.`);
    await writeTask(businessId, taskId, {
      description: `${t.description ?? ""}\n\n${logBlock}`,
      ...(fields.title ? { title: fields.title.slice(0, 512) } : {}), ...(fields.status ? { status: fields.status } : {}),
    }, { op: "hold" });
    if (drafts.length) { await holdDrafts(businessId, taskId, rowsOf(drafts)); await waitingOnPhone(businessId, taskId, fields.title ?? drafts[0].title); }
  });
}

/** The business's held-message rows, oldest first; narrowed to some tasks, statuses, a deal or draft ids. Throws when they cannot be read. */
export async function heldRowsOf(businessId: number, only: { taskIds?: number[]; status?: HeldStatus[]; dealId?: number; draftIds?: string[] } = {}): Promise<HeldRow[]> {
  if (only.taskIds && !only.taskIds.length) return [];
  if (only.draftIds && !only.draftIds.length) return [];
  if (only.status && !only.status.length) return [];
  // Through the held message's contract by its typed filters (the draft's id is no search of its: a condition on its
  // column), oldest first; the recipients through theirs, in their order.
  const { HELD_SEND, HELD_SEND_RECIPIENT } = await import("../../entities/horizontal/heldSend");
  const rows = (await contractRows<typeof heldSends.$inferSelect>(HELD_SEND, businessId, {
    ...(only.taskIds ? { taskId: only.taskIds } : {}),
    ...(only.status?.length ? { status: only.status } : {}),
    ...(only.dealId != null ? { dealId: [only.dealId] } : {}),
  }, { where: only.draftIds ? [inList(heldSends.draftId, only.draftIds)] : [] }))
    .sort((a, b) => new Date(a.heldAt as never).getTime() - new Date(b.heldAt as never).getTime() || a.id - b.id);
  const recipients = byParent(rows.length ? (await contractRows<RecipientRow>(HELD_SEND_RECIPIENT, businessId, { heldSendId: rows.map((r) => r.id) }))
    .sort((a, b) => Number(a.heldSendId) - Number(b.heldSendId) || Number(a.position) - Number(b.position)) : [], "heldSendId");
  return rows.map((r) => ({
    taskId: r.taskId, draftId: r.draftId, round: r.round, status: r.status as HeldStatus,
    heldAt: new Date(r.heldAt as never), sentAt: r.sentAt ? new Date(r.sentAt as never) : null,
    providerRef: r.providerRef ?? null, dealId: r.dealId ?? null, documentId: r.documentId ?? null,
    draft: draftOf(r, recipients.get(r.id) ?? []),
  }));
}

/** The rows of the business, by their task's id. Pure. */
export function byTask(rows: HeldRow[]): Map<number, HeldRow[]> {
  const out = new Map<number, HeldRow[]>();
  for (const r of rows) out.set(r.taskId, [...(out.get(r.taskId) ?? []), r]);
  return out;
}

/** What is still waiting for a yes among these rows, oldest first. Pure. */
export function waitingOf(rows: HeldRow[] | undefined): HeldDraft[] {
  return (rows ?? []).filter((r) => r.status === "held").map((r) => r.draft);
}

/**
 * What a yes on ONE task fires: the NEWEST round still waiting, and nothing else; earlier rounds still waiting are
 * superseded by it. Drafting twice ("send the plumber" ... "actually send the plumber") leaves two rounds held, and
 * firing both would text the same vendor the same job twice. Pure.
 */
export function latestRoundOf(rows: HeldRow[] | undefined): { fire: HeldDraft[]; superseded: HeldDraft[]; heldAt: Date | null } {
  const waiting = (rows ?? []).filter((r) => r.status === "held");
  if (!waiting.length) return { fire: [], superseded: [], heldAt: null };
  const rounds: HeldRow[][] = [];
  for (const r of waiting) {
    const at = rounds.find((g) => g[0].round === r.round);
    if (at) at.push(r); else rounds.push([r]);
  }
  const last = rounds[rounds.length - 1];
  return { fire: last.map((r) => r.draft), superseded: rounds.slice(0, -1).flat().map((r) => r.draft), heldAt: last[0].heldAt };
}

/** What the provider confirmed (or found already gone) is marked sent, with when and its own id. Only a row still held is marked. */
export async function markSent(businessId: number, outcomes: SendOutcome[]): Promise<void> {
  const went = outcomes.filter((o) => o.sent);
  if (!went.length) return;
  await settleSent(businessId, went.map((o) => ({ draftId: o.draft.id, ref: o.ref ?? null })));
}

/** Drafts retired without being sent: superseded by a newer round, or withdrawn. Only a row still held is marked. */
export async function markResolved(businessId: number, draftIds: string[], status: "superseded" | "withdrawn"): Promise<void> {
  await settleUnsent(businessId, draftIds, status);
}

/** Every message still held on these tasks, withdrawn (a task closed because what it held is no longer true). */
export async function withdrawHeldOn(businessId: number, taskIds: number[]): Promise<void> {
  await withdrawOnTasks(businessId, taskIds);
}
