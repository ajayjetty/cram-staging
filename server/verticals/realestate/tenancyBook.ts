/**
 * LATE RENT AND LEASE RENEWALS, FROM THE TENANCY RECORDS (New features 53 and 52; the plans are
 * Next Phase - Planning Phase/PLAN-new-feature-53-late-rent.md and PLAN-new-feature-52-lease-renewals.md).
 *
 * Built on the records, as the desk asked: a tenant's balance, promises, reminders and where
 * a renewal stands are typed facts on the tenancy itself (JSON on its unused `notes` column;
 * no migration), filled today by the owner's word. The AppFolio readers, on hold for his real
 * files, will fill the same fields.
 *
 * Claude fills typed fields and writes the words of a reminder; code keeps a figure or a day
 * only when it is in the owner's words, counts every total from the rows, reads the market
 * from his own exports, and HOLDS every message: nothing here sends. Whether a message carries
 * legal weight is Claude's typed call, shown at the top of the held draft.
 */
import { namedExactly } from "../../resolver";
import { contactOf, noContactWhy, type ContactRow } from "./repairTenant";
import { zoneOf } from "./zone";
import { randomUUID } from "node:crypto";
import { insertFeedItem } from "../../db";
import { createTask } from "../../taskStore";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { isoDay } from "./isoDay";
import { agentTypeFor } from "../../../shared/workOwners";
import { listProperties } from "./deals";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { holdOnTask, insertHeldTask } from "./heldSendStore";
import { earlierHeld, heldNotRead, logHeldNotRead } from "./heldLookup";
import { dollarsOf } from "./repairRules";
import { currentTenancies, standingTenancies, tenancyById, type Tenancy, pastTenancies } from "./tenancyStore";
import { factsOfTenancy, saveTenancy, tenancyFacts, type TenancyFacts } from "./tenancyFacts";
import { forClaude } from "../../whichOne";
import { resultLine, resultText } from "../../sendResult";
import { promiseState, renewalOpen } from "./entities/tenancyShared";
import { backgroundWriteFailed, notReadWords } from "../../notRead";
import { failedWords } from "./typedArgs";
import { sayUnit } from "./units";
import { namePossessive } from "../../../shared/possessive";
import { marketUse } from "./propertyKinds";

type Biz = { id: number; name: string; timezone?: string | null };

export type { TenancyFacts } from "./tenancyFacts";

type Building = { id: number; address: string; city?: string | null; propertyType?: string | null };

/** Each tenancy with its facts, in one read of their lists. A read that fails throws. */
async function withFacts(businessId: number, all: Tenancy[]): Promise<Array<{ t: Tenancy; f: TenancyFacts }>> {
  const by = await tenancyFacts(businessId, all);
  return all.map((t) => ({ t, f: by.get(t.id) ?? {} }));
}

import { moneySaid as usd } from "../../entities/display";
import { safeZone } from "../../timezone";
import { asPeriod, periodForm, periodSaid } from "../../entities/datePrecision";
// parse-only: an id as typed (#12) read as a number
const idOf = (v: unknown): number | null => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };
// parse-only: coercing a typed boolean-ish arg
const flagged = (v: unknown) => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase()));
const DAY_MS = 86_400_000;
const sayDay = (iso: string) => { const p = asPeriod(String(iso ?? "").trim()); return p && p.precision !== "day" ? periodSaid(p.day, p.precision) : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); };
const todayIn = (tz: string, now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: tz });
const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / DAY_MS);

/** False when the tenancy's facts were written by something else since `t` was read: nothing is saved. */
async function saveFacts(t: Tenancy, facts: TenancyFacts, extra: { leaseEndOn?: string; rentMonthly?: number } = {}): Promise<boolean> {
  return saveTenancy(t, facts, extra);
}

const whereOf = (t: Tenancy, buildings: Building[]) => `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ buildings.find((b) => b.id === t.propertyId)?.address ?? "a building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`;

/**
 * The tenancy Claude named by its id, or the tenants on file listed with theirs.
 *
 * A TENANT WHOSE LEASE HAS NOT STARTED IS FOUND TOO (Bug 198, and Bug 175's reader). He is not
 * in place, so no list of who is behind or whose lease ends counts him; but he is a tenancy on
 * file with an id the building's own line prints, and a deposit, a first month's rent, a
 * guarantor or a bed is recorded for him before his first day. This read current tenants only,
 * and "Fixture Yoga paid 3,900" answered "There is no tenant #N". `notStarted` says which he is.
 */
export async function tenancyFor(biz: Biz, tenancyId: unknown, lead: string, /** The tenant's name as Claude typed it, when no id came (Bug 345). */ tenant?: unknown): Promise<{ t: Tenancy; buildings: Building[]; notStarted?: boolean } | { ask: string }> {
  const [standing, buildings] = await Promise.all([standingTenancies(biz.id), listProperties(biz.id) as Promise<Building[]>]);
  const starting = new Set(standing.future.map((x) => x.id));
  const all = [...standing.current, ...standing.future];
  const id = idOf(tenancyId);
  // BY ITS #id ONLY (G3.13; ENTITY-CONTRACT-DESIGN.md 2.6; Bug 345's exact-name pick is retired): the name Claude typed only
  // narrows the tenants listed, each with its id ("Pemberley Glassworks is $7,560 behind" lists Pemberley with its #id).
  const name = typeof tenant === "string" ? tenant : "";
  const t = id != null ? all.find((x) => x.id === id) : undefined;
  if (t) return { t, buildings, ...(starting.has(t.id) ? { notStarted: true } : {}) };
  if (!all.length) return { ask: "No tenant is on file yet. Add one first (the tenant, the building, the lease dates and the rent). Nothing was changed." };
  // The name, whole and exactly as stored (resolver.ts namedExactly, item 2.8), only narrows who is listed.
  const named = id == null && name ? namedExactly(all, (x) => x.tenantName, name) : [];
  const byName = [...(named.length ? named : all)].sort((a, b) => a.tenantName.localeCompare(b.tenantName));
  return { ask: [`${id != null ? `There is no tenant #${id}. ` : ""}${lead} Nothing was changed; pass the tenant's id (tenancyId):`,
    ...byName.map((x) => `- #${x.id} ${x.tenantName} at ${whereOf(x, buildings)}${starting.has(x.id) ? " (lease not started)" : ""}`)].join("\n") };
}

/** An amount Claude passed, as a number (left out only when it is not a figure). */
function amountSaid(v: unknown): { amount: number } | { leftOut: string } | null {
  const raw = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!raw) return null;
  const n = dollarsOf(raw);
  if (n == null) return { leftOut: raw };
  return { amount: n };
}
/**
 * A day Claude passed, YYYY-MM-DD (the audit, 10-05: no words are read for a day, and none is checked
 * against his sentence), leaning the way the fact does: a promise already broken or a certification
 * already done is behind us, so a "past" day after today is none. The value is said back when it is
 * not a day.
 */
export function daySaid(v: unknown, tz: string, lean: "past" | "coming" = "coming"): { day: string } | { leftOut: string } | null {
  const raw = typeof v === "string" ? v.trim() : "";
  if (!raw) return null;
  const day = dayLeaning(raw, lean, todayIn(tz), tz);
  if (day) return { day };
  // A MONTH HE SAID IS KEPT AS THE MONTH (FIX3, the owner 10-31): its typed form ("2029-02") goes on as it is, said as said, never a day.
  const p = asPeriod(raw);
  return p && p.precision !== "day" ? { day: periodForm(p.day, p.precision) } : { leftOut: raw };
}

/** A day Claude passed, YYYY-MM-DD; a "past" day must not be after today. Null otherwise. Pure. */
export function dayLeaning(raw: string, lean: "past" | "coming", today: string, _tz?: string, _now?: Date, _exact?: boolean): string | null {
  const day = isoDay(raw);
  return day && !(lean === "past" && day > today) ? day : null;
}

/** remind_late_rent: Claude's words to a tenant who is behind, HELD. A reminder, a firmer notice, or a payment plan. */
export async function execRemindLateRent(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const picked = await tenancyFor(biz, args.tenancyId, "Who is the reminder for?", args.tenant);
  if ("ask" in picked) return picked.ask;
  const { t, buildings } = picked;
  // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13).
  const message = String(args.message ?? "").trim();
  if (!message) return `What should it say to ${t.tenantName}? Write the message and I will hold it for your yes. Nothing was drafted.`;
  const kindRaw = String(args.kind ?? "").trim().toLowerCase();
  // On his own form it is the notice, whatever kind was passed: his form IS the notice.
  const onForm = flagged(args.onForm);
  const kind: "reminder" | "notice" | "plan" = onForm || kindRaw === "notice" ? "notice" : kindRaw === "plan" ? "plan" : "reminder";
  const facts = await factsOfTenancy(t);
  const tz = safeZone(biz.timezone);
  const today = todayIn(tz);

  // A plan's instalments, as Claude typed them: recorded as promises, and written under the message by code.
  const plan: Array<{ amount: number; by: string }> = [];
  const leftOut: string[] = [];
  for (const raw of Array.isArray(args.plan) ? args.plan : []) {
    const amount = amountSaid((raw as { amount?: unknown })?.amount);
    const by = daySaid((raw as { by?: unknown })?.by, tz);
    if (amount && "amount" in amount && by && "day" in by) plan.push({ amount: amount.amount, by: by.day });
    else leftOut.push(`an instalment (${[amount && "leftOut" in amount ? amount.leftOut : "", by && "leftOut" in by ? by.leftOut : ""].filter(Boolean).join(", ") || "an amount and a day are both needed"})`);
  }
  if (kind === "plan" && !plan.length) return `A payment plan needs its instalments as you said them (an amount and a day each). Nothing was drafted.${leftOut.length ? ` I left out ${leftOut.join("; ")}.` : ""}`;

  // THE TENANT'S CONTACT IS THE ONE THE TENANCY IS LINKED TO, ELSE THE ONE CONTACT WITH THEIR
  // EXACT NAME (Bug 174; repairTenant.ts, contactOf). A tenant from a rent roll import has no
  // link, and only the link was read here: he added their number to a contact of the same name
  // and was still told "has no phone number or email on file". Never a close name, never one of two.
  // Unreadable: not "there is no contact named X" (the build lane's sweep, 10-10); nothing is drafted, and that is said.
  let contactsNow: ContactRow[];
  try { contactsNow = await contactsRead<ContactRow>(biz.id); } catch (e) {
    logContactsNotRead("remind_late_rent", biz.id, e);
    return `${contactsNotRead(`where to send it for ${t.tenantName} could not be found`)} Nothing was drafted.`;
  }
  const contact = contactOf(t, contactsNow) ?? undefined;
  // Not linked: why, with the contacts of that name and their ids for his word (G3.15: never taken for the tenant by a name).
  const unlinked = contact ? null : noContactWhy(t, contactsNow);
  // ON HIS OWN FORM (New feature 53; server/verticals/realestate/tenancyLetter.ts): his late
  // notice form, filled from this tenancy and attached as a PDF. A file goes by email only, and
  // a blank still standing holds nothing: either way the reply says so and nothing is drafted.
  // Loaded when asked for: his forms bring the whole letter machinery with them, and a
  // reminder in words needs none of it.
  // The pay-by day is the one Claude typed (YYYY-MM-DD), and goes on the form as a whole date.
  const payBy = onForm ? daySaid(args.payBy, tz) : null;
  const leaseDated = onForm ? daySaid((args as { leaseDated?: unknown }).leaseDated, tz) : null;
  const form = onForm ? await (await import("./tenancyLetter")).noticeForm(biz, t, facts.balance, buildings as never, { payBy: payBy && "day" in payBy ? payBy.day : undefined, leaseDated: leaseDated && "day" in leaseDated ? leaseDated.day : undefined, heard: said, templateId: args.templateId, uploadId: (args as { uploadId?: unknown }).uploadId, template: args.template, blanks: args.blanks, readsRight: (args as { readsRight?: unknown }).readsRight }, contact, noContactWhy(t, contactsNow)) : null;
  if (form && "say" in form) return `${form.say}${payBy && "leftOut" in payBy ? `\nI left out the pay-by day (${payBy.leftOut}).` : ""}${leaseDated && "leftOut" in leaseDated ? `\nI left out the day the lease is dated (${leaseDated.leftOut}).` : ""}`;
  const channel: "sms" | "email" | null = form ? "email" : contact?.phone ? "sms" : contact?.email ? "email" : null;
  // Why there is nowhere to send it, said as it is: two contacts of one name are never guessed between.

  // A DRAFT IS KEPT EVEN WITH NOWHERE TO SEND IT (the realtor's #3542: "refused because Broadway Coffee has no phone
  // number or email"). Kept on Today as a draft with its words; it is not a held send, and nothing can go until he adds
  // a phone or email, which is said.
  if (!contact || !channel) {
    const words = `${message}${plan.length ? `\n\nThe plan:\n${plan.map((p) => `- ${usd(p.amount)} by ${sayDay(p.by)}`).join("\n")}` : ""}`;
    let keptFailed = "";
    const kept = await createTask(biz.id, {
      title: `Draft, no phone or email yet: ${kind === "plan" ? "payment plan" : kind === "notice" ? "late rent notice" : "rent reminder"} to ${t.tenantName}`.slice(0, 512),
      description: `Its words:\n\n${words}\n\nNot sent: ${unlinked ? unlinked.why : `${t.tenantName} has no phone number or email on file`}.`,
      status: "pending",
      // On the tenancy it is about (build-1031 Rule 1C: a task made with a record in hand carries its link).
      tenancyId: t.id, ...(contact?.id != null ? { contactId: contact.id } : {}),
    }).catch((e: unknown) => { keptFailed = failedWords(e); return null; });
    if (!kept?.id) return `I could not keep that draft just now${keptFailed ? `: ${keptFailed.slice(0, 300)}` : ""}. It is not saved and nothing was sent.`;
    return `Kept as a draft on Today: the ${kind === "plan" ? "payment plan" : kind === "notice" ? "notice" : "reminder"} to ${t.tenantName}, with its words. Nothing was sent: ${unlinked ? `${unlinked.why}. ${unlinked.fix}` : `${t.tenantName} has no phone number or email on file`}. Add a phone or email to send it.`;
  }

  const legal = flagged(args.legalWeight) || kind === "notice";
  const schedule = plan.length ? `\n\nThe plan:\n${plan.map((p) => `- ${usd(p.amount)} by ${sayDay(p.by)}`).join("\n")}` : "";
  const body = `${message}${schedule}`;
  const draft: HeldDraft = {
    id: randomUUID(), kind: "tenant_text",
    title: `${legal ? "CARRIES LEGAL WEIGHT, read before sending: " : ""}${kind === "plan" ? "Payment plan" : kind === "notice" ? "Late rent notice" : "Rent reminder"} to ${t.tenantName} at ${whereOf(t, buildings)}`,
    description: `${kind === "plan" ? "A payment plan" : kind === "notice" ? "A firmer notice" : "A reminder"} to ${t.tenantName} about the rent${facts.balance ? ` (${usd(facts.balance.amount)} behind)` : ""}.`,
    channel, to: channel === "sms" ? (contact.phone as string) : (contact.email as string), body,
    ...(channel === "email" ? { subject: `Your rent at ${whereOf(t, buildings)}` } : {}),
    recipients: [{ id: contact.id, name: contact.name, email: contact.email ?? "", ...(contact.phone ? { phone: contact.phone } : {}) }],
    held: true,
    ...(form ? { attachment: form.attachment } : {}),
  };
  const drafted = `${kind === "plan" ? "Payment plan" : kind === "notice" ? "Notice" : "Reminder"} drafted`;
  // A MESSAGE TO THIS TENANT ALREADY HELD AND NOT SENT IS REPLACED, not joined by a second one:
  // the new words go onto the same held record, which sends its latest round only and marks
  // the earlier one superseded. Two held messages meant two yeses and two texts to one tenant.
  //
  // UNREADABLE IS NOT "NONE WAITING" (the desk, 10-10): softened, a failed read held the second message this
  // look exists to prevent. Now nothing new is held and he is told what could not be read.
  const priorId = [...(facts.told ?? [])].reverse().find((e) => e.heldTaskId != null)?.heldTaskId;
  let prior: Awaited<ReturnType<typeof earlierHeld>>;
  try { prior = priorId != null ? await earlierHeld(biz.id, { id: priorId }) : undefined; }
  catch (e) { logHeldNotRead("remind_late_rent", biz.id, e); return heldNotRead(t.tenantName); }
  let task: { id?: number } | null;
  if (prior) {
    await holdOnTask(biz.id, prior.id, [draft], heldDraftsBlock([draft], `${drafted} again; it replaces the one above`, await zoneOf(biz.id)), { title: draft.title });
    task = { id: prior.id };
  } else {
    let failed = "";
    const made = await insertHeldTask(biz.id, {
      title: draft.title,
      description: [`To: ${contact.name} (${draft.to})`, "", heldDraftsBlock([draft], drafted, await zoneOf(biz.id))].join("\n"),
    }, [draft]).catch((e: unknown) => { failed = failedWords(e); return null; });
    task = made == null ? null : { id: made };
    // A failed save says the database's own words (Flow 4 on the bridge, 10-06).
    if (!task?.id) return `I could not hold that message: ${(failed || "the database kept no row for it").slice(0, 300)}. Nothing was sent.`;
  }
  if (!task?.id) return "I could not hold that message. Nothing was sent.";
  const heldId = task.id;

  const mark = (f: TenancyFacts): TenancyFacts => ({
    ...f,
    told: [...(f.told ?? []), { at: new Date().toISOString(), kind, ...(legal ? { legalWeight: true } : {}), heldTaskId: heldId }],
    // A plan's instalments are OFFERED until the message goes: they carry the held message's id.
    // A plan drafted again replaces the instalments of an earlier one that was never answered.
    ...(plan.length ? { promises: [...(f.promises ?? []).filter((p) => !(p.heldTaskId != null && p.kept === undefined)), ...plan.map((p) => ({ ...p, saidOn: today, heldTaskId: heldId }))] } : {}),
  });
  // The message is already held; if the tenancy was written by something else meanwhile, the
  // mark is laid onto the record as it is now, once.
  // A FAILED READ OF THE RECORD IS SAID, never taken as marked (G8, 10-17): the message stays held either way.
  let marked = await saveFacts(t, mark(facts));
  if (!marked) {
    try {
      const fresh = await tenancyById(biz.id, t.id);
      if (fresh) marked = await saveFacts(fresh, mark(await factsOfTenancy(fresh)));
    } catch (e) {
      console.error(`[remind_late_rent] biz=${biz.id} tenancy=${t.id}: the tenant's record could not be read or written to note the message: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    }
  }
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `💬 Drafted a ${kind === "plan" ? "payment plan" : kind === "notice" ? "late rent notice" : "rent reminder"} to ${t.tenantName}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
  } as never).catch((e) => backgroundWriteFailed("the late rent draft's line on Today", e));

  return [
    ...(legal ? [`THIS CARRIES LEGAL WEIGHT. Read it against your own notice form or with your attorney before it goes: a notice with a deadline, a fee or a next step has rules in your state that I do not check.`, ""] : []),
    `**To ${contact.name}** (${channel === "sms" ? `text ${draft.to}` : draft.to}), held${form ? `, with your ${form.templateName} attached (${form.filledCount} of ${form.total} blanks filled): ${form.pdfUrl}` : ":"}`,
    `"${body}"`,
    "",
    `Nothing has been sent. It is held as #${task.id}${prior ? " and replaces the message held there before, which will not go" : ""}. It waits for your yes, here in chat or under Waiting for you on Today.${plan.length && marked ? ` The ${plan.length} instalment${plan.length === 1 ? " is" : "s are"} on file as the plan you offered; ${plan.length === 1 ? "it counts" : "they count"} as promised once this is sent.` : ""}`,
    ...(marked ? [] : [`I could not note this message on ${namePossessive(t.tenantName)} record just now${plan.length ? ", so the plan's instalments are not on file" : ""}. The message itself is held.`]),
    ...(form?.caution ?? []),
    ...(leftOut.length ? [`I left out ${leftOut.join("; ")}.`] : []),
  ].join("\n");
}

/**
 * THE RENEWAL OFFER ON HIS OWN FORM (New feature 52; the old record_renewal's onForm branch, its own capability since step 4):
 * his renewal form filled from this tenancy and the new end and rent as Claude typed them (the end as a day, newEndOn, with
 * his words for it beside), the email to the tenant HELD for his yes (tenancyLetter.ts renewalOfferOnForm). NOTHING IS
 * RECORDED HERE: an offer that is only held has not been offered; the tenancy's op renewal puts it on file once it has gone.
 */
export async function execRenewalOfferOnForm(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const picked = await tenancyFor(biz, args.tenancyId, "Whose renewal offer is it?");
  if ("ask" in picked) return picked.ask;
  const { t, buildings } = picked;
  const tz = safeZone(biz.timezone);
  // The new end as a day (newEndOn), his words (newEnd) kept beside it to be shown; nothing reads them for a value.
  const endRaw = typeof args.newEnd === "string" ? args.newEnd.trim() : "";
  const endPeriod = typeof args.newEndOn === "string" ? asPeriod(args.newEndOn.trim()) : null;
  const newEndOn = isoDay(typeof args.newEndOn === "string" ? args.newEndOn : null) ?? (endPeriod && endPeriod.precision !== "day" ? periodForm(endPeriod.day, endPeriod.precision) : undefined);
  const newEnd = newEndOn ? (endRaw && endRaw.length <= 40 ? endRaw : newEndOn) : undefined;
  const rentRaw = typeof args.newRent === "string" ? args.newRent.trim() : "";
  const respond = daySaid(args.respondBy, tz);
  const dated = daySaid(args.leaseDated, tz);
  const outOfForm = [
    (endRaw || args.newEndOn != null) && !newEndOn ? `the new end ("${String(args.newEndOn ?? endRaw).slice(0, 60)}" did not come as a day)` : "",
    ...(respond && "leftOut" in respond ? [`the reply-by day (${respond.leftOut}: not a day I can read)`] : []),
    ...(dated && "leftOut" in dated ? [`the day the lease is dated (${dated.leftOut}: not a day I can read)`] : []),
  ].filter(Boolean);
  const out = await (await import("./tenancyLetter")).renewalOfferOnForm(biz, t, buildings as never, {
    newEnd, newRent: rentRaw || undefined, respondBy: respond && "day" in respond ? respond.day : undefined,
    leaseDated: dated && "day" in dated ? dated.day : undefined, heard: said,
    message: args.message, templateId: args.templateId, uploadId: args.uploadId, blanks: args.blanks, readsRight: args.readsRight,
  });
  const tail = outOfForm.length ? `\nI left out ${outOfForm.join("; ")}.` : "";
  if ("say" in out) return `${out.say}${tail}`;
  // What his exports ask for that kind of space in that town, under the offer (askingRents.ts, by the listing's typed
  // filters). The offer is already made: a failed read of the asking rents is said, never "no listings" (G8, 10-17).
  const building = (buildings as Array<{ id: number; city?: string | null; propertyType?: string | null }>).find((b) => b.id === t.propertyId);
  let market: string;
  try { market = await (await import("./askingRents")).askingRentsLine(biz.id, building?.city, marketUse(building?.propertyType)); }
  catch (e) {
    console.error(`[renewal_offer] biz=${biz.id}: the asking rents could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    market = `The asking rents in your exports could not be read just now.\n\n${forClaude(notReadWords(["the asking rents in his exports"]))}`;
  }
  return [...out.lines, "", market].join("\n") + tail;
}

/** Recertifications due within 60 days or past, as the gap it is: counted from the rows, each named. Null when none. */
export async function recertificationsGap(businessId: number, today: string): Promise<{ key: string; priority: "overdue" | "aging"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string; pressTool?: string } } | null> {
  const [all, buildings] = await Promise.all([currentTenancies(businessId), listProperties(businessId) as Promise<Building[]>]);
  const due = all.flatMap((t) => (t.recertifyBy && daysBetween(today, t.recertifyBy) <= 60 ? [{ t, by: t.recertifyBy }] : []));
  if (!due.length) return null;
  const past = due.filter((x) => x.by < today).length;
  const names = due.map((x) => `${x.t.tenantName} at ${whereOf(x.t, buildings)} (due ${sayDay(x.by)})`);
  return {
    key: "recertification-due", priority: past ? "overdue" : "aging", count: due.length, names,
    said: `${due.length} income recertification${due.length === 1 ? " is" : "s are"} due within 60 days${past ? ` (${past} past due)` : ""}: ${names.join("; ")}.`,
    next: { tool: "query_records", say: resultLine({}, [{ job: "change_a_record", kind: "tenancy", args: { op: "update", fields: ["certifiedOn", "recertifyBy"] } }]), press: "Which recertifications are due?", label: "Recertifications due" },
  };
}

/**
 * WHO IS BEHIND ON RENT, AS WORK FOR TODAY (Bug 190). Today was built from fifteen kinds of gap
 * and none read what a tenant owes or the day a promise was due: a tenant $4,500 behind with a
 * promise broken eleven days ago was named nowhere on it. Counted from the tenancies: a tenant
 * with a balance on file. A promise is said beside what is owed: one not kept, or one whose day
 * is still to come (Flow 3, row 11: "3,800 behind, promised by Friday" was left off Today
 * altogether while its day was coming). A held plan is not yet a promise made. A tenant who
 * moved out and still owes is named too. Null when nobody is.
 */
export async function lateRentGap(businessId: number, today: string): Promise<{ key: string; priority: "overdue"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string; pressTool?: string } } | null> {
  const [inPlaceNow, gone, buildings] = await Promise.all([
    currentTenancies(businessId),
    pastTenancies(businessId),
    listProperties(businessId) as Promise<Building[]>,
  ]);
  const owing = [...inPlaceNow.map((t) => ({ t, out: false })), ...gone.map((t) => ({ t, out: true }))].filter((x) => x.t.balanceAmount != null && x.t.balanceAmount > 0);
  const factsBy = await tenancyFacts(businessId, owing.map((x) => x.t));
  const rows = owing.map((x) => ({ ...x, f: factsBy.get(x.t.id) ?? {} })).filter((x) => x.f.balance?.amount != null && x.f.balance.amount > 0);
  if (!rows.length) return null;
  // A held plan is not yet a promise made: only promises he recorded are said.
  const made = (x: (typeof rows)[number]) => (x.f.promises ?? []).filter((p) => p.heldTaskId == null);
  const names = rows.map((x) => {
    const broken = made(x).filter((p) => promiseState(p, today) === "not kept").sort((a, b) => b.by.localeCompare(a.by))[0];
    const coming = made(x).filter((p) => promiseState(p, today) === "open").sort((a, b) => a.by.localeCompare(b.by))[0];
    const since = x.f.balance!.since;
    return `${x.t.tenantName}${x.out ? (x.f.fellThrough ? " (lease fell through)" : " (moved out)") : ""} at ${whereOf(x.t, buildings)}: ${usd(x.f.balance!.amount)} owed${since ? `, ${daysBetween(since, today)} days` : ""}`
      + (broken ? `, promised ${usd(broken.amount)} by ${sayDay(broken.by)} and it was not kept` : "")
      + (coming ? `, promised ${usd(coming.amount)} by ${sayDay(coming.by)}${coming.by === today ? " (today)" : ""}` : "");
  });
  const total = rows.reduce((s, x) => s + x.f.balance!.amount, 0);
  return {
    key: "rent-behind", priority: "overdue", count: rows.length, names,
    said: `${rows.length} tenant${rows.length === 1 ? " is" : "s are"} behind on rent, ${usd(total)} in all: ${names.join("; ")}.`,
    next: { tool: "query_records", say: resultLine({ owedOn: "tenancy" }, [{ job: "read_records", kind: "tenancy" }]), press: "Who is behind on rent?", label: "Late rent" },
  };
}

/**
 * A LEASE THAT HAS ENDED WITH THE TENANT STILL ON FILE AND NO RENEWAL SETTLED IS OUTSTANDING, HOWEVER LONG AGO IT
 * ENDED (the test lane's date table, 10-09: "what's outstanding" named a lease ending in 83 days and said nothing
 * of two that had ended 101 and 192 days before; the list kept an ended lease for 30 days and then dropped it).
 * By this list's own purpose, what is missing or waiting, the ended ones come first. Counted from the tenancies;
 * a tenant who gave notice is leaving and is tracked by the move-out.
 */
export async function leasesEndedGap(businessId: number, today: string): Promise<{ key: string; priority: "overdue"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string } } | null> {
  const [all, buildings] = await Promise.all([currentTenancies(businessId), listProperties(businessId) as Promise<Building[]>]);
  const ended = (await withFacts(businessId, all)).map((x) => ({ ...x, end: x.t.leaseEndOn }))
    .filter((x) => x.end && daysBetween(today, x.end) < 0 && !x.f.moveOut && renewalOpen(x.f.renewal, today))
    .sort((a, b) => a.end!.localeCompare(b.end!));
  if (!ended.length) return null;
  const ago = (end: string) => { const n = -daysBetween(today, end); return `${n} ${n === 1 ? "day" : "days"} ago`; };
  const names = ended.map((x) => `${x.t.tenantName} at ${whereOf(x.t, buildings)} (ended ${sayDay(x.end!)}, ${ago(x.end!)}${x.f.renewal ? `; ${renewalWord(x.f.renewal)}` : ""})`);
  return {
    key: "lease-ended-no-renewal", priority: "overdue", count: ended.length, names,
    said: `${ended.length} lease${ended.length === 1 ? " has" : "s have"} ended with the tenant still on file and no renewal settled: ${names.join("; ")}.`,
    next: { tool: "query_records", say: resultLine({ holdingOverOnFile: false }, [{ job: "change_a_record", kind: "tenancy", args: { op: "renewal" } }, { job: "change_a_record", kind: "tenancy", args: { op: "give_notice" } }]), press: "Which leases have ended?", label: "Leases ended" },
  };
}

const renewalWord = (r: NonNullable<TenancyFacts["renewal"]>) => r.status === "signed" ? "renewal signed, its new end not on file" : `renewal ${r.status} ${sayDay(r.at.slice(0, 10))}, no answer since`;

export async function leasesEndingGap(businessId: number, today: string): Promise<{ key: string; priority: "aging"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string; pressTool?: string } } | null> {
  const [all, buildings] = await Promise.all([currentTenancies(businessId), listProperties(businessId) as Promise<Building[]>]);
  const due = (await withFacts(businessId, all)).map((x) => ({ ...x, end: x.t.leaseEndOn }))
    // No renewal started; a renewal signed with no new end on file (its reply says it stays here);
    // or an offer with no answer in two weeks (Improvement 128: it used to go silent).
    // A tenant who gave notice is leaving: the turn tracks them, not a renewal (Flow 4 on the bridge, 10-06).
    // Still to end: a lease past its end is the row below (leasesEndedGap), however long ago it ended.
    .filter((x) => x.end && daysBetween(today, x.end) <= 90 && daysBetween(today, x.end) >= 0 && !x.f.moveOut && renewalOpen(x.f.renewal, today));
  if (!due.length) return null;
  const names = due.map((x) => `${x.t.tenantName} at ${whereOf(x.t, buildings)} (ends ${sayDay(x.end!)}${x.f.renewal ? `; ${renewalWord(x.f.renewal)}` : ""})`);
  return {
    key: "lease-ending-no-renewal", priority: "aging", count: due.length, names,
    said: `${due.length} lease${due.length === 1 ? " ends" : "s end"} within 90 days with no renewal started: ${names.join("; ")}.`,
    next: { tool: "query_records", say: resultLine({}, [{ job: "change_a_record", kind: "tenancy", args: { op: "renewal" } }]), press: "Which leases are ending?", label: "Leases ending" },
  };
}
