// One question, one answer.
//
// A single turn could previously emit five independent feed cards, "here's what I
// noticed", a market analysis, a partner carousel, a growth strategy, and the plan, each
// written by different code, none aware of the others, all racing to insert. The owner saw
// competitor photos appear before the reply, the answer land above their own question,
// approvals repeat under three steps, and the same follow-up question asked twice.
//
// Nothing owned the turn. Every new feature added another emitter competing with the rest.
//
// This is the fix: while a turn is open, a rich card hands its payload here instead of
// writing itself. At the end the turn emits ONE card containing all of them, in a fixed
// order. Same data, one answer.
//
// Uses AsyncLocalStorage because concurrent requests must not
// see each other's collector, and threading a context object through ~20 exec handlers
// would be a far larger change than the problem warrants.

import { AsyncLocalStorage } from "node:async_hooks";
import { tilesFromMarket } from "../replyTiles";
import type { TurnCard } from "../../shared/cards";
import type { PrintedList } from "../../shared/printedList";
import { withoutEmDashesAt } from "../../shared/noDashes";

/**
 * Something this turn produced, with enough to SHOW it in the reply.
 *
 * Every receipt used to end by sending the owner somewhere: "Open the Design Studio to
 * tweak the text", "Open the Social Media tab to review and approve it". The crew did the
 * work and then handed over directions to it, past a twenty-item sidebar, into a list of
 * fifty drafts, to find the one made ten seconds ago. Most owners will not make that trip,
 * and the ones who do stop trusting that anything real was made.
 *
 * `id` is a reference, not a snapshot, on purpose: a post's image is generated in the
 * background and arrives after the reply does, so the card reads the live row and fills in
 * when it is ready.
 */
export type ArtifactPreview = {
  kind: "social_post" | "design" | "microsite" | "website";
  id?: number;
  title?: string;
  /** The actual copy, for anything whose content IS text. */
  text?: string;
  imageUrl?: string | null;
  /** Still being generated, the card shows a placeholder rather than a broken image. */
  imagePending?: boolean;
  /**
   * The PUBLIC url of a page, when the artifact is one.
   *
   * A landing page has no image to show, so the page itself is the thumbnail, the card
   * renders it live rather than printing a link and hoping the owner opens it. Distinct
   * from `link`, which points at the editor inside the app.
   */
  url?: string;
  link?: string;
  /**
   * A page's own status when the turn made it (the realtor, 10-12: the card said a draft was live while the page showed
   * the draft banner). The card says draft or live by this, never by having an address. Absent on a turn made before.
   */
  status?: "draft" | "published";
};

/** The rich pieces one answer can contain. Each is optional; most turns have none. */
export type TurnPayload = {
  /** What this turn made, in the order it made it. See ArtifactPreview. */
  previews?: ArtifactPreview[];
  /** Local competitor table, density and demographics. */
  market?: unknown;
  /**
   * The proof numbers under the verdict, derived from `market`, never fetched.
   *
   * Added at READ time rather than by whoever set `market`, so a tile can never disagree
   * with the table it came from, and no caller has to remember to build them.
   */
  tiles?: unknown;
  /**
   * The business's own rating.
   *
   * Set alongside `market`, because the market analysis carries the PEERS' ratings and the
   * owner's rank, but never the owner's own star rating, there is no self row in that table.
   */
  selfRating?: number | null;
  /**
   * Every source the brief consulted, including the ones that found nothing or failed.
   *
   * This is the receipt behind the numbers in the reply. Shown FIRST in the crew panel,
   * because "what I checked" is what makes "you are 6th of 8" believable, a panel that
   * lists only what was MADE proves the crew was busy, not that it was right.
   */
  sources?: unknown;
  /** Nearby businesses to partner with or sell to. */
  partners?: unknown;
  /** The phased growth strategy. */
  strategy?: unknown;
  /** Where the crew is in the work the owner committed to, and what comes next. */
  mission?: unknown;
  /**
   * The closing offer, "here's what I'd do next, say the word".
   *
   * Collected rather than appended to the action's own note, because an action's note is
   * rendered as its own small receipt card ("Drafted an instagram post"), and a two-
   * paragraph offer does not belong inside a receipt. The turn emits it once, at the end.
   */
  closer?: string;
  /**
   * What the owner can PRESS to continue from this answer.
   *
   * The same offers `closer` states in prose, as data. They were rendered only as
   * `Say "Ask my recent customers for a Google review."`, a sentence the crew had just
   * written, handed back to the owner to retype. The prompt is composed server-side and
   * pinned to a real handler (see server/nextMoves.ts), so the button runs exactly what
   * was offered rather than something the owner had to phrase correctly.
   *
   * The prose stays: the reply is what gets fed to the next turn as history, and an offer
   * that exists only as a button is invisible to the model that has to honour it.
   */
  offers?: Array<{ label: string; prompt: string }>;
  /**
   * The result cards this turn's actions produced, a lapsed-customer list, a numbers
   * readout, a before/after, a schedule. See shared/cards.ts for why there are four shapes
   * and not one per tactic. Appended, like previews: a turn that ran two steps made two.
   */
  cards?: TurnCard[];
  /**
   * LINES THE MESSAGE OF FINISHED BACKGROUND WORK CARRIES EXACTLY AS GIVEN (the realtor, 10-09: he asked twice for
   * a finished draft to be checked, and the one message about it never said what was filled and what was not). The
   * message is written by a model from the tool's text (jobMessage.ts), and nothing there makes a line come out as
   * it went in. A line added here is counted by the tool from its own data and put into the message by code
   * (routers.ts capabilityJob); the model never writes it. Appended, like cards.
   */
  stated?: string[];
  /**
   * WHAT HE CAN DO WITH THE WORK THIS TURN STARTED, ONCE IT LANDS (the owner's priority, 10-21, #87): Claude's note's `ahead`,
   * kept on the answer's message, for the right panel's WHILE YOU WAIT (server/workspace.ts) while that work runs.
   */
  ahead?: string[];
  /**
   * THE LISTS OF RECORDS PRINTED UNDER THE ANSWER BY CODE (plan 11-03, Read printed by code): each from the rows a read found, by its
   * rows by the registry (records/renderRecords.ts printFound). Put in the message's words by code and kept on the
   * message by #id (routers.ts finishTurn), the last list shown.
   */
  printed?: PrintedList[];
};

type Scope = {
  payload: TurnPayload;
  /** Once closed, late writes fall through to the database rather than vanishing into a
   *  collector nobody will read. */
  closed: boolean;
  /** Where a card added under a key stands among the turn's cards (addTurnCard `same`). */
  cardAt?: Map<string, number>;
  /** How a list card is read again from the stored rows, by its `same` key, with the records it shows (#92). */
  cardRedo?: Map<string, { ids: Set<number>; redo: () => Promise<TurnCard | null> }>;
  /** The goal (missions.id) this turn is executing, when it is a goal turn. Read by
   *  insertFeedItem so EVERY row a goal turn writes, the user message, the answer card,
   *  each exec receipt, lands in that goal's lane without touching ~25 call sites. */
  missionId?: number;
  /** The signed-in person whose chat turn this is (Bug 58). Absent on scheduler, job and
   *  autopilot runs, so what only the owner may do is refused there. */
  userId?: number;
  /** The calls Claude asked for in the round now running, by name and arguments (setRoundCalls). */
  roundCalls?: Array<{ name: string; args: Record<string, unknown> }>;
  /** The rounds of terms this turn wrote, by deal, side and the round's own id (noteRoundMade). */
  roundsMade?: Array<{ dealId: number; side: "us" | "them"; roundId: number }>;
  /** What the reads of his records answered this turn, whole, in order (noteRecordsRead): a draft's figures are checked against them. */
  recordsRead?: string[];
  /** His documents this turn read (query_records kind document) or made (fileDocument), by #id: the draft door's typed facts (L-LOI 10-24). */
  documentsRead?: number[];
  /** His documents this turn or job filed (fileDocument), by #id, in the order filed: the document a send asked with it carries (0217). */
  documentsMade?: number[];
  /** The document jobs this turn queued behind it (2.7 G1): each its tool, what it makes its document for, and a send kept with it. */
  documentJobs?: QueuedDocumentJob[];
  /** A call of this turn answered with an ask, its request not done (noteRequestOpen): kept by the door for the call that answers it (FIX4 C). */
  requestOpen?: boolean;
  /** Steps a tool of the turn named, typed (an action of the fixed list and its record): put on the reply's Next card by code. */
  proposedSteps?: Array<{ action: string; on: { type: string; id: number } }>;
  /** The drafts this turn saved, newest last, each by its #id and what it is (L60: a picture retried made a second post). */
  draftsSaved?: Array<{ id: number; kind: string; title: string; content: string; platform: string; to: string }>;
  /** A form's map lines that passed a refused check, by the form's #id (holdMapLines): the next check of the turn adds only the lines put right. */
  heldMaps?: Map<number, Record<string, unknown>>;
  /** The client searches this turn changed or read by #id (noteSearchWorked): a task made in the turn is linked by code (BUILD-1031 1C). */
  searchesWorked?: number[];
  /** The lists of records this turn printed, being kept with the conversation (addTurnPrinted, item 2.8): each write, and how many were begun. */
  shownWrites?: Array<Promise<string | null>>;
  shownLists?: number;
};

const storage = new AsyncLocalStorage<Scope>();

/**
 * THE CALLS OF THE ROUND NOW RUNNING (the desk, 10-13, from the tester's #3572: putting a person on a deal redrafted the purchase offer,
 * and the purchase offer, asked for in the same round on the same deal, drafted it again: two drafts in one turn). The
 * chat sets them before it runs a round, so a tool can see that a later call in the same round does its work. No-op
 * outside a turn.
 */
export function setRoundCalls(calls: Array<{ name: string; args: Record<string, unknown> }>): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) scope.roundCalls = calls;
}

/**
 * A CALL THAT STOPPED TO ASK FOR A CORRECTED CALL, TYPED (the realtor's #3756, 10-15: the letter stopped with the exact fix,
 * the same call was counted as already run, and the loop ended his turn as "only repeated calls"). The tool marks it
 * where it builds that stop; the chat runs each call inside runCall and reads the mark, never the result's words.
 * Its own store per call, so calls running side by side never see each other's mark. No-op outside a call.
 */
const callStore = new AsyncLocalStorage<{ stopped?: boolean }>();
export async function runCall<T>(fn: () => Promise<T>): Promise<{ result: T; stopped: boolean }> {
  const mark: { stopped?: boolean } = {};
  const result = await callStore.run(mark, fn);
  return { result, stopped: mark.stopped === true };
}
export function markStoppedForCorrection(): void {
  const mark = callStore.getStore();
  if (mark) mark.stopped = true;
}

/**
 * WHAT HIS RECORDS ANSWERED THIS TURN (the owner's spec 10-22: every figure in a draft must appear in the SQL results Claude read for
 * it). The chat notes each read's result, whole, as Claude got it; the draft door checks a draft's figures against them. No-op
 * outside a turn.
 */
export function noteRecordsRead(result: string): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) (scope.recordsRead ??= []).push(result);
}

/**
 * HIS DOCUMENTS THIS TURN READ OR MADE, BY #ID (the owner 10-24: an email for one of his documents must carry it): typed ids from the
 * read's own rows and the document writer, never words. No-op outside a turn.
 */
export function noteDocumentsRead(ids: readonly number[]): void {
  const scope = storage.getStore();
  if (scope && !scope.closed && ids.length) scope.documentsRead = Array.from(new Set([...(scope.documentsRead ?? []), ...ids]));
}
/** The documents this turn read or made, by #id; empty outside a turn. */
export function documentsReadThisTurn(): number[] {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.documentsRead ?? [])] : [];
}

/** A document this turn or job filed, by #id (fileDocument): kept in the order filed. No-op outside a turn. */
export function noteDocumentMade(id: number): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) (scope.documentsMade ??= []).push(id);
}
/** A document job this turn queued behind it (2.7 G1): its tool, the deal or client search it makes its document for, and a send kept with it. */
export type QueuedDocumentJob = { documentJob: string; dealId?: number; searchId?: number; send?: { toContactId: number; note?: string | null } };
/**
 * A DOCUMENT JOB QUEUED BY THIS TURN (2.7 G1; routers.ts, where a slow tool's work is queued): kept on the turn so a send asked in a later round
 * of the same message is kept with it (sendWaits.ts); the job reads its send when it starts. Returns the entry itself; outside a turn, an
 * entry no one else reads.
 */
export function noteDocumentJobQueued(j: QueuedDocumentJob): QueuedDocumentJob {
  const scope = storage.getStore();
  if (!scope || scope.closed) return j;
  (scope.documentJobs ??= []).push(j);
  return j;
}
/** The newest document job this turn queued for this deal or search, of the jobs named, with no send kept yet; null when none. */
export function queuedDocumentJobFor(target: { dealId?: number; searchId?: number }, jobsOf: readonly string[]): QueuedDocumentJob | null {
  const scope = storage.getStore();
  if (!scope || scope.closed) return null;
  const all = (scope.documentJobs ?? []).filter((j) => !j.send && jobsOf.indexOf(j.documentJob) >= 0
    && ((target.dealId != null && j.dealId === target.dealId) || (target.searchId != null && j.searchId === target.searchId)));
  return all.at(-1) ?? null;
}

/** The documents this turn or job filed, by #id, in the order filed; empty outside a turn. */
export function documentsMadeThisTurn(): number[] {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.documentsMade ?? [])] : [];
}

/**
 * THIS CALL ASKED, ITS REQUEST NOT DONE (FIX4 C): said by the capability that answered with an ask and did not do what was asked (a send
 * asked with a document none was made for), so the door keeps the call and carries it into the call that answers (carriedRequest.ts).
 * No-op outside a turn.
 */
export function noteRequestOpen(): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) scope.requestOpen = true;
}
/** Whether the call just run said its request is still open, and clears it for the next call. False outside a turn. */
export function takeRequestOpen(): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed || !scope.requestOpen) return false;
  scope.requestOpen = false;
  return true;
}

/**
 * A CLIENT SEARCH THIS TURN WORKED ON, BY #ID (BUILD-1031 rule 1C: code sets the links, not the model): a change to it, or a read of it by
 * its #id. A task the turn makes is linked to the search when exactly one was worked on (taskOps.ts addTask). No-op outside a turn.
 */
export function noteSearchWorked(id: number): void {
  const scope = storage.getStore();
  if (scope && !scope.closed && Number.isInteger(id) && id > 0) scope.searchesWorked = Array.from(new Set([...(scope.searchesWorked ?? []), id]));
}
/** The client searches this turn changed or read by #id; empty outside a turn. */
export function searchesWorkedThisTurn(): number[] {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.searchesWorked ?? [])] : [];
}

/**
 * A STEP A TOOL OF THE TURN NAMED, TYPED (the owner 10-25: what he told as knowledge that changes a record is offered as its button):
 * its action of the fixed list (stepActions.ts) and its record; the chat puts it on the reply's Next card, built by code. No-op outside a turn.
 */
export function noteProposedStep(step: { action: string; on: { type: string; id: number } }): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) (scope.proposedSteps ??= []).push(step);
}
/** The steps the turn's tools named, in order; empty outside a turn. */
export function proposedStepsThisTurn(): Array<{ action: string; on: { type: string; id: number } }> {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.proposedSteps ?? [])] : [];
}

/**
 * A FORM'S MAP LINES THAT PASSED A REFUSED CHECK, HELD FOR THE TURN (the owner 10-26, setup speed: his two LOI setups took 88 s and 144 s, each
 * refused check answered by Claude writing the whole map again, about 2,000 tokens a round). The lines that passed are held by the form's #id;
 * the next check of the turn is those lines with the ones Claude puts right laid over them. Null clears it. No-op outside a turn.
 */
export function holdMapLines(templateId: number, lines: Record<string, unknown> | null): void {
  const scope = storage.getStore();
  if (!scope || scope.closed) return;
  if (lines) (scope.heldMaps ??= new Map()).set(templateId, lines);
  else scope.heldMaps?.delete(templateId);
}
/** The lines of a form's map held from a refused check of this turn; null when none (or outside a turn). */
export function heldMapLines(templateId: number): Record<string, unknown> | null {
  const scope = storage.getStore();
  return scope && !scope.closed ? scope.heldMaps?.get(templateId) ?? null : null;
}

/** A draft this turn saved, noted for the next draft call of the turn. No-op outside a turn. */
export function noteDraftSaved(d: { id: number; kind: string; title: string; content: string; platform: string; to: string }): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) (scope.draftsSaved ??= []).push(d);
}

/** The drafts this turn saved, in order; empty outside a turn. */
export function draftsSavedThisTurn(): Array<{ id: number; kind: string; title: string; content: string; platform: string; to: string }> {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.draftsSaved ?? [])] : [];
}

/** The results of this turn's reads of his records, in order; empty outside a turn or before any read. */
export function recordsReadThisTurn(): string[] {
  const scope = storage.getStore();
  return scope && !scope.closed ? [...(scope.recordsRead ?? [])] : [];
}

/** Record who is typing: the chat does, once, as it opens the turn. No-op outside a turn. */
export function setTurnUser(userId: number): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) scope.userId = userId;
}

/** The signed-in person of this chat turn; undefined anywhere else. */
export function turnUserId(): number | undefined {
  const scope = storage.getStore();
  return scope && !scope.closed ? scope.userId : undefined;
}

/** Declare which goal the current turn belongs to. No-op outside a turn. */
export function setTurnMission(missionId: number): void {
  const scope = storage.getStore();
  if (scope && !scope.closed) scope.missionId = missionId;
}

/** The goal the current turn is executing, if any, feed writes stamp this. */
export function currentTurnMissionId(): number | undefined {
  const scope = storage.getStore();
  return scope && !scope.closed ? scope.missionId : undefined;
}

/**
 * Run a turn with payload collection open.
 *
 * Returns whatever the turn returned, plus everything the rich cards contributed, so the
 * caller can emit them as a single answer.
 */
export async function withTurnPayload<T>(fn: () => Promise<T>): Promise<{ result: T; payload: TurnPayload }> {
  const scope: Scope = { payload: {}, closed: false };
  const result = await storage.run(scope, fn);
  // The lists printed are kept before the turn ends, so his next message reads them (item 2.8); one not kept is said with the answer.
  const notKept = (await Promise.all(scope.shownWrites ?? [])).filter((w): w is string => w != null);
  if (notKept.length) (scope.payload.stated ??= []).push(...notKept);
  scope.closed = true;
  return { result, payload: scope.payload };
}

/**
 * Offer a rich payload to the current turn.
 *
 * Returns true when it was collected, the caller must then NOT write its own feed card.
 * Returns false outside a turn (a scheduler run, a webhook), where writing a standalone
 * card is still the right behaviour.
 */
export function collectTurnPayload<K extends keyof TurnPayload>(key: K, value: TurnPayload[K]): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed) return false;
  // First writer wins. A turn that somehow produces two market analyses should show the
  // first, not silently swap it for a later one mid-render.
  if (scope.payload[key] === undefined) scope.payload[key] = value;
  return true;
}

/**
 * Add an artifact the reply should SHOW.
 *
 * Appends rather than first-writer-wins: a turn that makes a flyer and a post made both,
 * and the owner should see both. No-op outside a turn.
 */
export function addTurnPreview(preview: ArtifactPreview): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed) return false;
  (scope.payload.previews ??= []).push(preview);
  return true;
}

/**
 * Add a result card the reply should SHOW.
 *
 * Appends, never first-writer-wins. Returns false outside a turn, the headless (autopilot)
 * runner reads the payload itself and writes the lane card; a scheduler job with no turn
 * open has nowhere to put a card and should fall back to a plain feed row.
 */
export function addTurnCard(
  card: TurnCard,
  /**
   * THE SAME ANSWER GIVEN AGAIN IN ONE TURN IS ONE CARD, THE LAST (the owner's test account, 10-08, trace
   * #3307: a ranking run twice for one client, 6 fits then 10; the reply spoke of the second and the panel,
   * which opens the reply's first answer card, showed the first). A tool that runs again in a turn for the same
   * thing passes the same key: its new card takes the earlier card's place, where that one stood. Without a
   * key a card is appended, as every card was.
   */
  same?: string,
): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed) return false;
  const cards = (scope.payload.cards ??= []);
  const at = same ? scope.cardAt?.get(same) : undefined;
  if (at != null && at < cards.length) { cards[at] = card; return true; }
  cards.push(card);
  if (same) (scope.cardAt ??= new Map()).set(same, cards.length - 1);
  return true;
}

/**
 * A LIST CARD IS DRAWN AGAIN FROM THE STORED ROWS AFTER A WRITE TO ONE OF ITS RECORDS (#92, the owner's live test 10-22: after
 * "100D is $3.75 now" the listing card under the answer still showed $2.15, read before the change). The card's reader registers
 * how to read its records again (setCardRedo); a write calls redrawCardsShowing, and the card is read again in its place.
 */
export function setCardRedo(same: string, ids: number[], redo: () => Promise<TurnCard | null>): void {
  const scope = storage.getStore();
  if (!scope || scope.closed) return;
  (scope.cardRedo ??= new Map()).set(same, { ids: new Set(ids), redo });
}
export async function redrawCardsShowing(prefix: string, id: number): Promise<void> {
  const scope = storage.getStore();
  if (!scope || scope.closed || !scope.cardRedo) return;
  for (const [same, r] of Array.from(scope.cardRedo)) {
    // parse-only: our own card key's prefix
    if (!same.startsWith(prefix) || !r.ids.has(id)) continue;
    const card = await r.redo();
    if (card) addTurnCard(card, same);
  }
}

/**
 * Add a line of what the finished work counted (TurnPayload.stated), for Claude to say once in the finished work's message,
 * as data beside the tool's own answer (routers.ts capabilityJob; the owner's #61). Returns false outside a turn, where there
 * is no message to carry it.
 */
export function addTurnStated(line: string): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed) return false;
  (scope.payload.stated ??= []).push(line);
  return true;
}

/**
 * A LIST OF RECORDS PRINTED UNDER THE ANSWER (TurnPayload.printed; plan 11-03, Read printed by code): one per kind a turn, the last read of
 * that kind taking the earlier one's place, as its card does. Returns false outside a turn, where there is no answer to print it under.
 */
export function addTurnPrinted(list: PrintedList): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed) return false;
  const lists = (scope.payload.printed ??= []);
  const at = lists.findIndex((l) => l.kind === list.kind);
  if (at >= 0) lists[at] = list; else lists.push(list);
  // THE LIST SHOWN, KEPT WITH THE CONVERSATION (item 2.8): a list of records, in its printed order.
  if (list.noun && list.ids.length) addTurnShown(list.ids.map((id) => ({ kind: list.kind, id })));
  return true;
}

/**
 * A LIST OF RECORDS ON HIS SCREEN, KEPT WITH THE CONVERSATION (item 2.8; server/shownList.ts writes it): a printed list
 * (addTurnPrinted), or a list a card shows him (a survey's spaces, a tour's stops), each record by its kind and #id in the order
 * shown. "The second one" next is read from it (server/resolver.ts). Returns false outside a turn.
 */
export function addTurnShown(rows: Array<{ kind: string; id: number }>): boolean {
  const scope = storage.getStore();
  if (!scope || scope.closed || !rows.length) return false;
  const listNo = (scope.shownLists = (scope.shownLists ?? 0) + 1);
  (scope.shownWrites ??= []).push(import("../shownList").then(({ keepShown }) => keepShown(rows, listNo)));
  return true;
}

/**
 * THE LISTS THIS TURN PRINTED, ONCE KEPT (item 2.8): waits for every write begun so far; each that failed is said by what it could not
 * keep (never taken as kept, G8). [] when all are kept, or outside a turn.
 */
export async function shownKept(): Promise<string[]> {
  const scope = storage.getStore();
  if (!scope?.shownWrites?.length) return [];
  return (await Promise.all(scope.shownWrites)).filter((w): w is string => w != null);
}

/**
 * A RECORD ANSWER PRINTS ITS FACTS ONCE, IN THE CARD (the owner's yes, 11-05; OPERATING-RULES.md section 9): each list this turn printed
 * leaves the answer's words. A list of records a list card of the turn already shows (by kind and #id) is not made again; a tool's own
 * lines (a view, a summary) become one card of their own, every line kept (rule 1). Returns how many lists moved. No-op outside a turn.
 */
export function printedIntoCards(): number {
  const scope = storage.getStore();
  if (!scope || scope.closed || !scope.payload.printed?.length) return 0;
  const lists = scope.payload.printed.filter((l) => l.lines.length);
  const cards = (scope.payload.cards ??= []);
  for (const l of lists) {
    const onCard = !!l.noun && l.ids.length > 0 && cards.some((c) => {
      const about = (c as { about?: { records: Array<{ kind: string; id: number }> } }).about;
      return !!about && l.ids.every((id) => about.records.some((r) => r.kind === l.kind && r.id === id));
    });
    if (onCard) continue;
    const [head, ...rest] = l.noun ? [`${l.lines.length.toLocaleString("en-US")} ${l.lines.length === 1 ? l.noun.one : l.noun.many}`, ...l.lines] : l.lines;
    cards.push({ kind: "diff", title: head, changes: rest.map((after) => ({ field: "", after, state: "same" as const })),
      ...(l.ids.length ? { about: { read: true as const, records: l.ids.map((id) => ({ kind: l.kind, id })) } } : {}) } as TurnCard);
  }
  scope.payload.printed = [];
  return lists.length;
}

/** The lists this turn printed so far, in the order first printed (the answer's records narrow them: queryTool.ts showAnswered). */
export function turnPrinted(): PrintedList[] {
  const scope = storage.getStore();
  return !scope || scope.closed ? [] : (scope.payload.printed ?? []);
}

/**
 * The cards this turn has collected, for a change made before the turn ends (the growth plan's
 * starts put in the order Claude ranked them). Empty when no turn is open.
 */
export function turnCards(): TurnCard[] {
  const scope = storage.getStore();
  return !scope || scope.closed ? [] : (scope.payload.cards ?? []);
}

/** True when a turn is collecting, lets a caller skip expensive work it can't show. */
export function inTurn(): boolean {
  const scope = storage.getStore();
  return !!scope && !scope.closed;
}

/**
 * What the current turn has collected so far.
 *
 * Read at the point the single answer card is written, so the rich pieces travel with the
 * reply instead of arriving as separate inserts moments earlier.
 */
export function readTurnPayload(): TurnPayload {
  const payload = storage.getStore()?.payload ?? {};
  // Derived here so it happens exactly once, on the way out. An empty result is normal -
  // most turns never measure the market, and an empty array is dropped rather than
  // written, so the card does not carry a key that renders nothing.
  // Only when nobody set them from a better source. The brief carries a full
  // MarketPosition (peer medians, rank, sample size); the GEO report payload carries
  // only the table, so tiles derived from it would silently lose two of the three.
  const tiles = Array.isArray(payload.tiles) && payload.tiles.length
    ? (payload.tiles as unknown[])
    : tilesFromMarket(payload.market, payload.selfRating);
  // A card's titles, labels and lines carry no em dash, whoever built the card and whenever the
  // row it names was written (the sweep of 10-01). Drafted messages, record values, links and
  // what a button sends are not touched (shared/noDashes.ts, OUR_WORDING).
  const out = tiles.length ? { ...payload, tiles } : payload;
  return Array.isArray(out.cards) && out.cards.length ? { ...out, cards: withoutEmDashesAt(out.cards) } : out;
}
