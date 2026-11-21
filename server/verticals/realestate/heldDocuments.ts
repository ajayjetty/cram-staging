/**
 * THE DOCUMENTS A HELD SEND CARRIES, BY ID (g10c, 10-17). A task holding an email for his yes is linked to each
 * document (deliverables.id) it attaches, on its own row (taskDocuments). A letter filed again finds the held emails
 * carrying its earlier copies here (tenancyLetter.ts replaceUnsentCopies), never by its link's words in the task's text.
 */

/** Held task #taskId carries document #documentId. Written once; a failed write throws. */
export async function keepHeldDocument(businessId: number, taskId: number, documentId: number): Promise<void> {
  // Through the link's own store (R3, 2.10 B): put on its key, so the link kept again writes nothing.
  const { storeOf } = await import("../../entities/store");
  const { TASK_DOCUMENT } = await import("../../entities/horizontal/inbox");
  const w = await storeOf(TASK_DOCUMENT).put(businessId, { taskId, documentId });
  if (!w.ok) throw new Error(`held task #${taskId} carrying document #${documentId} was not kept: ${w.refused}`);
}

/** The held task ids that carry any of these documents. A failed read throws. */
export async function tasksCarrying(businessId: number, documentIds: number[]): Promise<number[]> {
  if (!documentIds.length) return [];
  // Through the link's own store (2.10 B, tasks).
  const { rowsOf } = await import("../../entities/store");
  const { TASK_DOCUMENT } = await import("../../entities/horizontal/inbox");
  const rows = (await rowsOf<{ id: number; taskId: number }>(TASK_DOCUMENT, businessId, { documentId: documentIds })).sort((a, b) => a.id - b.id);
  return Array.from(new Set(rows.map((r) => r.taskId)));
}

/** Said in our log when the link could not be kept: the held email stands, and a later copy of its letter will not find it. */
export function logHeldDocumentNotKept(businessId: number, taskId: number, documentId: number, e: unknown): void {
  console.error(`[held documents] biz=${businessId}: held task #${taskId} carries document #${documentId}, and that could not be kept: ${(e as Error)?.message ?? String(e)}. A later copy of this letter will not withdraw this email.`);
}
