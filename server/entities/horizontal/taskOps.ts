import { safeZone } from "../../timezone";
/**
 * THE TASK'S OPS, RUN BY change_record (the horizontal record tools rebuilt on the descriptions, 10-18).
 *
 *  - add (was create_task): a task or a reminder on his list, through the task's store (G3.5), every rule the old tool had:
 *    a task for our team carries its brief, always; a day with no time is kept as a day (a reminder for it rings at 8:00 AM
 *    that day in his zone, a task is due at the day's end); a day not understood files nothing; a task that is already a
 *    deal's own step is that step (the trade's own answer, VerticalModule.taskOnDeal); the deal it is on, who it is for,
 *    what it waits on (a tenant's rent or a repair, one open task per tie) and what it was made from, each by #id; the goal
 *    and the Game Plan play it serves; his card on Today.
 *  - clear (was clear_list): his open to-dos marked done, the ones named by #id, as one change: one undo puts every one
 *    back. A row the trade closes another way is said with why and left open; scheduled sends are not to-dos.
 *
 * Shared code: it names no trade (the deal and the ties come through the module's hooks). A refusal is said in his words.
 */
import { hisDayIn } from "../hisDay";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import { RefusedWrite } from "../store";
import { briefForTask, briefValues } from "../../managerWork";
import { endOfDay, formatInZone, HOW_TO_TYPE_A_DAY, readDayTime, resolveDueAt, sayDayOnly } from "../../timezone";
import { completeTask, createTask, DoneRefused } from "../../taskStore";
import { KIND_LABEL, ringWords, type TaskKind } from "../../today";
import { getBusinessById, getPushTokensForBusiness, getStrategyItems, getTasksByBusiness, getUserById, insertFeedItem } from "../../db";
import { ownerInbox } from "../../sendgrid";
import { matchStrategyItem, resolveGoalKey } from "../../growthLoop";
import { dealValues, forValues, madeFromValues, openTaskTiedTo, sourceArg, tieLine, tieValues, type TaskDeal, type TaskFor, type TaskTie } from "../../taskTies";
import { forClaude } from "../../whichOne";
import { SAID_ON_A_TASK, TASK } from "./task";
import { asPeriod, dateAsSaid, PERIOD_FORMS, periodEnd } from "../datePrecision";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

type Biz = { id: number; name?: string | null; email?: string | null; timezone?: string | null; industry?: string | null; vertical?: string | null; goalKeys?: string[] | null };

/** The trade a business runs, loaded lazily (a module's hooks: a task on a deal, what it waits on). */
async function tradeOf(businessId: number) {
  const { moduleForBusiness } = await import("../../verticalModule");
  const { moduleById } = await import("../../verticals/registry");
  return moduleById(await moduleForBusiness(businessId));
}

/**
 * THE GOAL AND THE PLAY A TASK SERVES (growth-loop lineage): a plain task names no action, so the platform it names leads
 * (Instagram or Facebook: social, visibility), else the business's growth goal; the first open Game Plan play of that tool.
 * Lineage is not the task: a play list that cannot be read files the task with none, and that is logged (as before).
 */
async function lineageOf(biz: Biz, platform: string | undefined): Promise<{ goalKey: string | null; strategyItemId: number | null }> {
  const social = platform === "instagram" || platform === "facebook";
  try {
    const goalKey = resolveGoalKey(biz, social ? "visibility" : "acquire");
    const plays = await getStrategyItems(biz.id);
    return { goalKey, strategyItemId: matchStrategyItem(social ? "social" : null, plays) };
  } catch (e) {
    console.error(`[task add] biz=${biz.id}: the goal and play it serves could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { goalKey: null, strategyItemId: null };
  }
}

/**
 * THE ADD'S FORM, ON THE TASK'S CONTRACT (rule 1: one definition of each fact's name, type and words): each fact he states
 * on a task (task.ts SAID_ON_A_TASK) by the contract's own name and schema; beside them only what the add works out from
 * one value of his: his day and time (when), whether it rings (remind), what it waits on and what it is made from.
 */
const ADD_FORM = {
  ...(Object.fromEntries(SAID_ON_A_TASK.map((n) => [n, TASK.schemaOf(n as never) as unknown as z.ZodTypeAny])) as Record<(typeof SAID_ON_A_TASK)[number], z.ZodTypeAny>),
  when: z.string().trim().min(1).describe(`When it is due or rings, in his zone: a day and time like 2026-10-13T14:00, or the day alone like 2026-10-13 (${HOW_TO_TYPE_A_DAY}). A period he said ("next June", "end of Q1", "in the spring") is kept as he said it, never asked for a day: ${PERIOD_FORMS}`),
  whenSaid: z.string().trim().min(1).max(200).describe("His words for when, exactly as he said them (\"next June\", \"in two weeks\"), passed with when."),
  remind: z.boolean().describe("true when he asked to be reminded (\"remind me ...\"): it rings at its time and stays until done or snoozed."),
  waitsOn: z.object({ kind: z.enum(["rent", "repair"]), id: z.number().int().positive() }).strict()
    .describe("What it waits on: a tenant's rent (the tenancy's #id) or a repair (its #id); it closes itself when that happens."),
  source: z.object({ kind: z.string().trim().min(1).max(40), id: z.number().int().positive(), term: z.string().trim().min(1).max(160) }).strict()
    .describe("The record it was made from: its kind, its #id and the term of it (\"lease\", 14, \"renewal notice\")."),
  // A TRUE DUPLICATE IS CLAUDE'S TO SAY (#101, the owner 10-22: "follow up with Peninsula Kitchen Friday at 9" was taken as the
  // lead's step "call Avery Garcia" that day, written over it, and no reminder was made): only on its word is the task the step.
  sameAsLeadStep: z.literal(true).describe("true only when this task IS the step already on the deal's lead for that day: the same person, the same purpose, the same time. Then the lead's step is kept and no second task is made. Any other task on a lead's deal is its own reminder."),
};

type AddPatch = {
  title: string; description?: string; platform?: string; when?: string; whenSaid?: string; remind?: boolean; priority?: "high" | "medium" | "low";
  kind?: TaskKind; briefSteps?: string[]; briefNeeds?: string; briefDone?: string; briefCheck?: string; dealId?: number; contactId?: number; tenancyId?: number; propertyId?: number; searchId?: number;
  waitsOn?: { kind: "rent" | "repair"; id: number }; source?: { kind: string; id: number; term: string }; sameAsLeadStep?: true;
};

/** A task or a reminder on his list (the old create_task, every rule kept). */
async function addTask(businessId: number, _row: RecordRow | null, raw: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const args = raw as unknown as AddPatch;
  const biz = (await getBusinessById(businessId)) as Biz | null;
  if (!biz) return refuse("Your business could not be read just now. Nothing was filed.");
  const tz = biz.timezone ?? undefined;
  // A task only our team can do carries a brief, always (New feature 61): without one nothing is filed.
  const { brief, refuse: noBrief } = briefForTask({ kind: args.kind, remind: args.remind, steps: args.briefSteps, needs: args.briefNeeds, doneLooksLike: args.briefDone, proofCheck: args.briefCheck });
  if (noBrief) return refuse(noBrief);
  // A DAY WITH NO TIME IS KEPT AS A DAY (the realtor's #3515 and #3525): shown with no hour. A REMINDER for it rings at 8:00 AM
  // that day in his zone so it is not missed; a task is due at the day's end. A time he gives later replaces it.
  const dueSaid = String(args.when ?? "").trim();
  const remindAsked = args.remind === true;
  // A PERIOD HE SAID, KEPT AS SAID (0182, the owner 10-28: "next June" said on Oct 28, 2026 is June 2027; never asked for a day): the
  // period's first day with its precision; a reminder rings that first day at 8:00 AM, a task is due through the period's last day.
  const period0 = asPeriod(dueSaid);
  const period = period0 && period0.precision !== "day" ? period0 : null;
  const read = period ? null : readDayTime(dueSaid, tz);
  // parse-only: the day of an ISO date Claude typed
  const dayOnly = period ? period.day : read && !read.timeGiven ? /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(dueSaid)!.slice(1).map((x, i) => (i ? x.padStart(2, "0") : x)).join("-") : null;
  const due = period ? (remindAsked ? resolveDueAt(`${period.day}T08:00`, tz) : endOfDay(periodEnd(period.day, period.precision), tz))
    : dayOnly ? (remindAsked ? resolveDueAt(`${dayOnly}T08:00`, tz) : endOfDay(dayOnly, tz)) : read?.at ?? null;
  // A DAY HE GAVE THAT IS NOT UNDERSTOOD FILES NOTHING (the desk, 10-10).
  if (dueSaid && !due) {
    return refuse(`Nothing was filed: the day and time for "${args.title}" could not be understood.\n\n`
      + forClaude(`when came as "${dueSaid.slice(0, 80)}". Pass the day and time in his zone like 2026-10-13T14:00, or the day alone like 2026-10-13 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call change_record again now with the same patch and that when.`));
  }
  // A TASK THAT IS ALREADY A DEAL'S OWN STEP IS THAT STEP (the realtor's #3526): with the deal's id and a day, the trade answers first.
  const onDeal = args.dealId;
  const taskDay = dayOnly ?? (due ? new Intl.DateTimeFormat("en-CA", { timeZone: safeZone(tz) }).format(due) : null);
  const trade = onDeal != null || args.waitsOn || args.tenancyId != null || args.propertyId != null ? await tradeOf(businessId) : null;
  if (onDeal != null && taskDay && trade?.taskOnDeal && args.sameAsLeadStep === true) {
    // parse-only: the hour and minute of an ISO time Claude typed
    const at = !dayOnly && read?.timeGiven ? /T(\d{1,2}):(\d{2})/.exec(dueSaid)?.slice(1).map((x) => x.padStart(2, "0")).join(":") : undefined;
    const asStep = await trade.taskOnDeal(businessId, onDeal, { title: args.title, day: taskDay, ...(at ? { at } : {}) }, safeZone(tz));
    if (asStep) return { before: { id: 0, label: args.title, fields: {} }, after: { id: 0, label: args.title, fields: {} }, changed: [], said: asStep };
  }
  // THE DEAL IT IS ON IS KEPT ON IT (the test lane's retest, 10-15): found in this business by its #id; one not found files nothing.
  let onDealRow: TaskDeal | null = null;
  if (onDeal != null && trade?.dealOfTask) {
    try { onDealRow = await trade.dealOfTask(businessId, onDeal); }
    catch { return refuse(`Your deals could not be read just now, so "${args.title}" was not filed. Try again in a moment.`); }
    if (!onDealRow) return refuse(`There is no deal #${onDeal}, so "${args.title}" was not filed yet. It can be filed without a deal.\n\n${forClaude("ask him which deal it is on, or call again without dealId.")}`);
  }
  // THE DEAL IT IS ON, LINKED AT CREATION (RC1, the owner 10-23): none passed, and no tenancy or record it waits on: the one deal this turn
  // read, by its typed id (the turn's own results, never their words); the reply says which ("It is on the deal ...").
  if (onDealRow == null && onDeal == null && args.tenancyId == null && !args.waitsOn) {
    const { recordsReadThisTurn } = await import("../../_core/turnPayload");
    const { recordsInReads } = await import("../../drafts");
    const read = Array.from(new Set(recordsInReads(recordsReadThisTurn()).links.filter((l) => l.kind === "deal").map((l) => l.id)));
    const t2 = read.length === 1 ? await tradeOf(businessId) : null;
    if (t2?.dealOfTask) onDealRow = await t2.dealOfTask(businessId, read[0]);
  }
  // THE BUILDING IT IS ABOUT, LINKED AT CREATION (RC1, widened to tasks): the one Claude passed by its #id, found in this business; else,
  // with no tenancy, the one building this turn read (its own typed results). One not found files nothing.
  let onBuilding: { id: number; address: string } | null = null;
  if (args.propertyId != null) {
    if (!trade?.buildingOfTask) return refuse(`Nothing on this account is a building, so "${args.title}" was not filed yet. It can be filed without one.`);
    onBuilding = await trade.buildingOfTask(businessId, args.propertyId);
    if (!onBuilding) return refuse(`There is no building #${args.propertyId}, so "${args.title}" was not filed yet. It can be filed without a building.\n\n${forClaude("ask him which building it is about, or call again without propertyId.")}`);
  } else if (args.tenancyId == null && !args.waitsOn) {
    const { recordsReadThisTurn } = await import("../../_core/turnPayload");
    const { recordsInReads } = await import("../../drafts");
    const read = Array.from(new Set(recordsInReads(recordsReadThisTurn()).links.filter((l) => l.kind === "property").map((l) => l.id)));
    const t3 = read.length === 1 ? await tradeOf(businessId) : null;
    if (t3?.buildingOfTask) onBuilding = await t3.buildingOfTask(businessId, read[0]);
  }
  // THE CLIENT SEARCH IT IS FOR, LINKED BY CODE (BUILD-1031 rule 1C; the realtor's test 10-29: two follow-ups made while working on a
  // client's search were stored on no search and no client, so the search's handoff never saw them): with no tenancy or record it waits
  // on, the one client search this turn changed or read by #id, and its client when no contact was passed. Two or more: none is picked.
  let onSearch: { id: number; label: string; clientContactId: number | null; clientName: string | null; dealId?: number | null } | null = null;
  // THE SEARCH CLAUDE NAMED BY ITS #id (add_task, S10 of the plan 11-02): found in this business; one not found is said and the rest files.
  const searchNotFound = args.searchId != null && !(await (async () => {
    const t = await tradeOf(businessId);
    onSearch = t?.searchOfTask ? await t.searchOfTask(businessId, args.searchId!) : null;
    return onSearch;
  })());
  if (onSearch == null && args.tenancyId == null && !args.waitsOn) {
    const worked = (await import("../../_core/turnPayload")).searchesWorkedThisTurn();
    const t4 = worked.length === 1 ? await tradeOf(businessId) : null;
    if (t4?.searchOfTask) onSearch = await t4.searchOfTask(businessId, worked[0]);
  }
  // THE TENANCY IT IS ON (L35, 10-22: "remind me Monday at 10 to call Dahlia about the rent" was filed on the lead's deal, as
  // the add took no tenancy): found in this business by its #id, with whose and where; one not found files nothing.
  let onTenancy: { id: number; on: string; propertyId: number | null } | null = null;
  if (args.tenancyId != null) {
    if (!trade?.tenancyOfTask) return refuse(`Nothing on this account is a tenancy, so "${args.title}" was not filed yet. It can be filed without one.`);
    try { onTenancy = await trade.tenancyOfTask(businessId, args.tenancyId); }
    catch { return refuse(`Your tenants could not be read just now, so "${args.title}" was not filed. Try again in a moment.`); }
    if (!onTenancy) return refuse(`There is no tenant #${args.tenancyId}, so "${args.title}" was not filed yet. It can be filed without a tenant.\n\n${forClaude("ask him which tenant it is about, or call again without tenancyId.")}`);
  }
  // WHAT IT WAITS ON (the realtor's #3551/#3552): the record Claude tied by its #id, found by the trade; one open task per tie.
  let tie: TaskTie | null = null;
  if (args.waitsOn) {
    const found = trade?.taskWaitsOn ? await trade.taskWaitsOn(businessId, args.waitsOn.kind, args.waitsOn.id).catch((e: unknown) => {
      console.error(`[task add] biz=${businessId}: what the task waits on could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return { ask: "What it waits on could not be read just now. Nothing was filed." };
    }) : { ask: "Nothing on this account can be tied to a task. Nothing was filed." };
    if ("ask" in found) return refuse(found.ask);
    tie = { ...args.waitsOn, ...found };
    const already = await openTaskTiedTo(businessId, tie.kind, tie.id);
    if (already) return refuse(`Nothing new was filed: "${already.title}" is already on Today. ${tieLine(tie)}\n\n${forClaude(`that task is #${already.id}; change_record with kind task and targetId ${already.id} changes its title, day or priority.`)}`);
  }
  // WHO IT IS FOR (the realtor's #3527): his contact by #id; one not in his contacts files nothing and is said.
  let forWho: TaskFor | null = null;
  if (args.contactId != null) {
    let people: Array<{ id: number; name: string }>;
    try { people = await (await import("../../contactsRead")).contactsRead<{ id: number; name: string }>(businessId); }
    catch { return refuse(`Your contacts could not be read just now, so "${args.title}" was not filed. Try again in a moment.`); }
    const c = people.find((p) => p.id === args.contactId);
    if (!c) return refuse(`There is no contact #${args.contactId}, so "${args.title}" was not filed yet. It can be filed without a contact, or the person added to your contacts first.\n\n${forClaude("ask him which; then call again without contactId, or add the contact and pass its #id.")}`);
    forWho = { id: c.id, name: c.name };
  }
  // EACH LINK BRINGS THE OTHERS IT HOLDS, BY CODE (plan 11-02, S10: "a task links search, deal and client by code"): a search its deal, a
  // deal its client search, either its client; read by their typed links, never a word.
  const linking = onSearch != null || onDealRow != null ? await tradeOf(businessId) : null;
  if (onSearch != null && onDealRow == null && onSearch.dealId != null && linking?.dealOfTask) onDealRow = await linking.dealOfTask(businessId, onSearch.dealId);
  if (onDealRow != null && onSearch == null && linking?.dealLinksOfTask && args.tenancyId == null && !args.waitsOn) {
    const links = await linking.dealLinksOfTask(businessId, onDealRow.id);
    if (links.searchId != null && linking.searchOfTask) onSearch = await linking.searchOfTask(businessId, links.searchId);
    if (!forWho && links.clientContactId != null && links.clientName) forWho = { id: links.clientContactId, name: links.clientName };
  }
  if (!forWho && onSearch?.clientContactId) forWho = { id: onSearch.clientContactId, name: onSearch.clientName ?? onSearch.label };
  // WHAT IT IS MADE FROM (the realtor's #3759): the record's kind, #id and term, kept on the task and said on its line.
  const madeFrom = sourceArg(args.source);
  if (madeFrom && "bad" in madeFrom) return refuse(`Nothing was filed for "${args.title}".\n\n${forClaude(`${madeFrom.bad}. source is {"kind":"<the record>","id":<its #id>,"term":"<the part of it>"}.`)}`);
  const lineage = await lineageOf(biz, args.platform);
  const reminder = remindAsked;
  const kind: TaskKind = reminder ? "needs_you" : args.kind ?? "needs_you";
  const priority = args.priority ?? null;
  const whenPT = period ? dateAsSaid(period.day, period.precision, hisDayIn(tz).day, true) : dayOnly ? `${sayDayOnly(dayOnly)} (no time set)` : due ? formatInZone(due, tz) : "";
  const tab = reminder ? "reminders" : "tasks";
  const where = reminder ? "your Reminders" : "your Tasks";
  const labels = [priority && priority !== "medium" ? `${priority} priority` : "", kind !== "needs_you" ? KIND_LABEL[kind] : ""].filter(Boolean).join(", ");
  // THE TASK IDENTITY RULE (taskIdentity.ts; RC1, the owner 10-23): owner, subject record and due time; only an exact repeat of an open
  // task of his is a duplicate, and then nothing new is filed. Anything that differs is another task.
  const tiedValues = { ...(onTenancy ? { tenancyId: onTenancy.id, propertyId: onTenancy.propertyId } : {}), ...(onBuilding ? { propertyId: onBuilding.id } : {}), ...(tie ? tieValues(tie) : {}), ...(onSearch ? { searchId: onSearch.id } : {}) } as Record<string, unknown>;
  const repeat = await (await import("../../taskIdentity")).openRepeatOf(businessId, {
    title: args.title, reminder, assignedTo: null, dealId: onDealRow?.id ?? null, contactId: forWho?.id ?? null, tenancyId: (tiedValues.tenancyId as number | undefined) ?? null,
    propertyId: (tiedValues.propertyId as number | undefined) ?? null, searchId: onSearch?.id ?? null, waitsOnKind: (tiedValues.waitsOnKind as string | undefined) ?? null, waitsOnId: (tiedValues.waitsOnId as number | undefined) ?? null,
    dueAt: due, dueDay: dayOnly,
  });
  if (repeat) return refuse(`Nothing new was filed: "${repeat.title}" is already on ${where}${whenPT ? ` for ${whenPT}` : ""}, the same ${reminder ? "reminder" : "task"}.\n\n${forClaude(`that is #${repeat.id}; change_record with kind task and targetId ${repeat.id} changes its title, day or priority. Only an exact repeat is refused: another time, another record or other words files a new one.`)}`);
  // THE TASK, THROUGH ITS STORE (G3.5): one line on the record of changes, in this change set, with his card below.
  const task = await createTask(businessId, {
    title: args.title,
    description: [args.description ?? "", madeFrom ? `From ${madeFrom.said}.` : ""].filter(Boolean).join(" ") || null,
    platform: args.platform ?? null, dueAt: due, dueDay: dayOnly, status: "pending",
    ...(period ? { dueDayPrecision: period.precision } : {}), ...(args.whenSaid ? { dueDaySaid: args.whenSaid } : {}),
    goalKey: lineage.goalKey, strategyItemId: lineage.strategyItemId, priority, kind, reminder,
    ...(brief ? briefValues(brief) : {}),
    ...tiedValues,
    ...(onDealRow ? dealValues(onDealRow) : {}),
    ...(madeFrom ? madeFromValues(madeFrom) : {}),
    ...(forWho ? forValues(forWho) : {}),
  });
  // His card for it ("added to your Tasks", with the link to its row on Today): what he reads, not a second audit row.
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "system",
    content: reminder
      ? `⏰ Reminder set: "${args.title}"${due ? ` for ${whenPT}` : ""}.`
      : `📋 Added to your Tasks: "${args.title}"${labels ? ` (${labels})` : ""}.${due ? ` Due ${whenPT}.` : ""}`,
    metadata: { platform: args.platform, dueAt: due ? due.toISOString() : null, link: `/app/today?tab=${tab}&focus=${task.id}`, cta: reminder ? "View reminder" : "View task" },
  });
  // WHAT IS ON FILE (rule 5): the task as its store wrote it (its title, its day or time, its priority and kind), never what was sent.
  const keptTitle = String(task.title ?? args.title);
  const keptDay = (task as { dueDay?: string | null }).dueDay ?? null;
  const keptDue = task.dueAt ? new Date(task.dueAt as unknown as string) : null;
  const keptWhen = keptDay ? `${sayDayOnly(keptDay)} (no time set)` : keptDue ? formatInZone(keptDue, tz) : "";
  const keptLabels = [task.priority && task.priority !== "medium" ? `${task.priority} priority` : "", task.kind && task.kind !== "needs_you" ? KIND_LABEL[task.kind as TaskKind] : ""].filter(Boolean).join(", ");
  const tied = `${onTenancy && !(tie && tie.tenancyId === onTenancy.id) ? ` It is filed under the tenant ${onTenancy.on}.` : ""}${onDealRow ? ` It is on the deal ${onDealRow.title}.` : ""}${onBuilding && !onTenancy ? ` It is about ${onBuilding.address}.` : ""}${onSearch ? ` It is on the client search ${onSearch.label}.` : ""}${forWho ? ` It is for ${forWho.name}, from your contacts.` : ""}${tie ? ` ${tieLine(tie)}` : ""}${searchNotFound ? ` There is no client search #${args.searchId} on file, so it is on no search.` : ""}`;
  let said: string;
  if (reminder) {
    // How it will ring, from what the account has, the way the scheduler decides it; a failed read is said, never guessed.
    let ring: string;
    try {
      const devices = due ? (await getPushTokensForBusiness(businessId)).length : 0;
      const owner = due && !devices && !biz.email ? await getUserById(Number((biz as { userId?: number }).userId)) /* businesses.userId is NOT NULL (Rule 4: no stand-in) */ : undefined;
      ring = ringWords(devices, ownerInbox(biz, owner));
    } catch (e) {
      console.error(`[reminder] biz=${businessId}: how it rings could not be read: ${(e as Error)?.message}`);
      ring = "though how it reaches you could not be read just now";
    }
    const snooze = `\n\n${forClaude(`change_record with kind task, targetId ${task.id}, op snooze and patch.dueAt (ISO in his zone) sets when it rings, once he gives a time.`)}`;
    said = keptDay ? `Done: "${keptTitle}" is under Reminders on Today for ${keptWhen}. No time is on it, so it rings at 8:00 AM that day, ${ring}, so it is not missed; say a time and it rings then instead.${tied}${snooze}`
      : keptDue ? `Done: I'll remind you "${keptTitle}" on ${keptWhen}, ${ring}. It will also be said here in the chat when it rings, and it stays under Reminders on Today until you mark it done or snooze it.${tied}`
      : `Done: "${keptTitle}" is under Reminders on Today. No time is on it, so it will not ring.${tied}${snooze}`;
  } else {
    said = `Done: "${keptTitle}" is on ${where}${keptLabels ? ` (${keptLabels})` : ""}.${keptDay ? ` It's for ${keptWhen}.` : keptDue ? ` It's due ${keptWhen}, and I'll remind you then.` : ""} Find it under Tasks on Today.${tied}`;
  }
  const after: RecordRow = { id: task.id, label: task.title, fields: { title: task.title, priority: task.priority, kind: task.kind, dueAt: task.dueAt ? new Date(task.dueAt).toISOString() : null, reminder: !!task.reminder } };
  return { before: { id: task.id, label: task.title, fields: {} }, after, changed: [{ field: "title", after: task.title }], said };
}

type OpenRow = { id: number; title: string | null; status: string; scheduledActionName?: string | null };

/**
 * "CLEAR MY LIST" (New feature 6): the open to-dos Claude names by #id marked done, through the task's one door to done
 * (taskStore.ts completeTask: its line and its Done line, G3.5), all in this one change: one undo by its number reopens
 * every one. Scheduled sends are not to-dos; a row the trade closes another way stays open, said with why.
 */
async function clearTasks(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  let rows: OpenRow[];
  try { rows = (await getTasksByBusiness(businessId)) as OpenRow[]; }
  catch { return refuse("Your open list could not be read just now. Nothing was marked done."); }
  const open = rows.filter((t) => t.status !== "done" && t.status !== "merged" && t.status !== "cancelled" && !t.scheduledActionName);
  if (!open.length) return refuse("Your list is already clear. Nothing to mark done.");
  const done: string[] = [];
  const missing: number[] = [];
  const kept: string[] = [];
  for (const id of patch.taskIds as number[]) {
    const t = open.find((x) => x.id === id);
    if (!t) { missing.push(id); continue; }
    try {
      const r = await completeTask(businessId, id, ctx.actor === "agent" ? "crew" : "owner", { said: ctx.reason || undefined /* Rule 4: no words he did not say */, idempotencyKey: ctx.idempotencyKey });
      if (r) done.push(t.title ?? `task ${id}`); else missing.push(id);
    } catch (e) {
      // The trade closes this one another way (a lead: signed or lost): said, left open. Any other failure fails the change.
      if (e instanceof DoneRefused) { kept.push(e.message); continue; }
      throw e;
    }
  }
  const left = open.length - done.length;
  const label = `${done.length} task${done.length === 1 ? "" : "s"}`;
  return {
    before: { id: 0, label, fields: {} }, after: { id: 0, label, fields: {} }, wrote: done.length > 0, changed: [],
    said: [
      done.length ? `Marked ${done.length} done: ${done.join("; ")}.` : "Nothing was marked done.",
      missing.length ? `Not on your open list: ${missing.map((m) => `#${m}`).join(", ")}.` : "",
      ...kept,
      left > 0 ? `${left} still open.` : "Your list is clear.",
      done.length ? "Each is marked done, not deleted. One undo puts every one of them back." : "",
    ].filter(Boolean).join(" "),
  };
}

/** The task door's ops with their own behaviour (records/horizontal.ts puts them on the task contract's door). */
export const TASK_OPS: Record<string, OpSpec> = {
  add: {
    // Added by add_task now (plan 11-02, S10): its typed inputs, all required; this op runs only when that tool asks.
    internal: true, tool: "add_task", // its own tool; off change_record's list (batch A)
    effect: "internal", creates: true, fields: [],
    describe: "put a task or a reminder on his list (remind true for \"remind me\"; manager_only needs briefSteps, briefNeeds, briefDone)",
    form: ADD_FORM,
    run: addTask,
    check: async (_biz, _row, patch) => (typeof patch.title === "string" && patch.title.trim() ? null : `What is the task? Nothing was filed.\n\n${forClaude("op add takes title, the task in a few words as he said it.")}`),
    example: { say: "remind me Monday at 9 to call the supplier (today is 2026-10-09)", patch: { title: "Call the supplier", when: "2026-10-12T09:00", remind: true } },
  },
  clear: {
    effect: "internal", noTarget: true,
    describe: "mark several of his open tasks done at once, by their #ids (one undo puts them all back)",
    form: { taskIds: z.array(z.number().int().positive()).min(1).describe("The open tasks to mark done, each by its #id; for all of them, every #id on the open list.") },
    run: clearTasks,
    example: { say: "clear my list (tasks #4, #7 and #9 are open)", patch: { taskIds: [4, 7, 9] } },
  },
};
