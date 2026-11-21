/**
 * Mobile router, the phone's Today screen in ONE round-trip.
 *
 * The app is a thin face on the platform; this router only AGGREGATES what other
 * modules already compute (briefing feed item, pendingActionsForBusiness, aiTasks,
 * channel signals) into the shape a phone wants. No new business logic lives here -
 * approving still goes through tasks.approve (which executes Vic's sends), the
 * feed stays the source of truth, and every card carries an honest "what happens
 * if you say yes" line built from the task's own payload.
 */
import { MORNING_ASK } from "../../shared/knowledge";
import { zoneOfBusiness } from "./appointments";
import { weekWithRecords } from "../weekWork";
import { safeOnToday, stepsFor } from "../nextSteps";
import { orderGaps } from "../gaps";
import { readOutstanding } from "../whatsOutstanding";
import { isDraftOnlyFor, isReadToolFor, recordOpenFor, tryItFor } from "../verticalModule";
import { z } from "zod";
import { prefsOf, setPrefs } from "../notifyPrefs";
import { isValidTimezone } from "../timezone";
import { protectedProcedure, router } from "../_core/trpc";
import { ENV } from "../_core/env";
import {
  getBusinessByUserId,
  searchFeedItems,
  getChannelSignalsSince,
  getFeedByBusinessId,
  getTasksByBusinessId,
  getTasksByBusiness,
} from "../db";
import { pendingActionsForBusiness } from "../pendingActions";
import { summarizeSignals } from "../signals";
import { computeTaskUrgency } from "../../shared/urgency";
import { soft } from "../_core/soft";
import { heldGoes, heldStepOf, heldTitle, WAITING_FOR_YES, withCampaignSubjects } from "../heldSteps";
import { isExpoPushToken } from "../push";
import { getDb, insertChatMessage, upsertPushToken } from "../db";
import { and, desc, eq } from "drizzle-orm";
import { recordChanges } from "../../drizzle/schema";
import { HELD_RECORD_GONE, answerHeldById, changeZoneOf, describeChange } from "../records/change";
import { blanksToFillFor, moduleObjectFor, recordsFor } from "../verticalModule";
import { countDone, doneRows, readDone, splitTabs, type DoneReader } from "../today";
import { currentLogin } from "../_core/loginScope";
import { peopleNames } from "../people";

/** Who is reading Today, and the names on the account, for the Done tab (New feature 83). */
async function doneReader(businessId: number): Promise<DoneReader | undefined> {
  const people = await peopleNames(businessId).catch((e) => optionalRead("the names for the Done tab", e));
  if (!people || people.names.size < 2) return undefined;
  return { viewer: currentLogin()?.userId ?? null, holder: people.holder, names: people.names };
}
import { withoutEmDashesAt } from "../../shared/noDashes";

/** The fields on Today that hold our own wording. A name is a record's own and is left as it is. */
const TODAY_WORDING = new Set(["title", "label", "what", "why", "reason", "note", "line"]);
import { sentLog } from "../sentLog";
import { listFor } from "../customerChats";
import { modelFor, vendorAddress } from "../_core/models";
import { optionalRead } from "../notRead";
import { MAX_DOCUMENT_MB } from "../../shared/fileSize";

/**
 * WAITING FOR YOU, the changes held for a yes (New feature 1, what exists today). A change
 * the owner asked for in chat that waits for their word stays here until they answer it,
 * whichever conversation it was asked in. Picking up other held work is block 3.
 */
export async function heldChanges(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  // EVERY ONE STILL HELD, HOWEVER OLD (the desk, 10-15: no window hides a held thing from him; it read this week only).
  const held = await db.select().from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "held")))
    // Every one held (bug 5): it stopped at ten with no word of more.
    .orderBy(desc(recordChanges.id));
  if (!held.length) return [];
  const kinds = await recordsFor(businessId);
  const out: Array<{ id: number; title: string; line: string; kind: string; at: string; recordKind: string; recordId: number; gone?: true }> = [];
  // A time on a held change is said in his zone (changeZoneOf), read once for the list.
  const zone = await changeZoneOf(businessId);
  for (const h of held) {
    const kind = kinds.find((k) => k.kind === h.kind);
    const [row] = kind ? await kind.read(businessId, [h.recordId]) : [];
    // A RECORD GONE OR OF A KIND NOT ON FILE IS SHOWN, NEVER HIDDEN; ONE NOT READ IS THROWN, SO WAITING SAYS IT COULD NOT BE READ (the desk, 10-15): its name as the change
    // kept it, the line that says so, and no yes (`gone`); his no closes it.
    if (!kind || !row) {
      const before = (h.before ?? {}) as Record<string, unknown>;
      const name = String(before.title ?? before.name ?? "").trim();
      out.push({ id: h.id, title: name || (kind ? `A ${kind.label}` : "A held change"), line: HELD_RECORD_GONE, kind: kind?.label ?? "record", at: new Date(h.createdAt).toISOString(), recordKind: h.kind, recordId: h.recordId, gone: true });
      continue;
    }
    const patch = Object.fromEntries(Object.entries((h.patch ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")]));
    const { line } = describeChange(row, h.op, patch, (h.before ?? undefined) as Record<string, unknown> | undefined, zone);
    // Today's line is plain text: the chat's bold marks are taken off (the test lane's final retest, 10-15: raw "**").
    // parse-only: markdown bold marks
    out.push({ id: h.id, title: row.label, line: line.replace(/\*\*/g, ""), kind: kind.label, at: new Date(h.createdAt).toISOString(), recordKind: h.kind, recordId: h.recordId });
  }
  return out;
}

/**
 * WHAT IS HELD FOR HIS YES, FROM THE ROWS TODAY READS (the test lane's Flow 2, 10-15: a deal's status said "One thing is
 * held ... not tied to a deal" while Today held two, one of them that deal's own). Every step held for his yes and every
 * message his trade holds (sentLog, as Today's sends), and every change still held (heldChanges, as Today's), each
 * with the deal it is on by the step's typed dealId (or a letdown's), or the record a change is to. A read that fails throws.
 */
export async function waitingForYes(businessId: number): Promise<Array<{ what: string; change: boolean; dealId: number | null; recordKind?: string; recordId?: number }>> {
  let failed = "";
  const [rows, aiRows, changes] = await Promise.all([
    sentLog(businessId, { sinceDays: 30, notRead: (what) => { failed ||= what; } }),
    getTasksByBusinessId(businessId) as Promise<Array<{ id: number; status: string; title: string; payload?: unknown }>>,
    heldChanges(businessId),
  ]);
  if (failed) throw new Error(`${failed} could not be read`);
  // parse-only: an id with its #
  const idOf = (v: unknown) => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };
  const byId = new Map(aiRows.map((t) => [t.id, t]));
  const sends = rows.filter((r) => r.state === "held").map((r) => {
    const t = r.id.startsWith("waiting-") ? byId.get(Number.parseInt(r.id.slice("waiting-".length), 10)) : undefined;
    const step = t ? heldStepOf(t.payload) : null;
    const a = (step?.args ?? {}) as { dealId?: unknown; letdown?: { dealId?: unknown } };
    return { what: r.what, change: false, dealId: idOf(a.dealId) ?? idOf(a.letdown?.dealId) };
  });
  // An approval card with no held step of its own is on Today too, and not among the sends.
  const listed = new Set(rows.map((r) => r.id));
  const cards = aiRows.filter((t) => t.status === "awaiting_approval" && !listed.has(`waiting-${t.id}`)).map((t) => ({ what: t.title, change: false, dealId: null }));
  return [...sends, ...cards, ...changes.map((c) => ({ what: `a change to a ${c.kind}`, change: true, dealId: c.recordKind === "deal" ? c.recordId : null, recordKind: c.recordKind, recordId: c.recordId }))];
}

/**
 * A HELD STEP'S CARD ON TODAY, IN PLAIN WORDS (the desk, 10-10; his rule of 10-09, the screen says what, never how).
 * The card read "Email person" over "Runs it now, exactly as asked: <the email>.. <the email>. It sends an email.
 * Held for your yes; nothing has run.": a tool's name, the whole thing twice, a doubled full stop, and words of
 * how around the one thing he needs. Now: what it is, what goes (once), and that it waits for his yes. The route
 * keeps its shape; `held` is the one field added, so a screen can leave the crew member's name off this card.
 */
function heldCardOf(step: ReturnType<typeof heldStepOf>): { title: string; description: string } | null {
  if (!step) return null;
  const title = heldTitle(step.tool, step.args, step.said, step.fromFile);
  return { title, description: heldGoes(step) };
}

/** "Approve = this happens." Built from the payload, never guessed. */
function blastRadius(payload: unknown): string {
  const p = payload as any;
  if (p?.vicOutreach) {
    const channel = p.channel === "sms" ? "text" : "email";
    return `Sends one ${channel} to ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.customerName ?? "the customer"} (${p.to ?? "on file"}).`;
  }
  // A step held in the conversation (New feature 32): the one thing he needs under what it is. What goes is the
  // card's own text (heldCardOf, below); no tool's name and no word of how (the desk, 10-10).
  const held = p?.heldStep as { tool?: string; shown?: string } | undefined;
  if (held?.tool) return WAITING_FOR_YES;
  return "Marks this task approved for the crew to execute.";
}

/**
 * Today for one business: the briefing, the four tabs (New feature 1) and what the phone's
 * older builds read. The owner's screen and the staff view (server/routers/staff.ts) both
 * read it, so staff see exactly what the owner sees.
 */
/** The parts of Today that state what he has, each on its own tab: a part whose read failed is named, never shown as empty. */
export type TodayPart = "tasks" | "waiting" | "done" | "week";

export async function todayFor(biz: { id: number; name: string }, opts: { allDone?: boolean } = {}) {
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
  // A READ THAT FAILS IS NOT "NONE" (the desk, 10-10; his rule of 10-08). Every read here is softened so one failed
  // read does not blank the whole of Today (_core/soft.ts). But a softened read handed back its empty value and
  // nothing else, so with the tasks unreadable Today said "No open tasks" and "Nothing is waiting on you", on the
  // web and on the phone. Each read that feeds a part of Today that states what he has now also says, when it
  // fails, WHICH part could not be read (`notRead`); the screen says so in that part's place. A working read
  // returns exactly what it did; `notRead` is absent when nothing failed.
  const notRead = new Set<TodayPart>();
  const part = <T,>(parts: TodayPart[], p: Promise<T>, empty: T, label: string): Promise<T> =>
    soft(p.catch((e: unknown) => { for (const x of parts) notRead.add(x); throw e; }), empty, label);
  const [feed, pending, tasks, ownerTasks, signalRows, doneLines, held, sentRows, toFill, chats, doneTotal] = await Promise.all([
    soft(getFeedByBusinessId(biz.id), [], "mobile:feed"),
    part(["waiting"], pendingActionsForBusiness(biz.id), { items: [], count: 0, topPick: null, restCount: 0 }, "mobile:pending"),
    part(["waiting"], getTasksByBusinessId(biz.id), [], "mobile:tasks"),
    part(["tasks"], getTasksByBusiness(biz.id), [], "mobile:ownerTasks"),
    part(["week"], getChannelSignalsSince(biz.id, since), [], "mobile:signals"),
    // The newest 60, or every line after the Done tab's "N more" tap (bug 5).
    part(["done"], readDone(biz.id, opts.allDone ? null : 60), [], "mobile:done"),
    part(["waiting"], heldChanges(biz.id), [], "mobile:held"),
    // The sent log and the two readers under it soften their own reads: each tells us here when one failed.
    part(["waiting", "week"], sentLog(biz.id, { sinceDays: 30, notRead: () => { notRead.add("waiting"); notRead.add("week"); } }), [], "mobile:heldSends"),
    part(["waiting"], blanksToFillFor(biz.id, () => notRead.add("waiting")), [], "mobile:blanks"),
    // Every chat waiting on him (bug 5): it read the newest 30 and kept the waiting ones, so an older one waiting was lost.
    part(["waiting"], listFor(biz.id, null, "waiting"), [], "mobile:customerChats"),
    part(["done"], countDone(biz.id), 0, "mobile:doneTotal"),
  ]);
  // HIS TRADE'S OWN ROWS, AS THEY READ ON TODAY (Bugs 230 and 231). A trade keeps some of its
  // records on rows of his list. A row that only holds a message for his yes is under "waiting
  // for your yes" already (sends, below) and is not shown among his tasks as well; a row that is
  // a record of the trade's reads as one plain line, not as the record's own text. The trade
  // says which, through one hook; with no trade, or a row that is not the trade's, nothing changes.
  // His trade not read: its own rows on his list would be shown as the records' raw text, so his tasks are not read.
  const trade = await part(["tasks"], moduleObjectFor(biz.id), null, "mobile:trade");
  // What the trade's rows need read once (its own records); not read: his tasks are not read, as above.
  const todayCtx = trade?.todayContext ? await part(["tasks"], trade.todayContext(biz.id), undefined, "mobile:trade-context") : undefined;
  const nowMs = Date.now();
  // ONE HELD THING IS ONE CARD (the desk, 10-10). A step held for his yes is saved once and was listed twice:
  // as an approval below (Approve, Not now) and again here, because the sent log lists every held step too
  // (Send, Not now); the tab counted both. A held step whose approval card IS shown is left out of this list. One
  // with no approval card of its own (a draft that is no approval) still shows here, so nothing held ever leaves Today.
  // EVERY ONE HAS A CARD, NEWEST FIRST (the desk, 10-15: no cut; it was the newest twenty, from the first aggregator
  // of 09-11): newest by when it was made, then by its number.
  const madeAt = (t: { createdAt?: unknown }) => { const ms = new Date(t.createdAt as string).getTime(); return Number.isFinite(ms) ? ms : 0; };
  const awaitingNewest = (tasks as Array<{ id: number; status: string; createdAt?: unknown; payload?: unknown }>)
    .filter((t) => t.status === "awaiting_approval").sort((a, b) => madeAt(b) - madeAt(a) || b.id - a.id);
  const approvalsShown = new Set(awaitingNewest.map((t) => t.id));
  // A held campaign's card carries its subject, read from the campaign when the card is made (heldSteps.ts).
  const heldOnCards = awaitingNewest.flatMap((t) => { const step = heldStepOf(t.payload); return step ? [{ id: t.id, step }] : []; });
  const namedOnCards = await withCampaignSubjects(biz.id, heldOnCards.map((h) => h.step)).catch((e) => { optionalRead("the held campaigns' subjects", e); return heldOnCards.map((h) => h.step); });
  const stepOfCard = new Map(heldOnCards.map((h, i) => [h.id, namedOnCards[i]] as const));
  const hasApprovalCard = (sendId: string) => sendId.startsWith("waiting-") && approvalsShown.has(Number.parseInt(sendId.slice("waiting-".length), 10));
  // What waits for his yes, AS SHOWN (the newest twenty). A row is left out of his tasks only
  // when its message is in this list: with more than twenty waiting, or when the list could not
  // be read, the older ones were in neither place (the reader, 10-01). A held send's id begins
  // with the id of the row that holds it (verticals/types.ts, heldSends).
  const sendsShown = (sentRows as Array<{ id: string; what: string; to: { name: string; detail?: string }; state: string; at: Date; note?: string; heldStep?: boolean; needs?: string }>)
    // Every one (bug 5): it stopped at twenty with no word of more, so a held send past the twenty was on no list.
    .filter((r) => r.state === "held" && !hasApprovalCard(r.id));
  const rowsUnderSends = new Set(sendsShown.map((r) => Number.parseInt(r.id.startsWith("held-") ? r.id.slice("held-".length) : "", 10)).filter(Number.isFinite));
  const rowsShown = (ownerTasks as Array<Record<string, unknown> & { id: number; title: string; description: string | null; status: string }>).flatMap((t) => {
    const how = t.status === "done" ? null : trade?.todayRow?.(t as never, nowMs, zoneOfBusiness(biz as never), todayCtx) ?? null;
    if (how?.over || (how?.heldMessageOnly && rowsUnderSends.has(t.id))) return [];
    // Done on a row the trade closes another way asks which (a lead: signed or lost; the desk, 10-14).
    const asks = t.status === "done" ? null : trade?.doneAsks?.(t as never) ?? null;
    return [{ ...(how?.line ? { ...t, description: how.line } : t), ...(asks ? { doneAsks: asks } : {}) }];
  });
  // The four tabs (New feature 1): Tasks and Reminders from the task rows, Done from the log.
  const tabs = splitTabs(rowsShown as never);

  // Latest briefing (the feed is newest-first).
  const briefing = feed.find((f: any) => f.feedType === "briefing") ?? null;

  // The swipe stack: tasks whose approval EXECUTES through tasks.approve.
  const approvals = (awaitingNewest as any[])
    .map((t: any) => {
      // A held step's card, from the step itself, so one held before today's words reads the same way.
      const card = heldCardOf(stepOfCard.get(t.id) ?? null);
      return {
        id: t.id,
        agentType: t.agentType,
        title: card?.title ?? t.title,
        description: card?.description ?? t.description ?? "",
        priority: t.priority,
        blast: blastRadius(t.payload),
        createdAt: t.createdAt,
        ...(card ? { held: true } : {}),
        // A HELD THING THAT CANNOT GO OFFERS NO APPROVE (the test lane's Flow 2, 10-15: a letdown with no address showed
        // Approve): what it needs, as the step keeps it (its typed toProblem), in the button's place.
        ...(String((stepOfCard.get(t.id)?.args as { toProblem?: unknown } | undefined)?.toProblem ?? "").trim() ? { needs: String((stepOfCard.get(t.id)!.args as { toProblem?: unknown }).toProblem).trim() } : {}),
      };
    });

  // Receipts for "while you were away" (last 24h), every one (rule 1).
  const dayAgo = Date.now() - 24 * 3600_000;
  const recent = feed
    .filter((f: any) => new Date(f.createdAt).getTime() >= dayAgo && f.agentType !== "user" && f.feedType !== "briefing")
    .map((f: any) => ({ id: f.id, agentType: f.agentType, content: f.content, createdAt: f.createdAt }));

  // Your list, the owner's open work, ranked by the same deterministic urgency the web
  // queue and the briefing use. Scheduled items are left out: they run on their own and
  // a row with a Do-it button that was going to happen anyway is a lie about agency.
  const list = (rowsShown as any[])
    .filter((t) => t.status !== "done" && t.scheduledActionName == null)
    .map((t) => {
      const u = computeTaskUrgency(t as never);
      return {
        id: t.id, title: t.title, detail: t.description ?? "",
        level: u.level, reason: u.reason, score: u.score,
        captured: !!t.capturedFrom,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...row }) => row);

  // No em dash in a title, a label or a line of ours on Today, for rows written before the
  // titles were cleaned as well (the sweep of 10-01). What the owner typed is not in these fields.
  // THE NEXT STEP, EVERYWHERE (Improvement 46, second version): Claude's steps under his last
  // reply, then the gaps in the book, what he asks again and again, and tools he has never
  // used. No model call. The top of Today shows four; an empty chat shows five of the same.
  const steps = await soft(stepsFor(biz.id, {
    // The next step of every open record, from the flow map, first (the next best action).
    records: async () => (await import("../nextFromRecords")).nextStepsOfBook(biz.id),
    gaps: async () => orderGaps((await readOutstanding(biz.id)).gaps),
    isOpen: (type, id) => recordOpenFor(biz.id, type, id),
    tryIt: () => tryItFor(biz.id),
    isRead: (tool) => isReadToolFor(biz.id, tool, []),
    // The same readiness check as a step under a reply (Improvement 128).
    notReady: async (step) => (await import("../verticalModule")).stepNotReadyFor(biz.id, step as never),
    // One tap on Today or an empty chat is safe by accident: the tool reads, only drafts, or is held for his yes.
    safe: async (tool) => safeOnToday(tool, {
      reads: new Set((await isReadToolFor(biz.id, tool, [])) ? [tool] : []),
      draftsOnly: new Set((await isDraftOnlyFor(biz.id, tool)) ? [tool] : []),
    }),
  }), [], "mobile:next");
  const asButton = (s: { label: string; say: string; why: string }) => ({ label: s.label, say: s.say, why: s.why });
  // One thing he has not tried, a new one each day (Improvement 112): from his trade's flows and
  // every business's, safe to press from Today, its tool never run in his last 60 days.
  const tip = await soft((async () => {
    const { tipOfTheDay, toolsUsed } = await import("../featureTips");
    const flows = await (await import("../verticalModule")).flowsOfBusiness(biz.id);
    const used = await toolsUsed(biz.id);
    const safeTools = new Set<string>();
    for (const f of flows) {
      if (safeOnToday(f.tool, {
        reads: new Set((await isReadToolFor(biz.id, f.tool, [])) ? [f.tool] : []),
        draftsOnly: new Set((await isDraftOnlyFor(biz.id, f.tool)) ? [f.tool] : []),
      })) safeTools.add(f.tool);
    }
    const t = tipOfTheDay(flows, used, (tool) => safeTools.has(tool), Date.now());
    return t ? { flow: t.flow, say: t.say } : null;
  })(), null, "mobile:tip");

  return withoutEmDashesAt({
    business: { id: biz.id, name: biz.name },
    // The next steps under his last reply, while they are under a day old (Improvement 46): the
    // same buttons at the top of Today, on the web and the phone. Each sends its sentence.
    next: steps.slice(0, 4).map(asButton),
    // The same list for an empty chat, on the web and the phone.
    starters: steps.slice(0, 5).map(asButton),
    // A new chat is a place to begin work too (Improvement 127): the trade's core flows, then every business's.
    starts: await soft((async () => (await import("../verticalModule")).startsOfBusiness(biz.id))(), [], "mobile:starts"),
    tip,
    // Getting started (New feature 88): connect first, then three quick wins; null once all are done.
    activation: await soft((async () => (await import("../activation")).activationFor(biz.id))(), null, "mobile:activation"),
    list,
    // A line that names a page carries its link by name (the screen pass, 10-13); an added field, so the phone reads it as before.
    // ask: the one question at the end of the morning brief (the owner's knowledge feed, 10-22), for the web and the phone.
    briefing: briefing ? { content: (briefing as any).content, createdAt: (briefing as any).createdAt, ask: MORNING_ASK, ...((briefing as any).metadata?.open?.url ? { open: { label: String((briefing as any).metadata.open.label ?? "Open the page"), url: String((briefing as any).metadata.open.url) } } : {}) } : null,
    approvals,
    // The web queue beyond the swipe stack (campaign drafts, review replies, posts)
    //, shown as honest counts + the one top pick, linking into the web app.
    pending: { count: pending.count, topPick: pending.topPick, restCount: pending.restCount },
    signals: summarizeSignals(signalRows as any),
    recent,
    tasks: tabs.tasks,
    reminders: tabs.reminders,
    held,
    // Drafts held for a yes before they go (a trade's messages, review replies): the same rows
    // and buttons as the sent log, so Waiting for you is the one list (New feature 32).
    sends: sendsShown
      // `held`: a step held for his yes that has no approval card of its own (more are held than the cards shown).
      // A field added, so a screen can show it the same plain way as a card; the phone ignores it.
      .map((r) => ({ id: r.id, what: r.what, to: r.to.name, note: r.note ?? "", at: new Date(r.at).toISOString(), ...(r.heldStep ? { held: true } : {}), ...(r.needs ? { needs: r.needs } : {}) })),
    // Papers waiting on the owner's values (a letter's blanks), each with what goes in each blank.
    blanks: toFill.map((b) => ({ ...b, at: new Date(b.at).toISOString() })),
    // Customers on the website waiting on the owner: a booking, a price, a complaint (New feature 36).
    chats: chats.filter((c) => c.status === "waiting"),
    done: doneRows(doneLines as never, await doneReader(biz.id)),
    // How many Done lines there are in all, so the tab says how many more (bug 5). An added field; the phone reads `done` as before.
    doneTotal,
    // What we did this week, by kind, and what came of it (New feature 22): the same list on the
    // web's This week tab and the phone's, from the sent log already read above.
    // With the trade's own half as one more kind (the test lane's Flow 6, 10-15): a closed deal is part of his week.
    week: await part(["week"], weekWithRecords(biz.id, 7, sentRows as never), null, "mobile:week"),
    // Which parts could not be read just now, when any (see the top of this function). Absent when all were read.
    ...(notRead.size ? { notRead: Array.from(notRead).sort() } : {}),
  }, TODAY_WORDING);
}

/** A time of day from the phone, typed: hour 0-23, minute 0-59. */
const DAY_TIME = z.object({ hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) });

export const mobileRouter = router({
  /** Search the whole conversation + receipts. Plain substring match, the
   *  companion's real "search" is asking the crew; this is the owner's own plain text search. */
  searchFeed: protectedProcedure
    .input(z.object({ q: z.string().trim().min(2).max(80) }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const rows = await searchFeedItems(biz.id, input.q);
      return rows.map((f: any) => ({
        id: f.id, agentType: f.agentType, missionId: f.missionId,
        content: String(f.content ?? ""), createdAt: f.createdAt,
      }));
    }),

  /** Hold-to-talk transcription: short voice notes → exact text, via the same
   *  multimodal model the platform already runs. The transcript goes back to the
   *  composer for the owner to READ before sending, voice never skips the eyes. */
  transcribe: protectedProcedure
    .input(z.object({
      audioBase64: z.string().min(100).max(8_000_000), // ~6 MB of audio, plenty for 60s
      format: z.enum(["wav", "mp3"]).default("wav"),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { text: "" };
      // Direct Gemini API (same pattern as geoEngines.ts): the OpenAI-compatible
      // gateway only accepts text+image parts, but Google's own endpoint takes
      // audio natively as inline_data.
      const key = ENV.geminiApiKey;
      if (!key) return { text: "", error: "transcription not configured" };
      const res = await fetch(
        `${vendorAddress.geminiGenerate(modelFor.voiceNote())}?key=${key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: "Transcribe this voice note exactly as spoken, in the speaker's language. Return ONLY the transcript text, no commentary, no quotes. If nothing intelligible was said, return an empty string." },
                { inline_data: { mime_type: input.format === "mp3" ? "audio/mpeg" : "audio/wav", data: input.audioBase64 } },
              ],
            }],
            generationConfig: { maxOutputTokens: 500, temperature: 0 },
          }),
        },
      );
      if (!res.ok) {
        console.error("[mobile.transcribe] gemini error:", res.status);
        return { text: "", error: "couldn't transcribe just now" };
      }
      const data = await res.json() as any;
      const text = (data?.candidates?.[0]?.content?.parts ?? [])
        .map((p: any) => p?.text ?? "").join("").trim();
      return { text };
    }),

  /**
   * Getting started's review step (New feature 88): the review request a customer would get, texted
   * to his own number only. Nothing goes to any customer.
   */
  textReviewToMe: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { sent: false, say: "There is no business on this account yet." };
    return (await import("../activation")).textReviewToMe(biz.id);
  }),

  today: protectedProcedure
    .input(z.object({ allDone: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return null;
      // `allDone`: the Done tab's "N more" tap reads every line. Absent, Today reads as it always has.
      return todayFor(biz, { allDone: !!input?.allDone });
    }),

  /**
   * Yes or No to a change held for the owner's word, from the Waiting for you tab, or from its card's button in the chat (`said`: the
   * button's words). A press in the chat is answered here in code, with no model round (the owner 10-26), and both his words and the
   * answer are written into the conversation, so the thread reads as if he had typed it and the next turn sees what was done.
   */
  answerHeld: protectedProcedure
    .input(z.object({ id: z.number(), answer: z.enum(["yes", "no"]), said: z.string().trim().min(1).max(400).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { text: "No business on this login." };
      const text = await answerHeldById(biz.id, input.id, input.answer, await recordsFor(biz.id));
      if (!input.said) return { text };
      // The answer as he reads it: our note to Claude after it stays out of his thread (as approveSend.ts). parse-only: our own marker
      const shown = text.split("\n\n[For you, not the owner:")[0].trim();
      await insertChatMessage({ businessId: biz.id, role: "user", content: input.said, userId: ctx.user.id } as never);
      await insertChatMessage({ businessId: biz.id, role: "assistant", content: shown } as never);
      return { text: shown };
    }),

  /**
   * Register this device for notifications. Called on every launch, not only the first:
   * a reinstall issues a new token and the old one keeps "working" from our side while
   * landing nowhere, so the row is upserted with a fresh lastSeenAt each time.
   */
  registerPush: protectedProcedure
    .input(z.object({
      token: z.string().trim().min(10).max(255),
      platform: z.enum(["ios", "android"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { ok: false as const };
      // A malformed token is a client bug, and storing it would mean sending into the
      // void for ever while the dashboard counts it as a reachable device.
      if (!isExpoPushToken(input.token)) return { ok: false as const };
      await upsertPushToken({
        businessId: biz.id, userId: ctx.user.id,
        token: input.token.trim(), platform: input.platform ?? null,
      } as never);
      return { ok: true as const };
    }),

  /**
   * HIS NOTIFICATION CHOICES FROM THE PHONE (the owner's redesign, 10-22): each of the four kinds on or off, the daily question's
   * time, quiet hours (both null: none; they may run past midnight) and the zone those times are in. Kept as typed columns on
   * his login (notifyPrefs.ts); sendPush checks them before every notification to his phones, so a kind he turned off, or one
   * inside his quiet hours, is not sent even while the app is closed.
   */
  setNotifyPrefs: protectedProcedure
    .input(z.object({
      kinds: z.object({ knowledge_prompt: z.boolean(), waiting: z.boolean(), work_done: z.boolean(), reminder: z.boolean() }),
      dailyAt: DAY_TIME,
      quietFrom: DAY_TIME.nullable(),
      quietTo: DAY_TIME.nullable(),
      timezone: z.string().trim().min(1).max(64),
    }).refine((p) => (p.quietFrom == null) === (p.quietTo == null), { message: "Quiet hours need both a start and an end, or neither." })
      .refine((p) => isValidTimezone(p.timezone), { message: "That time zone is not one this server knows." }))
    .mutation(async ({ ctx, input }) => {
      await setPrefs(ctx.user.id, input);
      return { ok: true as const };
    }),

  /**
   * HIS NOTIFICATION CHOICES AS THIS SERVER HOLDS THEM, in setNotifyPrefs' shape, so the phone shows what is on file. A kind,
   * the daily time or the zone he never chose comes back null; quiet hours are null when he has none. No defaults are made up
   * here: the phone shows its own where the server holds nothing.
   */
  /**
   * THE LIMITS THE PHONE CHECKS A FILE AGAINST, FROM THE ONE PLACE THEY LIVE (the owner 10-24: the phone said 10 MB while the server
   * takes 50): a document's limit in MB (shared/fileSize.ts), so a file is never refused on the phone that the server would take.
   */
  limits: protectedProcedure.query(() => ({ documentMb: MAX_DOCUMENT_MB })),

  getNotifyPrefs: protectedProcedure.query(async ({ ctx }) => {
    // Without the database nothing on file can be read; saying "never chosen" then would be a guess, so the phone is told it failed.
    if (!(await getDb())) throw new Error("Database not available");
    const p = (await prefsOf([ctx.user.id])).get(ctx.user.id);
    return {
      kinds: {
        knowledge_prompt: p?.kinds.knowledge_prompt ?? null, waiting: p?.kinds.waiting ?? null,
        work_done: p?.kinds.work_done ?? null, reminder: p?.kinds.reminder ?? null,
      },
      dailyAt: p?.dailyAt ?? null,
      quietFrom: p?.quietFrom ?? null,
      quietTo: p?.quietTo ?? null,
      timezone: p?.timezone ?? null,
    };
  }),
});
