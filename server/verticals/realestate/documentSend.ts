/**
 * WHICH JOB EMAILS ONE OF HIS FILED DOCUMENTS, AS A NEXT STEP (plan 11-03, batch A; DECISIONS 1cb, 1x, IMPACT-2.6: one path, the held
 * send): a deal's letter by email_letter (2.6 B1); every other document by email_document, the email area's send for documents. By the
 * document's typed kind; no word is read.
 */
import { EMAIL_LETTER } from "./capabilities/emailLetter";
import type { NextStep } from "../../sendResult";

/** The email area's send job for a document that is not a letter (capabilities/documents.ts). */
export const EMAIL_DOCUMENT_JOB = "email_document";
/** The document kinds with a send job of their own (deliverables.kind to its job). */
export const OWN_SEND_JOB: Readonly<Record<string, string>> = { loi: EMAIL_LETTER };

/** The next step that emails a document: its kind's own send job, else email_document, with what is known of it by #id. Pure. */
export function documentSendStep(doc?: { kind?: string | null } | null, ids?: Record<string, number>): NextStep {
  const job = (doc?.kind ? OWN_SEND_JOB[doc.kind] : undefined) ?? EMAIL_DOCUMENT_JOB;
  return { job, ...(ids && Object.keys(ids).length ? { ids } : {}) };
}
