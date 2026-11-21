/**
 * OUTREACH: FIND NEW PEOPLE, WRITE TO EACH ONE, SEND ON HIS YES (New feature 91; the owner's spec,
 * ~/Downloads/SPEC-outreach-and-texting.md part 1, said yes 10-04 with 10 people per outreach).
 *
 * For every business. "Look up VC firms in the Bay Area that invest in real estate software, find
 * their point of contact, and send them an email describing Cram":
 *
 *   outreach        Apollo (server/apollo.ts) is asked for people in the role he named at the
 *                   kind of company he named, one person a company; each person's work email is
 *                   asked for, and only an email Apollo has checked is kept. Anyone already in his
 *                   contacts, written to by an earlier outreach, or unsubscribed is left out. At
 *                   most 10 people an outreach. Claude writes the email from his words and what the
 *                   business is; {first_name} and {company} are filled in for each person. Kept as
 *                   one task row ("Outreach: ...") with its values in typed columns and each person a
 *                   row of outreachPeople (step 6, 10-19). Nothing is sent.
 *   outreach again  with its outreachId: a person dropped, or the subject or words changed.
 *   send_outreach   held for his yes like every send (band 3). One email a person, under his
 *                   business name, replies to his own email, ending with his signature, his
 *                   business's postal address and a one-click link to stop emails (and the
 *                   List-Unsubscribe header). No postal address in Settings: nothing goes. Each
 *                   person written to is added to his contacts (source "outreach"), so a stop
 *                   reaches his campaigns too.
 *
 * No trade's words here (shared code).
 */
import { createHmac } from "node:crypto";
import { customers, outreachPeople, type Task } from "../drizzle/schema";
import { getBusinessById, getCustomersByBusinessId, getDb, getTasksOfKind, getUserById } from "./db";
import { completeTask, createTask, writeTask } from "./taskStore";
import { addContact, changeContact } from "./contacts";
import { ENV } from "./_core/env";
import { apollo, type ApolloPerson } from "./apollo";
import { registerHoldNote, registerHoldRefusal } from "./holdNotes";
import { forClaude } from "./whichOne";
import { isDuplicateRow } from "./_core/dbError";
import { optionalRead } from "./notRead";
import { inOneTransaction } from "./tenant";

export const OUTREACH_PREFIX = "Outreach: ";
export const PER_OUTREACH = 10;

type Status = "drafted" | "sent" | "failed" | "dropped" | "stopped";
export type OutreachPerson = { n: number; name: string; firstName: string; title: string | null; company: string; website: string | null; linkedin: string | null; email: string; status: Status; why?: string };
export type Outreach = { kind: string; place: string | null; role: string | null; subject: string; body: string; people: OutreachPerson[]; at: number };
type Biz = { id: number; name: string };

// ── Pure ───────────────────────────────────────────────────────────────────────

/** The email for one person: his words with their first name and company filled in. Pure. */
export function fillFor(text: string, p: Pick<OutreachPerson, "firstName" | "company">): string {
  return text.replace(/\{first_name\}/gi, p.firstName).replace(/\{company\}/gi, p.company); // parse-only: our own {first_name} template placeholders
}

/** What still waits to be filled, a placeholder that is not ours: such an email does not go. Pure. */
export const unfilled = (text: string): boolean => /\{[a-z_]+\}/i.test(text); // parse-only: our own {placeholder} template syntax

/** The token in a stop link: the business, the address, and our signature over both. Pure but for the secret. */
export function stopToken(businessId: number, email: string): string {
  const e = Buffer.from(email.toLowerCase()).toString("base64url");
  const sig = createHmac("sha256", `stop:${ENV.jwtSecret}`).update(`${businessId}:${email.toLowerCase()}`).digest("base64url").slice(0, 22);
  return `${businessId}.${e}.${sig}`;
}

export function readStopToken(token: string): { businessId: number; email: string } | null {
  const [b, e, sig] = String(token ?? "").split(".");
  const businessId = Number(b);
  if (!Number.isInteger(businessId) || !e || !sig) return null;
  let email = "";
  try { email = Buffer.from(e, "base64url").toString("utf8"); } catch { return null; }
  return stopToken(businessId, email) === token ? { businessId, email } : null;
}

export const stopUrl = (businessId: number, email: string): string => `${ENV.appUrl.replace(/\/+$/, "")}/u/${stopToken(businessId, email)}`; // parse-only: URL syntax

/** The lines every outreach email ends with. Pure. */
export function footer(o: { signature: string; business: string; address: string; stop: string }): string {
  return [o.signature, "", `${o.business}, ${o.address}`, `To stop emails from ${o.business}: ${o.stop}`].join("\n");
}

/** The people found, as he reads them before Send. Pure. */
export function previewLines(o: Outreach): string[] {
  const live = o.people.filter((p) => p.status === "drafted");
  return live.flatMap((p) => [
    `${p.n}. ${p.name}${p.title ? `, ${p.title}` : ""}, ${p.company}${p.website ? ` (${p.website})` : ""}: ${p.email}`,
    `   Subject: ${fillFor(o.subject, p)}`,
    ...fillFor(o.body, p).split("\n").map((l) => `   ${l}`),
  ]);
}

// ── The record ─────────────────────────────────────────────────────────────────

/** An outreach's own values as its task's typed columns (step 6, 10-19). Pure. */
function outreachValues(o: Outreach) {
  return { outreachKind: o.kind, outreachPlace: o.place, outreachRole: o.role, outreachSubject: o.subject, outreachBody: o.body, outreachAt: new Date(o.at) };
}

/** An outreach read back from its task's typed columns and its people's rows, or null for a row that is none. Pure. */
function readOutreach(t: Task, people: OutreachPerson[]): (Outreach & { taskId: number; taskStatus: string }) | null {
  if (t.recordKind !== "outreach" || !t.outreachKind) return null;
  return {
    kind: t.outreachKind, place: t.outreachPlace, role: t.outreachRole, subject: t.outreachSubject ?? "", body: t.outreachBody ?? "",
    people, at: t.outreachAt ? t.outreachAt.getTime() : 0, taskId: t.id, taskStatus: t.status,
  };
}

/** The people of these outreaches, each outreach's in its order. Throws when unread. */
async function peopleOf(businessId: number, taskIds: number[]): Promise<Map<number, OutreachPerson[]>> {
  const out = new Map<number, OutreachPerson[]>();
  if (!taskIds.length) return out;
  // Through the person row's own store (2.10 B, tasks), each outreach's in its order.
  const { rowsOf } = await import("./entities/store");
  const { OUTREACH_PERSON } = await import("./entities/horizontal/task");
  const rows = (await rowsOf<typeof outreachPeople.$inferSelect>(OUTREACH_PERSON, businessId, { taskId: taskIds })).sort((a, b) => a.taskId - b.taskId || a.position - b.position);
  for (const r of rows) {
    const list = out.get(r.taskId) ?? [];
    list.push({ n: r.n, name: r.name, firstName: r.firstName, title: r.title, company: r.company, website: r.website, linkedin: r.linkedin, email: r.email, status: r.status as Status, ...(r.why ? { why: r.why } : {}) });
    out.set(r.taskId, list);
  }
  return out;
}

export async function outreachesOf(businessId: number) {
  // A failed read throws: never "there is no outreach #N", and never a person drafted again.
  const rows = await getTasksOfKind(businessId, "outreach");
  const people = await peopleOf(businessId, rows.map((t) => t.id));
  return rows.map((t) => readOutreach(t, people.get(t.id) ?? [])).filter((o): o is NonNullable<ReturnType<typeof readOutreach>> => !!o);
}

/**
 * Each person as a row of the outreach's own, through its store's put (R3, 2.10 B): written over the same place, so a person is
 * never twice; each made or changed with its line on the record of changes. A refused person throws: nothing is half kept.
 */
async function writePeople(businessId: number, taskId: number, people: OutreachPerson[]): Promise<void> {
  const { storeOf } = await import("./entities/store");
  const { OUTREACH_PERSON } = await import("./entities/horizontal/task");
  const store = storeOf(OUTREACH_PERSON);
  for (let position = 0; position < people.length; position++) {
    const p = people[position];
    const w = await store.put(businessId, { taskId, position, n: p.n, name: p.name, firstName: p.firstName, title: p.title, company: p.company, website: p.website, linkedin: p.linkedin, email: p.email, status: p.status, why: p.why ?? null });
    if (!w.ok) throw new Error(`outreach #${taskId}'s person ${p.n} was not kept: ${w.refused}`);
  }
}

/**
 * The outreach kept on its task and its people's rows, in one transaction (work in progress, through the task's store).
 * Sent: the task is done by the one door, with who was sent to, as one change and its Done line (ONE DONE LOG). Throws
 * when it is not on file.
 */
async function save(businessId: number, taskId: number, o: Outreach, sent?: "sent"): Promise<void> {
  await inOneTransaction(businessId, async () => {
    if (sent) {
      if (!(await completeTask(businessId, taskId, "crew", { trade: true, facts: outreachValues(o) }))) throw new Error(`outreach #${taskId} is not on file`);
    } else if (!(await writeTask(businessId, taskId, outreachValues(o), { op: "record" }))) throw new Error(`outreach #${taskId} is not on file`);
    await writePeople(businessId, taskId, o.people);
  });
}

const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+$/g, "").trim() : ""); // parse-only: whitespace and line breaks

// ── outreach ───────────────────────────────────────────────────────────────────

export async function execOutreach(biz: Biz, args: Record<string, unknown>): Promise<string> {
  const subject = text(args.subject);
  const body = text(args.body);
  const drop = (Array.isArray(args.drop) ? args.drop : []).map((x) => Number(String(x).replace(/^#/, ""))).filter(Number.isInteger); // parse-only: our own #id
  const id = Number(String(args.outreachId ?? "").replace(/^#/, "")); // parse-only: our own #id

  // Changing one already found: a person dropped, the words rewritten. Nothing is looked up again.
  if (Number.isInteger(id) && id > 0) {
    const o = (await outreachesOf(biz.id)).find((x) => x.taskId === id);
    if (!o) return `There is no outreach #${id}. Nothing was changed.`;
    if (o.taskStatus === "done") return "That outreach has been sent; it cannot be changed. Start a new one for anyone else.";
    for (const p of o.people) if (drop.includes(p.n) && p.status === "drafted") p.status = "dropped"; // parse-only: membership in a typed list, our own keys or ids
    if (subject) o.subject = subject;
    if (body) o.body = body;
    if (unfilled(fillFor(o.body, { firstName: "x", company: "x" }))) return "The email has a blank in braces other than {first_name} and {company}: write it out. Nothing was changed.";
    const { taskId, taskStatus, ...kept } = o;
    void taskStatus;
    await save(biz.id, taskId, kept);
    return [`Outreach #${taskId}, as it stands now (nothing has been sent):`, ...previewLines(kept), "", sendLine(taskId)].join("\n");
  }

  const kind = text(args.kind);
  if (!kind) return `Nothing was looked up: no kind of company was passed.\n\n${forClaude("outreach takes kind, the companies he names (for example: VC firms that invest in real estate software).")}`;
  if (!subject || !body) return "Write the email's subject and words (with {first_name} and {company} where each person's go), then call outreach again. Nothing was looked up.";
  if (unfilled(fillFor(body, { firstName: "x", company: "x" }))) return "The email has a blank in braces other than {first_name} and {company}: write it out. Nothing was looked up.";
  const service = apollo();
  if (!service) return "Finding new people is not set up on our side yet, so nothing was looked up. Our team has the step to turn it on.";

  const count = Math.max(1, Number(args.count) || PER_OUTREACH);
  const place = text(args.place) || null;
  const role = text(args.role) || null;
  // Who is not new: his contacts, anyone an earlier outreach wrote to or found, anyone who said stop.
  const known = new Set<string>([
    ...((await getCustomersByBusinessId(biz.id)) as Array<{ email?: string | null }>).map((c) => (c.email ?? "").toLowerCase()).filter(Boolean),
    ...(await outreachesOf(biz.id)).flatMap((o) => o.people.map((p) => p.email.toLowerCase())),
  ]);

  let found: ApolloPerson[];
  try {
    found = await service.searchPeople({ titles: role ? [role] : ["owner", "founder", "partner", "managing director", "ceo"], keywords: kind, places: place ? [place] : [], perPage: count * 3 });
  } catch (e) {
    console.error(`[outreach] biz=${biz.id} Apollo search failed:`, (e as Error)?.message);
    return "The search for people could not be run just now. Nothing was looked up; ask again in a moment.";
  }
  // One person a company, in the order Apollo ranked them.
  const seenCompany = new Set<string>();
  const oneEach = found.filter((p) => { const k = p.company.name.toLowerCase(); if (seenCompany.has(k)) return false; seenCompany.add(k); return true; });

  const people: OutreachPerson[] = [];
  let noEmail = 0;
  let notNew = 0;
  let notLooked = 0;
  // Each email revealed uses an Apollo credit: asked for, at most, the count and five more.
  for (const p of oneEach.slice(0, count + 5)) {
    if (people.length >= count) break;
    const e = await service.workEmail(p.id).catch((err) => optionalRead("a work email from Apollo", err));
    if (!e) { notLooked++; continue; }
    if (!e.email || !e.checked) { noEmail++; continue; }
    if (known.has(e.email.toLowerCase())) { notNew++; continue; }
    known.add(e.email.toLowerCase());
    people.push({ n: people.length + 1, name: p.name, firstName: p.firstName, title: p.title, company: p.company.name, website: p.company.website, linkedin: p.linkedin, email: e.email, status: "drafted" });
  }
  if (!people.length) {
    return `No new person with a checked work email was found for "${kind}"${place ? ` in ${place}` : ""}${noEmail ? ` (${noEmail} had no checked email)` : ""}${notLooked ? ` (${notLooked} could not be looked up just now)` : ""}${notNew ? ` (${notNew} are already in your contacts or were written to before)` : ""}. Nothing was drafted. Try another kind of company, place or role.`;
  }
  const o: Outreach = { kind, place, role, subject, body, people, at: Date.now() };
  const row = await inOneTransaction(biz.id, async () => {
    const made = await createTask(biz.id, {
      title: `${OUTREACH_PREFIX}${kind}${place ? `, ${place}` : ""}`.slice(0, 512),
      description: `${people.length} new people to write to, found by Apollo. Nothing is sent until the owner says send.`,
      status: "pending", priority: null, platform: null, assignedTo: null, recordKind: "outreach", ...outreachValues(o),
    });
    await writePeople(biz.id, made.id, people);
    return made;
  }).catch((e: unknown) => { console.error(`[outreach] biz=${biz.id}: the outreach could not be kept: ${(e as Error)?.message}`); return null; });
  if (!row?.id) return "I found the people but could not keep the outreach just now, so nothing was drafted. Ask again in a moment.";
  let full: { address?: string | null } | null = null;
  let addressUnread = false;
  try { full = (await getBusinessById(biz.id)) as { address?: string | null } | null; } catch (e) {
    console.error(`[outreach] biz=${biz.id}: the business address could not be read: ${(e as Error)?.message}`);
    addressUnread = true;
  }
  return [
    `Outreach #${row.id}: ${people.length} new ${people.length === 1 ? "person" : "people"} at ${people.length === 1 ? "one company" : `${people.length} companies`} for "${kind}"${place ? ` in ${place}` : ""}, found by Apollo, each with a checked work email.${noEmail ? ` ${noEmail} more had no checked email and were left out.` : ""}${notLooked ? ` ${notLooked} more could not be looked up just now and were left out.` : ""}${notNew ? ` ${notNew} are already in your contacts or were written to before, and were left out.` : ""}`,
    "",
    ...previewLines(o),
    "",
    "Each email ends with your signature, your business's address and a line to stop emails from you.",
    ...(addressUnread ? ["Whether your business's postal address is in Settings could not be read just now; every outreach email must carry it."]
      : full?.address?.trim() ? [] : ["Your business's postal address is not in Settings: every outreach email must carry it, so add it before you send."]),
    sendLine(row.id),
  ].join("\n");
}

const sendLine = (id: number) => `Nothing has been sent. Say send and they go (send_outreach with outreachId ${id}); or drop someone by number, or change the words.`;

// ── send_outreach ──────────────────────────────────────────────────────────────

export async function execSendOutreach(biz: Biz, args: Record<string, unknown>, approval: import("./sendDoor").SendApproval): Promise<{ text: string; sent: number }> {
  const id = Number(String(args.outreachId ?? "").replace(/^#/, "")); // parse-only: our own #id
  const o = (await outreachesOf(biz.id)).find((x) => x.taskId === id);
  if (!o) return { text: `There is no outreach #${String(args.outreachId ?? "")}. Nothing was sent.`, sent: 0 };
  if (o.taskStatus === "done") return { text: "That outreach was already sent. Nothing was sent again.", sent: 0 };
  // The address, name and signature every email carries: unread, nothing is sent (never sent without them).
  let full: { name?: string; email?: string | null; address?: string | null; phone?: string | null; website?: string | null; userId?: number } | null;
  let owner: { name?: string | null } | null;
  try {
    full = (await getBusinessById(biz.id)) as typeof full;
    owner = full?.userId ? ((await getUserById(full.userId)) as { name?: string | null } | null) : null;
  } catch (e) {
    console.error(`[outreach] biz=${biz.id} outreach #${id}: the business details or signature could not be read, so NOTHING WAS SENT: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { text: "Nothing was sent: your business details for the signature and address could not be read just now. Send it again in a moment.", sent: 0 };
  }
  const address = (full?.address ?? "").trim();
  if (!address) return { text: "Your business's postal address is not in Settings, and every outreach email must carry it. Nothing was sent: add it in Settings, then say send again.", sent: 0 };
  const name = full?.name ?? biz.name;
  const signature = [owner?.name?.trim(), name, full?.phone?.trim(), full?.website?.trim()].filter(Boolean).join("\n");
  const replyTo = (full?.email ?? "").trim() || undefined;
  // Every email goes by the one door (sendDoor.ts sendToContacts, DECISIONS 1di): his yes, who it is signed as (L133) and
  // who has asked not to be written to (optOuts.ts, removed contacts included; a failed read sends nothing) are read there.
  const { sendToContacts } = await import("./sendDoor");
  let sent = 0;
  const failed: string[] = [];
  const notKept: string[] = [];
  for (const p of o.people.filter((x) => x.status === "drafted")) {
    const stop = stopUrl(biz.id, p.email);
    const words = fillFor(o.body, p);
    if (unfilled(words)) { p.status = "failed"; p.why = "a blank was left in the words"; failed.push(p.name); continue; }
    const r = await sendToContacts({ ...biz, name }, {
      approval, channel: "email", to: [{ to: p.email, name: p.name }],
      compose: { subject: fillFor(o.subject, p), text: () => `${words}\n\n${footer({ signature, business: name, address, stop })}`, plain: true },
      ...(replyTo ? { replyTo } : {}),
      headers: { "List-Unsubscribe": `<${stop}>${replyTo ? `, <mailto:${replyTo}?subject=unsubscribe>` : ""}`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    // Refused before anything went (his yes, who it is signed as, or who has opted out could not be read): nothing more goes.
    if (r.refused && !r.leftOut) return { text: r.refused, sent };
    if (r.leftOut) { p.status = "stopped"; continue; }
    if (!r.sent) { p.status = "failed"; p.why = "the email could not be sent"; failed.push(p.name); continue; }
    p.status = "sent";
    sent++;
    // In his contacts from now on: who was written to, and where a stop is kept.
    // A contact already on file is the dedupe; any other failure is said, never "they are in your contacts".
    await addContact(biz.id, { name: p.name, email: p.email.toLowerCase(), tags: ["Outreach"], notes: `${p.title ? `${p.title}, ` : ""}${p.company}. Found for "${o.kind}".` }, { source: "outreach" }).catch((e: unknown) => {
      if (isDuplicateRow(e)) return;
      console.error(`[outreach] biz=${biz.id} outreach #${id}: ${p.name} could not be added to his contacts: ${(e as Error)?.message}`);
      notKept.push(p.name);
    });
  }
  const { taskId, taskStatus, ...kept } = o;
  void taskStatus;
  // Who was sent to is kept on the outreach: when that cannot be written, he is told not to send it again.
  const marked = await save(biz.id, taskId, kept, "sent").then(() => true, (e: unknown) => {
    console.error(`[outreach] biz=${biz.id} outreach #${taskId}: it could not be marked sent: ${(e as Error)?.message}`);
    return false;
  });
  const stoppedN = o.people.filter((p) => p.status === "stopped").length;
  return {
    text: [
      sent ? `Sent ${sent} email${sent === 1 ? "" : "s"}, one to each person, from ${name}, with replies to ${replyTo ?? "your business email"}.` : "No email was sent.",
      ...(failed.length ? [`Not sent: ${failed.join(", ")}.`] : []),
      ...(stoppedN ? [`${stoppedN} had asked not to be emailed, and were not.`] : []),
      ...(sent && notKept.length < sent ? [`${notKept.length ? "The rest are" : "They are"} in your contacts now, tagged Outreach. Replies come straight to your email${replyTo ? ` (${replyTo})` : ""}.`] : []),
      ...(notKept.length ? [`Could not be added to your contacts just now: ${notKept.join(", ")}.`] : []),
      ...(marked ? [] : ["This outreach could not be marked as sent just now, so do not send it again: the people above would get it twice."]),
    ].join(" "),
    sent,
  };
}

/**
 * WHAT A HELD SEND SAYS, IN WORDS (the h2e round, 10-04). With no note the held line was its
 * arguments, "Send outreach. outreachId: 2.", a record number he should never read. Now: who it
 * reaches, how many, and the subject; or why it cannot go. Whole, so no argument is listed beside it.
 */
export async function outreachHoldNote(businessId: number, args: Record<string, unknown>): Promise<string> {
  const id = Number(String(args.outreachId ?? "").replace(/^#/, "")); // parse-only: our own #id
  const o = (await outreachesOf(businessId)).find((x) => x.taskId === id);
  if (!o) return "This outreach is not on file, so nothing can go.";
  if (o.taskStatus === "done") return "This outreach was already sent; nothing goes again.";
  const n = o.people.filter((p) => p.status === "drafted").length;
  // A failed read throws: never "it cannot go until your postal address is in Settings" when it may be there.
  const full = (await getBusinessById(businessId)) as { address?: string | null } | null;
  return `Emails to ${n} new ${n === 1 ? "person" : "people"} found for "${o.kind}"${o.place ? ` in ${o.place}` : ""}, one each, subject "${o.subject}"`
    + `${full?.address?.trim() ? "" : ". It cannot go until your business's postal address is in Settings"}`;
}
registerHoldNote("send_outreach", (businessId, args) => outreachHoldNote(businessId, args), { whole: true });
/**
 * AN OUTREACH THAT CANNOT GO IS REFUSED, NEVER HELD (the desk, 10-10): one not on file, one already sent, and
 * one with no postal address in Settings were each held with that said in the hold's note, so his yes could
 * only have been refused. The reason, or null when it can go.
 */
export async function outreachCannotGo(businessId: number, args: Record<string, unknown>): Promise<string | null> {
  const id = Number(String(args.outreachId ?? "").replace(/^#/, "")); // parse-only: our own #id
  const o = (await outreachesOf(businessId)).find((x) => x.taskId === id);
  if (!o) return "This outreach is not on file, so nothing can go. Nothing is held for your yes.";
  if (o.taskStatus === "done") return "This outreach was already sent; nothing goes again. Nothing is held for your yes.";
  let full: { address?: string | null } | null;
  try { full = (await getBusinessById(businessId)) as { address?: string | null } | null; } catch (e) {
    console.error(`[outreach] biz=${businessId}: the business address could not be read for a held send: ${(e as Error)?.message}`);
    return "This outreach cannot go just now: whether your business's postal address is in Settings could not be read. Nothing is held for your yes and nothing was sent.";
  }
  return full?.address?.trim() ? null : "This outreach cannot go until your business's postal address is in Settings: every such email must carry it. Nothing is held for your yes and nothing was sent.";
}
registerHoldRefusal("send_outreach", outreachCannotGo);

// ── The stop link ──────────────────────────────────────────────────────────────

/** Someone's stop: they are not emailed by this business again (their contact row says so). */
export async function stopEmails(token: string): Promise<string | null> {
  const t = readStopToken(token);
  if (!t) return null;
  const db = await getDb();
  if (!db) return null;
  // A STOP THAT COULD NOT BE WRITTEN IS NEVER ANSWERED "DONE" (the desk, 10-10). The read of his contacts and the
  // write of a new row were each caught, so with both failing the page said "Done. You will not get emails ..."
  // and nothing was kept. Either failing now throws, and the page tells the person to reply to the email instead.
  const rows = ((await getCustomersByBusinessId(t.businessId)) as Array<{ id: number; email?: string | null }>)
    .filter((c) => (c.email ?? "").toLowerCase() === t.email);
  if (rows.length) for (const r of rows) await changeContact(t.businessId, r.id, { optInEmail: false }, { op: "stop_email", said: "asked for no more email (the stop link)" });
  else await addContact(t.businessId, { name: t.email, email: t.email, optInEmail: false }, { source: "outreach", said: "asked for no more email (the stop link)" });
  // The stop is written first; the name on the page after is optional, so a failed read of it never blocks the stop.
  const biz = (await getBusinessById(t.businessId).catch((e) => optionalRead("the business name on the stop page", e))) as { name?: string } | null | undefined;
  return biz?.name ?? "this business";
}
