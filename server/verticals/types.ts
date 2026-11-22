/**
 * What a vertical module is, as one object.
 *
 * WHY THIS EXISTS
 *
 * Before this, adding a trade meant editing shared code in eleven places, seven of them
 * in one eleven-thousand-line file. Each was an import of a module's internals: its tool
 * prose here, its argument schemas there, three separate routers, its file rules, its
 * chat context, its public routes. Every one of those is a place the second trade has to
 * be remembered, and the tenth trade has to be remembered ten times over.
 *
 * So a module now exports ONE object and shared code asks a registry. Adding a trade is
 * a line in an array. The eleven touchpoints become one, and a test pins it there so it
 * cannot quietly grow back.
 *
 * WHAT THIS IS NOT
 *
 * Not a plugin system and not a configuration format. Every field below exists because
 * something in the product already needed it, derived from the eleven imports that were
 * actually there. Nothing here is speculative, and a trade that has no documents simply
 * leaves those fields out rather than filling in empty ones.
 */
import type { AnyRouter } from "@trpc/server";
import type { RecordKind } from "../records/types";
import type { DoorOverlay } from "../records/doors";
import type { Express } from "express";
import type { z } from "zod";
import type { DomainPackage } from "../domains/types";
import type { Gap } from "../gaps";
import type { EntityContract } from "../entities/defineEntity";
import type { Capability } from "../capabilities/define";
import type { Widening } from "../capabilities/registry";

/** A drafted paper still waiting on values from the owner (New feature 32). */
/**
 * What a trade says of a document as it lands: its words, and, when what the reading offered cannot be
 * done with this file, the offers that can (the realtor's RetailReport.pdf, 10-04: offered scoring
 * and a shortlist, then said no listings could be read out of it).
 */
export type DocumentSaid = string | { said: string; offers?: string[] } | null;

export type BlanksToFill = { id: string; what: string; blanks: Array<{ name: string; wants: string | null }>; fillSay: string; at: Date };

import type { FlowTip } from "../../shared/flowTip";
import type { OpenThing } from "../../shared/openThing";
export type { FlowTip };

/** The questions shared code puts to a trade. */
export type TradeHooks = {
  contactCard: (businessId: number, contactId: number, tz: string) => Promise<import("../../shared/contactCard").ContactCard | null>;
  contactTypes: (businessId: number) => Promise<Map<number, import("../../shared/contactType").ContactType | null>>;
  /** A form on file, for reading its whole text. */
  formForReading: (businessId: number, id: number) => Promise<{ id: number; name: string; fileName: string; fileKey: string } | undefined>;
  searchFieldNames: (businessId: number) => Promise<string[]>;
  reportsStillReading: (businessId: number, documentIds: number[]) => Promise<number[]>;
  letterKinds: () => Promise<string[]>;
  /** The condition on the deals table for a deal still in play. */
  openDealsWhere: () => import("drizzle-orm").SQL;
};

export type VerticalModule = {
  /** Matches the business's vertical key. The switch in verticalModule.ts uses this. */
  id: string;

  /** This trade's views in the schema sheet for query_sql (UPLOAD-PLAN phase 5; migration 0097), after every business's. */
  answerSheets?: import("../answers/sheet").ViewSheet[];

  /** What this trade calls the thing its work hangs off: "Deal", "Repair Order", "Job". */
  recordLabel: string;

  /** Vocabulary for search. Required: it binds before first use. */
  package: DomainPackage;

  /**
   * THE TRADE'S REAL WORK (step 4, 10-18): each capability declared once (server/capabilities/define.ts). Shared code reads
   * them through the capability registry (server/capabilities/registry.ts) and never imports one: the tool the model is
   * offered, the check of its call, its step line, how much he is asked and its catalog line are all made from it.
   */
  capabilities?: Capability[];
  /** What this trade adds to a horizontal capability: inputs only its records have, handed to its own hook (make_flyer's deal). */
  widens?: Widening[];

  /** This trade's contracts' door entries (G3.13; records/doors.ts): each contract's own rules over its generated kind. */
  doors?: DoorOverlay[];

  /**
   * This trade's entity contracts (server/entities/; entity contracts, 10-17): one per kind of record, owned here and
   * registered through the module, never in a central schema file. Shared code reads them from the entity registry.
   */
  entities?: EntityContract[];
  /**
   * This trade's contracts that are no record kind of the doors (every table has a definition, 10-19): written through
   * their own stores or code, described so every table this trade owns has its contract (entities/tableCheck.ts).
   */
  described?: EntityContract[];

  /** tRPC routers, mounted under their own keys on the app router. */
  routers?: Record<string, AnyRouter>;

  /**
   * The names this trade's files go by, each with what it means, for Claude to name a file with
   * (the trade's upload op name). The vocabulary only; Claude reads the file.
   */
  fileKinds?: Record<string, string>;
  /**
   * WHAT THE IMPORT OF A FILE ADDED WITHOUT A MESSAGE IS ASKED (fileImport.ts, 10-19): the one unattended turn that has the
   * file whole, names it with the trade's upload op name (typed fields, which starts its import) and puts what belongs in his
   * book from it onto records, every such change held for his yes. This trade's kinds of file are its own words. Pure.
   */
  importFileInstruction?: (fileId: number, fileName: string) => string;

  /**
   * A document this trade wants read the moment it lands, beyond classification.
   *
   * Returns the text to show the owner, or null to leave the generic reading alone. `at`
   * says which business and document, and whether the same file was already on file, so a
   * trade can compare it with what the business already holds.
   */
  onDocument?: (
    kind: string, text: string,
    at?: {
      businessId: number; documentId: number; fileName: string; again?: boolean;
      /** What Claude read off the file's front when it named it (the upload op name): for a brochure, its address and figures as printed. */
      facts?: Record<string, unknown>;
    },
  ) => DocumentSaid | Promise<DocumentSaid>;

  /**
   * A file sent again with the same bytes (not stored twice): what this trade does with it now, and
   * what to say of that, or null for nothing. A market report whose read ended short goes on reading.
   */
  onSameDocument?: (at: { businessId: number; documentId: number }) => Promise<string | null>;

  /**
   * What this trade is holding for the owner's yes: drafts written and not sent. Read by
   * the horizontal sent log ("what haven't I sent"), which never reaches into a vertical.
   */
  /** Each `id` begins with the id of the row on his list that holds the message, then a colon: Today reads that to show a held message once. */
  heldSends?: (businessId: number) => Promise<Array<{ id: string; what: string; to: { name: string; detail?: string }; at: Date; note?: string }>>;
  /** Fire one held draft by the id `heldSends` gave it, on the owner's yes from a screen. */
  fireHeld?: (businessId: number, id: string, /** Who pressed Send, signed in on this account. */ by?: number) => Promise<{ sent: boolean; reason?: string; note?: string; already?: boolean }>;
  /** Retire one held draft without sending it. */
  skipHeld?: (businessId: number, id: string) => Promise<boolean>;
  /**
   * A flyer made from this trade's own records (make_flyer is every business's; a trade that
   * keeps what a flyer prints, a brokerage's deals, makes it here). `about` is what the owner
   * named. Without this hook make_flyer designs one from the business and the owner's words; null
   * from it means the same (nothing of the trade's records is what he named, Bug 371).
   */
  /**
   * A DOCUMENT OF THE TRADE'S, OPENED BY THE SEND THAT CARRIES IT (the one way of working, 10-22: an email draft about a document,
   * on his yes): released when it was his alone until sent. True when it opens now (released, or open already); false when not.
   */
  releaseOnSend?: (businessId: number, documentId: number, by: number, opts?: { blanksShown?: boolean }) => Promise<boolean>;
  /** A FILLED FORM AN EMAIL CARRIES, ITS BLANKS STILL EMPTY (L104): its title and the empty blanks as the fill wrote them, or null when none. */
  blanksLeftOnSend?: (businessId: number, documentId: number) => Promise<{ title: string; blanks: string[] } | null>;
  /**
   * A DOCUMENT AN EMAIL CARRIES, OUT OF DATE (the owner 10-24): the sentence that holds the send with the call that makes it again, or
   * null when it is up to date. Read by draftAct.ts before an email that carries it is held.
   */
  carriedStale?: (businessId: number, documentId: number) => Promise<string | null>;
  /**
   * A SEND KEPT ON A DOCUMENT JOB, HELD WHEN THE JOB FILES ITS DOCUMENT (2.7 G1; routers.ts capabilityJob): the email carrying that document,
   * by its #id, held for his yes by the trade's one send path (realestate: emailLetter.ts holdSendAfter). Never sent here.
   */
  holdSendAfter?: (ctx: import("../capabilities/define").CapabilityCtx, send: import("../capabilities/define").SendAsked, documentId: number) => Promise<import("../capabilities/define").SendHeld>;
  /**
   * WHY A RECORD MAY NOT BE ADVERTISED ON HIS SITE (tracker 21-25 W2): for a deal a page is tied to, the trade's own rule (a brokerage:
   * only a listing of his own, open and on the market); null when it may. Every page door asks it (pages.ts), never a copy of its own.
   */
  notOnSiteWhy?: (businessId: number, dealId: number) => Promise<string | null>;
  /**
   * A DOCUMENT AN EMAIL CARRIES, AS ITS PDF (the owner's B 10-24: "act send attaches the filled PDF"): the file, "link" for a kind
   * that goes as its link only, or null when its PDF could not be made (nothing then goes).
   */
  documentAttachment?: (businessId: number, documentId: number, /** Stamped DRAFT on every page (a draft to his own client, L172). */ opts?: { draft?: boolean }) => Promise<{ filename: string; content: Buffer } | "link" | null>;
  /**
   * EVERY RECIPIENT IS ON HIS OWN CLIENT'S SIDE OF THE DOCUMENT'S DEAL (L172, the owner's LOI retest 10-26): by the deal's typed parties (the
   * client's role) and the people tied to them, never a name read. A draft to his own client may go with blanks, stamped DRAFT, on his yes.
   */
  ownSideOnly?: (businessId: number, documentId: number, contactIds: number[]) => Promise<boolean>;
  /** The document kinds that go as their PDF (documentAttachment), said before his yes; every other kind goes as its link. */
  pdfKinds?: readonly string[];
  /**
   * WHAT A DOCUMENT IS ABOUT, FILLED FROM THE RECORDS IT NAMES (the desk's L38): its deal, client search and building, each that the
   * writer did not pass worked out from the others' own columns; what was passed stays as it is.
   */
  documentRecords?: (businessId: number, given: { dealId?: number | null; searchId?: number | null; propertyId?: number | null; listingId?: number | null; contactId?: number | null }) => Promise<{ dealId?: number | null; searchId?: number | null; propertyId?: number | null; listingId?: number | null; contactId?: number | null }>;
  /**
   * A DRAFT IS ALSO ON THE RECORDS THE ONES IT NAMES ARE TIED TO (the desk's F7/10, L38): from its links (and its recipients and
   * bound rows), the deal, listing, building and client search their own columns tie them to. Returns the links to add, each by
   * kind and #id, and a line for Claude for a tie that is not one record (a space on several deals). Nothing passed is changed.
   */
  draftRecords?: (businessId: number, given: Array<{ kind: string; id: number }>, /** Its bound figures' rows, by view and row id. */ rows: Array<{ view: string; id: number }>) => Promise<{ add: Array<{ kind: string; id: number }>; notes: string[] }>;
  makeFlyer?: (biz: { id: number; name: string }, args: { about?: string; note?: string; dealId?: number | string; mediaIds?: Array<number | string>; look?: string; facts?: unknown; leaveOff?: unknown }, said: string) => Promise<string | null>;
  /**
   * Papers this trade drafted that still have blanks, for Waiting for you (New feature 32):
   * each blank with what goes in it, and the sentence that redrafts it filled (`fillSay`,
   * followed by "name value, name value").
   */
  blanksToFill?: (businessId: number) => Promise<BlanksToFill[]>;

  /**
   * WHO THIS TRADE ASKS FOR A REVIEW (Bug 229, the desk's decision 10-01). A shop's contacts
   * are its customers, and any of them may be asked. A trade whose contact book also holds
   * the people it works against and the people it pays says here which contacts are its own
   * clients: only they are counted when Today suggests asking for reviews, and only they are
   * on the list shown before a request goes. One person he names is still asked, on his word.
   * `who` says who they are in the trade's own words, for a reply that has nobody to ask.
   * Absent: every contact, as before.
   */
  reviewAudience?: (businessId: number) => Promise<{ ids: number[]; who: string;
    /**
     * When each became one, by contact id (a client: the day their deal closed). "Recent" is read by these days, never
     * by a visit (the test lane's Flow 6, 10-14: a brokerage's "recent clients" were looked for by visits). `recentWho`
     * names them so. Absent: "recent" is by visits, as before.
     */
    since?: Array<{ id: number; on: string }>; recentWho?: string }>;

  /**
   * WHERE A CONTACT STANDS IN THIS TRADE'S OWN RECORDS, in a few of its own words (the owner's number one,
   * 10-10: an email held to "the only Dana on file" showed her name and address, and nothing said WHICH Dana:
   * another client's). A fact from the rows, said after the person's name on the card of an email held to them:
   * "the tenant on 40 Carrow Lane", or that they are on none of its records. A trade with nothing to say leaves
   * this out, and the card shows what it always did. It reads; it decides nothing and refuses nothing.
   */
  contactStanding?: (businessId: number, contactId: number) => Promise<string>;

  /**
   * WHETHER AN EMAIL ADDRESS IS ONE OF THIS TRADE'S OWN TYPED VALUES (the bridge run of 10-22, F7/10: a listing's contact email
   * from a report was refused by email_person as not on file). Read by email_person beside his contacts, his notes and his
   * fields: the whole address, compared in lower case, on a record of his still listed. It reads; a read that fails throws.
   */
  addressOnRecord?: (businessId: number, address: string) => Promise<boolean>;

  /**
   * WHAT EACH CONTACT IS TO THIS TRADE, in its own words ("tenant", "lead", "referrer"), by contact id; a contact on
   * none of its records is left out. Said with a count of contacts (the test lane's Flow 3, 10-14). It reads; a read
   * that fails throws. Absent: a count of contacts says nothing more.
   */
  contactRoles?: (businessId: number) => Promise<Map<number, string[]>>;

  /**
   * A CONTACT WAS ADDED (Bug 280). A trade that keeps records of its own about people it has
   * no contact for yet may say the records that name the same party, with their ids, for his word (never tied for a
   * name, G3.15), in one sentence, or null. The shared tools say that sentence after their own. Absent: nothing more.
   */
  contactAdded?: (businessId: number, contact: { id: number; name: string }) => Promise<string | null>;
  /**
   * A PERSON WAS TIED TO A COMPANY (L132): a trade whose records keep the company as a party (a brokerage: a client company on its deals)
   * puts the person on them beside it, and says so in one sentence, or null. Absent: nothing more.
   */
  personTied?: (businessId: number, personId: number, companyId: number, said?: string) => Promise<string | null>;
  /**
   * A CONTACT IS BEING TAKEN OFF THE LIST (G3.4, server/contacts.ts removeContact): the trade takes them off its own
   * records by its own functions (a brokerage: their roles on deals), inside the removal's one transaction, and returns
   * what it took them off, in plain words, for the answer. A failure throws: the removal is not made. Absent: nothing more.
   */
  contactRemoved?: (businessId: number, contactId: number) => Promise<string[]>;
  /**
   * TWO CONTACTS ARE BEING MERGED (G3.4, server/contacts.ts mergeContacts): every record of the trade's that points at the
   * duplicate moves onto the kept contact, through the trade's own functions and stores, inside the merge's one
   * transaction; returns what moved, counted in plain words ("2 deal roles"). A failure throws: nothing is merged.
   */
  contactMerged?: (businessId: number, keepId: number, dropId: number) => Promise<string[]>;

  /**
   * HOW ONE OF THIS TRADE'S OWN ROWS READS ON TODAY (Bugs 230 and 231). A trade keeps some of
   * its records as rows on the owner's list; what such a row holds is the trade's record, not
   * a sentence. Asked for each open row:
   *   `line`             the row's detail as one plain line, in place of the stored record;
   *   `heldMessageOnly`  the row exists only to hold a message for his yes. It is shown under
   *                      what waits for his yes (`heldSends`), and not among his tasks as well.
   *   `over`             the row holds only a message that can no longer go (its time has
   *                      passed): it is on Today nowhere.
   * Null: not this trade's row, shown as it is. Pure, and never throws.
   */
  /**
   * A ROW OF THIS TRADE'S THAT A TICK MUST NOT CLOSE (the test lane's Flow 3, 10-14: a lead ticked Done on Today was
   * closed with its deal left open and no outcome). The sentence saying why, and what closes it; null for any other
   * row. Read before any tick: Today on the web and the phone, and the chat.
   */
  doneRefused?: (task: { title: string; instructions?: string | null; recordKind?: string | null; record?: unknown }) => string | null;

  /**
   * WHAT DONE ASKS ON SUCH A ROW, on Today (the desk, 10-14: "Done on a lead asks did they sign, or is it lost, and
   * records whichever he says"): the question and its answers, each a key `doneAnswer` takes. Null on any other row.
   */
  doneAsks?: (task: { title: string; instructions?: string | null; recordKind?: string | null; record?: unknown }) => { question: string; choices: Array<{ key: string; label: string }> } | null;
  /** The answer he picked, recorded by the trade's own tool; the sentence it says back. */
  doneAnswer?: (biz: { id: number; name: string; timezone?: string | null }, task: { id: number; title: string; status: string; instructions: string | null; recordKind?: string | null; record?: unknown }, choice: string, who: "crew" | "owner" | "manager") => Promise<string>;

  /** What todayRow needs read once for all of Today's rows (a trade's own records); passed to each todayRow call. Throws when it cannot be read. */
  todayContext?: (businessId: number) => Promise<unknown>;
  todayRow?: (task: { id: number; title: string; description: string | null; instructions?: string | null; recordKind?: string | null; record?: unknown; status: string; createdAt?: Date | null }, nowMs: number, /** The business's own zone: its day, not the server's. */ tz: string, /** What todayContext read. */ ctx?: unknown) => { line?: string; heldMessageOnly?: boolean; over?: boolean } | null;

  /**
   * AN APPOINTMENT'S MESSAGES WAIT FOR THE OWNER'S YES (Improvement 70, the desk's decision
   * 10-01). For most trades a booking confirms at once and its reminders go by themselves. A
   * trade whose bookings are with people it would not message unasked gives this, and then the
   * confirmation and each reminder are HELD for his yes instead, the way the trade holds its
   * other messages (server/appointmentHold.ts). Neither function sends anything.
   *   `hold`      drafts one message and holds it. Returns the held record's id, or null when
   *               it could not be held. Asked again for a message already waiting for the same
   *               appointment at the same time, it returns that one and makes no second.
   *   `withdraw`  what still waits for an appointment is withdrawn (it moved, it was cancelled):
   *               kept, marked with why, never sent. Returns which kinds were waiting, so the
   *               caller can hold the same kind again for a new time. `only` narrows it to one kind.
   * Absent: sent at once, as before.
   */
  appointmentMessages?: {
    hold: (
      biz: { id: number; name: string; email?: string | null },
      appt: { id: number; customerName: string; customerPhone?: string | null; customerEmail?: string | null; service?: string | null; startsAt: Date | string },
      which: "confirmation" | "reminder",
      words: { text: string; subject: string; emailText: string; when: string },
    ) => Promise<number | null>;
    withdraw: (businessId: number, appointmentId: number, why: string, only?: "confirmation" | "reminder") => Promise<Array<"confirmation" | "reminder">>;
  };

  /**
   * THE TRADE'S OWN RECORDS OF AN APPOINTMENT FOLLOW IT (G3.6, 10-17): a showing kept on a vacancy or a deal points at its
   * calendar entry; when the appointment is moved or its status changes by any door of the calendar (change_record, the
   * Appointments screen), the showing is moved or marked in the same change set, and a failure here leaves neither changed.
   * Throws on a failure. Absent: the trade keeps no record of its own beside the calendar.
   */
  appointmentFollows?: (businessId: number, appointmentId: number, change: { startsAt?: Date; status?: string }) => Promise<void>;

  /**
   * A file sent with a chat message, and the message that says what it is for.
   *
   * Return a reply and where it leads to take the turn, or null to let the planner read
   * the file like any other context. `businessId` lets a module stand aside for an account
   * where no regex decides (server/noRegex.ts), so the file goes to Claude.
   */
  /**
   * A ROW THE TRADE KEEPS IN THE NOTES STORE THAT IS NOT A NOTE OF HIS (a client's saved search; the trade's own
   * records kept there). The shared list of what he asked us to remember leaves these out and will not forget
   * one (the owner's screen, 10-10: Settings' Memory listed each client's search in our own notation, each with a
   * Forget button that would have removed the search). Told from the row's own stored fields, never from his words.
   */
  ownNote?: (note: { body: string; subjectKey?: string | null; subjectLabel?: string | null }) => boolean;
  /** The notes rows the trade copied into its own typed tables (by id): kept (rule 5), and not his notes. A failed read throws. */
  keptNoteIds?: (businessId: number) => Promise<Set<number>>;

  onAttachment?: (
    message: string,
    files: Array<{ id: number; fileName: string; text: string }>,
    businessId: number,
  ) => { text: string; link: string; cta: string } | null;

  /**
   * Whether a note row is one of this trade's own RECORDS (a client search, say) rather
   * than a remembered fact. Shared recall skips these: a requirement has a reader of its
   * own, and answering it from a note in prose is how the card and the paragraph came to
   * disagree about the same client.
   */
  ownsNote?: (subjectKey: string) => boolean;

  /**
   * The trade's own RECORDS, as lines for the model's record block, every turn, the
   * open client searches, name first and need second, the one in hand marked. Shared
   * code appends them verbatim under whatever heading the trade wrote, because a line
   * like "Ravi, house rental, San Mateo, under $4,000/mo" is a sentence only the trade
   * can write. Read-only; a failure here is an empty block, never a failed turn.
   */
  recordLines?: (businessId: number) => Promise<string[]>;
  /**
   * What the trade already holds of the files sent with this message, said to Claude as they go into
   * its sandbox (Improvement 137, row 8): a faster way across them than code over the files, when
   * there is one. Information for Claude, which still decides. Null when there is nothing to say.
   */
  aboutFilesSent?: (businessId: number, uploadIds: number[]) => Promise<string | null>;
  /**
   * His uploads the trade is reading in the background (of these ids, or all with none passed): a chat
   * turn is told, as a fact for Claude (`note`), how far each read has got; their text is still the turn's. `files`: each file's
   * typed state, being read (`ids`, `names` and `note` are of these) or saved (its read finished: its listings answer from the
   * database). Null when no file is either.
   */
  beingRead?: (businessId: number, uploadIds?: number[]) => Promise<{ ids: number[]; names: string[]; note: string; files: Array<{ id: number; name: string; state: "being_read" | "saved" }> } | null>;
  /**
   * WHAT THE TRADE ADDS TO WHAT CLAUDE KNOWS EACH TURN (G3.15b: chatRouter.ts read these by importing the trade): the open
   * record this conversation is on, in a line (a brokerage: the active client's search), and how many of the trade's own
   * open items wait (a brokerage: open repairs). A read that fails THROWS; the brain says it could not read it.
   */
  brainFacts?: { openCount: (businessId: number) => Promise<number> };
  /**
   * THE NAME OF ONE OF THE TRADE'S RECORDS BY ITS KIND AND ID (G3.15b: a handoff about a tenancy; chatRouter.ts imported the
   * trade's stores for it): null when this business has no such record, undefined when the kind is not the trade's.
   */
  recordName?: (businessId: number, kind: string, id: number) => Promise<string | null | undefined>;
  /**
   * THE HEADING ROW THE TRADE NAMED FOR ONE OF HIS FILES (G3.15b: read_file imported the trade's column maps): a function
   * that finds it in the file's rows, or undefined when none was named. A read that fails THROWS.
   */
  headingRowFor?: (businessId: number, documentId: number) => Promise<((rows: string[][]) => number) | undefined>;
  /**
   * His uploads whose records are in the trade's own contracts, whole (of these ids). A chat turn is told, as a fact for
   * Claude (`note`), where they are; the file itself stays open to the turn for what it says beyond them (chatRouter.ts
   * RECORDS_AND_TEXT). Null when none is.
   */
  inRecords?: (businessId: number, uploadIds: number[]) => Promise<{ ids: number[]; names: string[]; note: string; earlier?: string } | null>;
  /**
   * WHAT OF THESE FILES WAS ON FILE ALREADY, FROM THE DATABASE (L68, the owner's live test 10-22: a reply said other buildings had "the
   * same sizes and rents at some of the same addresses", which no address in the files bore out): per file, whether its listings are
   * saved yet, and of its suites how many were on file before it (another file's or his reading of the same suite, by its typed identity)
   * at how many addresses. Claude says a match only from this.
   */
  filesMatched?: (businessId: number, uploadIds: number[]) => Promise<Array<{ id: number; name: string; saved: boolean; suites: number; matched: number; addresses: number }>>;

  /**
   * A TASK ON ONE OF THIS TRADE'S DEALS THAT IS ALREADY ITS OWN STEP (the realtor's #3526: "call Michael on Oct 14" was a
   * lead's next step and a Today task, listed twice). Given the deal's id and the task's day (YYYY-MM-DD) and time
   * (HH:MM, or none): when that deal's own step falls that day, it becomes that step and the answer says so; null when
   * it is not, and the task is filed as before.
   */
  taskOnDeal?: (businessId: number, dealId: number, task: { title: string; day: string; at?: string }, tz: string) => Promise<string | null>;
  /**
   * WHAT A TASK CAN WAIT ON IN THIS TRADE (tasks that close themselves, the realtor's #3551/#3552; server/taskTies.ts): the
   * record Claude tied by its #id, found in this business and still open, said as he reads it ("Broadway Coffee's rent at
   * 1200 Pier Ave"); else why it cannot be tied. Absent: this trade has nothing a task can wait on.
   */
  /** The deal a task is on, by its #id in this business (a new task's dealId): its title, or null when there is none. */
  dealOfTask?: (businessId: number, dealId: number) => Promise<{ id: number; title: string } | null>;
  /** The tenancy a task is on, by its #id in this business (a new task's tenancyId): whose and where as he reads it
   *  ("Broadway Coffee (Suite A), 1200 Pier Ave") and its building, or null when there is none. */
  tenancyOfTask?: (businessId: number, tenancyId: number) => Promise<{ id: number; on: string; propertyId: number | null } | null>;
  /** The building a task is about, by its #id in this business (a new task's propertyId, RC1): its address, or null when there is none. */
  buildingOfTask?: (businessId: number, propertyId: number) => Promise<{ id: number; address: string } | null>;
  /** The client search a task is for, by its #id in this business (BUILD-1031 1C): its name and its client's contact, or null when there is none. */
  searchOfTask?: (businessId: number, searchId: number) => Promise<{ id: number; label: string; clientContactId: number | null; clientName: string | null; dealId?: number | null } | null>;
  /** A deal's own client search and its client, for a task on the deal (plan 11-02, S10): by the deal's typed links, never its words. */
  dealLinksOfTask?: (businessId: number, dealId: number) => Promise<{ searchId: number | null; clientContactId: number | null; clientName: string | null }>;
  taskWaitsOn?: (businessId: number, kind: "rent" | "repair", id: number) => Promise<{ said: string; on?: string; tenancyId?: number; propertyId?: number } | { ask: string }>;



  /**
   * What this trade finds MISSING across the whole book.
   *
   * The seam for the cross-book reader (server/whatsOutstanding.ts). Shared code asks
   * every business the same four horizontal questions, campaigns, review velocity, tasks
   * due, open enquiries, and then asks the module for its own, because "records with
   * agreed figures and no document" is a sentence only the trade can write and shared
   * code must never learn to.
   *
   * Contract, and it is the whole reason this is a function on the module rather than a
   * table of rules somewhere shared:
   *
   *   · every `count` is COUNTED from rows this function read, never composed;
   *   · `priority` uses the shared classes, so the ORDER stays one deterministic sort in
   *     shared code rather than each trade inventing its own sense of urgent;
   *   · every gap names the tool that closes it, and the tool must be one this module
   *     actually declared in `capabilities`.
   *
   * A trade with nothing to add leaves this out. Returning an empty array and leaving it
   * out mean the same thing, which is that the horizontal answer stands on its own.
   */
  gaps?: (businessId: number, nowMs: number) => Promise<Gap[]>;

  /**
   * What HAPPENED in the trade's own records since a moment, one plain line each, every
   * figure counted from rows read here. The other half of "what's outstanding": "what did
   * I get done this week" and "what's new since yesterday" (server/whatsChanged.ts).
   */
  recent?: (businessId: number, sinceMs: number, /** The window's end, for a past period (the business door's changed view, from/to); none is now. */ untilMs?: number) => Promise<string[]>;

  /**
   * THE TRADE'S OPEN WORK AND WHO HAS EACH PIECE (New feature 83): for the Team view, on the
   * web and the phone. `held` lists every open piece (a brokerage: deals and client searches),
   * each with the person who has it; `personRemoved` gives a removed person's work back to the
   * owner. A trade with no work of its own to hand out leaves this out, and the Team view shows
   * each person and what they did.
   */
  /**
   * THE NEXT STEP OF EACH RECORD (the next best action). For the records this turn touched, or
   * (`all`) every open one for Today: one step each from the record's state, worked out by
   * code (a brokerage: nextFlow.ts). A trade with no map leaves this out.
   */
  nextSteps?: (businessId: number, which: { calls: Array<{ tool: string; args: Record<string, unknown> }>; sinceMs: number } | "all") => Promise<FlowStep[]>;

  team?: {
    held: (businessId: number) => Promise<TeamWorkItem[]>;
    personRemoved: (businessId: number, userId: number, ownerId: number) => Promise<number>;
  };

  /**
   * WHAT WE ARE ON: the facts of the records the owner is working on, rebuilt every message
   * from the records alone (the open records with their ids, the one just worked on with its
   * terms, people, newest document and its blanks). It is never handed his sentence: which
   * record he means is Claude's to decide (the owner's rule, 10-05).
   */
  focus?: (businessId: number, /** What is open on the right as he types, when the screen sent it. */ open?: OpenThing | null,
    /** The record of the Next button he pressed to send this message, when it was one and named a record. */ pressed?: { type: string; id: number } | null) => Promise<unknown[]>;

  /**
   * THE RECORDS THIS TURN WORKED ON, as "type:id" (the owner, 10-10: what is offered next is about the last turn).
   * What the trade itself marked while the turn's tools ran, and the records that are part of those: a deal, the
   * people and the building on it; for a turn about someone with no deal yet, their search and their contact.
   * Asked once as a turn ends, to check its next steps. Empty when the turn worked on no record.
   */
  workedThisTurn?: (businessId: number) => Promise<string[]>;

  /**
   * What `gaps` actually read, in the trade's own plain words.
   *
   * Only ever said when NOTHING is outstanding. "Nothing is outstanding" on its own is
   * indistinguishable from "I did not look", and an owner who cannot tell those apart
   * will not believe either. The words live here because shared code cannot write them.
   */
  gapsChecked?: string[];

  /**
   * Is this record of the trade's still open (Improvement 46, second version). A next-step
   * button about a record that is closed or gone is not shown. `type` is the trade's own word
   * for the record; null when the type is not one of the trade's, so the asker cannot say.
   */
  recordOpen?: (businessId: number, type: string, id: number) => Promise<boolean | null>;
  /**
   * A RECORD'S SHORT NAME FOR A BUTTON, AND AN EMAIL'S PERSON (the owner 10-25: "Send Letter of intent: <client> – <number>" cut a title;
   * "Email <client> – <street>" named the deal): the trade's own short name of its record (a deal by its client, a letter
   * by its kind and client), and for a message the person it goes to, from the typed record. Null when the type is not the trade's.
   */
  shortName?: (businessId: number, type: string, id: number, opts: { person?: boolean }) => Promise<string | null>;

  /**
   * What a record of the trade's is called: every name the owner or a tool's answer would use
   * for it (a deal's title and its building's address; a tenant's name). Null when the type is
   * not one of the trade's or the record is gone. Read only.
   */
  recordNames?: (businessId: number, type: string, id: number) => Promise<string[] | null>;

  /**
   * Why a next step cannot be pressed as it stands: its tool lacks what it needs on the record
   * it is about (a letter with no terms on the deal). Null when it can, or when the trade
   * cannot say. Read only.
   */
  stepNotReady?: (businessId: number, step: { tool: string; say: string; on?: { type: string; id: number }; document?: string }) => Promise<string | null>;

  /**
   * THE TRADE'S FLOWS (Improvements 110 and 112): each with one sentence to try and the tool it
   * runs, in the order a day in the trade goes. "What can you do" answers from them, and Today
   * offers one he has not tried. Every business also has the shared ones (featureTips.ts).
   */
  flows?: FlowTip[];
  /** The trade's core flows as ways to START something new on a new chat (Improvement 127). */
  starts?: import("../../shared/flowTip").FlowStart[];

  /** This trade's three quick wins for getting started, in place of every business's (New feature 88). Read only. */
  activation?: (businessId: number) => Promise<import("../../shared/activation").ActivationStep[]>;
  /**
   * THE TRADE'S CORE FLOWS, FINISHED (New feature 93): each flow as one step, done when the records
   * show its last step reached; `why` says which of its pieces are done, `say` begins the next one.
   * Finishing them all is the account's activation moment.
   */
  coreFlows?: (businessId: number) => Promise<import("../../shared/activation").ActivationStep[]>;

  /** What this trade can bring in from what the owner already has, on the Connections screen (New feature 84). Read only. */
  connections?: (businessId: number) => Promise<import("../../shared/connections").Connection[]>;

  /** Unauthenticated routes, e.g. a shareable document link behind an unguessable slug. */
  /** What shared code asks of this trade. Shared code never imports the trade's files: it calls these (registry.ts tradeHook). */
  hooks?: TradeHooks;

  registerRoutes?: (app: Express) => void;

  /** HIS SITE'S PAGES THIS TRADE SERVES (a brokerage: his listings on his site, website item 1): each address and when it last changed,
   *  for the sitemap, and the links his home page carries to them. Read only. */
  sitePages?: (base: string, businessId: number) => Promise<{ entries: Array<{ loc: string; lastmod: string }>; links: Array<{ label: string; url: string }> }>;

  /** WHETHER THE EVENT A HELD ITEM WAS MADE FROM STILL STANDS (heldSteps.ts withdrawIfStale): null when it does; else why not, in his
   *  words ("Not posted: the win on 200 Stand-in Way was undone"). Read from the record's typed state. */
  heldEventStands?: (businessId: number, kind: string, id: number) => Promise<string | null>;

  /** AN OVERNIGHT READ'S TIME HAS COME (readTonight.ts, plan item d): start reading this upload now. True when nothing waits any more
   *  (started, already read, or gone); false when it could not start (tried again on the next tick). */
  startRead?: (businessId: number, documentId: number, fileName: string) => Promise<boolean>;

  /** WHETHER A HELD STEP STILL STANDS BY WHAT THE TRADE KNOWS OF IT (heldSteps.ts withdrawIfStale): a brokerage's letter whose deal's
   *  terms changed since it was filled. Null when it stands; else why not, in his words, with how to redo it. */
  heldStepStands?: (businessId: number, step: { tool: string; args: Record<string, unknown> }, since: Date) => Promise<string | null>;

  /** THE PAGES OF ONE OF HIS RECORDS ON HIS SITE (a brokerage: a listing's page and its town's), linked from a post made from it. */
  dealPageLinks?: (base: string, businessId: number, dealId: number) => Promise<Array<{ label: string; url: string }>>;
};

/** One open piece of a trade's work and who has it (New feature 83). */
export type TeamWorkItem = {
  kind: string;
  /** How a screen names the kind: "Deal", "Client search". */
  kindLabel: string;
  id: number;
  label: string;
  /** Where it stands, in plain words; null when the kind has no stages. */
  stage: string | null;
  /** The login who has it; null for a person on the team with no login. */
  userId: number | null;
  /** Their name as the screen shows it. */
  who: string;
  touchedAt: number;
  /** Where it opens in the app, when it has a page. */
  link?: string | null;
};

/** One next step from a record's state: the button, the whole sentence it sends, why, the tool it runs, and the record. */
/** `document`: which document a fill_document step makes (step 5, 10-21), a typed field beside its tool, never read from its words. */
export type FlowStep = { label: string; say: string; why: string; tool: string; on?: { type: string; id: number }; document?: string };
