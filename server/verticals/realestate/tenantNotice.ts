/**
 * NOTICES TO A TENANT ON HIS OWN FORMS, BEYOND LATE RENT AND RENEWAL (New feature 75).
 *
 * A late-rent notice and a renewal offer already fill on his own form from the tenancy
 * (tenancyLetter.ts). The rest of lease administration's letters did not: a rent increase, a
 * notice of entry, a default and cure notice, a reminder of an option, an estoppel certificate,
 * a move-out letter. Each fills his form of that kind the same way and rides on an email to the
 * tenant that is HELD for his yes, marked as carrying legal weight.
 *
 *   from the record   the tenant, the premises, the balance, the rent and the lease end
 *   from the lease    read with lease_terms (New feature 72), each value the lease's own: the next
 *                     rent step, the renewal option and its notice day, the start, the deposit
 *   from his words    the new rent and its day, the entry's day and time and the reason, what
 *                     the default is and the cure-by day, the move-out day; each must be in his
 *                     sentence, and a day must read as one
 *
 * It works out no figure but a rent from the lease's own stored yearly rise (said as worked out), checks nothing against the lease or the law, and sends nothing. A
 * blank nothing fills stays a blank, named, and while one stands nothing is held. No model call.
 */
import { namedExactly } from "../../resolver";
import { keepHeldDocument, logHeldDocumentNotKept } from "./heldDocuments";
import { randomUUID } from "node:crypto";
import { zoneOf } from "./zone";
import { eq, and, isNull } from "drizzle-orm";
import { businessDocuments } from "../../../drizzle/schema";
import { getCustomersByBusinessId, getDb, insertFeedItem } from "../../db";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { agentTypeFor } from "../../../shared/workOwners";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { holdOnTask, insertHeldTask } from "./heldSendStore";
import { earlierHeld, heldNotRead, logHeldNotRead } from "./heldLookup";
import { dayIn } from "./leaseDay";
import { datesOf, rentYears, type LeaseTerms, type RentFigures } from "./leaseTerms";
import { contactOf, noContactWhy } from "./repairTenant";
import { countArg, failedWords } from "./typedArgs";
import { forClaude } from "../../whichOne";
import { couldNotRead, backgroundWriteFailed } from "../../notRead";
import { daySaid, tenancyFor } from "./tenancyBook";
import { factsOfTenancy } from "./tenancyFacts";
import { sayUnit } from "./units";
import { joinStop,
  cautionLines, letterOnForm, notReadyLines, TENANCY_KIND_TITLES, type LetterLease, type LetterSaid, type TenancyLetterKind,
} from "./tenancyLetter";

type Biz = { id: number; name: string; timezone?: string | null };
type Contact = { id: number; name: string; phone?: string | null; email?: string | null };

import { isNoticeKind, NOTICE_KINDS_SAID, type NoticeKind } from "./noticeKinds";
import { markStoppedForCorrection } from "../../_core/turnPayload";
import { safeZone } from "../../timezone";
export { isNoticeKind, NOTICE_KINDS, type NoticeKind } from "./noticeKinds";

export const NOTICE_WEIGHT = "THIS NOTICE CARRIES LEGAL WEIGHT. Read the filled form before it goes. I worked out no figure and did not check it against the lease or your state's rules.";
/** The same, when a rent on it was worked out from the lease's stored yearly rise: that one figure is said as worked out. */
export const NOTICE_WEIGHT_WORKED = "THIS NOTICE CARRIES LEGAL WEIGHT. Read the filled form before it goes. A rent on it is worked out from the lease's yearly rise, not written in the lease; check it. I did not check the notice against the lease or your state's rules.";

/** A step's typed figures as money ("$4,300", "$51,600 a year"); undefined with none. Nothing is worked out. Pure. */
const stepMoney = (f: RentFigures | undefined): string | undefined => {
  if (!f?.amount) return undefined;
  const n = `$${f.amount.toLocaleString("en-US", { minimumFractionDigits: f.amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  return f.per === "year" ? `${n} a year` : n;
};

type Step = NonNullable<LeaseTerms["rentSteps"]>[number];
/** A rent worked out from the lease's stored yearly rise (rentYears): the rise, the step's own rent and day, and how many rises on. */
export type Worked = { pct: number; base: string; baseOn: string; rises: number };
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * The lease's own values a notice can carry, from the terms kept by lease_terms. Pure.
 *
 * THE NEXT STEP IS THE ONE AFTER THE RENT IN FORCE (the test lane's Flow 4, 10-14: a rent increase read "from $4100 to
 * $4,100 per month, rising three percent ... starting November 1, 2026": the first coming step was taken, and that was the
 * lease's opening rent on its start day). By the stored days alone: the rent in force is the last step in force on or
 * before today, or before a lease that has not begun, on its start day (the opening rent is the rent, not a change); the
 * step named is the first after it. With none stored after it, none is named (`noLaterStep`), and no figure is worked out.
 */
export function leaseValues(terms: LeaseTerms | null | undefined, today: string): LetterLease & { nextStep?: { value: string; on: string; worked?: Worked }; rentNow?: string; rentNowWorked?: Worked; noLaterStep?: { value: string; on: string } } {
  if (!terms) return {};
  const option = (terms.options ?? []).find((o) => o.kind === "renew") ?? terms.options?.[0];
  const notice = datesOf(terms, today).find((d) => d.kind === "optionNotice");
  const begins = terms.start?.on ?? null;
  const pivot = begins && begins > today ? begins : today;
  const live = (terms.rentSteps ?? []).filter((x) => !x.replacedBy)
    .map((x) => ({ x, on: x.fromOn }))
    .filter((r): r is { x: Step; on: string } => !!r.on)
    .sort((a, b) => a.on.localeCompare(b.on));
  const inForce = [...live].filter((r) => r.on <= pivot).pop();
  const next = live.find((r) => r.on > pivot);
  /**
   * NO LATER STEP STORED, AND THE STEP IN FORCE RISES EACH YEAR (the desk, 10-14): the next rent is worked out from that
   * stored rise by rentYears, the lease's own schedule, and said as worked out. Only from the step in force's own typed
   * figures, and only for a year inside the lease's end: a step without a stored rise, or a later amendment's step, is never
   * risen from.
   */
  const years = !next && inForce?.x.figures?.yearlyRisePct ? rentYears(terms).filter((y) => y.amount != null && (!y.worked || y.worked.from === inForce.x)) : [];
  const yearNow = [...years].filter((y) => y.on <= pivot).pop();
  const yearNext = years.find((y) => y.on > pivot && y.worked);
  const workedOf = (y: (typeof years)[number] | undefined): Worked | undefined => (y?.worked ? { pct: y.worked.pct, base: stepMoney(inForce!.x.figures)!, baseOn: inForce!.on, rises: y.worked.rises } : undefined);
  const perOf = (y: (typeof years)[number]) => (y.per === "year" ? `${money(y.amount!)} a year` : money(y.amount!));
  const rentNow = yearNow ? perOf(yearNow) : stepMoney(inForce?.x.figures);
  const nowWorked = workedOf(yearNow);
  if (yearNext) {
    return {
      ...(option ? { optionTerms: option.value } : {}),
      ...(notice ? { optionNoticeBy: notice.on } : {}),
      ...(terms.start ? { leaseStart: terms.start.on ?? terms.start.value } : {}),
      ...(terms.deposit ? { deposit: terms.deposit.value } : {}),
      nextStep: { value: perOf(yearNext), on: yearNext.on, worked: workedOf(yearNext) },
      ...(rentNow ? { rentNow } : {}),
      ...(nowWorked ? { rentNowWorked: nowWorked } : {}),
    };
  }
  return {
    ...(option ? { optionTerms: option.value } : {}),
    ...(notice ? { optionNoticeBy: notice.on } : {}),
    ...(terms.start ? { leaseStart: terms.start.on ?? terms.start.value } : {}),
    ...(terms.deposit ? { deposit: terms.deposit.value } : {}),
    ...(next ? { nextStep: { value: stepMoney(next.x.figures) ?? next.x.value, on: next.on } } : {}),
    ...(rentNow ? { rentNow } : {}),
    ...(!next && inForce ? { noLaterStep: { value: inForce.x.value, on: inForce.on } } : {}),
  };
}

/**
 * WHAT THE LEASE ON FILE HOLDS FOR A DAY HE GAVE (the test lane's Flow 4, 10-15: a $4,350 notice from January 1, 2027 was
 * filled with no word that the lease has $4,100 until November 1, 2027). By the stored days and figures alone: the lease
 * year's rent when a yearly rise is stored (rentYears), else the last step in force on or before the day; and the next one
 * after it. Null when the lease holds nothing for that day. His figure is never changed. Pure.
 */
export function leaseRentOn(terms: LeaseTerms | null | undefined, day: string): { rent: string; from: string; next?: { rent: string; on: string } } | null {
  if (!terms || !day) return null;
  const sayRent = (amount: number | undefined, per: string | undefined, words: string) => (amount != null ? (per === "year" ? `${money(amount)} a year` : `${money(amount)} a month`) : words);
  const years = rentYears(terms).map((y) => ({ on: y.on, rent: sayRent(y.amount, y.per, y.words ?? "") }));
  const steps = years.length ? years : (terms.rentSteps ?? []).filter((x) => !x.replacedBy)
    .map((x) => ({ on: x.fromOn, rent: sayRent(x.figures?.amount, x.figures?.per, x.value) }))
    .filter((r): r is { on: string; rent: string } => !!r.on)
    .sort((a, b) => a.on.localeCompare(b.on));
  const now = [...steps].filter((r) => r.on <= day).pop();
  if (!now?.rent) return null;
  const next = steps.find((r) => r.on > day);
  return { rent: now.rent, from: now.on, ...(next?.rent ? { next: { rent: next.rent, on: next.on } } : {}) };
}

/** What each notice needs before it can be drafted at all, said when it is missing. Pure. */
const sayIso = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function missingFor(kind: NoticeKind, said: LetterSaid, lease: LetterLease & { noLaterStep?: { value: string; on: string } }): string | null {
  // NO LATER STEP IS STORED: said plainly, and asked; no figure is worked out from a yearly rise (the owner's rule 3).
  if (kind === "rent_increase" && !said.newRent && lease.noLaterStep) return `The lease on file has no rent step after the one in force (${lease.noLaterStep.value}, from ${sayIso(lease.noLaterStep.on)}), so there is no new rent on file to put on the notice. What is the new rent, and from which day?`;
  if (kind === "rent_increase" && !said.newRent) return "A rent increase needs the new rent: say it (\"$14,420 from January 1\"), or read the signed lease first so its next rent step can be used.";
  if (kind === "entry_notice" && !said.entryOn) return "A notice of entry needs the day and time: say them (\"Tuesday October 14 at 10am\").";
  if (kind === "default_notice" && !said.defaultWhat) return "A default notice needs what the default is, in your words (\"they have not delivered the insurance certificate\").";
  if (kind === "option_reminder" && !lease.optionTerms) return "No option is kept from this tenant's lease. Read the signed lease first (\"read the <tenant> lease\"), so the reminder states the option in the lease's own words.";
  return null;
}

/** tenant_notice: one of six notices to a tenant, on his own form, held for his yes. */
/** A stop asking for a corrected call, typed for the loop (turnPayload.ts markStoppedForCorrection): its resend runs again. */
const stopped = (text: string): string => { markStoppedForCorrection(); return text; };

export async function execTenantNotice(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  // THE FORM HE NAMED SAYS WHICH NOTICE (the tester's redos, #3700/#3701): a call that names one of his forms by its id or
  // its exact name, and passes no kind, takes the kind that form is kept as. A typed fact of the stored form, read once.
  let named: string | null = null;
  if (!isNoticeKind(args.kind)) {
    try { named = await kindOfNamedForm(biz.id, args); }
    catch { return couldNotRead("your forms, to tell which notice the one you named is, so nothing was drafted"); }
  }
  const kind = isNoticeKind(args.kind) ? args.kind : named ?? args.kind;
  // WHICH NOTICE IS CLAUDE'S TO PASS, AND IT IS TOLD THE SIX VALUES (a tester's live turn, 10-09: asked for a default
  // notice, the answer named the notices in his words and never the value to pass; three tries, then given up).
  if (!isNoticeKind(kind)) return stopped(`Which notice? A rent increase, a notice of entry, a default and cure notice, an option reminder, an estoppel certificate, or a move-out letter. Nothing was drafted.\n\n${forClaude(`kind takes exactly one of: ${NOTICE_KINDS_SAID}. If his words say which notice it is, call tenant_notice again now with that kind; ask him only when they do not. A lease renewal offer is not one of these: it goes on his renewal form (renewal_offer), and once it has gone the tenancy's op renewal with status "offered" puts it on file.`)}`);
  const title = TENANCY_KIND_TITLES[kind as TenancyLetterKind];
  const picked = await tenancyFor(biz, args.tenancyId, `Who is the ${title.toLowerCase()} for?`, args.tenant);
  if ("ask" in picked) return picked.ask.replace("Nothing was changed", "Nothing was drafted");
  const { t, buildings } = picked;
  const tz = safeZone(biz.timezone);
  const today = dayIn(tz);

  // The lease kept for this tenant (New feature 72), when one was read.
  const db = await getDb();
  // Not softened (G8): unread, the rent "from" was taken as not on file and the notice said the wrong figure.
  let row: { terms: unknown } | undefined;
  try { row = (await (await import("./tenancyStore")).tenancyById(biz.id, t.id)) ?? undefined; }
  catch { return couldNotRead("the lease kept for this tenant, so nothing was drafted"); }
  const read = leaseValues(((row?.terms ?? null) as { terms?: LeaseTerms } | null)?.terms ?? null, today);
  // The rent in force by the lease is the "from" of a rent increase only; other notices keep the rent on file.
  const { rentNow, rentNowWorked, ...rest } = read;
  const lease = kind === "rent_increase" && rentNow ? { ...rest, rentNow, ...(rentNowWorked ? { rentNowWorked } : {}) } : rest;

  // Each value as Claude typed it (the letter waits for his yes, which shows it); a day must read as one.
  const left: string[] = [];
  const daysCame: string[] = [];
  const dayStops: string[] = [];
  // His words go on the letter whole (the owner's rule 1; the desk, 10-15): no length is a reason to leave them off.
  const words = (v: unknown): string | undefined => {
    // parse-only: whitespace / typography
    const raw = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
    return raw || undefined;
  };
  const day = (v: unknown, label: string): string | undefined => {
    const r = daySaid(v, tz);
    if (r && "leftOut" in r) { dayStops.push(label); daysCame.push(`${label} came as "${r.leftOut}"`); return undefined; }
    return r?.day;
  };
  const rentRaw = typeof args.newRent === "string" ? args.newRent.trim() : "";
  const rentSaid = rentRaw || undefined;
  const fromLease = kind === "rent_increase" && !rentSaid && lease.nextStep ? lease.nextStep : null;
  const s: LetterSaid = {
    ...(kind === "rent_increase" ? { newRent: rentSaid ?? fromLease?.value, effectiveOn: day(args.effectiveOn, "the effective day") ?? fromLease?.on } : {}),
    ...(kind === "entry_notice" ? { entryOn: words(args.entryOn), entryReason: words(args.reason) } : {}),
    ...(kind === "default_notice" ? { defaultWhat: words(args.reason), payBy: day(args.payBy, "the cure-by day") } : {}),
    // The move-out day is the one he says, never the lease's end put in for him (the tester's #3713, rule 3): unsaid, its blank stays blank and is asked.
    // Its day and how exact he said it (2.11a): "in March" is March's first day with precision month, printed "March 2027", never a day.
    ...(kind === "move_out" ? { moveOutOn: day((args.moveOutOn as { day?: string } | undefined)?.day, "the move-out day"), moveOutOnPrecision: (args.moveOutOn as { precision?: string } | undefined)?.precision } : {}),
    ...(kind === "option_reminder" ? { respondBy: day(args.payBy, "the reply-by day") } : {}),
    // Any notice's form may print the day the lease is dated; the tenancy keeps none, so it is the day he said.
    leaseDated: day(args.leaseDated, "the day the lease is dated"),
  };
  const tail = left.length ? `\nI left out ${left.join("; ")}.` : "";
  // HIS FIGURE, AND BESIDE IT WHAT THE LEASE ON FILE HOLDS FOR HIS DAY (leaseRentOn): said, never put in place of his.
  const onFile = kind === "rent_increase" && rentSaid && s.effectiveOn ? leaseRentOn(((row?.terms ?? null) as { terms?: LeaseTerms } | null)?.terms ?? null, s.effectiveOn) : null;
  const besideLine = onFile ? `The notice carries your ${rentSaid} from ${sayIso(s.effectiveOn!)}, as you said. The lease on file has ${onFile.rent} for that day (from ${sayIso(onFile.from)}${onFile.next ? `, until ${onFile.next.rent} from ${sayIso(onFile.next.on)}` : ""}).` : "";
  /**
   * A DAY HE GAVE THAT CANNOT BE UNDERSTOOD STOPS THE NOTICE (the desk, 10-10, on his rule of 10-09: "real-world
   * dates, not made-up dates"; "on a notice drafted for a tenant it is the worst of them"). A move-out day in loose
   * words was replaced by the lease's end day, and a rent increase's effective day by the lease's next step, on a
   * notice that was then drafted and held. A date from the lease is used only when he gave none. Nothing is
   * drafted until the day he gave can be kept: he reads which, and Claude alone is told the form and to call again.
   */
  if (daysCame.length) {
    return stopped(`Nothing was drafted: ${dayStops.join(" and ")} could not be understood as a day.\n\n`
      + forClaude(`${daysCame.join("; ")}. Pass the day as YYYY-MM-DD (the date itself, worked out from what he said); when what he said is not one date, ask him which day. Then call tenant_notice again now with the same arguments and ${daysCame.length === 1 ? "that day" : "those days"}.`));
  }
  const missing = missingFor(kind, s, lease);
  // NO OPTION OR LEASE DATE KEPT, BUT HIS FILES MAY HOLD THE LEASE (the tester's #3703/#3706/#3709): Claude is named the
  // files of his that are this tenant's lease by stored facts, to read before it says a lease is not on file.
  const noLeaseKept = !read.optionTerms && !read.leaseStart;
  const leaseAsked = (kind === "option_reminder" && !lease.optionTerms) || (kind === "rent_increase" && noLeaseKept);
  if (missing) return stopped(`${missing} Nothing was drafted.${tail}${leaseAsked ? await leaseFilesFor(biz.id, t) : ""}`);

  // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13). The covering note is asked once the
  // notice is filled, and only when it can go by email (the tester's redos: asked first, it cost every redo a round).
  const message = String(args.message ?? "").trim();

  // Unreadable: not "no contact" for the tenant (the build lane's sweep, 10-10); nothing is drafted, and that is said.
  let contacts: Contact[];
  try { contacts = await contactsRead<Contact>(biz.id); } catch (e) {
    logContactsNotRead("tenant_notice", biz.id, e);
    return `${contactsNotRead(`where to send the notice for ${t.tenantName} could not be found`)} Nothing was drafted.${tail}`;
  }
  const contact = (contactOf(t as never, contacts as never) ?? undefined) as Contact | undefined;
  const building = (buildings as Array<{ id: number; address: string; city?: string | null; ownerContactId?: number | null }>).find((b) => b.id === t.propertyId);
  const owner = building?.ownerContactId ? contacts.find((c) => c.id === building.ownerContactId)?.name ?? null : null;
  const where = `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ building?.address ?? "a building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`;
  const facts = await factsOfTenancy(t);

  const letter = await letterOnForm(biz, kind as TenancyLetterKind, {
    t, balance: facts.balance ?? null, building, ownerName: owner, said: s, lease, heard: said,
    templateId: args.templateId, uploadId: args.uploadId, template: typeof args.template === "string" ? args.template : undefined, blanks: args.blanks, readsRight: args.readsRight,
    // The letter the call before filed, by the #id it was told: the covering note goes on that letter, not a second row.
    letterId: countArg(args.documentId),
  });
  if (!letter.ok) return stopped(`${letter.say}${tail}`);
  const stop = notReadyLines(letter, t.tenantName, !!contact?.email, letter.tenantOnIt, contact ? null : noContactWhy(t as never, contacts as never));
  // THE LEASE DATE BLANK STANDS AND NONE IS KEPT (the tester's #3784): his lease files are named for it too, though the
  // lease's other terms were read (lease_terms keeps no day the lease is dated), so Claude reads the day from them.
  const datedAsked = !s.leaseDated && letter.blanks.some((b) => b.field === "leaseDated");
  if (stop) return stopped(`${joinStop(stop, tail)}${noLeaseKept || datedAsked ? await leaseFilesFor(biz.id, t, datedAsked) : ""}`);

  if (!message) return `Your ${letter.templateName} is filled for ${t.tenantName}: ${letter.pdfUrl}${besideLine ? `\n\n${besideLine}` : ""}\n\nWhat should the covering note to ${t.tenantName} say? Write it (plain and courteous) and call again; nothing is held or sent until it is written.${letter.documentId ? `\n\n${forClaude(`this letter is document #${letter.documentId}: call again with the same arguments, message, and documentId ${letter.documentId}, so the note goes with this letter and no second copy is filed.`)}` : ""}${letter.filledSaid ? `\n\n${letter.filledSaid}` : ""}${tail}`;
  const to = contact!.email as string;
  const draft: HeldDraft = {
    id: randomUUID(), kind: "tenant_text",
    title: `CARRIES LEGAL WEIGHT, read before sending: ${title} to ${t.tenantName} at ${where}`,
    description: `A ${title.toLowerCase()} to ${t.tenantName} on your ${letter.templateName}.`,
    channel: "email", to, subject: `${title}: ${where}`, body: message,
    recipients: [{ id: contact!.id, name: contact!.name, email: to, ...(contact!.phone ? { phone: contact!.phone } : {}) }],
    held: true,
    attachment: letter.attachment,
    ...(letter.shareOnSend ? { shareOnSend: letter.shareOnSend } : {}),
  };
  // The same notice to the same tenant still held and not sent is replaced, never joined by a second.
  // Unreadable is not "none waiting" (the desk, 10-10; heldLookup.ts): nothing new is held, and it is said.
  let prior: Awaited<ReturnType<typeof earlierHeld>>;
  try { prior = await earlierHeld(biz.id, { title: draft.title.slice(0, 512) }); }
  catch (e) { logHeldNotRead("tenant_notice", biz.id, e); return `Your ${letter.templateName} is filled (${letter.pdfUrl}). ${heldNotRead(contact!.name)}${tail}`; }
  let taskId: number | null = null;
  if (prior) {
    // The new round is its own row, held after the first (heldSendStore.ts): a yes fires the newest round only.
    await holdOnTask(biz.id, prior.id, [draft], `Document: ${letter.title}\n\n${heldDraftsBlock([draft], `${title} drafted again; it replaces the one above`, await zoneOf(biz.id))}`);
    taskId = prior.id;
  } else {
    let failed = "";
    taskId = await insertHeldTask(biz.id, {
      title: draft.title,
      description: [`To: ${contact!.name} (${to})`, `Document: ${letter.title}`, "", heldDraftsBlock([draft], `${title} drafted`, await zoneOf(biz.id))].join("\n"),
    }, [draft]).catch((e: unknown) => { failed = failedWords(e); return null; });
    // A failed save says the database's own words (Flow 4 on the bridge, 10-06).
    if (!taskId) return `Your ${letter.templateName} is filled (${letter.pdfUrl}), but I could not hold the email: ${(failed || "the database kept no row for it").slice(0, 300)}. Nothing was sent.${tail}`;
  }
  if (!taskId) return `Your ${letter.templateName} is filled (${letter.pdfUrl}), but I could not hold the email. Nothing was sent.${tail}`;
  if (letter.documentId) { const tid = taskId, did = letter.documentId; await keepHeldDocument(biz.id, tid, did).catch((e) => logHeldDocumentNotKept(biz.id, tid, did, e)); }
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `Drafted a ${title.toLowerCase()} to ${t.tenantName} on your own form: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

  return [
    fromLease?.worked || ("rentNowWorked" in lease && lease.rentNowWorked) ? NOTICE_WEIGHT_WORKED : NOTICE_WEIGHT,
    ...cautionLines(letter),
    ...(fromLease ? [fromLease.worked
      ? `The new rent is worked out from the ${fromLease.worked.pct}% yearly rise in the lease: ${fromLease.value} from ${sayIso(fromLease.on)} (${fromLease.worked.base} from ${sayIso(fromLease.worked.baseOn)}, raised ${fromLease.worked.pct}% ${fromLease.worked.rises === 1 ? "once" : `${fromLease.worked.rises} times`}). The lease does not write this figure; check it.`
      : `The new rent and its day are the lease's next rent step: ${fromLease.value} from ${sayIso(fromLease.on)}.`] : []),
    ...(besideLine ? [besideLine] : []),
    ...("rentNowWorked" in lease && lease.rentNowWorked ? [`The rent it rises from, ${lease.rentNow}, is also worked out from the ${lease.rentNowWorked.pct}% yearly rise (${lease.rentNowWorked.base} from ${sayIso(lease.rentNowWorked.baseOn)}).`] : []),
    "",
    `**To ${contact!.name}** (${to}), held, with your ${letter.templateName} attached (${letter.filledCount} of ${letter.total} blanks filled): ${letter.pdfUrl}`,
    `"${message}"`,
    "",
    // say-ok: held send waiting for his yes (outbound protection)
    `Nothing has been sent.${prior ? " It replaces the same notice held before, which will not go." : ""} Say "send it" when you want it to go.`,
  ].join("\n") + tail;
}

/**
 * HIS FILES THAT ARE THIS TENANT'S LEASE, FOR CLAUDE (the tester's #3703/#3706/#3709: told twice "I don't have the lease"
 * while the tenant's lease and its First Amendment were in his files). By stored facts only, never the file's words: files
 * Claude named a lease (the upload op name, businessDocuments.kind), tied to this tenancy by the tenancy's own lease file, or filed
 * under this tenancy, another tenancy of the same contact, or this building. With none tied, the files named a lease and
 * filed nowhere are listed, for Claude to check. A failed read is said as failed, never as none. Leads with a blank line.
 */
async function leaseFilesFor(businessId: number, t: { id: number; propertyId: number; customerId?: number | null; leaseDocumentId?: number | null }, dated = false): Promise<string> {
  let files: Array<{ id: number; fileName: string; label: string | null; propertyId: number | null; tenancyId: number | null }>;
  let sameContact: Set<number>;
  try {
    const db = await getDb();
    if (!db) throw new Error("the database is not connected");
    files = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, label: businessDocuments.label, propertyId: businessDocuments.propertyId, tenancyId: businessDocuments.tenancyId })
      .from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.kind, "lease")));
    sameContact = new Set(t.customerId
      ? (await (await import("./tenancyStore")).tenancyRows(businessId, { tenantContactId: [t.customerId] })).map((r) => r.id)
      : [t.id]);
  } catch (e) {
    return `\n\n${forClaude(`his files named a lease could not be read (${failedWords(e).slice(0, 200)}), so whether one is this tenant's lease is not known. Do not say the lease is not on file; say his files could not be checked.`)}`;
  }
  const line = (f: (typeof files)[number], why: string) => `#${f.id} "${f.fileName}"${f.label ? ` (he calls it "${f.label}")` : ""}, ${why}`;
  const tied = files.flatMap((f) => {
    const why = f.id === t.leaseDocumentId ? "kept as this tenancy's lease"
      : f.tenancyId === t.id ? "filed under this tenancy"
      : f.tenancyId != null && sameContact.has(f.tenancyId) ? "filed under another tenancy of this tenant"
      : f.tenancyId == null && f.propertyId === t.propertyId ? "filed under this building"
      : null;
    return why ? [line(f, why)] : [];
  });
  const read = dated
    ? `The day the lease is dated is not kept: open ${tied.length ? "each" : "any that may be this tenant's"} with read_file (its fileId) and read the day the lease writes as its date; then call tenant_notice again now with the same arguments and leaseDated (YYYY-MM-DD), and tell him which file the day came from. Ask him only when no file writes it.`
    : `Read ${tied.length ? "each" : "any that may be this tenant's"} with lease_terms (tenancyId: ${t.id}, uploadId: the file's #id) before saying a lease is not on file or asking him for anything a lease states; then call tenant_notice again with the same arguments.`;
  if (tied.length) return `\n\n${forClaude(`his files named a lease that are this tenant's by where they are filed: ${tied.join("; ")}. ${read}`)}`;
  const loose = files.filter((f) => f.tenancyId == null && f.propertyId == null).map((f) => line(f, "filed under no building or tenancy"));
  if (loose.length) return `\n\n${forClaude(`no file named a lease is filed under this tenancy, this tenant or this building. His files named a lease and filed nowhere: ${loose.join("; ")}. ${read}`)}`;
  return `\n\n${forClaude(`no file of his named a lease is filed under this tenancy, this tenant or this building, and none named a lease is filed nowhere.`)}`;
}

/** The notice kind of the form a call names by templateId or by its exact name, when that form is kept as a notice. Null otherwise; a failed read of the forms is thrown. */
async function kindOfNamedForm(businessId: number, args: Record<string, unknown>): Promise<string | null> {
  // parse-only: our own #id format
  const id = Number(String(args.templateId ?? "").replace(/^#/, ""));
  const name = typeof args.template === "string" ? args.template : "";
  if (!(Number.isInteger(id) && id > 0) && !name) return null;
  const forms = await (await import("./docWork")).templatesOf(businessId);
  // By its #id, else its name whole and exactly as stored (resolver.ts namedExactly, item 2.8).
  const tpl = Number.isInteger(id) && id > 0 ? forms.find((t) => t.id === id) : namedExactly(forms, (t) => t.name, name)[0];
  return tpl && isNoticeKind(tpl.kind) ? String(tpl.kind) : null;
}
