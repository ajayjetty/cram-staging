/**
 * The records every business has, whatever its trade.
 *
 * Getting customers, growing customers and managing customer communications belongs to
 * every business alike, so these kinds live here rather than in a trade's module.
 * Each reads through the helpers the rest of the product already uses; the tiers say how
 * careful a change must be, and are enforced in code from Phase B.
 */
import { namedExactly } from "../resolver";
import { editCampaign, pauseCampaign } from "../campaigns";
import { moveHeldToTask } from "../heldSendDoors";
import { NOT_TRACKED, opensTracked } from "../emailTracking";
import { z } from "zod";
import type { Fact, RecordKind, RecordRow } from "./types";
import type { DoorOverlay } from "./doors";
import { ACCOUNT } from "../entities/horizontal/business";
import { CONTACT } from "../entities/horizontal/contact";
import { TASK } from "../entities/horizontal/task";
import { CALL_LOG } from "../entities/horizontal/callLog";
import type { MadeBy } from "./types";
import { REVIEW, REVIEW_REQUEST } from "../entities/horizontal/reviews";
import { SEGMENT } from "../entities/horizontal/segment";
import { VOCABULARY_WORD } from "../entities/horizontal/vocabularyWord";
import { APPOINTMENT } from "../entities/horizontal/appointment";
import { CAMPAIGN } from "../entities/horizontal/campaign";
import { mediaDoor } from "./media";
import { partnerDoor } from "./partners";
import { noteDoor } from "./noteDoor";
import { documentDoor } from "./document";
import { teamMemberDoor } from "./team";
import { customers, type Task } from "../../drizzle/schema";
import {
  getCampaignsByBusinessId, getCustomersByBusinessId,
  getBusinessById, getDb, getNotesByBusinessId, getTasksByBusiness, optOutsHeldByRemoved,
} from "../db";
import { isTwilioConfigured } from "../twilio";
import { askedOccasion, sendAppointmentNotification, whenLabel } from "../routers/appointments";
import { afterHandReminder, noShowRisk, rungsAfterMove, untoldAfterMove, dueRung, sentRungs, toldOf, withTold } from "../goalActions/noShow";
import { HOW_TO_TYPE_A_DAY, readDayTime, resolveDueAt, safeZone } from "../timezone";
import { priorityOf, taskKindOf } from "../today";
import { completeTask, markMerged, moveTask, removeTask, reopenTask, taskById, tasksByIds, unmergeTask, writeTask, type TaskValues } from "../taskStore";
import { forOf, madeFromOf, tieOf, tieValues } from "../taskTies";
// A task change's undo, by its store's own doors (complete, reopen, merge): registered once, here.
import "../taskUndo";
import { briefOf } from "../managerWork";
import { backSay, bringBack, heldByRemoved, heldByRemovedSay } from "../removedContact";
import { removeContact } from "../contacts";
import { RefusedWrite, rowOf } from "../entities/store";
import { dealsOfContact } from "../customerMerge";
import { sameLine } from "../phoneFormat";
import { appointmentHolderOf as appointmentMessagesOf, appointmentWords } from "../appointmentHold";
import { setAppointmentStatus, writeAppointment } from "../appointmentBook";
import { registerDomainUndo } from "../entities/store";
import { APPOINTMENT_STATUSES, APPOINTMENT_STORE, type AppointmentStatus } from "../entities/horizontal/appointment";
import { CONTACT_OPS } from "../entities/horizontal/contactOps";
import { CONTACT_VIEWS } from "../entities/horizontal/contactViews";
import { TASK_OPS } from "../entities/horizontal/taskOps";
import { APPOINTMENT_OPS } from "../entities/horizontal/appointmentOps";
import { playDoor } from "../entities/horizontal/playOps";
import { businessDoor } from "../entities/horizontal/businessOps";
import { loyaltyDoor } from "../entities/horizontal/loyaltyOps";
import { featureRequestDoor } from "../entities/horizontal/featureRequestOps";
import { eventDoor } from "../entities/horizontal/eventViews";
import { livePageDoor, PAGE_VIEWS, socialPostDoor } from "../entities/horizontal/pageViews";
import { draftDoor } from "../entities/horizontal/draftViews";
import { PAGE } from "../entities/horizontal/page";

import { ENV } from "../_core/env";
import { forClaude } from "../whichOne";
import { backgroundWriteFailed, optionalRead } from "../notRead";

/** Said when an appointment is to be moved and the business's time zone could not be read: nothing is moved. */
export const ZONE_NOT_READ_NOT_MOVED = "Your business's time zone could not be read just now, so the appointment was not moved: the time you gave could not be placed in your own zone.";

/** Said on a move or a cancel when what is waiting for the appointment could not be read or withdrawn (the desk, 10-10). */
export const appointmentWaitingNotRead = (who: string, why: string): string =>
  `A message to ${who} may still be waiting for your yes: what is waiting for this appointment could not be read just now, so nothing was withdrawn. It is checked against the appointment again when it is sent, and one that ${why} will not go.`;

/** One customer as stored, taken off the list or not: the writer reads it before and after. */
async function customerRow(businessId: number, id: number): Promise<RecordRow | null> {
  // Through the contact's contract (it keeps those taken off the list); a failed read throws, never "no such contact" (G8).
  const c = await rowOf<typeof customers.$inferSelect>(CONTACT, businessId, id);
  if (!c) return null;
  return {
    id: c.id, label: c.name ?? `customer ${c.id}`,
    fields: { name: c.name, email: c.email, phone: c.phone, address: (c as { address?: string | null }).address ?? null, notes: c.notes, tags: c.tags, deletedAt: (c as { deletedAt?: Date | null }).deletedAt ?? null },
  };
}

// parse-only: a record id in a typed list of ids
const pick = (ids?: number[]) => (r: { id: number }) => !ids || ids.includes(r.id);

/**
 * ONE RULE FOR ONE ACT, WHICHEVER DOOR (the desk, 10-10; found by the test lane beside the sweep's ninth). "Take
 * <a person> off my contacts" reached remove_customer or this kind's remove, and Claude was taught both. The first
 * looks at the deals they are on; this one now makes the same look (customerMerge.ts dealsOfContact) when it takes them
 * off, and says the deals and their role on each. The look that fails takes nobody off and says so.
 */
const roleWords = (role: string) => role.split("_").join(" ");

/**
 * THE CONTACT'S DOOR (G3.13: the contact contract's kind, its fields its contract's; was "customer" on the record of changes).
 * Its own rules over the generated kind: a correction through the one door (server/contacts.ts, its opt-out carry and its
 * uniqueness), a removal by the one removal, a bringing back with their history.
 */
const contactDoor: DoorOverlay = {
  // 2.10 A: its op add is new_client's own (internal), so a contact is made by that tool's run.
  madeBy: { by: "tool", tool: "new_client" },
  entities: [CONTACT.name], was: ["customer"],
  synonyms: ["client", "customer", "patient", "person"],
  display: ["name", "email", "phone"],
  // A COUNT OF HIS CONTACTS IS SPLIT BY THEIR TYPE (L30): a bare total mixed his clients with the brokers a report brought in.
  readSaid: "A count or list of his contacts is split by their type (aggregate count groupBy contactType: client, lead, tenant, broker, vendor; none when not typed yet)",
  // Someone taken off the list (merged ones are too, contacts.ts mergeContacts) is off every list and count Claude reads, as on
  // the card (getCustomersByBusinessId); by #id or with includeClosed they read, so a bringing back can name them (L119, 10-23).
  hiddenUnlessAsked: { hide: [{ fact: "removedAt", set: true }], unless: [], said: "taken off the list" },
  // His customer book read as a list or counted (was list_customers): entities/horizontal/contactViews.ts.
  views: CONTACT_VIEWS,
  ops: {
    // His contact tools rebuilt as the door's own ops (entities/horizontal/contactOps.ts): add, update, merge, tag, tie.
    ...CONTACT_OPS,
    remove: {
      effect: "internal", describe: "take someone off the list", soft: true, undo: "restore",
      example: { say: "take Marcus off my customer list" },
    },
    // A contact taken off the list, brought back with their history (Bug 236), with an email or number he gives now: one it
    // takes the place of is kept in its note; one someone on the list has is not put on, and that is said.
    restore: { effect: "internal", describe: "put someone taken off the list back on it, with their history", fields: ["email", "phone"], patchOptional: true,
      example: { say: "put Marcus back on my list" } },
  },
  // AN EMAIL OR A NUMBER IS ON ONE CONTACT ONLY, however the number is written (Bug 237), and
  // one a contact taken off the list still holds is said as that (Bug 236). The same rules as
  // "add" and "change Priya's number" in chat; refused here before anything is written.
  check: async (biz, row, op, patch) => {
    if (op !== "update") return null;
    const phone = typeof patch.phone === "string" ? patch.phone.trim() : "", email = typeof patch.email === "string" ? patch.email.trim().toLowerCase() : "";
    if (!phone && !email) return null;
    // Who else has this number or email: unread, nothing is changed (a duplicate is never let through).
    let everyone: Array<{ id: number; name: string | null; email: string | null; phone: string | null }>;
    try { everyone = (await getCustomersByBusinessId(biz)) as typeof everyone; }
    catch (e) {
      console.error(`[change_record] biz=${biz} contact ${row.id}: the other contacts could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return `Nothing changed for ${row.label}: your other contacts could not be read just now, so whether someone already has that ${phone ? "number" : "email"} cannot be told.`;
    }
    const others = everyone.filter((c) => c.id !== row.id);
    const byPhone = phone ? others.find((c) => sameLine(c.phone, phone, ENV.twilioPhoneNumber)) : undefined;
    if (byPhone) return `${byPhone.name ?? "Another contact"} (#${byPhone.id}) already has that number${(byPhone.phone ?? "").trim() !== phone ? ` (on file as ${byPhone.phone})` : ""}, so nothing changed for ${row.label}.`;
    const byEmail = email ? others.find((c) => (c.email ?? "").trim().toLowerCase() === email) : undefined;
    if (byEmail) return `${byEmail.name ?? "Another contact"} (#${byEmail.id}) already has that email, so nothing changed for ${row.label}.`;
    let gone: Awaited<ReturnType<typeof heldByRemoved>>;
    try { gone = await heldByRemoved(biz, email || null, phone || null, row.id); }
    catch (e) {
      console.error(`[change_record] biz=${biz} contact ${row.id}: the contacts taken off the list could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return `Nothing changed for ${row.label}: whether a contact you took off your list holds that ${phone ? "number" : "email"} could not be read just now.`;
    }
    return gone ? `${heldByRemovedSay(gone, !namedExactly(others, (c) => c.name, gone.name ?? "").length)} Nothing changed for ${row.label}.` : null;
  },
  // The ops with their own behaviour (contactOps.ts) run by the door's runOp; these two are the removal and its bringing back.
  apply: async (biz, id, op, patch, ctx) => {
    const before = await customerRow(biz, id);
    if (!before) throw new Error("That customer is gone.");
    let note = "";
    // ONE REMOVAL, WHICHEVER DOOR (G3.4; server/contacts.ts removeContact): his word takes them off the list and off the deals
    // they are on, marked, never deleted, made at once (the owner's policy, 10-23); the deals they were on are said with it.
    if (op === "remove") {
      const on = await dealsOfContact(biz, id).catch((e: unknown) => {
        console.error(`[change_record] biz=${biz} contact ${id}: whether they are on a deal could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        throw new RefusedWrite(`Nobody was taken off: whether ${before.label} is on any of your deals could not be read just now.`);
      });
      const r = await removeContact(biz, id, { anyway: true, said: ctx.reason });
      if (!r.ok) throw new Error("That customer is gone.");
      if (on.length) note = `${before.label} was on ${on.map((d) => `**${d.title}** (${roleWords(d.role)})`).join(", ")}, and is off ${on.length === 1 ? "that deal" : "those deals"} too.`;
    }
    else if (op === "restore") {
      // His zone is read, never guessed: unread, nothing is brought back (it throws). With what he gives now, or as it was.
      const now = { ...(typeof patch.email === "string" ? { email: patch.email } : {}), ...(typeof patch.phone === "string" ? { phone: patch.phone } : {}) };
      const back = await bringBack(biz, id, now, ((await getBusinessById(biz)) as { timezone?: string | null } | null)?.timezone);
      note = backSay(back).trim();
    }
    else throw new Error(`A customer can't be changed by ${op}.`);
    const after = (await customerRow(biz, id))!;
    const changed = Object.keys(patch).map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") }));
    return { before, after, changed, ...(note ? { note } : {}) };
  },
  // A KIND'S READ IS NOT SOFTENED (the desk, 10-10; the same for the four kinds below). Softened, a failed read
  // came back as no records: a change answered "I can't find a customer called X" (and the trade then ADDED X as
  // a new contact), and his yes to a held change answered "I can't find it any more" and CANCELLED the held
  // change. The change door (change.ts) says the read failed and changes nothing; every other caller catches.
  // By #id, one taken off the list too (G3.4: its bringing back names it by #id); a list is of those on it.
  read: async (biz, ids) => ids?.length ? (await Promise.all(ids.map((id) => customerRow(biz, id)))).filter((r): r is RecordRow => !!r) : ((await getCustomersByBusinessId(biz)) as Array<Record<string, unknown> & { id: number; name: string | null }>)
    .filter(pick(ids))
    .map((c): RecordRow => ({ id: c.id, label: c.name ?? `customer ${c.id}`, fields: { name: c.name, email: c.email, phone: c.phone, address: (c.address as string | null | undefined) ?? null, tags: c.tags } })),
  query: {
    // The live list only: someone taken off it is off every count too.
    facts: async (biz) => {
      // What each one is to the trade (the test lane's Flow 3, 10-14), said with a count. A failed read is null on
      // every row and said as not read; a trade that says nothing leaves it out.
      let roles: Map<number, string[]> | null | "unread";
      try { roles = await (await import("../verticalModule")).contactRolesFor(biz); }
      catch (e) { console.error(`[records] biz=${biz}: what each contact is could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); roles = "unread"; }
      return ((await getCustomersByBusinessId(biz)) as Array<Record<string, unknown>>)
      .map((c): Fact => ({
        id: c.id as number,
        label: (c.name as string | null) ?? (c.email as string | null) ?? `customer ${c.id}`,
        createdAt: c.createdAt as Date, lastVisitDate: c.lastVisitDate as Date | null,
        source: c.source as string | null, persona: c.persona as string | null, totalVisits: c.totalVisits as number | null,
        // How to reach them and his tags, shown on each row query_records lists (Flow 6, 10-06).
        email: (c.email as string | null) ?? null, phone: (c.phone as string | null) ?? null,
        address: (c.address as string | null | undefined) ?? null,
        tags: Array.isArray(c.tags) ? (c.tags as unknown[]).map(String).filter(Boolean).join(", ") || null : null,
        ...(roles === "unread" ? { whatTheyAre: null } : roles ? { whatTheyAre: (roles.get(c.id as number) ?? []).join(", ") } : {}),
      }));
    },
    // The last visit too (the test lane's H2 21, 10-13), unless the list is already by it.
    shows: [{ field: "lastVisitDate", says: "last visit", date: true }, { field: "email" }, { field: "phone" }, { field: "address" }, { field: "tags", says: "tagged" }],
    dimensions: {
      // On a row, where a contact came from is said in his words or not at all: "manual" is ours (the owner's screen, 10-10).
      source: { describe: "where they came from", field: "source", rowSays: { csv_import: "from a list you sent", web_assistant: "wrote in on your website" } },
      persona: { describe: "type of customer", field: "persona" },
    },
    time: {
      added: { describe: "date added", field: "createdAt", rowSays: "added" },
      last_visit: { describe: "last visit date", field: "lastVisitDate" },
    },
  },
};

/**
 * The owner's tasks and reminders (the `tasks` table, Today's Tasks and Reminders tabs).
 * This read the crew's approval queue (`aiTasks`) before, so "mark the supplier call done"
 * could not reach the list the owner sees. One tool changes them: rename, reprioritise,
 * move, hand to the account manager, snooze, done (New feature 1).
 */
async function ownTaskRow(businessId: number, id: number): Promise<RecordRow | null> {
  const t = await taskById(businessId, id);
  return t && ownTask(t as never) ? taskRow(t as never) : null;
}

/**
 * HIS OWN PLAIN TASK, BY ITS TYPED COLUMNS (G3.13): no kept-record kind on the row, and not kept in confidence. A kept record
 * and a private row are read and written by their own doors only. Pure.
 */
const ownTask = (t: { recordKind?: unknown; keptPrivate?: unknown }): boolean => t.recordKind == null && t.keptPrivate !== true;

/** A task's new day and time as he gave it, in his zone, YYYY-MM-DDTHH:MM (timezone.ts places it), or none to clear it. */
// parse-only: the form of a typed local day and time
const DUE_IN_HIS_ZONE = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, { message: "a day and time in his zone, YYYY-MM-DDTHH:MM" }).describe("The day and time in his zone, YYYY-MM-DDTHH:MM.");

/**
 * THE MERGE (#3551): the duplicate (id) folded into the task that stays (into), both this business's open tasks, a
 * plain one each (a repair, a vacancy, a closing or another kept work is not merged here). The one that stays gets a
 * dated history line with the duplicate's title, day added, due day and words; it takes the duplicate's tie when it has
 * none. The duplicate is kept, status "merged", with the task it went into. Nothing is marked done; nothing is deleted.
 * Both writes through the task's store (G3.5): the merge on the duplicate (op "merge"), the history line and the tie on
 * the one kept (op "merged_in"), each a line on the record of changes, in the change set change_record runs it in.
 */
async function mergeTaskInto(businessId: number, id: number, intoRaw: unknown): Promise<void> {
  // parse-only: our own "#n" id form
  const into = Number(String(intoRaw ?? "").trim().replace(/^#/, ""));
  if (!Number.isInteger(into) || into <= 0) throw new Error(`Nothing was merged: the task to keep was not given.\n\n${forClaude("change_record with kind task, op merge, targetId the duplicate's #id and patch.into the #id of the one that stays.")}`);
  if (into === id) throw new Error("Nothing was merged: that is the same task.");
  const db = await getDb();
  if (!db) throw new Error("Records unavailable.");
  const rows = (await tasksByIds(businessId, [id, into])).filter((r) => r.removedAt == null);
  const drop = rows.find((r) => r.id === id), keep = rows.find((r) => r.id === into);
  if (!keep) throw new Error(`Nothing was merged: there is no task #${into}.`);
  if (!drop) throw new Error("That task is gone.");
  for (const t of [drop, keep]) if (t.status === "done" || t.status === "merged") throw new Error(`Nothing was merged: "${t.title}" is ${t.status === "done" ? "already done" : "already merged"}.`);
  // A PLAIN TASK, BY ITS TYPED COLUMNS (G3.5): no kept-record kind, and no record of a trade kept on it (a repair).
  const carries = await recordsOnTasks(businessId, [id, into]);
  for (const t of [drop, keep]) if (t.recordKind || carries.has(t.id)) throw new Error(`Nothing was merged: "${t.title}" is kept work of its own (a repair, a vacancy, a closing), not a task to fold.`);
  // Days in the business's own zone; a reminder kept as a day alone is that day.
  // Rule 4: his time zone not on file is not guessed: days are said in UTC, and say so.
  const tz = (await ACCOUNT.first(businessId))?.timezone || null;
  // As his lines read a day ("Fri, Oct 16"), in his zone (the test lane, 10-12: a UTC "2026-10-13" for a merge on his Oct 12).
  const say = new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "UTC", weekday: "short", month: "short", day: "numeric" });
  const day = (d: Date | string | null | undefined) => (d ? `${say.format(new Date(d))}${tz ? "" : " UTC"}` : null);
  const dayOfIso = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${iso}T12:00:00Z`));
  // No dash: he reads this line on Today (the test lane, 10-12).
  const history = `Merged in on ${day(new Date())} from "${drop.title}" (added ${day(drop.createdAt)}${drop.dueDay ? `, due ${dayOfIso(drop.dueDay)}` : drop.dueAt ? `, due ${day(drop.dueAt)}` : ""})${drop.description ? `: ${drop.description}` : ""}.`;
  const dropTie = tieOf(drop);
  if (!(await markMerged(businessId, id, into))) throw new Error("That task is gone.");
  const kept: TaskValues = { description: [keep.description, history].filter(Boolean).join("\n"), ...(dropTie && !tieOf(keep) ? tieValues(dropTie) : {}) };
  if (!(await writeTask(businessId, into, kept, { op: "merged_in" }))) throw new Error(`Nothing was merged: there is no task #${into}.`);
  // A message held for his yes on the duplicate moves with it to the one that stays, by its row (g10b-heldsends): it
  // is sent once from there, never left on a task no list shows and never doubled by the history line's words.
  await moveHeldToTask(businessId, id, into);
}

/**
 * THE TASKS THAT CARRY A RECORD OF THEIR OWN (G3.5): every entity whose record sits on a task (a fact that refers to a
 * task by its #id, a repair's), searched through its own store by those tasks' ids. Names no trade. A read that fails throws.
 */
async function recordsOnTasks(businessId: number, ids: number[]): Promise<Set<number>> {
  const { allEntities } = await import("../entities/registry");
  const { entityStore } = await import("../entities/store");
  const on = new Set<number>();
  for (const c of Array.from((await allEntities()).values())) {
    if (c.name === "task") continue;
    for (const [key, f] of Object.entries(c.facts as Record<string, { kind: string; to?: string }>)) {
      if (f.kind !== "ref" || (f as { to?: string }).to !== "task" || !c.searchKeys[key]) continue;
      const found = await entityStore(c).find(businessId, { [key]: ids });
      if ("refused" in found) throw new Error(found.refused);
      for (const p of found) on.add(Number(p.facts[key]));
    }
  }
  return on;
}

/** Noon UTC on the day a reminder is about (its typed aboutDay): the same calendar day in every zone. Null when it carries none. */
const aboutDayOf = (t: { aboutDay?: string | null }): Date | null => (t.aboutDay ? new Date(`${t.aboutDay}T12:00:00Z`) : null);

const taskRow = (t: Record<string, unknown> & { id: number; title: string | null }): RecordRow => ({
  id: t.id, label: t.title ?? `task ${t.id}`,
  fields: {
    title: t.title, status: t.status, priority: priorityOf(t.priority as string | null), kind: taskKindOf(t as never),
    dueAt: t.dueAt ? new Date(t.dueAt as string | Date).toISOString() : null, reminder: !!t.reminder,
  },
});

/**
 * The ISO day and time Claude typed (or undo put back), in the owner's zone. No code reads his
 * words for a time (the hardcoding audit, 10-05): "snooze that an hour" is Claude's to turn into
 * the ISO time an hour from the NOW it is told.
 */
async function timeOf(businessId: number, said: string): Promise<Date | null> {
  const biz = await getBusinessById(businessId);
  const tz = (biz as { timezone?: string | null } | null)?.timezone ?? null;
  return resolveDueAt(said, tz);
}

/**
 * Said to Claude, and readable by the owner: why an existing task was not handed to our team.
 * Under 200 characters: a tool's failure reaches Claude cut at that length (server/chatRouter.ts).
 */
export const NEEDS_BRIEF = "Nothing was changed. A task for our team needs a brief and this one has none. File it new with op add (kind manager_only, with briefSteps, briefNeeds, briefDone), then mark this one done.";

/**
 * THE TASK'S DOOR (G3.13: the task contract's kind). Only his own plain tasks: a kept record that rides on a task row (a lead,
 * a closing, a vacancy) and a task kept in confidence (his commission, a sandbox, a column map) are never read, listed or
 * changed here (the audit, 5b: the task kind read and edited every task row); each is changed by its own door.
 */
const taskDoor: DoorOverlay = {
  entities: [TASK.name], madeBy: { by: "tool", tool: "add_task" },
  synonyms: ["to-do", "reminder", "job"],
  display: ["title"],
  ops: {
    update: {
      effect: "internal", describe: "rename a task, change its priority, move its due date, or hand it to the account manager",
      fields: ["title", "priority", "dueAt", "kind"],
      // His day and time as he gave it, in his zone (YYYY-MM-DDTHH:MM): placed in his zone when it is written.
      form: { dueAt: DUE_IN_HIS_ZONE },
      example: { say: "make the supplier call high priority", patch: { priority: "high" } },
    },
    complete: {
      effect: "internal", describe: "mark a task or a reminder done", fields: ["status"], undo: "reopen",
      example: { say: "I called the supplier, tick it off", patch: { status: "done" } },
    },
    snooze: {
      effect: "internal", describe: "snooze a reminder so it rings again later", fields: ["dueAt"], form: { dueAt: DUE_IN_HIS_ZONE },
      example: { say: "snooze that an hour (it is 2026-10-05 15:12 now)", patch: { dueAt: "2026-10-05T16:12" } },
    },
    reopen: { effect: "internal", describe: "put a task back on the list", internal: true },
    // DUPLICATES FOLDED TOGETHER, HISTORY KEPT, NEVER DONE (the realtor's #3551: "consolidate duplicate tasks ... preserving
    // their history. Do not mark unfinished work completed"). The target is the duplicate; it is kept as "merged".
    merge: {
      effect: "internal", describe: "fold a duplicate task into the one kept (patch.into, its #id)", fields: ["into"], undo: "unmerge",
      form: { into: z.number().int().positive().describe("The #id of the task that stays.") },
      example: { say: "same task as #12, keep that", patch: { into: 12 } },
    },
    unmerge: { effect: "internal", describe: "put a merged task back on the list", internal: true },
    // A new task or reminder, and several ticked off as one change (was create_task and clear_list): entities/horizontal/taskOps.ts.
    ...TASK_OPS,
  },
  // EVERY TASK WRITE IS THE TASK STORE'S (G3.5): logged there, once, in change_record's change set; this door logs nothing.
  apply: async (biz, id, op, patch, ctx) => {
    const before = await ownTaskRow(biz, id);
    if (!before) throw new Error("That task is not one of the tasks on your list.");
    if (op === "complete") {
      if (!(await completeTask(biz, id, ctx.actor === "agent" ? "crew" : "owner"))) throw new Error("That task is gone.");
    } else if (op === "reopen") {
      await reopenTask(biz, id, ctx.before?.status);
    } else if (op === "merge") {
      await mergeTaskInto(biz, id, patch.into);
    } else if (op === "unmerge") {
      // Back as it was before the merge; the line on the task it was folded into stays, as history.
      await unmergeTask(biz, id, typeof ctx.before?.status === "string" && ctx.before.status !== "merged" ? ctx.before.status : undefined);
    } else if (op === "snooze" || op === "update") {
      const set: TaskValues = {};
      if (patch.title) set.title = String(patch.title);
      if (patch.priority) set.priority = patch.priority as TaskValues["priority"];
      if (patch.kind === "manager_only" && before.fields.kind !== "manager_only") {
        // A task only our team can do carries a brief, always (New feature 61): the person who
        // picks it up was not in the conversation. A change has no fields for one, so a task
        // without a brief is filed fresh, with it, and this one is left as it is (the review, 10-01).
        const kept = await taskById(biz, id);
        if (!kept || !briefOf(kept)) throw new Error(NEEDS_BRIEF);
      }
      if (patch.kind) set.kind = patch.kind as TaskValues["kind"];
      let at: Date | null | undefined;
      if ("dueAt" in patch) {
        const raw = String(patch.dueAt ?? "").trim();
        if (!raw) at = null;
        else {
          at = await timeOf(biz, raw);
          // Only a day he gave (the desk, 10-10; timezone.ts readDayTime): he reads that it was not understood, the form is for Claude alone.
          if (!at) throw new Error(`The day and time could not be understood, so nothing was changed.\n\n${forClaude(`dueAt came as "${raw.slice(0, 80)}". Pass the day and time in his zone like 2026-10-06T09:00 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day and time, ask him. Then call change_record again now with the same arguments and that dueAt.`)}`);
        }
      }
      // A new time alone is a move (it rings again then); with other facts, one change of them all. A time cleared is none.
      if (at && !Object.keys(set).length) await moveTask(biz, id, at);
      else if (at !== undefined || Object.keys(set).length) {
        await writeTask(biz, id, { ...set, ...(at === undefined ? {} : at ? { dueAt: at, remindedAt: null, status: "pending" as const } : { dueAt: null }) }, { op: at && op === "snooze" ? "move" : "update" });
      }
    } else {
      throw new Error(`A task can't be changed by ${op}.`);
    }
    const after = (await ownTaskRow(biz, id))!;
    // A merge says what it did in his words, never the field it took (the test lane, 10-12: "into nothing → 1").
    // parse-only: our own "#n" id form
    const keptTitle = op === "merge" ? (await ownTaskRow(biz, Number(String(patch.into ?? "").replace(/^#/, ""))))?.label ?? null : null;
    const changed = op === "merge"
      ? [{ field: "status", before: "open", after: `merged into "${keptTitle ?? "the task kept"}", its history kept there` }]
      : Object.keys(patch).map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") }));
    return { before, after, changed, ...(op === "merge" ? { said: `"${before.label}" is merged into "${keptTitle ?? "the task kept"}", with its history kept there. Nothing was marked done.` } : {}) };
  },
  // A finished task is not a match for a name: "tick off the supplier call" means the open one. By id, a merged task is
  // read too (its undo puts it back); by name it is on no list (getTasksByBusiness).
  read: async (biz, ids) => (ids
    ? ((await tasksByIds(biz, ids)).filter((t) => t.removedAt == null && ownTask(t)) as unknown as Array<Record<string, unknown> & { id: number; title: string | null }>)
    : ((await getTasksByBusiness(biz)) as Array<Record<string, unknown> & { id: number; title: string | null }>).filter((t) => t.status !== "done" && ownTask(t as never)))
    .map(taskRow),
  query: {
    facts: async (biz) => ((await getTasksByBusiness(biz)) as Array<Record<string, unknown>>)
      .filter(ownTask)
      .map((t): Fact => ({
        id: t.id as number,
        // A REMINDER'S DAY IS THE DAY IT IS ABOUT (the test lane's date table, 10-09: the task list showed each lease
        // reminder's show-from day, "the lease ends on October 31, 2031 · May 4"). The day it begins to show is ours
        // and is not listed; a task with no such day keeps the date he set.
        label: (t.title as string | null) ?? `task ${t.id}`, createdAt: t.createdAt as Date, dueAt: aboutDayOf(t as Pick<Task, "aboutDay">) ?? (t.dueAt as Date | null),
        status: t.status as string, priority: priorityOf(t.priority as string | null), kind: taskKindOf(t as never),
        completedAt: t.completedAt as Date | null,
        // WHO IT IS FOR, on the list as on Today (the test lane on #3527, 10-13: the list did not say it).
        forWho: forOf(t as Pick<Task, "contactId" | "contactName">)?.name ?? null,
        // WHAT IT WAS MADE FROM, on the list (the realtor's #3759: which record made each task could not be told).
        madeFrom: madeFromOf(t as Pick<Task, "madeFromKind" | "madeFromId" | "madeFromTerm" | "madeFromSaid">)?.said ?? null,
      })),
    dimensions: {
      status: { describe: "status", field: "status", says: "before" },
      priority: { describe: "priority", field: "priority" },
      kind: { describe: "who does it", field: "kind" },
    },
    // THE DUE DATE IS A TASK'S OWN DATE, so it is first: a window with no date named reads it, and a list shows
    // it (the bridge's Flow 3, 10-07: a reminder due next Monday was not in "what's coming up next week", and
    // every task showed the day it was made). "What did I add this week" names the date added.
    time: {
      due: { describe: "due date", field: "dueAt" },
      created: { describe: "date added", field: "createdAt" },
      completed: { describe: "date finished", field: "completedAt" },
    },
    shows: [{ field: "forWho", says: "for" }, { field: "madeFrom", says: "from" }],
  },
};

/**
 * The new time of a move: the ISO day and time Claude typed, in the owner's zone. "The same time
 * next week" is Claude's to work out from the appointment's own time, which the records show it
 * (Bug 369); no code reads "same time" out of his words any more (the hardcoding audit, 10-05).
 */
export const readMove = (words: string, tz: string | undefined): Date | null => { const r = readDayTime(words, tz); return r?.timeGiven ? r.at : null; };

/** The op the undo of a move is applied under: back to the stored moment it was at (registered undo below). */
const MOVE_BACK = "move_back";

type ApptRow = Record<string, unknown> & { id: number; customerName: string; customerPhone?: string | null; customerEmail?: string | null; service?: string | null; startsAt: Date | string; status?: string | null; confirmationSentAt?: Date | string | null; reminderSentAt?: Date | string | null };

/**
 * AN APPOINTMENT MOVED TO `when` (change_record's reschedule after his yes, and its undo): what still waits for his yes for
 * the old time is withdrawn and the same kind held again for the new one, and the time, the ladder's record and the showing
 * it is are written in ONE store write (appointmentBook.ts writeAppointment, op "reschedule"), so the change is one line on
 * the record of changes and "undo" puts all of it back. Inside change_record's change set: a failure leaves nothing.
 */
async function moveTo(
  biz: number, id: number, when: Date, a: ApptRow, all: ApptRow[],
  business: { id: number; name: string; email?: string | null; timezone?: string | null } | null, tz: string | undefined, before: RecordRow,
): Promise<Awaited<ReturnType<NonNullable<RecordKind["apply"]>>>> {
  const after = { ...before, fields: { ...before.fields, startsAt: when } };
  // WHERE THE TRADE HOLDS AN APPOINTMENT'S MESSAGES (Improvement 70): one still waiting for his
  // yes names the old time. It is withdrawn (kept, marked with why), and that is said.
  // And one with the NEW time is held in its place, the same kind (the read of 10-01: nothing
  // replaced it, and the reminder already counted as dealt with was never drafted again).
  //
  // WHAT IS WAITING, UNREADABLE, IS NOT "NOTHING WAS WAITING" (the desk, 10-10): softened, the message naming the
  // old time stayed on his list and the answer said nothing of it. It is said now. (It still could not go: every
  // appointment message is checked against the appointment when it is sent, heldSend.ts.)
  let waitingUnread = false;
  const unread = (what: string) => (e: unknown) => { waitingUnread = true; console.error(`[appointment] biz=${biz}: ${what} could not be read or withdrawn: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); };
  const holder = business ? await appointmentMessagesOf(business).catch((e: unknown) => { unread("where its messages are held")(e); return null; }) : null;
  const kinds = holder ? await holder.withdraw(biz, id, `the appointment was moved to ${whenLabel(when, safeZone(tz))}.`).catch((e: unknown) => { unread("what is waiting for it")(e); return [] as Awaited<ReturnType<typeof holder.withdraw>>; }) : [];
  // parse-only: a typed reminder kind in a typed list
  const again = kinds.includes("confirmation") ? "confirmation" as const : kinds.includes("reminder") ? "reminder" as const : null;
  const moved = { id, customerName: a.customerName, customerPhone: a.customerPhone, customerEmail: a.customerEmail, service: a.service, startsAt: when };
  // Only for an appointment that is on (a requested one has nothing to send yet) and still to come.
  const stillOn = (a.status === "scheduled" || a.status === "confirmed") && when.getTime() > Date.now();
  const heldAgain = holder && again && business && stillOn
    // A hold that failed is said below ("None with the new time could be held just now").
    ? await holder.hold(business, moved, again, appointmentWords(business.name, moved, again, safeZone(tz))).catch((e: unknown) => { console.error(`[appointment] biz=${biz}: the message with the new time could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); return null; }) : null;
  // The reminders still ahead of the new time ring again (Bug 162): the stamps of the old time
  // stayed, and an appointment moved to next week was never reminded of next week.
  let ladder: ReturnType<typeof rungsAfterMove> = rungsAfterMove(a as never, when);
  // The reminder that is due NOW for the new time is the one just held: counted as dealt with, so the
  // next pass does not draft a twin beside it (the second read, 10-01: whether a second was
  // drafted depended on which side of the minute his yes fell).
  if (heldAgain != null && again === "reminder") {
    const fresh = { ...(a as Record<string, unknown>), startsAt: when, ...ladder };
    const rung = dueRung(fresh as never, Date.now(), noShowRisk(fresh as never, all as never));
    if (rung) ladder = { ...ladder, ...withTold([...Array.from(sentRungs(fresh as never)), rung], toldOf(fresh as never)) };
  }
  await writeAppointment(biz, id, { startsAt: when, ...ladder }, "reschedule");
  const withdrawnSay = waitingUnread ? appointmentWaitingNotRead(String(a.customerName), "names the old time")
    : !kinds.length ? ""
    : `The message to ${a.customerName} that was waiting for your yes named the old time, so it is withdrawn and will not be sent.`
      + (heldAgain != null ? ` One with the new time is held in its place as #${heldAgain}. It waits for your yes, here in chat or under Waiting for you on Today.` : " None with the new time could be held just now.");
  // MOVED INSIDE ITS LAST DAY, THE CUSTOMER STILL HOLDS THE OLD TIME (Bug 226). No reminder is
  // added for it; he is told they have not been told, and offered the reminder (his yes sends it).
  const live = a.status === "scheduled" || a.status === "confirmed";
  // Whether the ladder will still tell them is its own rule, with this booking's own risk (the two-hour reminder goes only to a booking at risk).
  const untold = live ? untoldAfterMove(a as never, when, noShowRisk(a as never, all as never)) : null;
  const who = a.customerName;
  // The offer is the one that will go: a text when there is a number and texting is on, else an email.
  const remindNote = (channel: string) => `\n\n${forClaude(`change_record with kind "appointment", targetId ${id}, op "remind" and patch {"channel":"${channel}"} sends ${who} the new time by ${channel}, on his yes.`)}`;
  const offer = a.customerPhone && isTwilioConfigured() ? remindNote("text")
    : a.customerEmail ? remindNote("email")
    : a.customerPhone ? ` I cannot send texts from this account yet and there is no email on file for ${who}, so the new time is yours to tell them.`
    : ` There is no phone number or email on file for ${who}, so the new time is yours to tell them.`;
  // When the next automatic reminder goes, in plain words; none left is said as that.
  const nextSays: Record<string, string> = { "72h": "three days before the new time", "24h": "the day before the new time", "2h": "two hours before the new time" };
  // Where reminders wait for his yes, none "goes" by itself: the next one is drafted then, and waits.
  const nextSay = untold?.next
    ? (holder ? `the next reminder is not drafted for your yes until ${nextSays[untold.next]}` : `the next automatic reminder does not go until ${nextSays[untold.next]}`)
    : (holder ? "no reminder is left to be drafted before the new one" : "no automatic reminder is left before the new one");
  // With a message for the new time already waiting for his yes, that is the way they are told.
  const untoldSay = !untold || heldAgain != null ? ""
    : `${who} has not been told the new time: ${untold.lastTold ? `the last message from you gave ${whenLabel(untold.lastTold, safeZone(tz))}` : "the time they have from you is the old one"}, and ${nextSay}.${offer}`;
  const note = [withdrawnSay, untoldSay].filter(Boolean).join(" ") || undefined;
  return { before, after, changed: [{ field: "startsAt", before: String(a.startsAt), after: when.toISOString() }], ...(note ? { note } : {}) };
}

/** Every appointment of this business, as its store projects it. A read that fails, or is refused, throws. */
async function appointmentsOnFile(biz: number) {
  const found = await APPOINTMENT_STORE.find(biz, {});
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found;
}
/** A stored moment as a Date, none as none. Pure. */
const atOf = (v: unknown): Date | null => (v == null ? null : new Date(v as string | Date));

/** How an appointment that is off reads to him, by its typed status. */
const OFF_SAID: Partial<Record<AppointmentStatus, string>> = { cancelled: "cancelled", no_show: "marked missed", completed: "over" };

/** An appointment that is off: nothing is left to confirm or remind for it. Pure. */
const isOff = (status: string | null | undefined): boolean => status === "cancelled" || status === "no_show" || status === "completed";

/**
 * AN APPOINTMENT'S STATUS SET, THE ONE DOOR (G3.6): change_record's cancel and restore (after his yes in chat), the
 * Appointments screen's status and remove (his own press is his yes), and the undo of either. Through the store, with the
 * showing it is following it in the same change set (appointmentBook.ts setAppointmentStatus). Then, as it was for the chat:
 *  - set off (cancelled, missed, done), what still waits for his yes for it is withdrawn (Improvement 70); unreadable is said,
 *    never "nothing was waiting" (the desk, 10-10);
 *  - brought back from off, a customer never told has the confirmation held again, and a reminder drafted and never sent is
 *    held again (the second and third reads, 10-01).
 * `note`: what to tell him; `unread`: what waits could not be read or withdrawn.
 */
export async function markAppointment(
  biz: number, id: number, status: AppointmentStatus, op: string, why: string,
  known?: { a: ApptRow; business: { id: number; name: string; email?: string | null; timezone?: string | null } | null; tz: string | undefined },
): Promise<{ note?: string; unread: boolean }> {
  const a = known?.a ?? ((await (await import("../appointmentBook")).appointmentRows(biz)) as ApptRow[]).find((x) => x.id === id);
  if (!a) throw new RefusedWrite("That appointment is not on file.");
  const business = known ? known.business : (await getBusinessById(biz)) as { id: number; name: string; email?: string | null; timezone?: string | null } | null;
  const tz = known ? known.tz : business?.timezone ?? undefined;
  await setAppointmentStatus(biz, id, status, op);
  let waitingUnread = false;
  const unread = (what: string) => (e: unknown) => { waitingUnread = true; console.error(`[appointment] biz=${biz}: ${what} could not be read or withdrawn: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); };
  const holder = business ? await appointmentMessagesOf(business).catch((e: unknown) => { unread("where its messages are held")(e); return null; }) : null;
  const goingOff = isOff(status) && !isOff(a.status);
  const comingBack = !isOff(status) && isOff(a.status);
  const withdrawn = holder && goingOff ? (await holder.withdraw(biz, id, why).catch((e: unknown) => { unread("what is waiting for it")(e); return [] as Awaited<ReturnType<typeof holder.withdraw>>; })).length : 0;
  const startsAt = new Date(a.startsAt as never);
  const row = { id, customerName: a.customerName, customerPhone: a.customerPhone, customerEmail: a.customerEmail, service: a.service, startsAt };
  const future = startsAt.getTime() > Date.now();
  // Never told anything (no confirmation went, no reminder went): the confirmation again. Told of the booking, with a
  // reminder drafted and never sent (a rung counted as dealt with and no reminder recorded as sent): that reminder again.
  const untold = !a.confirmationSentAt && !a.reminderSentAt && !toldOf(a as never);
  const again = !holder || !comingBack || !business || !future ? null
    : untold ? "confirmation" as const
      : sentRungs(a as never).size > 0 && !a.reminderSentAt ? "reminder" as const : null;
  let notHeldAgain = false;
  const backId = again && holder && business
    ? await holder.hold(business, row, again, appointmentWords(business.name, row, again, safeZone(tz))).catch((e: unknown) => {
      notHeldAgain = true;
      console.error(`[appointment] biz=${biz}: the ${again} could not be held again: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    }) : null;
  const note = waitingUnread && goingOff ? appointmentWaitingNotRead(String(a.customerName), `is for an appointment that is ${OFF_SAID[status] ?? "off"}`)
    : withdrawn ? `The message to ${a.customerName} that was waiting for your yes is withdrawn and will not be sent.`
    : notHeldAgain ? `${a.customerName}'s ${again} could not be held for your yes just now, so nothing is waiting to tell them.`
    : backId != null ? (again === "confirmation"
      // No task number in his words (the desk, 10-12): only held actions show him a number.
      ? `${a.customerName} has no confirmation from you yet: it is held for your yes under Waiting for you on Today.`
      : `The reminder to ${a.customerName} that was waiting is held for your yes again under Waiting for you on Today.`) : "";
  return { ...(note ? { note } : {}), unread: waitingUnread && goingOff };
}

/**
 * THE APPOINTMENT'S DOOR (G3.13: the appointment contract's kind). A move takes his day and time in his zone (read there,
 * then kept as the contract's moment); a reminder says how it goes. Its other facts are the store's, by their doors.
 */
const appointmentDoor: DoorOverlay = {
  entities: [APPOINTMENT.name], madeBy: { by: "tool", tool: "book_appointment" },
  synonyms: ["booking", "visit", "viewing", "showing"],
  display: ["customerName", "service", "startsAt"],
  // A list of appointments is query_records' own reading: the contract's typed search in SQL (its filters), the window in his
  // days, words in the name; one with none of a filtered fact is named apart (find.ts).
  ops: {
    // A new booking (was create_appointment): entities/horizontal/appointmentOps.ts.
    ...APPOINTMENT_OPS,
    // A MOVE AND A CANCEL ARE HIS OWN BOOK (the owner, 10-23: "Marlow's tour moved to Wednesday at 3" moves it): made at once on
    // his word. What would tell the customer is held for his yes on its own (the trade's held confirmation and reminder, moveTo
    // and markAppointment below; op remind).
    reschedule: {
      effect: "internal", describe: "move an appointment to another time", fields: ["startsAt"],
      form: { startsAt: z.string().min(1).describe("The new day and time, in his zone, like 2026-10-13T10:00.") },
      example: { say: "move Sam's booking to Tuesday at 10", patch: { startsAt: "2026-10-13T10:00" } },
    },
    cancel: {
      effect: "internal", describe: "cancel an appointment (never deleted)", soft: true, undo: "restore",
      example: { say: "cancel Sam's booking" },
    },
    restore: { effect: "internal", describe: "put a cancelled appointment back", internal: true },
    // A reminder reaches the customer: held for the owner's yes, and what went is said as it
    // went (New feature 5). Texting is not live on every account: a text that cannot go says so.
    remind: {
      effect: "outside", describe: "remind the customer of their appointment (a text; channel email when they ask for email)", noUndo: true,
      fields: ["channel"], patchOptional: true,
      form: { channel: z.enum(["text", "email"]).describe("How the reminder goes: text, or email when he asks for email.") },
      confirmNote: "It reaches them, so it waits for your word.",
      example: { say: "remind Sam about tomorrow", patch: { channel: "text" } },
    },
  },
  apply: async (biz, id, op, patch) => {
    const all = (await (await import("../appointmentBook")).appointmentRows(biz)) as Array<Record<string, unknown> & { id: number; customerName: string; customerPhone?: string | null; customerEmail?: string | null; service?: string | null; startsAt: Date | string; status?: string | null; confirmationSentAt?: Date | string | null; reminderSentAt?: Date | string | null }>;
    const a = all.find((x) => x.id === id);
    if (!a) throw new Error("That appointment is gone.");
    const row = (x: typeof a): RecordRow => ({ id: x.id, label: [x.customerName, x.service].filter(Boolean).join(" · ") || `appointment ${x.id}`, fields: { customerName: x.customerName, service: x.service, startsAt: x.startsAt, status: x.status } });
    const before = row(a);
    // UNREADABLE, NOTHING IS MOVED (the build lane's sweep, 10-10): read softly, the time he gave was read in another
    // zone than his, and the appointment moved to another hour than he said. Every other change reads it as before.
    let businessRead = true;
    const business = await getBusinessById(biz).catch((e: unknown) => {
      businessRead = false;
      console.error(`[appointment change] biz=${biz}: the business could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    }) as { id: number; name: string; email?: string | null; timezone?: string | null } | null;
    const tz = business?.timezone ?? undefined;
    if (op === "reschedule" && !businessRead) throw new Error(ZONE_NOT_READ_NOT_MOVED);
    // PUT BACK TO THE TIME IT WAS (the undo of a move, registered below): the stored moment itself, never words read.
    if (op === MOVE_BACK) {
      const was = new Date(String(patch.startsAt ?? ""));
      if (Number.isNaN(was.getTime())) throw new Error("The time it was moved from is not on file, so nothing was changed.");
      return moveTo(biz, id, was, a, all, business, tz, before);
    }
    if (op === "reschedule") {
      const words = String(patch.startsAt ?? "");
      const when = readMove(words, tz);
      if (!when) throw new Error(`The new day and time could not be understood, so nothing was changed.\n\n${forClaude(`startsAt came as "${words.slice(0, 80)}". Pass the day and its time in his zone like 2026-10-13T10:00 (${HOW_TO_TYPE_A_DAY}); an appointment is never moved to a time he did not give, so a day alone is not enough. Then call change_record again now with the same arguments and that startsAt.`)}`);
      return moveTo(biz, id, when, a, all, business, tz, before);
    }
    if (op === "cancel" || op === "restore") {
      const status = op === "cancel" ? "cancelled" : "scheduled";
      const { note } = await markAppointment(biz, id, status, op, "the appointment was cancelled.", { a, business, tz });
      return { before, after: { ...before, fields: { ...before.fields, status } }, changed: [{ field: "status", before: String(a.status ?? ""), after: status }], ...(note ? { note } : {}) };
    }
    if (op === "remind") {
      const who = a.customerName;
      const byEmail = patch.channel === "email";
      const texting = !byEmail && !!a.customerPhone && isTwilioConfigured();
      if (!byEmail && !texting) {
        const why = a.customerPhone ? "I can't send texts from this account yet" : `There is no phone number on file for ${who}`;
        return { before, after: before, wrote: false, changed: [], said: a.customerEmail
          ? `Not sent. ${why}. ${who} has an email on file (${a.customerEmail}).\n\n${forClaude(`change_record with kind "appointment", targetId ${id}, op "remind" and patch {"channel":"email"} sends it by email.`)}`
          : `Not sent. ${why}, and there is no email on file for ${who} either.` };
      }
      if (byEmail && !a.customerEmail) {
        return { before, after: before, wrote: false, changed: [], said: `Not sent. There is no email on file for ${who}.` };
      }
      const out = await sendAppointmentNotification(
        { id: biz, name: business?.name ?? "", email: business?.email ?? null },
        { customerName: who, customerPhone: byEmail ? null : a.customerPhone, customerEmail: byEmail ? a.customerEmail : null, customerId: typeof a.customerId === "number" ? a.customerId : null, service: a.service, startsAt: a.startsAt },
        // The time is said in the business's own zone: with none on the business the server's
        // own (UTC) was used, and the customer was told the wrong hour (review, 10-01).
        // His own ask: it goes even when an automatic reminder with the same words went before it.
        "reminder", safeZone(tz), askedOccasion(safeZone(tz)), false,
        // His yes to the held change (this op is held for it): the appointment on his book, by its #id.
        { by: "booked", appointmentId: id },
      );
      // Asked twice in one day, the second is not sent again, and is not said to have been.
      if (byEmail && out.emailAlready) {
        return { before, after: before, wrote: false, changed: [], said: `Not sent again. This same reminder already went to ${who} by email today (${a.customerEmail}).` };
      }
      const went = byEmail ? out.email : out.sms;
      let notWithdrawn = false;
      // Marked as reminded; and it counts for a rung of the ladder only on the day that rung is due (Bug 167).
      // From the row as it is NOW: the scheduler may have stamped a rung while this was sending,
      // and a list built from the row read before the send would drop it (review, 10-01).
      if (went) {
        // The row as read before the send stands in when it cannot be read again (named, logged).
        const now = ((await (await import("../appointmentBook")).appointmentRows(biz).catch((e) => optionalRead("the appointments as they are after the reminder (the row read before it is used)", e))) as typeof all | undefined) ?? all;
        await writeAppointment(biz, id, afterHandReminder((now.find((x) => x.id === id) ?? a) as never, now as never, safeZone(tz)), "remind");
        // He sent the reminder himself: one still waiting for his yes would be a second copy (Improvement 70).
        // One that could not be withdrawn is said, never left silent.
        if (business) {
          try { await (await appointmentMessagesOf(business))?.withdraw(biz, id, "you sent the reminder yourself.", "reminder"); }
          catch (e) {
            console.error(`[appointment] biz=${biz}: the waiting reminder could not be read or withdrawn: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
            notWithdrawn = true;
          }
        }
      }
      return { before, after: before, wrote: went, changed: [], said: went
        ? `Reminder sent to ${who} by ${byEmail ? `email (${a.customerEmail})` : `text (${a.customerPhone})`}.${notWithdrawn ? ` A reminder to ${who} may still be waiting for your yes under Waiting for you on Today: it could not be checked just now, so do not approve it as well.` : ""}`
        : `Not sent. The ${byEmail ? "email" : "text"} to ${who} did not go through; nothing is recorded as sent.` };
    }
    throw new Error(`An appointment can't be changed by ${op}.`);
  },
  /**
   * A MOVE TO A TIME NOTHING CAN READ IS NOT HELD (Bug 369, the test lane's bookings round h2a, step 6,
   * 10-04): "move Imogen Sayer's tour to the same time next week" was held as "→ the same time next
   * week", which the change could not read, so his yes could never have moved it. A startsAt that is
   * not an ISO day and time (readMove) is said back to Claude, with the time it
   * is at, before anything is held.
   */
  check: async (biz, row, op, patch) => {
    if (op !== "reschedule") return null;
    const words = String(patch.startsAt ?? "").trim();
    // Unreadable: nothing is held to move it (the build lane's sweep, 10-10): his time would be read in another zone.
    let business: { timezone?: string | null } | null;
    try { business = await getBusinessById(biz) as { timezone?: string | null } | null; } catch (e) {
      console.error(`[appointment change] biz=${biz}: the business could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return ZONE_NOT_READ_NOT_MOVED;
    }
    const tz = business?.timezone ?? undefined;
    const at = row.fields.startsAt ? new Date(row.fields.startsAt as string | Date) : null;
    if (words && readMove(words, tz)) return null;
    const now = at && Number.isFinite(at.getTime()) ? whenLabel(at, safeZone(tz)) : null;
    return `The new day and time could not be understood, so nothing was changed.${now ? ` ${row.label} is at ${now}.` : ""}`
      + `\n\n${forClaude(`nothing is held. startsAt came as "${words.slice(0, 80)}". Pass the day and its time in his zone like 2026-10-13T10:00, worked out from his words and the time it is at now; an appointment is never moved to a time he did not give, so ask him when he gave no day or no time. Then call change_record again now with that startsAt.`)}`;
  },
  // Read through the appointment store's projection (G3.6): its contract's facts, unknown kept unknown.
  read: async (biz, ids) => (await appointmentsOnFile(biz))
    .filter(pick(ids))
    .map((p): RecordRow => ({
      id: p.id,
      label: [p.facts.customerName, p.facts.service].filter(Boolean).join(" · ") || `appointment ${p.id}`,
      fields: { customerName: p.facts.customerName, service: p.facts.service, startsAt: atOf(p.facts.startsAt), status: p.facts.status },
    })),
  query: {
    facts: async (biz) => (await appointmentsOnFile(biz))
      .map((p): Fact => ({
        id: p.id,
        label: [p.facts.customerName, p.facts.service].filter(Boolean).join(" · ") || `appointment ${p.id}`,
        startsAt: atOf(p.facts.startsAt), createdAt: (p.bookkeeping.createdAt as Date | null) ?? null,
        status: (p.facts.status as string | null) ?? null, service: (p.facts.service as string | null) ?? null, durationMin: (p.facts.durationMin as number | null) ?? null,
        dealId: (p.facts.dealId as number | null) ?? null,
      })),
    dimensions: {
      status: { describe: "status", field: "status", says: "before", pastFrom: { field: "startsAt", values: ["requested", "scheduled", "confirmed"], says: "past" }, linkedSays: { field: "dealId", says: { scheduled: "tentative" } } },
      service: { describe: "service", field: "service" },
    },
    time: {
      starts: { describe: "booking time", field: "startsAt", clock: true },
      booked: { describe: "date it was made", field: "createdAt" },
    },
  },
};

/**
 * A CAMPAIGN'S SUBJECT IS THE FIRST LINE OF ITS WORDS (sendgrid.ts extractSubject reads it there when it goes);
 * its title is only its name on his lists. "Change the subject" changed the TITLE, so the email still went under
 * the old subject (the test lane's run, 10-10). These read and write the line that goes. Pure.
 */
const SUBJECT_MARK = /^(\s*(?:subject:|#{1,6})\s*)/i;
export function campaignSubject(content: string | null | undefined): string {
  const first = String(content ?? "").split("\n").find((l) => l.trim().length > 0) ?? "";
  return first.replace(SUBJECT_MARK, "").trim();
}
/** The words with a new subject in place of their first line; a "Subject:" mark or a heading's marks on that line are kept. */
export function withCampaignSubject(content: string | null | undefined, subject: string): string {
  const lines = String(content ?? "").split("\n");
  const at = lines.findIndex((l) => l.trim().length > 0);
  if (at < 0) return subject;
  lines[at] = `${SUBJECT_MARK.exec(lines[at])?.[1] ?? ""}${subject}`;
  return lines.join("\n");
}

/**
 * THE CAMPAIGN'S DOOR (G3.13: the campaign contract's kind). Its words change only while it is a draft, through the campaign
 * door (campaigns.ts editCampaign); its subject is the first line of its words; a scheduled one is paused.
 */
const campaignDoor: DoorOverlay = {
  entities: [CAMPAIGN.name], madeBy: { by: "tool", tool: "create_campaign" },
  synonyms: ["email", "blast", "newsletter", "text campaign"],
  display: ["name", "campaignType"],
  // A correction of its facts is edit's (a sent campaign's words never change), never the generated one.
  withhold: { update: "its words change only by edit, while it is a draft (a sent campaign's never do)" },
  ops: {
    edit: {
      // `subject` is the line the email goes out under, the first line of its words; `name` is its name on his lists.
      effect: "internal", describe: "change a draft campaign's name or words", fields: ["name", "words", "subject"],
      form: { subject: z.string().min(1).describe("The line the email goes out under.") },
      example: { say: "change the subject of the fall newsletter to Last call for fall cleanings", patch: { subject: "Last call for fall cleanings" } },
    },
    // Sending is not an edit: it reaches customers, and goes through send_campaign's approval (the "send" declared here had no
    // writer and is deleted).
    // A scheduled send stopped before it goes: the campaign is a draft again (New feature 5).
    pause: {
      effect: "internal", describe: "pause a scheduled campaign: it goes back to a draft and its send is cancelled", noUndo: true,
      example: { say: "pause that campaign" },
    },
  },
  apply: async (biz, id, op, patch) => {
    const c = ((await getCampaignsByBusinessId(biz)) as Array<Record<string, unknown> & { id: number; title: string | null; status: string; scheduledFor?: Date | null; sentAt?: Date | null; campaignType?: string }>)
      .find((x) => x.id === id);
    if (!c) throw new Error("That campaign is gone.");
    // Its words and its subject are read with the row, so a change to either says what it was (it said "nothing").
    const row = (x: typeof c): RecordRow => ({ id: x.id, label: x.title ?? `campaign ${x.id}`, fields: { name: x.title, campaignType: x.campaignType, status: x.status, scheduledFor: x.scheduledFor, words: x.content ?? null, subject: campaignSubject(x.content as string | null) } });
    const before = row(c);
    const sent = c.status === "sent" || !!c.sentAt;
    if (op === "pause") {
      if (sent) {
        return { before, after: before, wrote: false, changed: [], said: `**${before.label}** already went out${c.sentAt ? ` on ${new Date(c.sentAt).toDateString()}` : ""}. A sent campaign cannot be called back; nothing was changed.\n\n${forClaude("resend_to_non_openers sends the most recent sent campaign again, only to the people who did not open it.")}` };
      }
      if (c.status !== "scheduled") {
        return { before, after: before, wrote: false, changed: [], said: `**${before.label}** is not scheduled to send, so there is nothing to pause. It stays a ${c.status}.` };
      }
      // THE CAMPAIGN FIRST, THEN ITS STEP (the build lane's sweep of 10-10, its fifth; the desk's order). The step was
      // found by a softened read and removed with its failure swallowed, and he was told it was paused whatever
      // happened. The campaign is a draft again BEFORE anything else: the scheduled step asks the campaign's own
      // status at the moment of sending and sends nothing for one that is no longer scheduled (routers.ts
      // runDueScheduledActions). Then its step is read strictly and removed, and a step that could not be read
      // or removed is SAID: it stays on his list and, at its time, sends nothing and says so.
      const paused = await pauseCampaign(biz, id);
      if (!paused.ok) {
        if (paused.unmet) return { before, after: before, wrote: false, changed: [], said: paused.refused };
        throw new Error(paused.refused);
      }
      let stepLeft = "";
      try {
        const due = ((await getTasksByBusiness(biz)) as Array<{ id: number; status: string; scheduledCampaignId?: number | null }>)
          .filter((t) => t.status !== "done" && t.scheduledCampaignId === id);
        const kept: number[] = [];
        for (const t of due) await removeTask(biz, t.id).catch((e: unknown) => { kept.push(t.id); console.error(`[campaign pause] biz=${biz}: step ${t.id} could not be taken off: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); });
        // say-ok: what the scheduled step itself will say, not words for him
        if (kept.length) stepLeft = " Its scheduled step could not be taken off your list just now: when its time comes it will send nothing and say so.";
      } catch {
        // say-ok: what the scheduled step itself will say, not words for him
        stepLeft = " I could not read your list to take its scheduled step off: if it is still there when its time comes, it will send nothing and say so.";
      }
      const after = { ...before, fields: { ...before.fields, status: "draft", scheduledFor: null } };
      return { before, after, changed: [{ field: "status", before: "scheduled", after: "draft" }], said:
        `Paused. **${before.label}** is a draft again${c.scheduledFor ? `; its send on ${new Date(c.scheduledFor).toDateString()} is cancelled` : ""}. Nothing was sent.${stepLeft}\n\n${forClaude(`campaign #${id} is a draft again; send_campaign with campaignId ${id} sends it on his yes, and schedule_action sets a new time.`)}` };
    }
    if (op === "edit") {
      if (sent) return { before, after: before, wrote: false, changed: [], said: `**${before.label}** already went out, so its words cannot change. Nothing was changed.` };
      const data: { title?: string; content?: string } = {};
      if (typeof patch.name === "string") data.title = patch.name;
      if (typeof patch.words === "string") data.content = patch.words;
      // THE SUBJECT HE CHANGED IS THE SUBJECT THAT GOES (the desk, 10-10): put in place of the first line of the
      // words, over new words when the same call gives them. Its name on his lists is not touched by it.
      const subject = typeof patch.subject === "string" ? patch.subject.trim() : "";
      if (subject) data.content = withCampaignSubject(data.content ?? (c.content as string | null), subject);
      const w = await editCampaign(biz, id, { name: data.title, words: data.content });
      if (!w.ok) {
        if (w.unmet) return { before, after: before, wrote: false, changed: [], said: w.refused };
        throw new Error(w.refused);
      }
      const after = row({ ...c, ...(data.title ? { title: data.title } : {}), ...(data.content != null ? { content: data.content } : {}) });
      const changed = Object.keys(patch).filter((f) => f === "name" || f === "words" || (f === "subject" && !!subject))
        .map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") }));
      return { before, after, changed, ...(subject ? { note: `That is the line the email goes out under. Its name on your lists is still "${after.label}".` } : {}) };
    }
    throw new Error(`A campaign can't be changed by ${op}.`);
  },
  read: async (biz, ids) => ((await getCampaignsByBusinessId(biz)) as Array<Record<string, unknown> & { id: number; title: string | null }>)
    .filter(pick(ids))
    .map((c): RecordRow => ({ id: c.id, label: c.title ?? `campaign ${c.id}`, fields: { name: c.title, campaignType: c.campaignType, status: c.status, scheduledFor: c.scheduledFor, words: (c.content as string | null) ?? null, subject: campaignSubject(c.content as string | null) } })),
  query: {
    facts: async (biz) => {
      // Who a campaign held for his yes goes to, as the hold reads it (campaignHold.ts heldAudiences; night #12).
      const goesTo = await (await import("../campaignHold")).heldAudiences(biz);
      return ((await getCampaignsByBusinessId(biz)) as Array<Record<string, unknown>>)
        .map((c): Fact => ({ id: c.id as number, label: (c.title as string | null) ?? `campaign ${c.id}`, sentAt: c.sentAt as Date | null, createdAt: c.createdAt as Date, status: c.status as string, campaignType: c.campaignType as string, content: (c.content as string | null) ?? null,
          // What went, on each row, figures first (was list_campaigns): how many it went to, failed, left out for having opted out.
          sentCount: (c.sentCount as number | null) ?? null, failedCount: (c.failedCount as number | null) || null, leftOutCount: (c.leftOutCount as number | null) || null,
          scheduledFor: (c.scheduledFor as Date | null) ?? null,
          ...(goesTo.get(c.id as number) ? { goesTo: goesTo.get(c.id as number)! } : {}) }));
    },
    shows: [{ field: "sentCount", says: "sent to" }, { field: "failedCount", says: "failed" }, { field: "leftOutCount", says: "left out, opted out" }, { field: "scheduledFor", says: "goes", date: true }],
    // Who opened a sent email is known only while the provider's events reach us (Bug 370).
    note: (shown) => !opensTracked() && shown.some((f) => f.campaignType === "email" && (f.status === "sent" || f.sentAt != null))
      ? `${NOT_TRACKED} So who opened it, or who did not, cannot be told yet.` : null,
    dimensions: {
      status: { describe: "status", field: "status", says: "before" },
      type: { describe: "channel", field: "campaignType", says: "before" },
    },
    time: {
      sent: { describe: "send date", field: "sentAt" },
      created: { describe: "date written", field: "createdAt" },
    },
    // "I want to see the content for each mail" (Summit, 09-30): the list had titles only.
    body: { describe: "the email or text as written", field: "content" },
  },
  // A campaign he took away is left out of every list and count unless its status is asked (was list_campaigns).
  hiddenUnlessAsked: { hide: [{ fact: "status", in: ["withdrawn"] }], unless: ["status"], said: "he took away (withdrawn)" },
};

// His own photos and videos (New feature 23): server/records/media.ts. His partners (New feature 20): server/records/partners.ts.
/** The horizontal contracts' door entries (G3.13; G3.15 his notes, photos and videos, partners and documents): each the contract's own kind, with its rules over it. Every kind is a contract's. */
/** His pages' door: what is hosted and what each page says (was content_status): entities/horizontal/pageViews.ts. */
/** Where a website or a page opens, for the panel (tracker 21-25 T4), by its own links (siteLinks.ts) and its typed state: live, its
 *  live address; not live, its private draft. Each said as that state; one never stands in for the other. Neither: not listed. */
const openBySiteLinks = (kind: "website" | "page"): NonNullable<DoorOverlay["openOf"]> => async (biz, ids) => {
  const { linksOf } = await import("../siteLinks");
  const out = new Map<number, { look: null; open: string; state: "live" | "draft" }>();
  for (const id of ids) {
    const l = await linksOf(biz, kind, id);
    if (l.live != null) out.set(id, { look: null, open: l.live, state: "live" });
    else if (l.draft != null) out.set(id, { look: null, open: l.draft, state: "draft" });
  }
  return out;
};
const pageDoor: DoorOverlay = { entities: [PAGE.name], views: PAGE_VIEWS, madeBy: { by: "tool", tool: "build_review_wall" }, effect: "outside", openOf: openBySiteLinks("page") };

/**
 * THE HORIZONTAL RECORD TOOLS REBUILT ON THE DESCRIPTIONS (10-18): his Game Plan (playOps.ts), his business profile with its
 * book-wide views (businessOps.ts, businessViews.ts), his team (records/team.ts, its one door), loyalty cards (loyaltyOps.ts), what he asked
 * for (featureRequestOps.ts), his events (eventViews.ts), and the hosted things' views (pageViews.ts).
 */
export { noteDoor };
/** HIS OFFERS (step 2): made by change_record from his words; its days ISO with their offset, in his zone. */
const offerDoor: DoorOverlay = {
  entities: ["offer"],
  // Quoted to his customers while it is live (the website assistant, his campaigns and pages): a change to it reaches them.
  effect: "outside",
  create: "make a promotional offer he announces: title, value, description, audience (all, new, lapsed, vip, loyalty), startsAt and endsAt (ISO with his zone's offset, the end of the last day he named), status (active when it is live now)",
};

/**
 * THE RECORDS THAT REACH OUTSIDE BY THEMSELVES (shared/gatedActions.ts, the owner's policy of 10-23): what the public reads or what
 * goes out on its own, so a correction or a removal of one waits for his yes. His website as it is hosted; a review's reply as it
 * would go on the review site; a sequence, its touches and who is on it (each touch goes by itself); an ad plan (its ads run and
 * spend); a joint offer (the message both send). His page, offer and post are on their own doors above.
 */
/** How each outside kind's records are made (2.10 part A; makers-wave234.tsv), on its one door entry here. */
const OUTSIDE_MADE_BY: Record<string, MadeBy> = {
  website: { by: "none", why: "the business's own row, made at sign-up" },
  reviewReply: { by: "tool", tool: "draft_review_response" },
  sequence: { by: "tool", tool: "create_sequence" },
  sequence_step: { by: "tool", tool: "create_sequence" },
  sequence_enrolment: { by: "tool", tool: "enrol_sequence" },
  ad_plan: { by: "tool", tool: "create_ad_plan" },
  joint_offer: { by: "tool", tool: "record_partner_deal" },
};
const outsideDoors: DoorOverlay[] = ["website", "reviewReply", "sequence", "sequence_step", "sequence_enrolment", "ad_plan", "joint_offer"]
  .map((name) => ({ entities: [name], effect: "outside" as const, madeBy: OUTSIDE_MADE_BY[name], ...(name === "website" ? { openOf: openBySiteLinks("website") } : {}) }));

/**
 * HOW THE RECORDS OF HORIZONTAL KINDS WITH NO OP OF THEIR OWN ARE MADE (2.10 part A, waves 2-4; plan-1103/impact-2.10/makers-wave234.tsv, each
 * traced to its write): a door entry that declares that alone, for a kind with no other rule over its generated door.
 */
const MADE_BY_DOORS: DoorOverlay[] = [
  { entities: [REVIEW.name], madeBy: { by: "none", why: "the Google profile's sync (every six hours, or its Sync button)" } },
  { entities: [REVIEW_REQUEST.name], madeBy: { by: "tool", tool: "act" } },
  { entities: [SEGMENT.name], madeBy: { by: "tool", tool: "refresh_customer_segments" } },
  { entities: [VOCABULARY_WORD.name], madeBy: { by: "none", why: "written by the record store itself when a record brings a new word (store.ts keepWords)" } },
];

/** 2.10 A: a call is made only by the phone line's webhook (twilio.ts:141 -> db.ts:1554 CALL_LOG_STORE.add), never from the chat. */
const callDoor: DoorOverlay = { entities: [CALL_LOG.name], madeBy: { by: "none", why: "made by the phone line when a call comes in (the Twilio webhook)" } };

export const HORIZONTAL_DOORS: DoorOverlay[] = [callDoor, ...MADE_BY_DOORS, contactDoor, taskDoor, appointmentDoor, campaignDoor, noteDoor, mediaDoor, partnerDoor, documentDoor,
  teamMemberDoor, playDoor, businessDoor, loyaltyDoor, featureRequestDoor, eventDoor, pageDoor, socialPostDoor, livePageDoor, offerDoor, draftDoor,
  ...outsideDoors];

/**
 * "UNDO" OF AN APPOINTMENT'S CHANGE IS ITS OWN DOOR'S (G3.6; store.ts registerDomainUndo): a move is put back by moving it
 * back (what waits for his yes withdrawn and held again for the time it was, the showing with it), a cancel by restoring it
 * (its confirmation held again when the customer was never told), a status by setting it back, each written by the store as
 * the undo of that change. A message that went cannot be called back; a booking is cancelled, never taken back.
 */
const appointmentUndo = (said: (label: string, note: string) => string) => (applied: Awaited<ReturnType<NonNullable<RecordKind["apply"]>>>) =>
  ({ said: said(applied.after.label, applied.note ? ` ${applied.note}` : ""), undone: true });
registerDomainUndo("appointment_facts", ["reschedule"], async (biz, change) => {
  const was = change.before.startsAt;
  if (was == null) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  const tz = ((await getBusinessById(biz)) as { timezone?: string | null } | null)?.timezone ?? undefined;
  return appointmentUndo((label, note) => `Undone. **${label}**: back to ${whenLabel(new Date(String(was)), safeZone(tz))}.${note}`)(
    await appointmentDoor.apply!(biz, change.recordId, MOVE_BACK, { startsAt: String(was) }, { turnId: `undo-${change.id}`, reason: "undo", idempotencyKey: `undo-${change.id}`, actor: "owner" }));
});
registerDomainUndo("appointment_facts", ["cancel", "restore", "status", "approve", "showing"], async (biz, change) => {
  const was = change.before.status;
  // The status it was, one of the contract's own (typed, never read from words).
  const back = APPOINTMENT_STATUSES.find((x) => x === was);
  if (!back) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  // Put back through the one status door: what waits for his yes withdrawn or held again, the showing with it.
  const [row] = await appointmentDoor.read!(biz, [change.recordId]);
  const { note } = await markAppointment(biz, change.recordId, back, change.after.status === "cancelled" ? "restore" : back === "cancelled" ? "cancel" : "status", "the change was undone.");
  return { said: `Undone. **${row?.label ?? `appointment ${change.recordId}`}**: status back to ${back.replace("_", " ")}.${note ? ` ${note}` : ""}`, undone: true };
});
registerDomainUndo("appointment_facts", ["remind", "confirm", "ladder", "sent"], async () =>
  ({ said: "That one cannot be undone from chat (a message that went out cannot be called back). Nothing was changed.", undone: false }));
registerDomainUndo("appointment_facts", ["book"], async () =>
  ({ said: "A booking is not taken back from chat; it can be cancelled instead. Nothing was changed.", undone: false }));
