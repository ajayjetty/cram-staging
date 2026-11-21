import { optionalRead } from "./notRead";
/**
 * A NEXT STEP'S BUTTON IS BUILT BY CODE (the owner 10-25: "code builds each label from a fixed action list + the record's name"; L143:
 * a button read "Send Maya the confirmation, she still has the old Tuesday time" and nothing had been sent). Claude names a step by a
 * typed action of this list and the record it acts on (`on`); the button's words and the sentence it sends are this list's words with
 * the record's name as stored. Claude's own words for a step are never shown. An action not on this list, or a record not on file, is
 * no step. Each action's tool is the one it runs; a fill names the document it makes.
 */

/** One action: the tool it runs, whether it needs a record, the button's words and the sentence it sends (the record's name in place of {name}). */
export type StepAction = { tool: string; document?: string; record: boolean; label: string; say: string; /** It sends or writes a message (R1 round 3 item 4): only its row says where a message for its record stands. */ message?: true; /** A message: its button names the person it goes to. */ person?: boolean };

export const STEP_ACTIONS: Record<string, StepAction> = {
  email: { message: true, tool: "draft", record: true, person: true, label: "Email {name}", say: "Draft an email to {name}" },
  follow_up: { message: true, tool: "draft", record: true, person: true, label: "Follow up with {name}", say: "Draft a follow-up email to {name}" },
  confirm: { message: true, tool: "draft", record: true, person: true, label: "Confirm {name}", say: "Draft the confirmation for {name}" },
  send: { message: true, tool: "act", record: true, label: "Send {name}", say: "Send {name}" },
  fill_loi: { tool: "fill_letter", record: true, label: "Fill the LOI for {name}", say: "Fill my LOI for {name}" },
  fill_form: { tool: "fill_document", record: true, label: "Fill a form for {name}", say: "Fill one of my forms for {name}" },
  counter: { tool: "change_record", record: true, label: "Record a counter on {name}", say: "Record a counter offer on {name}" },
  book_tour: { tool: "book_appointment", record: true, label: "Book a tour for {name}", say: "Book a tour for {name}" },
  move_tour: { tool: "change_record", record: true, label: "Move {name}", say: "Move {name} to another time" },
  mark_leased: { tool: "change_record", record: true, label: "Mark {name} leased", say: "Mark {name} as leased" },
  mark_won: { tool: "change_record", record: true, label: "Mark {name} won", say: "Mark {name} as won" },
  mark_lost: { tool: "change_record", record: true, label: "Mark {name} lost", say: "Mark {name} as lost" },
  remind: { tool: "add_task", record: true, label: "Remind me about {name}", say: "Set a reminder to follow up on {name}" },
  update: { tool: "change_record", record: true, label: "Update {name}", say: "Update {name}" },
  show: { tool: "query_records", record: true, label: "Show {name}", say: "Show me {name}" },
  add_contact: { tool: "change_record", record: false, label: "Add a contact", say: "Add a new contact" },
  continue: { tool: "", record: false, label: "Continue", say: "Continue the answer from where it stopped. Read the records again for what is left." },
};

/** The actions, as the note's rule lists them for Claude. */
export const STEP_ACTION_NAMES = Object.keys(STEP_ACTIONS);

/** A record's name inside a button: its short name whole, never cut (the owner 10-25: a cut title read "<client> – <number>"). Pure. */
export function nameInButton(name: string): string {
  return name.replace(/\s+/g, " ").trim(); // parse-only: whitespace of our own stored name
}

/** The button and its sentence for an action on a record named `name` (none for an action that needs no record); null for an unknown action. Pure. */
export function stepWords(action: string, name: string | null): { label: string; say: string; tool: string; document?: string } | null {
  const a = STEP_ACTIONS[action];
  if (!a || (a.record && !name)) return null;
  const put = (s: string) => s.split("{name}").join(name ?? "");
  return { label: put(a.label.split("{name}").join(name ? nameInButton(name) : "")), say: put(a.say), tool: a.tool, ...(a.document ? { document: a.document } : {}) };
}

/** Whether an action is a message whose button names the person it goes to. Pure. */
export function actionNamesPerson(action: string): boolean {
  return STEP_ACTIONS[action]?.person === true;
}

/**
 * A RECORD'S SHORT NAME FOR A BUTTON, from one function (the owner 10-25): the trade's short name (a deal by its client, a letter by its kind
 * and client; VerticalModule.shortName), else its contract's label as stored; for a message (`person`), the person it goes to. Null when
 * the record is not on file.
 */
export async function recordName(businessId: number, on: { type: string; id: number }, opts: { person?: boolean } = {}): Promise<string | null> {
  const { allEntities } = await import("./entities/registry");
  const c = (await allEntities()).get(on.type);
  if (!c) return null;
  const { storeOf } = await import("./entities/store");
  const row = (await storeOf(c as never).get(businessId, on.id).catch((e) => optionalRead("get (an empty answer is used in its place)", e) ?? null)) as { label?: string | null } | null;
  if (!row) return null;
  const { shortNameFor } = await import("./verticalModule");
  const short = await shortNameFor(businessId, on.type, on.id, opts).catch((e) => optionalRead("shortNameFor (an empty answer is used in its place)", e) ?? null);
  const name = String(short ?? row.label ?? "").trim();
  return name || null;
}

/** A send with nothing waiting to go (a deal or a document no open email carries): the step is not shown. */
export const SEND_NOTHING = { label: "", say: "" } as const;

/** The newest open email draft carrying a document (or a document of a deal), with that document's kind and its first recipient; null: none. */
async function emailCarrying(businessId: number, on: { type: string; id: number }): Promise<{ draftId: number; kind: string; to: string } | null> {
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { deliverables } = await import("../drizzle/schema");
  const { and, eq } = await import("drizzle-orm");
  // The document (or the deal's documents) as before; the emails carrying them through the link's and the draft's own stores (2.10 B, email).
  const docs = await db.select({ id: deliverables.id, kind: deliverables.kind }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), on.type === "deal" ? eq(deliverables.dealId, on.id) : eq(deliverables.id, on.id)));
  if (!docs.length) return null;
  const { draftLinksBy, draftsAmong, recipientsOf } = await import("./drafts");
  const links = await draftLinksBy(businessId, { documentId: docs.map((d) => d.id) });
  const newest = (await draftsAmong(businessId, links.map((l) => l.draftId), "email", ["draft", "flagged", "held"]))[0];
  const link = newest ? links.find((l) => l.draftId === newest.id) : undefined;
  const row = link ? { draftId: link.draftId, kind: String(docs.find((d) => d.id === link.documentId)?.kind ?? "") } : null;
  if (!row) return null;
  const r = (await recipientsOf(businessId, row.draftId).catch((e) => optionalRead("recipientsOf (an empty answer is used in its place)", e) ?? []))[0];
  const to = r?.contactId != null ? await recordName(businessId, { type: "contact", id: r.contactId }) : String(r?.name ?? r?.email ?? "").trim() || null;
  return to ? { draftId: row.draftId, kind: row.kind, to } : null;
}

/**
 * SHOW NAMES WHAT IS SHOWN (B7, the owner's build-1030: "Show <client>" on a deal): the record's short name with its kind where the
 * name alone is a person or company ("the <client> deal", "<client>'s search"). Pure.
 */
export function showWords(type: string, name: string): { label: string; say: string } {
  const thing = type === "deal" ? `the ${name} deal` : type === "client_search" || type === "search" ? `${name}'s search` : name;
  return { label: `Show ${thing}`, say: `Show me ${thing}` };
}

/**
 * A SEND'S BUTTON NAMES WHO IT GOES TO, AS AN EMAIL (L154, the owner 10-25: "Send <person>" should read "Email <person>"): a send on
 * a contact, or on an email draft, is said as emailing its person (the draft's first recipient as kept, read through the contact). Null:
 * not an email (a post, a page), its own words stay.
 */
export async function sendWordsOf(businessId: number, on: { type: string; id: number }): Promise<{ label: string; say: string } | null> {
  let name: string | null = null;
  // A SEND ON A DEAL OR A DOCUMENT IS THE EMAIL WAITING TO CARRY IT (B7, the owner's build-1030: "Send <client>" on a deal): the button
  // names what goes and to whom, "Email the letter of intent to <person>", from the newest open email draft carrying that document or a
  // document of that deal (typed links). None: there is nothing to send, and the step is not shown (sendNothing).
  if (on.type === "deal" || on.type === "document") {
    const e = await emailCarrying(businessId, on);
    if (!e) return SEND_NOTHING;
    const { documentKindWords } = await import("./entities/horizontal/documentKindWords");
    const paper = documentKindWords(e.kind).toLowerCase();
    return { label: `Email the ${paper} to ${e.to}`, say: `Send the email with the ${paper} to ${e.to}` };
  }
  if (on.type === "contact") name = await recordName(businessId, on);
  else if (on.type === "draft") {
    const { draftOf, recipientsOf } = await import("./drafts");
    const d = await draftOf(businessId, on.id).catch((e) => optionalRead("draftOf (an empty answer is used in its place)", e) ?? null);
    if (!d || d.kind !== "email") return null;
    const r = (await recipientsOf(businessId, on.id).catch((e) => optionalRead("recipientsOf (an empty answer is used in its place)", e) ?? []))[0];
    name = r?.contactId != null ? await recordName(businessId, { type: "contact", id: r.contactId }) : String(r?.name ?? r?.email ?? "").trim() || null;
  }
  return name ? { label: `Email ${name}`, say: `Send the email to ${name}` } : null;
}
