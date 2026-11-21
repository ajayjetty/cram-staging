/**
 * THE BROKERAGE'S FLOW MAP (the next best action, from the records).
 *
 * For each record a brokerage works on and the state it is in, the one step that comes next.
 * Worked out by code from the rows, never by the model and never from his words:
 *
 *   deal (open)     their round on the table   Read their counter on <deal>
 *                   their counter just read    Record our answer to their counter on <deal>
 *                   agreed, no letter          Draft the LOI for <deal>
 *                   a listing, items missing   Ask the owner of <building> for what is still missing
 *                   agreed + letter, or under contract, no closing   Start the closing on <deal>
 *                   closing open, every step done                    Mark <deal> as won
 *                   our round out 3+ days      Remind me tomorrow to follow up on <deal>
 *   a building      a gap in the exports       Ask the listing broker about <address> for <client>
 *   (looked up)     no deal for the client     Start a deal for <client> on <address>
 *   move-out        walkthrough, keys, deposit  a line saying what he must tell (no button)
 *                   open repairs, the listing   What repairs are open at <building>? / List <unit>
 *
 * Which records: the ones this turn touched (the ids its tools were given, the deals it wrote),
 * or every open one for Today. Each step names its record; a figure is never put in one. Pure
 * where it can be (`stepForDeal`); the reads are below.
 *
 * A client search has no chain here (the owner's rule, 10-05): which survey, tour or page comes
 * next for a client is Claude's to propose, never a fixed sequence in code.
 */
import { stageNow } from "../../../shared/dealStage";
import { isEndedStage } from "../../../shared/dealStage";
import type { FlowStep } from "../types";
import { readDealBook, type DealBookRow } from "./gaps";
import { standing } from "./dealTerms";
import { listSearches } from "./scoreWork";
import { nameOfSearch } from "./clientSearch";
import { dealsWrittenThisTurn } from "./lastList";
import { sayUnit } from "./units";
import { theIssue } from "./repairWords";
import { dealOpen } from "./entities/deal";

const DAY_MS = 86_400_000;
/** How long our round may wait for an answer before a follow-up is the next step. */
export const FOLLOW_UP_DAYS = 3;

/** One deal's next step from its state. Pure. */
export function stepForDeal(
  d: Pick<DealBookRow, "id" | "title" | "stage" | "rounds" | "hasLetter" | "kind" | "outcome" | "archivedAt" | "deletedAt">,
  facts: { intakeMissing?: { label: string } | null; closingOpen?: boolean; closingDone?: boolean; counterRead?: boolean },
  nowMs: number,
): FlowStep | null {
  const on = { type: "deal", id: d.id };
  // A closed or lost deal has no next step here: the closing's op start refuses one (Improvement 128).
  if (!dealOpen(d)) return null;
  // A closing is for a lease or a sale, never a management engagement.
  const closes = d.kind === "listing_lease" || d.kind === "tenant_rep" || d.kind === "listing_sale" || d.kind === "buyer_rep";
  if (facts.closingOpen && facts.closingDone) {
    return { label: "Mark it won", say: `Mark ${d.title} as won`, why: "every closing step is done and the deal is still open", tool: "change_record", on };
  }
  const s = standing(d.rounds as never);
  if (s.onTable && s.onTable.authoredBy === "them") {
    // Read this turn: the next step is our answer, not reading it again (Improvement 128).
    if (facts.counterRead) return { label: "Answer their counter", say: `Record our answer to their counter on ${d.title}`, why: "their counter is read and waits for your answer", tool: "change_record", on };
    return { label: "Read their counter", say: `Read their counter on ${d.title}`, why: "their round is on the table, waiting on you", tool: "change_record", on };
  }
  if (d.rounds.some((r) => r.status === "accepted") && !d.hasLetter) {
    return { label: "Draft the LOI", say: `Draft the LOI for ${d.title}`, why: "the terms are agreed and no letter is on file", tool: "fill_document", document: "loi", on };
  }
  if (facts.intakeMissing) {
    return { label: "Ask the owner", say: `Ask the owner of ${facts.intakeMissing.label} for what is still missing`, why: "items are still missing from the owner", tool: "change_record", on };
  }
  // Agreed with its letter on file, or under contract, and no closing yet: the closing is next.
  if (closes && !facts.closingOpen && stageNow(d.kind, d.stage) !== "closing" && (stageNow(d.kind, d.stage) === "under_contract" || (d.rounds.some((r) => r.status === "accepted") && d.hasLetter))) {
    return { label: "Start the closing", say: `Start the closing on ${d.title}`, why: stageNow(d.kind, d.stage) === "under_contract" ? "it is under contract and no closing is open" : "the terms are agreed, the letter is on file, and no closing is open", tool: "change_record", on };
  }
  if (s.onTable && s.onTable.authoredBy === "us" && nowMs - new Date(s.onTable.createdAt).getTime() >= FOLLOW_UP_DAYS * DAY_MS) {
    return { label: "Remind me to follow up", say: `Remind me tomorrow to follow up on ${d.title}`, why: "your round has had no answer for days", tool: "change_record", on };
  }
  return null;
}

type Refs = { deals: Set<number>; moveOuts?: Set<number> };

/**
 * A move-out touched this turn has its next step shown (Improvement 108): a call of the general tools on a move-in by its #id,
 * or a tenancy's notice (which opens or uses its turn). Read from the call's typed kind and op, never its words.
 */
const movesTouched = (c: { tool: string; args: Record<string, unknown> }) =>
  ((c.tool === "change_record" || c.tool === "query_records") && c.args?.kind === "moveIn") || (c.tool === "change_record" && c.args?.kind === "tenancy" && c.args?.op === "give_notice");

// parse-only: our own "#n" id form
const idOf = (v: unknown): number | null => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };

/** A repair he logged in this turn: change_record on the repair's description with its op log (typed arguments, read as given). Pure. */
const loggedRepair = (x: { tool: string; args: Record<string, unknown> }): boolean => x.tool === "change_record" && x.args?.kind === "repair" && x.args?.op === "log";

/** The deals a turn touched: the ids its tools were given, and the deals it wrote. */
export function touchedBy(businessId: number, calls: Array<{ tool: string; args: Record<string, unknown> }>, sinceMs: number): Refs {
  const deals = new Set<number>();
  for (const c of calls) {
    const a = c.args ?? {};
    for (const k of ["dealId", "keepId"]) { const id = idOf(a[k]); if (id) deals.add(id); }
    for (const id of (Array.isArray(a.dealIds) ? a.dealIds : []).map(idOf)) if (id) deals.add(id);
  }
  // Written in this message: the deals its calls wrote on (lastList.ts, within the message only; item 2.8).
  for (const id of dealsWrittenThisTurn(businessId)) deals.add(id);
  return { deals };
}

/**
 * The next steps for these records, or (`all`) for every open deal, in the order
 * waiting on him first: a counter, a letter, the owner's items, a follow-up. One step per record.
 * Every read is strict (G8, 10-17): a read that fails throws, so no step is offered from a read that failed (a
 * "start a deal" for a client whose deal could not be read, a move-out step on a zone guessed).
 */
export async function brokerageNextSteps(
  businessId: number,
  which: { calls: Array<{ tool: string; args: Record<string, unknown> }>; sinceMs: number } | "all",
  nowMs = Date.now(),
): Promise<FlowStep[]> {
  const book = await readDealBook(businessId);
  const deals = (book?.book ?? []) as DealBookRow[];
  const searches = await listSearches(businessId);
  let refs: Refs;
  if (which === "all") {
    refs = { deals: new Set(deals.filter((d) => dealOpen(d)).map((d) => d.id)) };
  } else {
    // The deals by the ids the tools were given and the deals written this turn. A deal named in
    // words is never matched to a title here (the audit, 10-05): its step shows once Claude names it by id.
    refs = touchedBy(businessId, which.calls, which.sinceMs);
  }
  // Move-outs: by the id a move tool was given, or written this turn (a new move-out has no id yet).
  const moveTurns = new Set<number>();
  {
    const { moveIns } = await import("./entities/tenancyReads");
    const { isMoveOut } = await import("./entities/tenancyShared");
    const calls = which === "all" ? [] : which.calls.filter(movesTouched);
    if (which === "all" || calls.length) {
      const open = (await moveIns(businessId)).filter((m) => !m.closed && isMoveOut(m));
      if (which === "all") open.forEach((m) => moveTurns.add(m.recordId));
      else {
        for (const c of calls) { const id = c.args?.kind === "moveIn" ? idOf(c.args?.targetId) : null; if (id && open.some((m) => m.recordId === id)) moveTurns.add(id); }
        // A turn written this turn, by its own record's time (moveInStore.ts): the record is where a move-out is written.
        for (const m of open) if (m.updatedAt && m.updatedAt.getTime() >= which.sinceMs) moveTurns.add(m.recordId);
      }
    }
  }
  // A building looked up this turn (Improvement 109): by the address its file was read for (query_records kind property view file).
  const fileArgs = (c: { tool: string; args: Record<string, unknown> }) => (c.tool === "query_records" && c.args?.kind === "property" && c.args?.view === "file" ? (c.args.viewArgs ?? {}) as { address?: unknown; town?: unknown } : null);
  const looked = which === "all" ? [] : which.calls.map(fileArgs).filter((a): a is { address: string; town?: unknown } => !!a && typeof a.address === "string")
    .map((a) => ({ street: a.address.trim(), town: typeof a.town === "string" ? a.town.trim() : "" }));
  const leavingCall = (x: { tool: string; args: Record<string, unknown> }) => x.tool === "change_record" && x.args?.kind === "tenancy" && x.args?.op === "renewal" && (x.args?.patch as { status?: unknown } | undefined)?.status === "leaving";
  const renewalLeaving = which !== "all" && which.calls.some((x) => leavingCall(x) || loggedRepair(x));
  if (!refs.deals.size && !moveTurns.size && !looked.length && !renewalLeaving) return [];
  const { intakes } = await import("./listingIntake");
  const { closings } = await import("./closingRules");
  const openIntakes = (await intakes(businessId)).filter((r) => !r.closed && r.items.some((x) => !x.have));
  const allClosings = await closings(businessId);
  const closingDeals = new Set(allClosings.map((c) => c.dealId));
  const closingDone = new Set(allClosings.filter((c) => !c.ended && c.steps.length && c.steps.every((st) => st.done)).map((c) => c.dealId));
  // The deals whose counter was read from a file in this turn (change_record, the round's op from_file, by the deal's #id).
  const counterRead = new Set<number>();
  if (which !== "all") {
    for (const c of which.calls.filter((x) => x.tool === "change_record" && x.args?.op === "from_file")) {
      const id = idOf((c.args?.patch as { dealId?: unknown } | undefined)?.dealId);
      if (id) counterRead.add(id);
    }
  }
  // The deal book reads open deals; a deal touched this turn that is signed is read on its own.
  const { getDeal } = await import("./deals");
  const out: FlowStep[] = [];
  for (const id of Array.from(refs.deals)) {
    let d = deals.find((x) => x.id === id) as DealBookRow | undefined;
    if (!d) {
      const row = await getDeal(businessId, id);
      if (!row) continue;
      d = { id: row.id, title: row.title, stage: row.stage, rounds: [], hasLetter: true, updatedAtMs: 0, kind: row.kind, outcome: row.outcome ?? null, archivedAt: row.archivedAt ?? null, deletedAt: row.deletedAt ?? null };
      // A closed or lost deal read on its own has no step (stepForDeal), so nothing more is read for it.
    }
    const intake = openIntakes.find((r) => r.dealId === id);
    const step = stepForDeal(d, { intakeMissing: intake ? { label: intake.label } : null, closingOpen: closingDeals.has(id), closingDone: closingDone.has(id), counterRead: counterRead.has(id) }, nowMs);
    if (step) out.push(step);
  }
  if (moveTurns.size) out.push(...await moveOutSteps(businessId, Array.from(moveTurns), nowMs));
  // A repair logged this turn: its dispatch is next (Improvement 128), drafted for his yes.
  if (which !== "all" && which.calls.some(loggedRepair)) {
    const { listRepairRequests } = await import("./tenantOps");
    const fresh = (await listRepairRequests(businessId)).filter((r) => r.status === "open" && r.createdAt && new Date(r.createdAt).getTime() >= which.sinceMs - 1000);
    for (const r of fresh) out.push({ label: "Draft the dispatch", say: `Draft the dispatch for ${theIssue(r.issue)} at ${r.propertyLabel}`, why: "the repair is logged and no vendor is asked yet", tool: "change_record", on: { type: "repair", id: r.taskId } });
  }
  // A renewal answered "leaving" this turn: the space's listing is next (Improvement 128), not a line to read.
  if (which !== "all") {
    for (const c of which.calls.filter(leavingCall)) {
      const id = idOf(c.args?.targetId);
      if (!id) continue;
      const { currentTenancies } = await import("./tenancyStore");
      const t = (await currentTenancies(businessId)).find((x: { id: number }) => x.id === id) as { tenantName: string; unit?: string | null } | undefined;
      if (t) out.push({ label: "Open a listing", say: `Open a listing for the space ${t.tenantName} is leaving${t.unit ? `, ${sayUnit(t.unit)}` : ""}`, why: `${t.tenantName} is not renewing, and the space comes vacant`, tool: "change_record" });
    }
  }
  // No stored client of the conversation (item 2.8): a building's steps are its own.
  if (looked.length) out.push(...await buildingSteps(businessId, looked));
  return out;
}

/** Each move-out's next step, as the map shows it. One function says it (entities/tenancyShared.ts, moveOutStep). */
async function moveOutSteps(businessId: number, ids: number[], nowMs: number): Promise<FlowStep[]> {
  const { moveIns, openRepairsOf } = await import("./entities/tenancyReads");
  const { moveOutStep } = await import("./entities/tenancyShared");
  const { zoneOf } = await import("./zone");
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: await zoneOf(businessId) });
  const all = await moveIns(businessId);
  const out: FlowStep[] = [];
  for (const id of ids) {
    const m = all.find((x) => x.recordId === id);
    if (!m) continue;
    const s = moveOutStep(m, today, await openRepairsOf(businessId, m));
    if (s) out.push({ label: s.label, say: s.say, why: s.why, tool: s.tool, on: { type: "moveIn", id } });
  }
  return out;
}

/** What a move-out's step needs before it can be pressed, or null when it can. Read only. */
export async function moveOutNeeds(businessId: number, id: number, nowMs = Date.now()): Promise<string | null> {
  const { moveIns, openRepairsOf } = await import("./entities/tenancyReads");
  const { moveOutStep } = await import("./entities/tenancyShared");
  const { zoneOf } = await import("./zone");
  const m = (await moveIns(businessId)).find((x) => x.recordId === id);
  if (!m) return null;
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: await zoneOf(businessId) });
  return moveOutStep(m, today, await openRepairsOf(businessId, m))?.needs ?? null;
}

/** The broker is asked about these when no export states them: what a client needs to know first. */
const ASK_BROKER_ABOUT = ["asking rent", "when it is free"];

/**
 * A building's next steps (Improvement 109): the listing broker asked about what the exports
 * leave blank, for the client open in the chat; and a deal on it. Pure.
 */
export function stepsForBuilding(b: { address: string; listingId: number | null; missing: string[]; dealIds: number[] }, client: string | null, clientDealIds: Set<number>): FlowStep[] {
  const on = b.listingId != null ? { type: "listing", id: b.listingId } : undefined;
  const out: FlowStep[] = [];
  // parse-only: a typed field key in a typed list
  const ask = ASK_BROKER_ABOUT.filter((m) => b.missing.includes(m));
  if (client && b.listingId != null && ask.length) {
    out.push({ label: "Ask the listing broker", say: `Ask the listing broker about ${b.address} for ${client}: the ${ask.join(" and ")}`, why: `no export states the ${ask.join(" or ")}`, tool: "check_listings", ...(on ? { on } : {}) });
  }
  const clientHasDeal = b.dealIds.some((id) => clientDealIds.has(id));
  if (client && !clientHasDeal) out.push({ label: "Start a deal on it", say: `Start a deal for ${client} on ${b.address}`, why: `${client} has no deal on it`, tool: "change_record", ...(on ? { on } : {}) });
  else if (!client && !b.dealIds.length) out.push({ label: "Open a deal on it", say: `Open a deal on ${b.address}`, why: "no deal is open on it", tool: "change_record", ...(on ? { on } : {}) });
  return out;
}

async function buildingSteps(businessId: number, looked: Array<{ street: string; town: string }>): Promise<FlowStep[]> {
  const { buildingFacts } = await import("./propertyFile");
  const out: FlowStep[] = [];
  for (const l of looked) {
    const b = await buildingFacts(businessId, l.street, l.town);
    if (b) out.push(...stepsForBuilding(b, null, new Set()));
  }
  return out;
}
