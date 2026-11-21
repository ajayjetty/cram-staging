/**
 * What this trade finds MISSING across the whole book.
 *
 * THE QUESTION THAT DID NOT HAVE A TOOL
 *
 * From the owner, and it is the shape of the whole feature: *"which one does NOT have an
 * LOI?"* then *"okay, let's build it."* Find the gap, then close it. Asked live on
 * 2026-09-20 it ran `send_loi` three times and handed back one document, because every
 * tool this module owns reaches into ONE deal and nothing looked across them.
 *
 * So this reads the book and reports ABSENCES, each one named:
 *
 *   · agreed terms with no letter of intent drafted   → fill_letter
 *   · the other side's round sitting on the table     → the round's op from_file
 *   · a deal being negotiated with no terms recorded  → change_record (a round, op propose)
 *   · a tenant's repair reported and not dispatched   → dispatch_repair
 *   · a vendor message drafted and held, none sent     → approve_send
 *   · a dispatch nobody has closed                    → the repairs' view book
 *   · a deal nobody has touched in three weeks        → query_records (the deal's status view)
 *
 * IT CONTRIBUTES THROUGH THE MODULE INTERFACE. `REAL_ESTATE_MODULE.gaps` is the only way
 * these reach the owner. Shared code asks the registry for a module's gaps and joins them
 * with its own; it never imports this file and never learns a word of this vocabulary.
 *
 * SPLIT IN TWO, like its horizontal counterpart. `readDealBook` does the SQL;
 * `realEstateGapsFrom` turns rows into gaps and touches no database and no clock. Every
 * figure below is therefore a `.length` of rows a test can hand it, which is what makes
 * "the number is wrong" a failing test rather than a thing somebody notices in a demo.
 */
import { stageNow } from "../../../shared/dealStage";
import { and, eq } from "drizzle-orm";
import { deliverables } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { assertCounted, daysBetween, type Gap } from "../../gaps";
import { forClaude } from "../../whichOne";
import { isPurchaseKind } from "../../../shared/dealWords";
import { listDeals } from "./deals";
import { lastMovedMs as movedMs } from "./dealList";
import { foldRounds, standing, versionsByDeal, type Terms } from "./dealTerms";
import { roundsLessAsking } from "./listingDeals";
import { repairOf, type RepairRecord } from "./tenantOps";
import { repairTaskRows } from "./repairStore";
import { dealOpen } from "./entities/deal";

/**
 * How long a deal may sit before "nothing has moved" is worth saying.
 *
 * Three weeks, from the owner's own phrasing. Shorter and it fires on a deal that is
 * simply waiting on a third party, which the owner already knows about and did not ask
 * to be reminded of.
 */
export const STALE_DEAL_DAYS = 21;

/** How long a dispatched repair may stay open before it reads as forgotten. */
export const STALE_DISPATCH_DAYS = 7;

/** One round of terms, in the shape `standing()` reads. */
type Round = {
  version: number;
  status: string;
  authoredBy: string;
  createdAt: Date;
  fullTerms: Terms;
  note?: string | null;
  terms?: unknown;
};

/** A deal as the reader needs it: the record, its rounds, and whether its letter exists. */
export type DealBookRow = {
  id: number;
  title: string;
  stage: string;
  /** Last movement on the record itself, for the deals with no rounds at all. */
  updatedAtMs: number;
  /** Oldest first, already folded, so `standing` reads them the way every screen does. */
  rounds: Round[];
  /** A letter of intent or purchase offer already filed against this deal. */
  hasLetter: boolean;
  /** The deal's kind (tenant_rep, listing_lease, management ...): a closing is only for a lease or a sale (Improvement 128). */
  kind: string | null;
  /** How it ended, and its archive and delete marks: whether it is open is the deal record's question (entities/deal.ts dealOpen). */
  outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null;
  /** The deal's notes. */
  notes?: string | null;
};

export type RepairRow = Pick<RepairRecord, "status" | "issue" | "propertyLabel"> & Partial<Pick<RepairRecord, "taskId" | "urgency" | "heldDispatch">> & {
  createdAtMs: number | null;
  /** The day the vendor is scheduled for, when one is (Improvement 128): a dispatched repair is late from then, not from its logging. */
  scheduledForMs?: number | null;
  /** False when the repair carries no number for a tenant (one the owner logged for a tenant with none on file; a repeat job, which has no tenant). */
  tenantNumber?: boolean;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * The latest movement on a deal: its newest round, or the record's own timestamp.
 *
 * The arithmetic itself lives in dealList, because the deal LIST answers "which have not
 * moved in two weeks" with it. Two definitions of "quiet" and this gap card and that list
 * contradict each other, on the same screen, about the same deals.
 */
const lastMovedMs = (d: DealBookRow): number => {
  // The listing's asking is no move on the deal (night #41): only the rounds after it count.
  const moved = roundsLessAsking(d.rounds, d.kind);
  return movedMs(moved.length ? moved[moved.length - 1].createdAt : null, d.updatedAtMs);
};

/**
 * Rows in, gaps out. Pure: no database, no clock, no module state.
 *
 * Only OPEN deals are considered. A closed deal with no letter is not a gap, it is
 * history, and counting it would make every number here grow for ever.
 */
export function realEstateGapsFrom(book: DealBookRow[], repairs: RepairRow[], nowMs: number): Gap[] {
  const open = book.filter((d) => dealOpen(d));
  const out: Gap[] = [];

  // ── Blocked on the owner ────────────────────────────────────────────────────

  /**
   * THE ONE THE OWNER ASKED FOR, in its negative form.
   *
   * Agreed terms mean the negotiation landed. The letter is the next physical act and
   * nothing downstream can happen without it, so a deal sitting here is stopped dead on
   * the owner. `names` carries the deals themselves: "which ones do NOT have it" is a
   * list of addresses, and a bare count answers it with nothing anybody can act on.
   */
  // A DEAL UNDER CONTRACT IS PAST ITS LETTER (the realtor's briefing, 10-09: "draft the letter of intent" was
  // recommended for a purchase already under contract, with its signed agreement on file). By the deal's stored
  // stage; no word read. And the paper is named by the deal's stored kind: a purchase offer on a sale.
  const agreed = open.filter((d) => ["under_contract", "closing"].indexOf(stageNow(d.kind, d.stage)) < 0 && d.rounds.some((r) => r.status === "accepted"));
  const noLetter = agreed.filter((d) => !d.hasLetter);
  for (const sale of [false, true]) {
    const these = noLetter.filter((d) => isPurchaseKind(d.kind) === sale);
    if (!these.length) continue;
    const n = these.length;
    const paper = sale ? "purchase offer" : "letter of intent";
    out.push({
      key: sale ? "deal_agreed_no_offer" : "deal_agreed_no_letter",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "deal has", "deals have")} agreed terms and no ${paper} on file:`,
      names: these.map((d) => d.title),
      next: sale
        ? {
            tool: "fill_letter",
            say: forClaude(`fill_letter {"dealId":${these[0].id},"templateId":<his purchase offer form's #id>} (${these[0].title}) fills his own form from the agreed round; it drafts, nothing is sent.`),
            press: `Draft the purchase offer for ${these[0].title}`, label: "Draft the purchase offer",
          }
        : {
            tool: "fill_letter",
            say: forClaude(`fill_letter {"dealId":${these[0].id},"templateId":<his letter form's #id>} (${these[0].title}) fills his own template from the agreed round; it drafts, nothing is sent.`),
            // One tap drafts it: a letter for him to read, nothing sent (a tool that only drafts).
            press: `Draft the LOI for ${these[0].title}`, label: "Draft the LOI",
          },
    });
  }

  /**
   * Their round, on the table, unanswered. `standing()` decides what "on the table"
   * means, and it is the same reading the deal book and the status tool use.
   */
  const theirMove = open.filter((d) => {
    const s = standing(d.rounds);
    return !!s.onTable && s.onTable.authoredBy === "them";
  });
  if (theirMove.length) {
    const n = theirMove.length;
    const waited = Math.max(
      ...theirMove.map((d) => daysBetween(standing(d.rounds).onTable!.createdAt.getTime(), nowMs)),
    );
    out.push({
      key: "deal_counter_unanswered",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "deal has", "deals have")} the other side's round on the table, the oldest ${waited} ${plural(waited, "day", "days")} waiting on you:`,
      names: theirMove.map((d) => d.title),
      next: {
        tool: "change_record",
        say: forClaude(`change_record kind terms_round op from_file with dealId ${theirMove[0].id} (${theirMove[0].title}), fromFile (their draft's upload #id) and review true checks it against what was agreed and records their round on his yes.`),
        press: `Read their counter on ${theirMove[0].title}`, label: "Read their counter",
      },
    });
  }

  /** Under negotiation with no round recorded at all: the figures live only in email. */
  const negotiatingBlank = open.filter((d) => stageNow(d.kind, d.stage) === "negotiating" && d.rounds.length === 0);
  if (negotiatingBlank.length) {
    const n = negotiatingBlank.length;
    out.push({
      key: "deal_negotiating_no_terms",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "deal is", "deals are")} in negotiation with no terms recorded:`,
      names: negotiatingBlank.map((d) => d.title),
      next: {
        tool: "change_record",
        say: forClaude('save_round {"dealId":<the deal\'s #id>,"side":"ours" or "theirs", figures, wordTerms, dates, dropped} files the round exactly as he gives them.'),
      },
    });
  }

  /**
   * A tenant reported it and nobody has been sent. This one has somebody waiting.
   *
   * Every open one, every time it is asked (the test lane, 10-07: an emergency roof leak was
   * named, then gone a minute later). Nothing here is shown once, capped or remembered between
   * reads: a repair leaves this list only when its record changes. Emergencies are named first.
   */
  const urgentFirst = (rs: RepairRow[]) => [...rs.filter((r) => r.urgency === "emergency"), ...rs.filter((r) => r.urgency !== "emergency")];
  const repairName = (r: RepairRow) => `${r.issue} at ${r.propertyLabel}${r.urgency === "emergency" ? " (urgent)" : ""}`;
  const undispatched = urgentFirst(repairs.filter((r) => r.status === "open"));
  if (undispatched.length) {
    const n = undispatched.length;
    out.push({
      key: "repair_not_dispatched",
      priority: "blocked",
      count: n,
      said: `${n} repair ${plural(n, "request has", "requests have")} come in and nobody has been sent:`,
      names: undispatched.map(repairName),
      next: {
        tool: "change_record",
        // A reply to the tenant is promised only where there is a number to send it to: a repair
        // the owner logged for a tenant with no number has none (New feature 62, found by its
        // reader), and the dispatch looks the contact up again when it drafts.
        say: undispatched[0].tenantNumber === false
          ? forClaude(`dispatch_repair with the repair's #id drafts the vendor message for the repair "${undispatched[0].issue}", and a reply to the tenant if a number for them is on file by then; both are held, nothing sends without his yes.`)
          : forClaude(`dispatch_repair with the repair's #id drafts the vendor message for the repair "${undispatched[0].issue}" and the reply to the tenant; both are held, nothing sends without his yes.`),
        // One tap drafts the vendor's message and the tenant's reply, both HELD: nothing goes without his yes.
        press: `Draft the vendor message for the repair "${undispatched[0].issue}" at ${undispatched[0].propertyLabel}`, label: "Draft the dispatch",
      },
    });
  }

  /**
   * The vendor's message is drafted and HELD, and none has gone. The record's status reads
   * "dispatched" from the draft on, so this list used to drop the repair at that moment: an
   * emergency nobody had been sent for read as handled, and "Nothing is outstanding" came back.
   * Nobody is on the way until a vendor message is sent, so it waits on his yes, here.
   */
  const heldOnly = urgentFirst(repairs.filter((r) => r.status === "dispatched" && r.heldDispatch));
  if (heldOnly.length) {
    const n = heldOnly.length;
    const first = heldOnly[0];
    out.push({
      key: "repair_dispatch_held",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "repair has its", "repairs have their")} vendor message drafted and held for your yes; nothing has been sent:`,
      names: heldOnly.map(repairName),
      next: {
        tool: "approve_send",
        say: forClaude(first.taskId != null
          ? `approve_send with heldId ${first.taskId} sends the held vendor message for the repair "${first.issue}", only on his own yes after he has read it.`
          : `approve_send with the heldId sends the held vendor message for the repair "${first.issue}", only on his own yes after he has read it.`),
        // The button reads the drafts back; sending is his yes on the words in front of him, never one tap.
        press: "Which repair messages are waiting for my yes?", label: "Held dispatches", pressTool: "query_records",
      },
    });
  }

  // ── Past due ────────────────────────────────────────────────────────────────

  // Late from the day the vendor was scheduled (three days past it), else from its logging (Improvement 128).
  const stuckDispatch = repairs.filter((r) =>
    r.status === "dispatched" && !r.heldDispatch
    && (r.scheduledForMs != null
      ? daysBetween(r.scheduledForMs, nowMs) >= 3
      : r.createdAtMs !== null && daysBetween(r.createdAtMs, nowMs) >= STALE_DISPATCH_DAYS));
  if (stuckDispatch.length) {
    const n = stuckDispatch.length;
    out.push({
      key: "repair_dispatched_not_closed",
      priority: "overdue",
      count: n,
      said: `${n} dispatched ${plural(n, "repair has", "repairs have")} been open more than ${STALE_DISPATCH_DAYS} days:`,
      names: stuckDispatch.map((r) => `${r.issue} at ${r.propertyLabel}`),
      // The button reads; closing a repair is his to say once it is fixed, never one tap by mistake.
      next: { tool: "query_records", say: forClaude(`change_record kind repair op close on the repair's #id marks the repair "${stuckDispatch[0].issue}" done once he says it is fixed.`), press: "Which repairs are still open?", label: "Open repairs" },
    });
  }

  // ── Gone quiet ──────────────────────────────────────────────────────────────

  const stale = open.filter((d) => daysBetween(lastMovedMs(d), nowMs) >= STALE_DEAL_DAYS);
  if (stale.length) {
    const n = stale.length;
    const quietest = Math.max(...stale.map((d) => daysBetween(lastMovedMs(d), nowMs)));
    out.push({
      key: "deal_not_moved",
      priority: "aging",
      count: n,
      said: `${n} ${plural(n, "deal has", "deals have")} not moved in ${STALE_DEAL_DAYS} days or more, the quietest for ${quietest} days:`,
      names: stale.map((d) => d.title),
      next: {
        tool: "query_records",
        say: forClaude(`${stale[0].title} is deal #${stale[0].id}.`),
        press: `Where are we on ${stale[0].title}?`, label: "Where it stands",
      },
    });
  }

  return out.map(assertCounted);
}

/** What was read, in this trade's plain words, for the honest empty answer. */
export const REAL_ESTATE_CHECKED = ["every deal on file", "the repair requests", "your filed documents", "the vacancies being leased", "your leads"];

/**
 * THE SQL. Four reads, one per thing the gaps are about, all scoped to the business.
 *
 * `versionsByDeal` is one query for every round of every deal, not one per deal: the
 * pipeline used to make twelve round trips to the pooler to draw one screen.
 *
 * ⚠️ Sequential, not a Promise.all, for the reason written up in gapsHorizontal.ts: the
 * session pooler caps at 15 clients and these run alongside the horizontal reader's
 * seven inside the same turn. Four small indexed reads in a row cost a few milliseconds;
 * exhausting the pool costs the whole answer.
 */
export async function readDealBook(businessId: number): Promise<{ book: DealBookRow[]; repairs: RepairRow[] } | null> {
  const db = await getDb();
  if (!db) return null;

  const all = await listDeals(businessId);
  const rounds = await versionsByDeal(businessId);
  const letters = await db.select({ dealId: deliverables.dealId }).from(deliverables)
    .where(and(
      eq(deliverables.businessId, businessId),
      eq(deliverables.kind, "loi"),
      eq(deliverables.status, "ready"),
    ));
  // The repairs and their schedule from ONE read of the tasks, and a failed read is not caught
  // here: an empty list in its place told the owner his open repairs were gone (the test lane,
  // 10-07). The module's caller says the trade's records could not be read instead.
  const repairRows = await repairTaskRows(businessId);
  const repairs = repairRows.map(({ task, row, held }) => repairOf(task, row, held));

  /**
   * Which deals already have their letter.
   *
   * By the deal id the document keeps (its dealId column), which is what both drafting paths write
   * (loiWork.ts, buyWork.ts). Only that id: no title match stands in for a letter that
   * carries none (the owner, 10-05).
   */
  const byDealId = new Set<number>();
  for (const d of letters) {
    if (typeof d.dealId === "number") byDealId.add(d.dealId);
  }

  const book: DealBookRow[] = all.map((d) => {
    const folded = foldRounds(rounds.get(d.id) ?? [], d.kind) as unknown as Round[];
    return {
      id: d.id,
      title: d.title,
      stage: d.stage,
      updatedAtMs: new Date(d.updatedAt as unknown as string).getTime() || 0,
      rounds: folded,
      hasLetter: byDealId.has(d.id),
      kind: d.kind,
      outcome: d.outcome ?? null, archivedAt: d.archivedAt ?? null, deletedAt: d.deletedAt ?? null,
      notes: d.notes ?? null,
    };
  });

  // The day each repair's vendor is scheduled for, from the repair's own typed column.
  return {
    book,
    repairs: repairs.map((r) => {
      const on = r.facts.scheduledFor;
      const at = on ? Date.parse(`${on}T12:00:00Z`) : NaN;
      return {
        status: r.status,
        issue: r.issue,
        propertyLabel: r.propertyLabel,
        createdAtMs: r.createdAt ? new Date(r.createdAt).getTime() : null,
        scheduledForMs: Number.isFinite(at) ? at : null,
        tenantNumber: !!r.from,
        taskId: r.taskId,
        urgency: r.urgency,
        ...(r.heldDispatch ? { heldDispatch: true } : {}),
      };
    }),
  };
}

/** The module's contribution, as the interface declares it. */
export async function realEstateGaps(businessId: number, nowMs: number): Promise<Gap[]> {
  // EVERY READ HERE THROWS ON FAILURE (G8, the owner, 10-17): one softened to its empty value dropped its gap from
  // Today (tenants behind on rent vanished when the rent read failed). The module's caller says the trade's records
  // could not be read instead.
  const read = await readDealBook(businessId);
  if (!read) throw new Error("Database not available");
  // A vendor's quote over the owner's limit waits on him (New feature 50): blocked work, counted from the repairs.
  const waiting = await (await import("./repairRules")).quotesWaitingGap(businessId);
  // A move-in past its day with items still open (New feature 49): overdue work, counted from the move-ins.
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: await (await import("./zone")).zoneOf(businessId) });
  const late = await (await import("./entities/tenancyReads")).lateMoveInsGap(businessId, today);
  // A move-out day passed with the keys not back; a deposit past its return-by day and not sent (New feature 73): counted from the turns.
  const movingOut = await (await import("./entities/tenancyReads")).moveOutGaps(businessId, today);
  // A closing step past its date, and a closing date inside the next week (New feature 65): counted from the closings.
  const closingDates = await (await import("./closingRules")).closingGaps(businessId, today);
  // A listing broker asked three or more days ago who has not answered (New feature 64): counted from the checks and the answers.
  const unanswered = await (await import("./brokerCheck")).brokerCheckGap(businessId, nowMs, await (await import("./zone")).zoneOf(businessId));
  // A lease ending within 90 days with no renewal started (New feature 52): work going quiet, counted from the tenancies.
  const ending = await (await import("./tenancyBook")).leasesEndingGap(businessId, today);
  // A lease that has ended with the tenant still on file and no renewal settled, however long ago (the date table, 10-09).
  const ended = await (await import("./tenancyBook")).leasesEndedGap(businessId, today);
  // A tenant behind on rent with no promise still to come (Bug 190): money outstanding, counted from the tenancies.
  const behind = await (await import("./tenancyBook")).lateRentGap(businessId, today);
  // Leasing a vacancy (New features 47 and 48): a showing with no outcome, a next step that is due, a prospect gone quiet, counted from the rows.
  const leasing = await (await import("./leasingRules")).leasingGaps(businessId, nowMs);
  // An income recertification due within 60 days, or past (New feature 54): counted from the tenancies.
  const recert = await (await import("./tenancyBook")).recertificationsGap(businessId, today);
  // A lead's next step that is due, and leads gone quiet (New feature 63): counted from the leads.
  const leads = await (await import("./leadRules")).leadGaps(businessId, today);
  // A letter behind its deal's latest terms, and a letter or survey made and not sent (the test lane's T7 40 and 41).
  const papers = await (await import("./paperGaps")).paperGaps(businessId, nowMs);
  return [...realEstateGapsFrom(read.book, read.repairs, nowMs), ...papers, ...(waiting ? [waiting as Gap] : []), ...(late ? [late as Gap] : []), ...(movingOut as unknown as Gap[]), ...(unanswered ? [unanswered as unknown as Gap] : []), ...(closingDates as unknown as Gap[]), ...(behind ? [behind as Gap] : []), ...(ended ? [ended as unknown as Gap] : []), ...(ending ? [ending as Gap] : []), ...(recert ? [recert as Gap] : []), ...(leasing as unknown as Gap[]), ...(leads as unknown as Gap[])];
}
