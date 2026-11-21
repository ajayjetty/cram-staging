/**
 * A SEND THAT NEEDS A DOCUMENT WAITS UNTIL IT IS SAVED (plan 11-03, item 2.7 G1; MASTER "background": the email waits for the saved letter).
 * On routing A a message's jobs run in order (DECISIONS 1a): "draft the LOI and email it" runs the letter's job, which queues its work behind
 * the turn, then the email's. So a send asked for a deal or a client search whose document job is queued in this turn, or still running from
 * an earlier one, is kept on that job (server/jobs.ts: its send columns) and held for his yes when the job files its document, by that
 * document's #id (routers.ts capabilityJob, emailLetter.ts holdSendAfter). Never an earlier document held in its place. By typed ids only.
 */
import { queuedDocumentJobFor } from "../../_core/turnPayload";
import { keepSendOnRunningJob } from "../../jobs";

/** The jobs whose document a deal's letter email waits for: the letter's own. */
export const LETTER_JOBS: readonly string[] = ["fill_letter"];
/** The jobs whose document another document's email waits for, when it names no document: every other document job. */
export const DOCUMENT_JOBS: readonly string[] = ["fill_document", "survey_for_search", "edit_survey", "read_om", "compare_buildings"];

/**
 * Where a send waits, if it does: on a document job queued in this turn ("queued"), or one still running ("running"); null when none is, and
 * the send goes on what is saved. A failed read throws: never "nothing runs".
 */
export async function sendWaitsForDocument(businessId: number, target: { dealId?: number; searchId?: number }, jobsOf: readonly string[], send: { toContactId: number; note?: string | null }): Promise<"queued" | "running" | null> {
  const queued = queuedDocumentJobFor(target, jobsOf);
  if (queued) { queued.send = send; return "queued"; }
  return (await keepSendOnRunningJob(businessId, target, jobsOf, send)) != null ? "running" : null;
}
