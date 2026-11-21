/**
 * THE ONE DOOR A CONTACT IS WRITTEN THROUGH (G3.4 contacts and companies, 10-17).
 *
 * Every add, change, removal, bringing back, merge and tie of a contact, from every door (the chat's tools, the change
 * door, the Contacts screens, imports, the enquiry forms, the trade's own steps), goes through here to the contact's store
 * (entities/horizontal: CONTACT_STORE): checked against the contact's contract, scoped to the business, written in one
 * transaction with its line on the record of changes (one line per write, naming only the facts that moved). Nothing
 * here or anywhere else writes the customers table by hand, and nothing deletes a contact (rule 5): a removal and a merge
 * are marks.
 *
 * What every add and change keeps, whichever door it came by:
 *  - AN OPT-OUT STAYS WITH THE ADDRESS (Bug 236): an email or a number a contact taken off the list had said no to comes on
 *    opted out; the read of that is strict (a failure is OptOutsNotRead, and nothing is written);
 *  - an email or number is one contact's (the table's unique rule; a clash is thrown with the database's own code, so a
 *    door's isDuplicateRow still reads it);
 *  - an add is offered to the trade (contactTies.ts), after the add is on file, so a tie that fails never undoes it.
 */
import { and, eq } from "drizzle-orm";
import { customers } from "../drizzle/schema";
import { getDb, optOutsHeldByRemoved, optOutsNotRead } from "./db";
import { CONTACT, CONTACT_STORE } from "./entities/horizontal";
import { rowOf, type Written } from "./entities/store";
import { afterCommit, currentTransaction, inOneTransaction } from "./tenant";
import { tieNewContact } from "./contactTies";
import { sameLine } from "./phoneFormat";
import { ENV } from "./_core/env";
import { isDuplicateRow } from "./_core/dbError";
import { nullsStated } from "./entities/stated";

export type ContactRow = typeof customers.$inferSelect;

/**
 * A WRITE THE CONTACT'S CONTRACT REFUSED, thrown by the doors that keep the old add's and change's shape (a row back, or
 * a throw). `code` is the database's "23505" when another contact already has that email or number, so every door's
 * isDuplicateRow reads it as it read the table's own refusal. Its message is the refusal in his words.
 */
export class ContactRefused extends Error {
  constructor(readonly words: string, readonly code?: "23505") { super(words); this.name = "ContactRefused"; }
}

/** What a door may give a contact: each fact of the contract, a day as a Date or as its ISO text. */
export type ContactInput = {
  name?: string | null; email?: string | null; phone?: string | null;
  address?: string | null; city?: string | null; state?: string | null; postalCode?: string | null;
  tags?: string[] | null; persona?: string | null; membershipEndsAt?: Date | string | null;
  optInSms?: boolean | null; optInEmail?: boolean | null; lastVisitDate?: Date | string | null; totalVisits?: number | null;
  notes?: string | null;
  /** A company or a person (0200): set by code from the slot the contact came in. */
  kind?: "company" | "person" | null;
};
/** The facts only a door of the store's own sets (a removal, a merge, a tie, the referral program), never a form's. */
export type ContactDomainInput = ContactInput & {
  removedAt?: Date | string | null; mergedIntoId?: number | null; referralCode?: string | null;
};

const DAY_FIELDS = new Set(["membershipEndsAt", "lastVisitDate", "removedAt"]);
const TEXT_BLANK_IS_NONE = new Set(["name", "email", "phone", "address", "city", "state", "postalCode", "notes", "persona", "referralCode"]);

/**
 * A door's values as the contract's fields: a day as ISO text, text trimmed, and a blank text as none (the table's unique
 * rule counts "" as a value: the second contact given "" was refused). For a create, none is left out; for a change, none
 * takes the fact off. Keys the contract does not have are refused by its form, never dropped here. Pure.
 */
export function contactFacts(input: ContactDomainInput, mode: "create" | "update"): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(input)) {
    if (raw === undefined) continue;
    let v: unknown = raw;
    if (typeof v === "string") v = v.trim();
    if (TEXT_BLANK_IS_NONE.has(k) && v === "") v = null;
    if (DAY_FIELDS.has(k) && v != null) {
      const d = v instanceof Date ? v : new Date(String(v));
      v = Number.isNaN(d.getTime()) ? String(raw) : d.toISOString();
    }
    if (v === null && mode === "create") continue;
    out[k] = v;
  }
  return out;
}

/** The refusal of a store write as a throw: a clash with the database's own code. */
function refusedOf(w: Extract<Written, { ok: false }>): ContactRefused {
  return new ContactRefused(w.refused, w.clash ? "23505" : undefined);
}

/** The removed contacts' "no" that an email or number brings with it (Bug 236), read strictly. */
async function carriedOptOuts(businessId: number, email: string | null, phone: string | null, except?: number): Promise<{ email: boolean; sms: boolean }> {
  if (!email && !phone) return { email: false, sms: false };
  return optOutsHeldByRemoved(businessId, email, phone, except).catch((e) => { throw optOutsNotRead(businessId, e); });
}

export type AddOpts = {
  /** Where the contact came from (manual, csv_import, web_assistant, outreach...): the row's bookkeeping, not a fact. */
  source?: string;
  /** His sentence, kept with the change. */
  said?: string;
  /**
   * The trade's tie of a new contact (contactTies.ts). "after": offered once the add is on file (after the transaction it
   * joined commits; at once when it joined none), its words logged. "none": the door offers it itself, with its words.
   */
  tie?: "after" | "none";
};

/**
 * A CONTACT ADDED. The row as stored back; a refusal is thrown (ContactRefused, with "23505" for an email or number
 * another contact has); a failed read of the opt-outs is thrown (OptOutsNotRead) and nothing is written.
 */
export async function addContact(businessId: number, input: ContactInput, opts: AddOpts = {}): Promise<ContactRow> {
  const w = await addContactWritten(businessId, input, opts);
  if (!w.ok) throw refusedOf(w);
  return w.row as ContactRow;
}

/** The same add, its store write handed back whole (the change's #id, the refusal in words). */
export async function addContactWritten(businessId: number, input: ContactInput, opts: AddOpts = {}): Promise<Written> {
  const facts = contactFacts(input, "create");
  const out = await carriedOptOuts(businessId, (facts.email as string | undefined) ?? null, (facts.phone as string | undefined) ?? null);
  if (out.email) facts.optInEmail = false;
  if (out.sms) facts.optInSms = false;
  const w = await CONTACT_STORE.create(businessId, facts, { columns: { source: opts.source ?? "manual" /* rule4-ok: the caller's option, the starting source written when created */ }, said: opts.said, op: "add" });
  if (w.ok && (opts.tie ?? "after") === "after") {
    const contact = { id: w.id, name: String((w.row as ContactRow | undefined)?.name ?? facts.name ?? "") };
    if (currentTransaction()) afterCommit(() => { void tieNewContact(businessId, contact); });
    else await tieNewContact(businessId, contact);
  }
  return w;
}

export type ChangeOpts = {
  said?: string;
  /** The op the change is logged as ("update" by default). */
  op?: string;
  /** A write of the facts only the store's own doors set (removedAt, mergedIntoId, referralCode). */
  domain?: boolean;
  /** The row's bookkeeping beside the facts (where it came from), written in the same statement, never logged. */
  columns?: Record<string, unknown>;
};

/**
 * SOME FACTS OF ONE CONTACT CHANGED, only where it is the business's own. A fact given as none (null, or blank text) is
 * taken off. An email or number new to this contact that a removed contact had said no to comes on opted out, unless
 * the door sets the choice itself. The store's write is handed back whole: `ok: false, missing` when no contact of this
 * business has that id. A failed read of the opt-outs throws (OptOutsNotRead): nothing is written.
 */
export async function writeContact(businessId: number, id: number, input: ContactDomainInput, opts: ChangeOpts = {}): Promise<Written> {
  const facts = contactFacts(input, "update");
  const email = typeof facts.email === "string" ? facts.email.toLowerCase() : null, phone = typeof facts.phone === "string" ? facts.phone : null;
  if ((email && input.optInEmail === undefined) || (phone && input.optInSms === undefined)) {
    const now = await CONTACT_STORE.get(businessId, id);
    if (now) {
      // Only an address NEW to this contact: saving what it already has changes nothing.
      const newEmail = email && String(now.facts.email ?? "").toLowerCase() !== email ? email : null;
      const newPhone = phone && String(now.facts.phone ?? now.untyped.phone ?? "").trim() !== phone ? phone : null;
      const out = await carriedOptOuts(businessId, newEmail, newPhone, id);
      if (out.email && input.optInEmail === undefined) facts.optInEmail = false;
      if (out.sms && input.optInSms === undefined) facts.optInSms = false;
    }
  }
  if (!Object.keys(facts).length && !opts.columns) return { ok: false, refused: "Nothing was changed: no fact of the contact was given." };
  return CONTACT_STORE.update(businessId, id, facts, { said: opts.said, op: opts.op, domain: opts.domain, clear: nullsStated(facts), ...(opts.columns ? { columns: opts.columns } : {}) });
}

/**
 * The same change as the old updateCustomer's shape: true when the contact is this business's (written, or already so),
 * false when no contact of this business has that id; a refusal is thrown (ContactRefused).
 */
export async function changeContact(businessId: number, id: number, input: ContactDomainInput, opts: ChangeOpts = {}): Promise<boolean> {
  if (!Object.keys(contactFacts(input, "update")).length && !opts.columns) return !!(await CONTACT_STORE.get(businessId, id));
  const w = await writeContact(businessId, id, input, opts);
  if (w.ok) return true;
  if (w.missing) return false;
  throw refusedOf(w);
}

/** One contact as stored, this business's only; null when it has none by that id. */
export async function contactRow(businessId: number, id: number): Promise<ContactRow | null> {
  return rowOf<ContactRow>(CONTACT, businessId, id);
}

/** A contact's numbers: its own and its other numbers (RC1, 0129), each as kept. Pure. */
export function numbersOf(c: { phone?: string | null; otherPhones?: string[] | null }): string[] {
  return [c.phone ?? "", ...(c.otherPhones ?? [])].map((n) => n.trim()).filter(Boolean);
}

/** The contact on the list (not taken off) who has this email or this number, however the number is written; null when none. */
export function holderOf<T extends { id: number; email?: string | null; phone?: string | null; otherPhones?: string[] | null }>(onList: T[], what: { email?: string | null; phone?: string | null }, except?: number): { by: T; holds: "email" | "number" } | null {
  const email = (what.email ?? "").trim().toLowerCase(), phone = (what.phone ?? "").trim();
  const others = onList.filter((c) => c.id !== except);
  const byEmail = email ? others.find((c) => (c.email ?? "").trim().toLowerCase() === email) : undefined;
  if (byEmail) return { by: byEmail, holds: "email" };
  // Its own number, or one of its other numbers (RC1, 0129): each is this contact's.
  const byPhone = phone ? others.find((c) => numbersOf(c).some((n) => n === phone || sameLine(n, phone, ENV.twilioPhoneNumber))) : undefined;
  return byPhone ? { by: byPhone, holds: "number" } : null;
}

// ── Removal: one behaviour, every door ──────────────────────────────────────────────

export type Removal =
  | { ok: true; name: string; /** What the trade took them off (their roles on deals), said by the trade. */ alsoOff: string[] }
  | { ok: false; missing: true }
  | { ok: false; /** They hold roles on deals and the door did not say "anyway". */ onDeals: Array<{ id: number; title: string; role: string }> }
  | { ok: false; /** Whether they are on a deal could not be read, and the door did not say "anyway": nobody was removed. */ dealsNotRead: true };

/**
 * A CONTACT TAKEN OFF THE LIST (one behaviour, whichever door: the contact door's held removal,
 * the Contacts screens). While they hold a role on a deal the removal is refused and the deals are named, unless the door
 * passes `anyway` (his word, or his yes to a card that named them, or his own tap on a screen). Then the trade takes them
 * off its own records by its own functions (VerticalModule.contactRemoved: their deal roles), and the contact is MARKED
 * taken off (removedAt), never deleted: it keeps its email, number, tags, notes and visits and can come back. One
 * transaction: a failure anywhere leaves them as they were, on the list and on their deals.
 */
export async function removeContact(businessId: number, id: number, opts: { anyway?: boolean; said?: string } = {}): Promise<Removal> {
  return inOneTransaction(businessId, async () => {
    const c = await CONTACT_STORE.get(businessId, id);
    if (!c) return { ok: false as const, missing: true as const };
    if (!opts.anyway) {
      const { dealsOfContact } = await import("./customerMerge");
      let on: Awaited<ReturnType<typeof dealsOfContact>>;
      try { on = await dealsOfContact(businessId, id); }
      catch (e) {
        console.error(`[contacts] biz=${businessId} contact ${id}: whether they are on a deal could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return { ok: false as const, dealsNotRead: true as const };
      }
      if (on.length) return { ok: false as const, onDeals: on.map((d) => ({ id: d.id, title: d.title, role: d.role })) };
    }
    const { contactRemovedFor } = await import("./verticalModule");
    const alsoOff = await contactRemovedFor(businessId, id);
    if (c.facts.removedAt == null) {
      const w = await CONTACT_STORE.update(businessId, id, { removedAt: new Date().toISOString() }, { domain: true, op: "remove", said: opts.said });
      if (!w.ok) throw refusedOf(w);
    }
    return { ok: true as const, name: c.label, alsoOff };
  });
}

// ── Merge ───────────────────────────────────────────────────────────────────────────

const later = (a: Date | string | null | undefined, b: Date | string | null | undefined): Date | null => {
  const x = a ? new Date(a) : null, y = b ? new Date(b) : null;
  return !x ? y : !y ? x : x > y ? x : y;
};

/**
 * TWO ENTRIES, ONE PERSON, IN ONE TRANSACTION (G3.4). Every row that points at the duplicate moves onto the kept contact:
 * bookings, events, sends, review requests, sequence enrolments, loyalty, vehicles, inspections; the trade's own (its
 * deal roles by the parties' own functions, its tenancies and buildings through their stores, its owner pages:
 * VerticalModule.contactMerged); the company and entity ties. A row the kept contact already has its own of (that loyalty
 * row, that role on that deal) stays where it was, on the marked duplicate. What the kept contact lacks it takes from the
 * duplicate: an email, a number, tags, notes, visits; a "no" to email or texts on either stays a no (the desk, 10-10).
 * The duplicate gives up its email and number first (both unique per business), keeps what it had in its notes, and is
 * MARKED: taken off the list and merged into the kept one (mergedIntoId), never deleted (rule 5). Held sends go to an
 * address, never a contact's id: the address moves with the contact, so nothing of theirs is repointed.
 */
export async function mergeContacts(businessId: number, keepId: number, dropId: number, opts: { said?: string } = {}): Promise<{ moved: string[] }> {
  if (keepId === dropId) throw new Error("Those are the same contact.");
  return inOneTransaction(businessId, async () => {
    const keep = await contactRow(businessId, keepId), drop = await contactRow(businessId, dropId);
    if (!keep || !drop) throw new Error("Those are not both your contacts.");
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const {
      campaignSends, contactEvents, inspections, loyaltyMembers, reviewRequests, sequenceEnrolments, vehicles,
    } = await import("../drizzle/schema");
    const moved: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const carry = async (label: string, t: any) => {
      // Its own savepoint: a row the kept contact already has its own of (the table's unique rule) stays where it was, and
      // the merge goes on; any other failure fails the merge whole.
      const n = await (db as unknown as { transaction: <T>(fn: (sp: NonNullable<typeof db>) => Promise<T>) => Promise<T> })
        .transaction(async (sp) => (await sp.update(t).set({ customerId: keepId }).where(and(eq(t.businessId, businessId), eq(t.customerId, dropId))).returning({ id: t.id })).length)
        .catch((e: unknown) => { if (isDuplicateRow(e)) return 0; throw e; });
      if (n) moved.push(`${n} ${label}`);
    };
    // The bookings move through the appointment's store, each logged, in this same transaction (G3.6; appointmentBook.ts).
    const { moveAppointmentsToContact } = await import("./appointmentBook");
    const bookings = await moveAppointmentsToContact(businessId, dropId, keepId);
    if (bookings) moved.push(`${bookings} bookings`);
    await carry("events", contactEvents);
    await carry("sends", campaignSends);
    await carry("review requests", reviewRequests);
    await carry("sequence enrolments", sequenceEnrolments);
    await carry("loyalty", loyaltyMembers);
    await carry("vehicles", vehicles);
    await carry("inspections", inspections);
    const { contactMergedFor } = await import("./verticalModule");
    moved.push(...await contactMergedFor(businessId, keepId, dropId));
    const { moveEntityLinks } = await import("./contactEntities");
    const ties = await moveEntityLinks(businessId, keepId, dropId);
    if (ties) moved.push(`${ties} company or entity tie${ties === 1 ? "" : "s"}`);

    const tagsOf = (t: unknown) => (Array.isArray(t) ? t.map(String) : []);
    const tags = Array.from(new Set([...tagsOf(keep.tags), ...tagsOf(drop.tags)]));
    // The duplicate gives up its email and number first: both are unique per business. What it had is written on its own
    // note, and it is taken off the list and marked as merged into the kept one (never deleted, rule 5).
    const had = [drop.email ? `the email ${drop.email}` : "", drop.phone ? `the number ${drop.phone}` : ""].filter(Boolean).join(" and ");
    // His own day (entities/hisDay.ts daySaidOf; the desk's ruling 11-02); none with no time zone on file, and the note says no day.
    const mergedOn = await (await import("./entities/hisDay")).daySaidOf(businessId);
    const dropNote = [drop.notes, `Merged into ${keep.name} (#${keepId})${mergedOn ? ` on ${mergedOn}` : ""}${drop.source ? `; it came in as ${drop.source}` : ""}${had ? `; it had ${had}` : ""}.`].filter(Boolean).join("\n");
    const d = await CONTACT_STORE.update(businessId, dropId, {
      email: null, phone: null, removedAt: drop.deletedAt ? new Date(drop.deletedAt).toISOString() : new Date().toISOString(), mergedIntoId: keepId, notes: dropNote,
    }, { domain: true, op: "merge", said: opts.said, clear: ["email", "phone"] });
    if (!d.ok) throw refusedOf(d);
    const notes = [keep.notes, drop.notes].filter(Boolean).join("\n") || null;
    const lastVisit = later(keep.lastVisitDate, drop.lastVisitDate);
    const membership = keep.membershipEndsAt ?? drop.membershipEndsAt ?? null;
    // EVERY NUMBER IS KEPT (Flow 11, 10-23: his "same person" on two contacts of one name, each with its own number): the duplicate's
    // number and its other numbers that the kept one does not hold become the kept one's other numbers, never dropped.
    const keepPhone = keep.phone ?? drop.phone ?? null;
    const keptAs = { id: keepId, phone: keepPhone, otherPhones: (keep as { otherPhones?: string[] | null }).otherPhones ?? null };
    // The contact rule's own compare of numbers (holderOf): a number the kept one holds already is not added twice.
    const carried = [drop.phone, ...((drop as { otherPhones?: string[] | null }).otherPhones ?? [])].filter((n): n is string => !!n && !holderOf([keptAs], { phone: n }));
    const k = await CONTACT_STORE.update(businessId, keepId, contactFacts({
      tags: tags.length ? tags : null,
      email: keep.email ?? drop.email ?? null,
      phone: keepPhone,
      ...(carried.length ? { otherPhones: [...((keep as { otherPhones?: string[] | null }).otherPhones ?? []), ...Array.from(new Set(carried))] } : {}),
      notes,
      totalVisits: Number(keep.totalVisits) + Number(drop.totalVisits), // Rule 4: the column is NOT NULL, never empty
      lastVisitDate: lastVisit,
      membershipEndsAt: membership,
      // A MERGE NEVER ERASES AN OPT-OUT (the desk, 10-10): if either had opted out, the merged contact has.
      optInSms: keep.optInSms !== false && drop.optInSms !== false,
      optInEmail: keep.optInEmail !== false && drop.optInEmail !== false,
    }, "update"), { domain: true, op: "merge", said: opts.said });
    if (!k.ok) throw refusedOf(k);
    return { moved };
  });
}

/** The contract, for a door's form (pickFields) and a list's search. */
export { CONTACT, CONTACT_STORE };
