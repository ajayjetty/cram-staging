/**
 * "Make me a flyer for 405 Kestrow Ave", "what's 925 Blossom Hill worth?", "send the
 * owner of 44 Elm St their August statement".
 *
 * Each of these is a document the desk already makes, from a form the broker checks. From
 * chat they went elsewhere: the flyer became an event flyer from the design studio, the
 * valuation was answered out of old documents, the statement was "I couldn't find the
 * details". So Claude now opens the desk with the right document chosen (fill_document web_form's
 * kind, capabilities/documents.ts) and the sentence already in the box, the same door a file sent in chat uses.
 *
 * Nothing is sent from here. "Send the owner their statement" makes the statement; sending
 * it is the broker's, and the reply says so.
 */
import { resultLine } from "../../sendResult";
import type { DiffCard } from "../../../shared/cards";
import { replyWithCard } from "./cardText";
import { agentTypeFor } from "../../../shared/workOwners";
import { DOC_SPECS, type DocKind } from "./docSpecs";
import { FORMS_WHERE, NEW_DOCUMENT_WHERE, formsLink, newDocumentLink } from "../../../shared/newDocument";

/**
 * Where the button goes: the New document page of the app he is in (Library, Documents), that
 * document chosen, the sentence in the box, the file read in (Improvement 50). It went to
 * /deals, which now opens the Deals list and drops the form, and then to the earlier design's
 * page. The address is said once, in shared/newDocument.ts, and the app routes that same file.
 */
export function deskLink(kind: DocKind, said: string, fileId?: number | null): string {
  return newDocumentLink(kind, said, fileId);
}

/**
 * A RENTAL APPLICATION SENT TO FILL A LEASE: the contracts view opens already reading it, and
 * he sees who and what was taken from it before anything is filled. With a file sent in chat
 * this opened by itself until the word lists were removed (Improvement 34); Claude now names
 * the file by its #id (the review of 09-30).
 */
export function execOpenLeaseFromApplication(fileId: number | null): string {
  if (!fileId) return "Which file is the application? Pass its #id (it is on the attachment's line); nothing was opened.";
  const card: DiffCard = {
    kind: "diff",
    title: "Lease from the application",
    subtitle: "You'll see who and what I took from it, and what I left out on purpose, before anything is filled.",
    changes: [],
    // The Your forms page of the app he is in, already reading the application (it went to
    // the earlier design's contracts page).
    links: [{ label: "Check it and fill the lease", link: formsLink(fileId), primary: true, icon: "file" }],
    note: "Nothing is sent from here.",
    agent: agentTypeFor("intake"),
  };
  const lead = `I'll read the application for the lease. It's filled on the web: ${FORMS_WHERE}, with the application already loaded.`;
  return replyWithCard(card, [lead]) ?? `${lead} ${formsLink(fileId)}`;
}

export function execOpenDesk(_biz: { id: number; name: string }, kind: DocKind, said: string, fileId?: number | null): string {
  const spec = DOC_SPECS[kind];
  const label = spec.label.toLowerCase();
  const card: DiffCard = {
    kind: "diff",
    title: spec.label,
    subtitle: fileId
      ? "Your file is read into the form and your sentence is in the box. Check what I read, fill anything missing, and I'll make it."
      : "Your sentence is in the box. Add the file or figures you have, check what I read, and I'll make it.",
    changes: [],
    links: [{ label: fileId ? `Check and make the ${label}` : `Make the ${label}`, link: deskLink(kind, said, fileId), primary: true, icon: "file" }],
    // Always said, not only when a word list heard "send" (Improvement 24, part two).
    note: "Nothing is sent from here. When it's made you get the PDF and a link to send yourself.",
    agent: agentTypeFor(kind === "flyer" ? "property_flyer" : kind === "bov" ? "opinion_of_value" : kind === "property_report" ? "monthly_landlord_report" : kind === "availability_survey" ? "intake" : "offering_memorandum"),
  };
  // WHAT IS TRUE NOW, NOT A PROMISE (the test lane's T4 Q18, 10-13: "I'll make the statement from the rent roll and
  // the ledger for the month" when nothing was made, and nothing is until it is made on the web).
  const lead = kind === "bov"
    ? "No opinion of value is made yet. It is put from figures, not from old documents: income and a cap rate, or comparable sales."
    : kind === "property_report"
      ? "No statement is made yet. It is made from the month's rent roll and ledger."
      : `No ${label} is made yet.`;
  // Where it is made, said in the words themselves. The phone app shows a reply's text but
  // not its card, so on a phone the button was simply missing and the reply led nowhere.
  // The desk is on the web; the sentence says so rather than implying a button exists.
  // (This card's one link is an in-app ROUTE, not an address, there is no URL to hand a
  // phone, so naming the place is the whole of what the text can do. See cardText.ts.)
  const where = `It's made on the web: ${NEW_DOCUMENT_WHERE}, then ${spec.label}, with the file or figures you have.`;
  // A STATEMENT WITH NO FILE SENT IS MADE FROM HIS RECORDS (the test lane on T4 Q18, 10-13: two tools claimed one job, and
  // the form was offered while owner_statement makes it in chat). Said to Claude alone; his words are unchanged.
  const fromRecords = kind === "property_report" && !fileId
    ? `\n${resultLine({ takes: { month: "YYYY-MM" } }, [{ job: "owner_statement" }])}`
    : "";
  // With no file, the statement is made in chat next (owner_statement): no form card is put on the turn, or it stayed under
  // the statement once made (the test lane on T4, 10-13). His words still say where the form is.
  if (fromRecords) return `${lead} ${where}${fromRecords}`;
  const carded = replyWithCard(card, [`${lead} ${where}`]);
  return carded ?? `${lead} ${where} ${deskLink(kind, said, fileId)}`;
}
