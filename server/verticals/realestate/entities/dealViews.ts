/**
 * WHAT A DEAL IS, READ, DECLARED AS VIEWS ON ITS DESCRIPTION (deals rebuilt on the descriptions, 10-18). query_records runs
 * them by name (types.ts ViewSpec): a deal's status as it stands, its negotiation round by round and term by term, and the
 * deals waiting on someone. Each reads the deal's typed rows (the deal, its building, its people, its rounds, its closings)
 * and says them figures first, in his words; nothing here writes.
 */
import { periodSaid, toConfirm } from "../../../entities/datePrecision";
import { dateAsSaid, periodEndSql } from "../../../entities/datePrecision";
import { stageSaid } from "./dealWrites";
import { stageLabel } from "../../../../shared/dealStage";
import { isWonStage } from "../../../../shared/dealStage";
import { withTrack, withTracks } from "../dealTrackStore";
import { daySaid, figureSaid, momentSaid } from "../../../entities/display";
import { standing as roundsStanding } from "../dealTerms";
import { z } from "zod";
import { tasks } from "../../../../drizzle/schema";
import { rowsOf, type EntityStore } from "../../../entities/store";
import { TASK } from "../../../entities/horizontal/task";
import { dealRowsOf } from "../deals";
import { readTrack, trackView, trackWithStage } from "../dealStages";
import { OUR_COMMISSION_STORE } from "./index";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import type { Projection } from "../../../entities/defineEntity";
import { TERMS_ROUND, TERM_KEYS, TERM_LABELS, LEASE_TERMS, PURCHASE_TERMS, termFields, type TermKey } from "./termsRound";
import { CLIENT_ROLE, DEAL_KINDS, DEAL_STAGES, LEASE_BASIS_WORDS, PURCHASE_KINDS, roundWhose, type DealKind, type LeaseBasis } from "./vocabularies";
import { bothSidesNote, buildingOf, closingsOf, contractOfKind, dealRec, endedWhy, isListingKind, partiesOf, roundsOf, said, storeOfKind, type DealRec } from "./dealWrites";
import { notDone } from "../../../_core/notDone";
import { dealInBook, dealEnded, dealOpen } from "./deal";

const DAY_MS = 86_400_000;
/** One term of a round, figure first; his words beside it only when they say more than the figure. Null when the round has none. */
export function termSaid(f: Record<string, unknown>, k: TermKey): string | null {
  const words = f[k] == null ? null : String(f[k]);
  const value = f[`${k}Value`], unit = f[`${k}Unit`], on = f[`${k}On`];
  // A day said as a period (0182): as he said it, "June 2027, to confirm", never a day he did not give.
  const prec = f[`${k}OnPrecision`];
  if (typeof on === "string" && typeof prec === "string" && prec !== "day") return `${periodSaid(on, prec)}${toConfirm(prec, f[`${k}OnConfirm`] as boolean | null) ? ", to confirm" : ""}`;
  if (typeof on === "string") return daySaid(on);
  if (typeof value === "number" && typeof unit === "string") {
    const basis = f[`${k}Basis`] as string | null;
    // The figure types' one formatter (display.ts), its basis in his words.
    const fig = `${figureSaid(value, unit, { per: true })}${basis ? ` ${LEASE_BASIS_WORDS[basis as LeaseBasis] ?? said(basis)}` : ""}`;
    return f[`${k}Plain`] === false && words ? `${fig} (${words})` : fig;
  }
  return words;
}
/** The terms of a round, in the order its letter says them. */
function termsOf(kind: string, f: Record<string, unknown>): Array<{ k: TermKey; v: string }> {
  const order: readonly TermKey[] = (PURCHASE_KINDS as readonly string[]).indexOf(kind) >= 0 ? PURCHASE_TERMS : LEASE_TERMS;
  return order.map((k) => ({ k, v: termSaid(f, k) })).filter((x): x is { k: TermKey; v: string } => !!x.v);
}
const fieldsOf = (r: Projection) => rowOfProjection(TERMS_ROUND, r).fields;
// A round's whose by party (Flow 11, 10-23; vocabularies.ts roundWhose, the one rule): "the tenant's" on a tenant rep deal is our client's.
const whose = (r: Projection, kind: string | null | undefined) => roundWhose(kind, String(r.facts.authoredBy ?? ""));
const daysSince = (at: unknown, nowMs: number) => Math.max(0, Math.floor((nowMs - new Date(at as string).getTime()) / DAY_MS));

/**
 * WHERE THE NEGOTIATION STANDS, BY THE SCREEN'S OWN RULE (dealTerms.ts standing; one function per job, 10-19): the agreed round,
 * the amendments after it, and the round on the table, each the round's projection. The deal page, the board and these views
 * read one rule, so the chat never says a different round is agreed or on the table than the screen shows.
 */
export function standing(rounds: Projection[]): { agreed: Projection | null; amendments: Projection[]; onTable: Projection | null } {
  const as = rounds.map((p) => ({ p, status: String(p.facts.status), version: Number(p.facts.version), authoredBy: String(p.facts.authoredBy), createdAt: p.bookkeeping.createdAt as Date, fullTerms: {} }));
  const s = roundsStanding(as);
  return { agreed: s.agreed?.p ?? null, amendments: s.amendments.map((a) => a.p), onTable: s.onTable?.p ?? null };
}

/** Who a deal waits on, in a few words, and since how many days; null when it is ended or has no round on the table. */
export function waitingOf(d: DealRec, rounds: Projection[], nowMs: number): { on: "me" | "them"; line: string; days: number } | null {
  if (dealEnded(d)) return null;
  const { onTable } = standing(rounds);
  if (!onTable) return null;
  const days = daysSince(onTable.bookkeeping.createdAt, nowMs);
  const w = roundWhose(d.kind, String(onTable.facts.authoredBy ?? ""));
  if (onTable.facts.authoredBy === "them") return { on: "me", days, line: `${w} round ${String(onTable.facts.version)}, waiting on you ${days ? `for ${days} day${days === 1 ? "" : "s"}` : "since today"}` };
  if (onTable.facts.status === "draft") return { on: "me", days, line: `${w} round ${String(onTable.facts.version)} (your side) drafted, not sent yet` };
  return { on: "them", days, line: `${w} round ${String(onTable.facts.version)} (your side), waiting on the other side ${days ? `for ${days} day${days === 1 ? "" : "s"}` : "since today"}` };
}

// ── what is holding it up (the owner's order 10-29, item 4) ─────

/** The name on a login, or null when it has none or cannot be read. */
async function userName(id: number): Promise<string | null> {
  const { getUserById } = await import("../../../db");
  const u = (await getUserById(id)) as { name?: string | null } | undefined;
  return u?.name?.trim() || null;
}
/** The name of the account's owner, for "you (Casey Morgan)". */
async function ownerName(businessId: number): Promise<string | null> {
  const { getBusinessById } = await import("../../../db");
  const b = (await getBusinessById(businessId)) as { userId?: number } | undefined;
  return b?.userId ? userName(b.userId) : null;
}

/**
 * WHAT NEEDS ATTENTION ON A DEAL AND WHO IS RESPONSIBLE FOR EACH, FROM TYPED RECORDS ONLY (the owner's order 10-29, item 4; code computes,
 * Claude explains): the round on the table and whose move it is (waitingOf); each letter on the deal that is out of date (its deal changed
 * after it was made: documentSources.ts, the app's own rule) or that still has blanks open (kept with the letter). Its tasks, open and done,
 * are said apart below with who has each and when it is due. Nothing is guessed: what is not on file is not said.
 */
/** The one line said when nothing holds a deal up (a constant of ours, compared as the same string, never read for words). */
const NOTHING_HOLDING = "- Holding it up: nothing on file (no round waits on you, no letter out of date or with blanks open).";
async function holdingUp(businessId: number, d: DealRec, w: ReturnType<typeof waitingOf>): Promise<string[]> {
  const owner = await ownerName(businessId);
  const you = owner ? `you (${owner})` : "you";
  const out: string[] = [];
  if (w) out.push(`  - ${w.line[0].toUpperCase()}${w.line.slice(1)}. Responsible: ${w.on === "me" ? you : "the other side"}.`);
  const { deliverableHeadlines, onDeal } = await import("../deliverablesRead");
  // The newest letter of each kind on the deal: an earlier draft of it holds nothing up (the shelf counts it as an earlier draft).
  const { LETTER_KINDS } = await import("../documentKinds");
  const all = (await deliverableHeadlines(businessId)).filter((x) => LETTER_KINDS.has(String(x.kind)) && x.status !== "superseded" && onDeal(x as never, d.id))
    .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
  const letters = all.filter((x, i) => all.findIndex((y) => y.kind === x.kind) === i);
  const { documentKindWords } = await import("../../../entities/horizontal/documentKindWords");
  if (letters.length) {
    const { outOfDateChecked } = await import("../documentSources");
    const checked = await outOfDateChecked(businessId, letters.map((x) => x.id));
    for (const l of letters) {
      const made = new Date(String(l.createdAt)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const paper = `the newest ${documentKindWords(String(l.kind)).toLowerCase()} (made ${made})`;
      const stale = checked.stale.get(l.id);
      if (stale) out.push(`  - ${paper[0].toUpperCase()}${paper.slice(1)} is out of date: ${stale.why} Responsible: ${you}, to make it again.`);
      else if (!checked.checked) out.push(`  - Whether ${paper} is out of date could not be checked just now.`);
      const blanks = Array.isArray(l.blanks) ? l.blanks : [];
      if (blanks.length) out.push(`  - ${paper[0].toUpperCase()}${paper.slice(1)} has ${blanks.length} blank${blanks.length === 1 ? "" : "s"} still open: ${blanks.join(", ")}. Responsible: ${you}.`);
    }
  }
  return out.length ? ["- Holding it up:", ...out] : [NOTHING_HOLDING];
}

// ── status ──────────────────────────────────────────────────────────────────────

/** A part of the status that is read on its own: its lines, or that it could not be read (never "none"). */
async function part(name: string, missed: string[], read: () => Promise<string[]>): Promise<string[]> {
  try { return await read(); }
  catch (e) { console.error(`[deal status] ${name} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); missed.push(name); return []; }
}

const STATUS_FORM = {
  asks: z.enum(["waiting", "agreed", "who"]).optional().describe("waiting: only who it waits on and since when; agreed: only what was agreed; who: the people on it first."),
  term: z.enum(TERM_KEYS).optional().describe("One term he asked about: where it stands (on commissions, his own private commission too)."),
};

/** A round's base rent a month at the deal's size (its own, else its listing's one size), and with its listing's operating expense: by SQL. */
async function monthOf(businessId: number, roundId: number, dealId: number): Promise<string[]> {
  const { getDb } = await import("../../../db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = (await db.execute(sql`
    select size, opex, round((rate * size)::numeric, 2)::float8 as base, case when opex is null then null else round(((rate + opex) * size)::numeric, 2)::float8 end as with_opex
    from (select case t."baseRateUnit" when 'usd_per_sf_month' then t."baseRateValue" when 'usd_per_sf_year' then t."baseRateValue" / 12 end as rate,
      coalesce(d."spaceSf", (select l."sfMin" from listings l where l.id = d."marketListingId" and l."businessId" = d."businessId" and (l."sfMax" is null or l."sfMax" = l."sfMin"))) as size,
      (select l."opexMonth" from listings l where l.id = d."marketListingId" and l."businessId" = d."businessId") as opex
      from "dealTerms" t join deals d on d.id = t."dealId" where t.id = ${roundId} and t."businessId" = ${businessId} and d.id = ${dealId}) x
    where rate is not null and size is not null`)) as unknown as Array<{ size: number; opex: number | null; base: number; with_opex: number | null }>;
  if (!r) return [];
  const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return [`- A month at ${figureSaid(Number(r.size), "sq_ft")}: ${usd(Number(r.base))} base rent${r.with_opex != null ? `; ${usd(Number(r.with_opex))} with the listing's estimated operating expense of ${usd(Number(r.opex))}/SF/mo` : ""}.`];
}

/** The listing's asking a month at the deal's size, and with its operating expense, by SQL: the listing's rent per SF a month as typed. */
async function askingMonthOf(businessId: number, dealId: number): Promise<string[]> {
  const { getDb } = await import("../../../db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = (await db.execute(sql`
    select l."rentMonthMin" as rate, l."leaseBasis" as basis, l."opexMonth" as opex, l."offMarketAs" as gone_as, to_char(l."offMarketOn", 'YYYY-MM-DD') as gone_on, coalesce(d."spaceSf", case when l."sfMax" is null or l."sfMax" = l."sfMin" then l."sfMin" end) as size,
      round((l."rentMonthMin" * coalesce(d."spaceSf", case when l."sfMax" is null or l."sfMax" = l."sfMin" then l."sfMin" end))::numeric, 2)::float8 as base,
      case when l."opexMonth" is null then null else round(((l."rentMonthMin" + l."opexMonth") * coalesce(d."spaceSf", case when l."sfMax" is null or l."sfMax" = l."sfMin" then l."sfMin" end))::numeric, 2)::float8 end as with_opex
    from deals d join listings l on l.id = d."marketListingId" and l."businessId" = d."businessId"
    where d.id = ${dealId} and d."businessId" = ${businessId} and l."rentMonthMin" is not null and l."rentMonthMax" = l."rentMonthMin"`)) as unknown as Array<{ rate: number; basis: string | null; opex: number | null; gone_as: string | null; gone_on: string | null; size: number | null; base: number | null; with_opex: number | null }>;
  const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // A space no longer available has no asking to work a month from: its mark said, with the last asking it had (10-23).
  if (r?.gone_as) return [`- The space is ${r.gone_as === "leased" ? "leased" : "no longer available"}${r.gone_on ? ` (${daySaid(r.gone_on)})` : ""}; the listing's last asking was ${usd(Number(r.rate))}/SF/mo${r.basis ? ` ${r.basis}` : ""}.`];
  if (!r || r.size == null || r.base == null) return [];
  return [`- At the listing's asking of ${usd(Number(r.rate))}/SF/mo${r.basis ? ` ${r.basis}` : ""}, a month at ${figureSaid(Number(r.size), "sq_ft")}: ${usd(Number(r.base))}${r.with_opex != null ? `; ${usd(Number(r.with_opex))} with its estimated operating expense of ${usd(Number(r.opex))}/SF/mo` : ""}.`];
}

/** A space's available day as exact as the listing gives it (its availablePrecision): "Jan 2027", "Q1 2027", "2027", or the day. Pure. */
function freeSaid(day: string, precision: string | null): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  if (precision === "year") return String(d.getUTCFullYear());
  if (precision === "quarter") return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
  if (precision === "month") return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  return daySaid(day);
}

/**
 * WHEN THE CLIENT NEEDS THE SPACE AGAINST WHEN IT IS AVAILABLE, BY SQL (L91, the RC gate's Flow 11 step 7, 10-23: "is anything at risk on
 * Kestrel?" said nothing of "they need it by December 1" against a space listed for Jan 2027). The day the deal's client needs it by
 * (deals.clientNeedsBy, 0141) and their current brief's move-in day (searches.moveInBy, read through the brief by the deal's id), each
 * against the day the deal's space is available (listings.availableBy, exact to its availablePrecision: a month is its first to its last
 * day). Postgres decides: after the need (late), a period that runs past it (may be late), or in time. No available day on file is said.
 */
export async function needsByOf(businessId: number, dealId: number): Promise<string[]> {
  const { getDb } = await import("../../../db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // How exact the day is, and its words, as the listing says them now (L97, follows.ts listingWordsSql): a day he stated in chat is
  // a day, never the month the file's day was read to.
  const { listingWordsNow } = await import("../../../entities/follows");
  const { availablePrecision: precisionNow, availability: availabilityNow } = listingWordsNow();
  // THE DEAL'S SPACE BY THE ONE SPACE RULE (Flow 11, 10-23; spaceGone.ts listingOfDealSpace): its listing by #id, else the one listing of
  // its building and suite (Kestrel was opened on 679 Lorimer 210B with no listing id, so its Dec 1 was compared with nothing).
  const d0 = await dealRec(businessId, dealId);
  const space = d0 ? await (await import("../spaceGone")).listingOfDealSpace(businessId, d0) : null;
  const spaceId = space && "id" in space ? space.id : null;
  const rows = (await db.execute(sql`
    with n as (
      select d.id, ${spaceId}::int as "marketListingId", 'deal' as whose, ${sql.raw(periodEndSql('d."clientNeedsBy"', 'd."clientNeedsByPrecision"'))} as needs,
        d."clientNeedsBy" as needs_first, d."clientNeedsByPrecision" as needs_precision, d."clientNeedsBySaidOn" as needs_said_on from deals d where d.id = ${dealId} and d."businessId" = ${businessId} and d."clientNeedsBy" is not null
      union all
      select d.id, ${spaceId}::int, 'brief', ${sql.raw(periodEndSql('s."moveInBy"', 's."moveInByPrecision"'))}, s."moveInBy", s."moveInByPrecision", s."moveInBySaidOn" from deals d
        join lateral (select x."moveInBy", x."moveInByPrecision", x."moveInBySaidOn" from searches x where x."businessId" = d."businessId" and x."dealId" = d.id and x.status = 'active' and x."moveInBy" is not null order by x.id desc limit 1) s on true
        where d.id = ${dealId} and d."businessId" = ${businessId}
    ), f as (
      select n.whose, n.needs, n.needs_first, n.needs_precision, n.needs_said_on, l."availableBy"::date as free_first, l.precision, l.availability as printed, l.id as listing_id, l.gone_as, l.gone_on,
        case l.precision when 'month' then (l."availableBy"::date + interval '1 month' - interval '1 day')::date
          when 'quarter' then (l."availableBy"::date + interval '3 months' - interval '1 day')::date
          when 'year' then (l."availableBy"::date + interval '1 year' - interval '1 day')::date
          else l."availableBy"::date end as free_last
      from n left join lateral (select listings.id, listings."availableBy", ${precisionNow} as precision, ${availabilityNow} as availability,
          listings."offMarketAs" as gone_as, listings."offMarketOn" as gone_on from listings
        where listings.id = n."marketListingId" and listings."businessId" = ${businessId}) l on true
    )
    select whose, to_char(needs, 'YYYY-MM-DD') as needs, to_char(needs_first, 'YYYY-MM-DD') as needs_first, needs_precision, to_char(needs_said_on, 'YYYY-MM-DD') as needs_said_on, to_char(free_first, 'YYYY-MM-DD') as free, precision, printed, listing_id, gone_as, to_char(gone_on, 'YYYY-MM-DD') as gone_on,
      case when free_first is null then null when free_first > needs then 'late' when free_last > needs then 'may_be_late' else 'in_time' end as verdict
    from f order by whose desc`)) as unknown as Array<{ whose: "deal" | "brief"; needs: string; needs_first: string; needs_precision: string | null; needs_said_on: string | null; free: string | null; precision: string | null; printed: string | null; listing_id: number | null; gone_as: string | null; gone_on: string | null; verdict: "late" | "may_be_late" | "in_time" | null }>;
  // The same day on the deal and on its brief is said once.
  const seen = new Set<string>();
  return rows.filter((r) => { if (seen.has(r.needs)) return false; seen.add(r.needs); return true; }).map((r) => {
    // A period said as he said it, with the day he said it ("by June 2027 (said Oct 25)"), compared through its last day (L65).
    const needDay = r.needs_precision && r.needs_precision !== "day" ? dateAsSaid(r.needs_first, r.needs_precision, r.needs_said_on) : daySaid(r.needs);
    const need = `${r.whose === "deal" ? "The client needs the space by" : "Their brief needs them in by"} ${needDay}`;
    if (r.listing_id == null) return `- ${need}; the deal is on no listing, so no available day is on file to compare.`;
    // A SPACE NO LONGER AVAILABLE IS SAID AS THAT, never compared by its old available day (the owner 10-23: Kestrel was still "available
    // Jan 2027" after Halcyon signed): the listing's own mark (spaceGone.ts), and on the deal that signed for it, said as its own.
    if (r.gone_as) {
      const gone = `${r.gone_as === "leased" ? "leased" : "no longer available"}${r.gone_on ? ` (${daySaid(r.gone_on)})` : ""}`;
      return d0 && isWonStage(d0.stage) ? `- ${need}; the space is ${gone}, signed on this deal.` : `- At risk: ${need.charAt(0).toLowerCase()}${need.slice(1)}, and the space is ${gone}: it is not available to them.`;
    }
    if (!r.free) return `- ${need}; no day the space is available is on file${r.printed ? ` (the listing says "${r.printed}")` : ""}.`;
    const free = freeSaid(r.free, r.precision);
    if (r.verdict === "late") return `- At risk: ${need.charAt(0).toLowerCase()}${need.slice(1)}, and the listing has it available ${free}, after that day.`;
    if (r.verdict === "may_be_late") return `- At risk: ${need.charAt(0).toLowerCase()}${need.slice(1)}, and the listing has it available in ${free}, which may be after that day.`;
    return `- ${need}; the listing has it available ${free}, in time.`;
  });
}

/**
 * THE CLIENT'S CAP ON YEARLY RENT INCREASES AGAINST THE ROUND'S, BY SQL (L94, the RC gate's Flow 11 step 10, 10-23: "a 3% cap on annual
 * increases" was kept as words on the client talk, so no status or summary said it). The cap on the deal (deals.clientIncreaseCapValue
 * and Unit, 0142) against the yearly increase of the round agreed, else on the table (dealTerms.annualIncreaseValue and Unit), in the
 * same unit; Postgres decides above the cap or within it. No round with a yearly increase is said as not on file (a listing keeps no
 * yearly increase of its own); a round's increase in another unit is said beside the cap, not compared. None when no cap is on file.
 */
export async function increaseCapOf(businessId: number, dealId: number, round?: Projection | null): Promise<string[]> {
  // The round agreed, else on the table: the status passes the one it read; the client talk's reply reads them here.
  let r0: Projection | null = round ?? null;
  if (round === undefined) { const s = standing(await roundsOf(businessId, dealId)); r0 = s.agreed ?? s.onTable; }
  const { getDb } = await import("../../../db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = (await db.execute(sql`
    select d."clientIncreaseCapValue"::float8 as cap, d."clientIncreaseCapUnit" as unit,
      t."annualIncreaseValue"::float8 as inc, t."annualIncreaseUnit" as inc_unit, t."annualIncrease" as words,
      case when t."annualIncreaseValue" is null then null when t."annualIncreaseUnit" is distinct from d."clientIncreaseCapUnit" then 'other_unit'
        when t."annualIncreaseValue" > d."clientIncreaseCapValue" then 'over' else 'within' end as verdict
    from deals d left join "dealTerms" t on t.id = ${r0?.id ?? null} and t."businessId" = d."businessId" and t."dealId" = d.id
    where d.id = ${dealId} and d."businessId" = ${businessId} and d."clientIncreaseCapValue" is not null`)) as unknown as Array<{ cap: number; unit: string | null; inc: number | null; inc_unit: string | null; words: string | null; verdict: "over" | "within" | "other_unit" | null }>;
  if (!r) return [];
  // A step in percent or dollars per SF is said a year; a figure that names its own period ($0.10/SF/mo) is said as it is.
  const yearly = (v: number, u: string | null) => `${figureSaid(v, u ?? undefined)}${u === "percent" || u === "usd_per_sf" ? " a year" : ""}`;
  const cap = yearly(r.cap, r.unit);
  if (!r0) return [`- The client's cap on yearly rent increases: ${cap}. No yearly increase is on file to compare: no round is agreed or on the table, and the listing keeps none.`];
  const which = r0.facts.status === "accepted" ? `the agreed round ${String(r0.facts.version)}` : `${whose(r0, (await dealRec(businessId, dealId))?.kind)} round ${String(r0.facts.version)} on the table`;
  if (r.inc == null) return [`- The client's cap on yearly rent increases: ${cap}. ${which.charAt(0).toUpperCase()}${which.slice(1)} has no yearly increase on file to compare${r.words ? ` (its words: "${r.words}")` : ""}.`];
  const inc = yearly(r.inc, r.inc_unit);
  if (r.verdict === "over") return [`- At risk: the client caps yearly rent increases at ${cap}, and ${which} has ${inc}, above the cap.`];
  if (r.verdict === "other_unit") return [`- The client's cap on yearly rent increases: ${cap}; ${which} has ${inc}, in another unit, so the two are not compared.`];
  return [`- The client's cap on yearly rent increases: ${cap}; ${which} has ${inc}, within the cap.`];
}

async function statusOf(businessId: number, row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const d = await dealRec(businessId, row!.id);
  if (!d) return { text: "That deal is not on file." };
  const c = contractOfKind(d.kind);
  const p = await storeOfKind(d.kind).get(businessId, d.id);
  const [building, people, rounds, closings] = await Promise.all([buildingOf(businessId, d.propertyId), partiesOf(businessId, [d.id]), roundsOf(businessId, d.id), closingsOf(businessId, d.id)]);
  const missed: string[] = [];
  const { agreed, amendments, onTable } = standing(rounds);
  const w = waitingOf(d, rounds, ctx.nowMs);
  // A deal read (CardAbout, L110): one card for the deal under an answer that shows it elsewhere too (shared/answerCards.ts).
  const card = { kind: "diff", title: d.title, subtitle: stageLabel(d.kind, d.stage), changes: [], links: [{ label: "View deal", link: `/deals/${d.id}` }],
    about: { read: true as const, records: [{ kind: "deal", id: d.id, deal: d.id, isDeal: true as const }] } };
  const gone = d.spaceGoneAs ? (await import("../spaceGone")).spaceGoneSaid(d) : "";
  const head = `**${d.title}**${building ? ` (${building.address}${building.city ? `, ${building.city}` : ""})` : ""} is at **${stageSaid(d.kind, d.stage)}** (${said(d.kind)}).${gone ? ` Flagged: ${gone}.` : ""}`;
  const agreedLines = (): string[] => agreed ? [
    `- Agreed (round ${String(agreed.facts.version)}${agreed.facts.acceptedOn ? `, accepted ${daySaid(String(agreed.facts.acceptedOn))}` : ""}): ${termsOf(d.kind, fieldsOf(agreed)).map((t) => `${TERM_LABELS[t.k]} ${t.v}`).join("; ") || "no terms on it"}`,
    ...amendments.map((a) => `- Added after agreement (round ${String(a.facts.version)}): ${termsOf(d.kind, fieldsOf(a)).map((t) => `${TERM_LABELS[t.k]} ${t.v}`).join("; ")}`),
  ] : ["- Nothing is agreed yet."];
  // One question, one answer: who it waits on; what was agreed; one term.
  if (args.asks === "waiting") return { text: [head, w ? `- ${w.line[0].toUpperCase()}${w.line.slice(1)}.` : dealEnded(d) ? `- It is ${stageSaid(d.kind, d.stage)}: it waits on nobody.` : "- No round is on the table: it waits on nobody's answer."].join("\n"), card };
  if (args.asks === "agreed") return { text: [head, ...agreedLines()].join("\n"), card };
  if (typeof args.term === "string") {
    const k = args.term as TermKey;
    const lines = [head];
    const ag = agreed ? termSaid(fieldsOf(agreed), k) : null;
    const tb = onTable ? termSaid(fieldsOf(onTable), k) : null;
    if (k === "commissions") {
      const ours = await part("your own commission on it", missed, async () => {
        const found = await OUR_COMMISSION_STORE.find(businessId, { dealId: [d.id] });
        if (!Array.isArray(found)) throw new Error(found.refused);
        return found[0]?.facts.said ? [`- **Your own commission: ${String(found[0].facts.said)}** (kept privately, not a term of the offer).`] : [];
      });
      lines.push(...ours);
    }
    lines.push(ag ? `- ${TERM_LABELS[k]} agreed at ${ag}.` : `- ${TERM_LABELS[k]}: nothing agreed.`);
    if (tb && tb !== ag) lines.push(`- On the table (${whose(onTable!, d.kind)} round ${String(onTable!.facts.version)}): ${TERM_LABELS[k]} ${tb}.`);
    if (missed.length) lines.push(notDone(`- Could not be read just now: ${missed.join(", ")}.`));
    return { text: lines.join("\n"), card };
  }
  const lines: string[] = [head];
  // WHAT IS HOLDING IT UP (the owner's order 10-29, item 4): what needs attention, who is responsible for each, from typed records only.
  // NOTHING HOLDING IT UP IS NOT A LINE OF A CATCH-UP (R1 round 3 item 3, the owner 11-04: "nothing
  // on file" printed beside an answer naming two risks): it is left out of the catch-up. Asked on its own (holding_up), it is said.
  lines.push(...(await part("what is holding it up", missed, async () => holdingUp(businessId, d, w))));
  const nothingAt = lines.indexOf(NOTHING_HOLDING);
  if (nothingAt >= 0) lines.splice(nothingAt, 1);
  const peopleLine = people.length
    ? `- On it: ${people.map((x) => `${x.name ?? "unnamed"} (${said(x.role)}${x.role === CLIENT_ROLE[d.kind as DealKind] ? ", your client" : ""}${x.email ? `, ${x.email}` : ""}${x.phone ? `, ${x.phone}` : ""}${x.note ? `, ${x.note}` : ""})`).join("; ")}.`
    : "- Nobody is on it yet.";
  if (args.asks === "who") lines.push(peopleLine);
  const both = await bothSidesNote(businessId, d.id);
  if (both) lines.push(both);
  if (!dealInBook(d)) lines.push("- It is archived: off the book, kept whole.");
  if (d.closedAt && dealEnded(d)) {
    const was = await endedWhy(businessId, d, ctx.tz);
    lines.push(`- ${stageLabel(d.kind, d.stage)}${was.on ? ` on ${was.on}` : ""}${was.why ? `: ${was.why}` : ""}.`);
  }
  if (d.consentedOn) lines.push(`- Both sides consented to the firm on both sides on ${daySaid(d.consentedOn)}.`);
  if (d.offMarketOn) lines.push(`- Off-market since ${daySaid(d.offMarketOn)}: its document links ask for a typed acknowledgment.`);
  // Its own list of steps, where it is and what is next, and his status words.
  const t = readTrack(d.stageTrack);
  // THE ONE STAGE IS THE HEAD LINE (L29): the working list of steps is not said beside it as a second stage.
  if (t.status) lines.push(`- Your status for it: ${t.status.said}.`);
  if (t.agreementRead) lines.push(`- Their agreement (${t.agreementRead.fileName}) was read against the agreed terms.`);
  // The deal's own facts (its contract's), and the building's, figures first; on a listing, what is not on file said as such.
  if (p) {
    const facts = rowOfProjection(c, p).fields;
    const shown = ["suite", "spaceSf", "asking", "availableOn", "agreementStart", "agreementEnd"].filter((f) => c.fields[f] && facts[f] != null && facts[f] !== "");
    if (shown.length) lines.push(`- ${shown.map((f) => `${c.fieldLabel(f)} ${f === "spaceSf" ? figureSaid(Number(facts[f]), "sq_ft") : String(facts[f])}`).join(" · ")}`);
    if (isListingKind(d.kind)) {
      const notOnFile = [facts.spaceSf == null ? c.fieldLabel("spaceSf") : "", facts.asking == null && facts.askingValue == null ? c.fieldLabel("asking") : "", d.kind === "listing_lease" && facts.availableOn == null ? c.fieldLabel("availableOn") : "", building ? (building.buildingSf == null ? "building size" : "") : "building"].filter(Boolean);
      if (notOnFile.length) lines.push(`- Not on file: ${notOnFile.join(", ")}.`);
    }
    // The fields he added, each by his name for it.
    const custom = Object.entries((p as { custom?: Record<string, unknown> }).custom ?? {}).filter(([, v]) => v != null && v !== "");
    if (custom.length) lines.push(`- Your fields: ${custom.map(([k, v]) => `${k} ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ")}`);
  }
  if (building && (building.buildingSf != null || building.propertyType)) lines.push(`- The building: ${[building.buildingSf != null ? figureSaid(building.buildingSf, "sq_ft") : "", building.propertyType ? said(building.propertyType) : ""].filter(Boolean).join(", ")}.`);
  if (agreed) lines.push(...agreedLines());
  if (onTable) lines.push(`- On the table: ${whose(onTable, d.kind)} round ${String(onTable.facts.version)}: ${termsOf(d.kind, fieldsOf(onTable)).map((x) => `${TERM_LABELS[x.k]} ${x.v}`).join("; ")}.${w ? ` ${w.line[0].toUpperCase()}${w.line.slice(1)}.` : ""}`);
  else if (!agreed && rounds.length) {
    const last = rounds[rounds.length - 1];
    lines.push(`- Last round ${String(last.facts.version)} (${whose(last, d.kind)}, ${said(last.facts.status)}), no longer on the table.`);
  }
  // WHAT IT COMES TO A MONTH (RC1, L75: "what would it cost per month" was refused though the size was on the listing): the base rent of
  // the round agreed, else on the table, times the space's size read through its listing, and with the listing's estimated operating
  // expense; worked out by Postgres from the typed values (L43+). A rent quoted otherwise than per SF is said as it is, not worked out.
  const standingRound = agreed ?? onTable;
  if (standingRound) lines.push(...(await part("what it comes to a month", missed, async () => monthOf(businessId, standingRound.id, d.id))));
  // With no round agreed or on the table, the listing's own asking a month (Flow 11: "the Kestrel space is now $2.95 NNN").
  else if (d.marketListingId != null) lines.push(...(await part("what its asking comes to a month", missed, async () => askingMonthOf(businessId, d.id))));
  lines.push(...(await part("when the client needs the space", missed, async () => needsByOf(businessId, d.id))));
  // A WON DEAL'S SPACE, AS IT STANDS (L126): marked leased, or still reading available with the one-tap to mark it (dealOps.ts wonSpaceSaid).
  if (isWonStage(d.stage)) lines.push(...(await part("the space it signed for", missed, async () => { const s = await (await import("./dealOps")).wonSpaceSaid(businessId, d); return s ? [`- ${s.line}`] : []; })));
  lines.push(...(await part("the client's cap on yearly increases", missed, async () => increaseCapOf(businessId, d.id, standingRound ?? null))));
  if (onTable && !agreed) lines.push("- Nothing is agreed yet.");
  if (!rounds.length) lines.push("- No terms recorded yet.");
  if (args.asks !== "who") lines.push(peopleLine);
  for (const cl of closings) lines.push(`- Closing (${cl.kind})${cl.endedOn ? `, ended ${daySaid(String(cl.endedOn))}${cl.endedWhy ? `: ${cl.endedWhy}` : ""}` : ", open"}.`);
  // His showings on it, his own commission, its lead, its client's search, what went between the parties, what he still has to do.
  for (const sh of t.showings ?? []) lines.push(`- Showing ${sh.status === "held" ? "held" : sh.status === "booked" ? "booked" : said(sh.status)}${sh.at ? ` ${momentSaid(sh.at, ctx.tz, { time: true })}` : sh.day ? ` ${daySaid(sh.day)}` : ", when not said"}${sh.attendees?.length ? ` with ${sh.attendees.map((a) => a.name).join(", ")}` : ""}${sh.feedback ? `: ${sh.feedback}` : ""}.`);
  const { FOLLOW_UP_STORE, LEAD_STORE, SEARCH_STORE, EXCHANGE_STORE, EXCHANGE_ITEM_STORE } = await import("./index");
  const find = async (store: EntityStore, filter: Record<string, unknown>) => { const x = await store.find(businessId, filter); if (!Array.isArray(x)) throw new Error(x.refused); return x; };
  lines.push(...(await part("your own commission on it", missed, async () => {
    const x = await find(OUR_COMMISSION_STORE, { dealId: [d.id] });
    return x[0]?.facts.said ? [`- Your own commission (private): ${String(x[0].facts.said)}.`] : [];
  })));
  lines.push(...(await part("its lead", missed, async () => (await find(LEAD_STORE, { dealId: [d.id] })).map((l) => `- Lead: ${[l.facts.client, l.facts.company].filter(Boolean).join(", ") || "on file"}, ${said(l.facts.step)}${l.facts.source ? `, came from ${said(l.facts.source)}` : ""}${l.facts.referrerName ? ` (referred by ${String(l.facts.referrerName)})` : ""}.`))));
  lines.push(...(await part("its client's search", missed, async () => (await find(SEARCH_STORE, { dealId: [d.id] })).map((x) => `- Their search is on file (#${x.id}).`))));
  lines.push(...(await part("what went between the parties", missed, async () => {
    const ex = await find(EXCHANGE_STORE, { dealId: [d.id] });
    if (!ex.length) return [];
    const items = await find(EXCHANGE_ITEM_STORE, { exchangeId: ex.map((x) => x.id) });
    return items.length ? [`- Between the parties: ${items.map((i) => `${String(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ i.facts.who ?? "someone")}${i.facts.sent ? `, sent ${String(i.facts.sent)}` : ""}${i.facts.owes ? `, owes ${String(i.facts.owes)}` : ""}`).join("; ")}.`] : [];
  })));
  // ITS CALENDAR (RC1, L76: a tour booked for the client's contact was not in the deal's summary, which said it had no next step): every
  // booking on this deal by its #id, not cancelled, and not the calendar entry of a showing said above.
  lines.push(...(await part("its calendar", missed, async () => {
    const { APPOINTMENT } = await import("../../../entities/horizontal/appointment");
    const shown = new Set((t.showings ?? []).map((sh) => sh.appointmentId).filter((x): x is number => typeof x === "number"));
    const booked = (await rowsOf<{ id: number; customerName: string; service: string | null; startsAt: Date | string; status: string }>(APPOINTMENT as never, businessId, { dealId: [d.id] }))
      .filter((a) => a.status !== "cancelled" && !shown.has(a.id)).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    return booked.map((a) => `- Booked: ${a.customerName}${a.service ? `, ${a.service}` : ""}, ${momentSaid(new Date(a.startsAt).toISOString(), ctx.tz, { time: true })}${a.status !== "scheduled" ? ` (${said(a.status)})` : ""}.`);
  })));
  // ITS NEXT STEP (Flow 11, 10-23; dealNextStep.ts, the one rule every deal read reads): the soonest open step or upcoming booking.
  const next = d as unknown as { nextStep?: string | null; nextStepAt?: string | Date | null; nextStepKind?: string | null };
  lines.push(next.nextStep
    ? `- Next step: ${next.nextStep}${next.nextStepAt ? `, ${momentSaid(new Date(next.nextStepAt).toISOString(), ctx.tz, { time: next.nextStepKind === "booking" })}` : ""}${next.nextStepKind === "booking" ? " (booked on this deal)" : ""}.`
    : "- Next step: none on file (no open step and no upcoming booking on this deal).");
  lines.push(...(await part("its follow-ups and tasks", missed, async () => {
    const plans = await find(FOLLOW_UP_STORE, { dealId: [d.id] });
    const open = await rowsOf<typeof tasks.$inferSelect>(TASK, businessId, { dealId: [d.id] });
    const running = new Set(open.filter((x) => x.status !== "done").map((x) => x.id));
    // OPEN TASKS WITH WHO HAS EACH AND WHEN IT IS DUE, SOONEST FIRST; THE SOONEST DEADLINE; THE DONE ONES APART (the owner's order 10-29,
    // item 4). Who has it: the person it is assigned to by name, else by its typed kind (his own, our team, his account manager).
    const owner = await ownerName(businessId);
    const who = async (x: typeof tasks.$inferSelect) => x.assignedTo != null ? (await userName(x.assignedTo)) ?? "the person it is assigned to"
      : x.kind === "we_do" ? "our team" : x.kind === "manager_only" ? "your account manager" : owner ? `you (${owner})` : "you";
    const due = (x: typeof tasks.$inferSelect) => x.dueAt ? new Date(x.dueAt).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: ctx.tz }) : null;
    const todo = open.filter((x) => x.status !== "done" && x.status !== "merged" && x.status !== "cancelled" && !x.removedAt && !x.recordKind)
      .sort((a, b) => (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) - (b.dueAt ? new Date(b.dueAt).getTime() : Infinity));
    const done = open.filter((x) => x.status === "done" && !x.removedAt && !x.recordKind);
    const soonest = todo.find((x) => x.dueAt);
    return [
      ...plans.filter((f) => running.has(Number(f.facts.taskId))).map((f) => `- Follow-up with ${String(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ f.facts.client ?? "the client")}${f.facts.nextCheckIn ? `, next check-in ${daySaid(String(f.facts.nextCheckIn))}` : ""}.`),
      ...(todo.length ? ["- Open, to do or to find out:", ...(await Promise.all(todo.map(async (x) => `  - "${x.title}"${due(x) ? `, due ${due(x)}` : ", no due day"}; with ${await who(x)}.`)))] : ["- Nothing open on it to do or to find out."]),
      ...(soonest ? [`- Soonest deadline: ${due(soonest)}, "${soonest.title}".`] : []),
      ...(done.length ? ["- Done, kept apart:", ...done.map((x) => `  - "${x.title}"${x.completedAt ? `, done ${new Date(x.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: ctx.tz })}` : ", done"}.`)] : []),
    ];
  })));
  // The notes he linked to this deal, said with it (the old deal status, #3555), through the notes' own reader.
  lines.push(...(await part("the notes kept on it", missed, async () => {
    const linked = await (await import("../noteLinks")).linkedNotes(businessId, { dealId: d.id });
    return linked.length ? [`- Notes kept on it: ${linked.map((n) => `"${n.body}"`).join("; ")}.`] : [];
  })));
  lines.push(...(await part("what is filed to read on it", missed, async () => {
    const { reviewsForSubject } = await import("../../../reviewQueue");
    const reviews = (await reviewsForSubject(businessId, "deal", d.id)) as Array<{ title: string; status: string }>;
    const titles = Array.from(new Set(reviews.filter((r) => r.status === "open" || r.status === "read").map((r) => r.title)));
    return titles.length ? [`- To read: ${titles.join("; ")}.`] : [];
  })));
  lines.push(...(await part("what is held for your yes", missed, async () => {
    const { waitingForYes } = await import("../../../routers/mobileApp");
    const all = await waitingForYes(businessId);
    const ids = new Set(rounds.map((r) => r.id));
    const here = all.filter((x) => x.dealId === d.id || (x.recordKind === "terms_round" && x.recordId != null && ids.has(x.recordId)) || (x.recordKind === "deal" && x.recordId === d.id));
    return here.length ? [`- Waiting for your yes: ${here.map((x) => x.what).join("; ")}.`] : [];
  })));
  if (missed.length) lines.push(notDone(`- Could not be read just now: ${missed.join(", ")}.`));
  return { text: lines.join("\n"), card };
}

// ── history ─────────────────────────────────────────────────────────────────────

async function historyOf(businessId: number, row: RecordRow | null, _args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const d = await dealRec(businessId, row!.id);
  if (!d) return { text: "That deal is not on file." };
  if (d.kind === "management") return { text: `**${d.title}** is a management engagement: it has no negotiation.` };
  const rounds = await roundsOf(businessId, d.id);
  if (!rounds.length) return { text: `No rounds are recorded on **${d.title}** yet.` };
  const day = (r: Projection) => momentSaid(r.bookkeeping.createdAt as string, ctx.tz);
  const lines = [`**${d.title}**: ${rounds.length} round${rounds.length === 1 ? "" : "s"}.`, "", "Round by round:"];
  let prev: Record<string, unknown> | null = null;
  for (const r of rounds) {
    const f = fieldsOf(r);
    const moved = TERM_KEYS.map((k) => ({ k, was: prev ? termSaid(prev, k) : null, now: termSaid(f, k) })).filter((x) => x.was !== x.now);
    lines.push(`${String(r.facts.version)}. ${((x) => x.charAt(0).toUpperCase() + x.slice(1))(whose(r, d?.kind))} side${r.facts.authoredBy === "them" ? "" : " (yours)"}, ${day(r)} (${said(r.facts.status)}): ${moved.map((m) => `${TERM_LABELS[m.k]} ${m.was && m.now ? `${m.was} → ${m.now}` : m.now ?? `dropped (was ${m.was})`}`).join("; ") || "the same terms again"}`);
    prev = f;
  }
  // Term by term: who opened at what, how many moves, where it stands.
  const { agreed, onTable } = standing(rounds);
  lines.push("", "Term by term:");
  for (const k of TERM_KEYS) {
    const said_ = rounds.map((r) => ({ r, v: termSaid(fieldsOf(r), k) })).filter((x) => x.v);
    if (!said_.length) continue;
    const ours = said_.find((x) => x.r.facts.authoredBy !== "them"), theirs = said_.find((x) => x.r.facts.authoredBy === "them");
    let moves = 0;
    for (let i = 1; i < said_.length; i++) if (said_[i].v !== said_[i - 1].v) moves++;
    const now = (agreed && termSaid(fieldsOf(agreed), k)) || null;
    const table = onTable ? termSaid(fieldsOf(onTable), k) : null;
    const stands = table && table !== now ? `${table} on the table (${whose(onTable!, d?.kind)})` : now ? `agreed at ${now}` : "not on the latest round";
    lines.push(`- ${TERM_LABELS[k]}: ${ours ? `you opened at ${ours.v}` : "you named none"}; ${theirs ? `they opened at ${theirs.v}` : "they named none"}; ${moves} move${moves === 1 ? "" : "s"}; ${stands}.`);
  }
  lines.push("", `Where it ended: ${dealEnded(d) ? stageSaid(d.kind, d.stage) : `still at ${stageSaid(d.kind, d.stage)}`}.`);
  return { text: lines.join("\n") };
}

// ── waiting ─────────────────────────────────────────────────────────────────────

const WAITING_FORM = {
  waitingOn: z.enum(["me", "them"]).optional().describe("me: his move; them: the other side's."),
  staleForDays: z.number().int().min(0).optional().describe("Only those waiting at least this many days."),
};

async function waitingBook(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  const all = await withTracks(businessId, (await dealRowsOf(businessId)).filter((d) => dealOpen(d)));
  const out: Array<{ d: DealRec; w: NonNullable<ReturnType<typeof waitingOf>> }> = [];
  for (const d of all) {
    const w = waitingOf(d, await roundsOf(businessId, d.id), ctx.nowMs);
    if (!w) continue;
    if (args.waitingOn && w.on !== args.waitingOn) continue;
    if (typeof args.staleForDays === "number" && w.days < args.staleForDays) continue;
    out.push({ d, w });
  }
  out.sort((a, b) => b.w.days - a.w.days);
  const noRound = all.length - out.length;
  if (!out.length) return { text: `No deal in play is waiting${args.waitingOn ? ` on ${args.waitingOn === "me" ? "you" : "the other side"}` : ""}${typeof args.staleForDays === "number" ? ` ${args.staleForDays} days or more` : ""}.` };
  return {
    text: [`**${out.length} deal${out.length === 1 ? "" : "s"} waiting**, longest first:`, "", ...out.map(({ d, w }) => `- #${d.id} **${d.title}** · ${stageSaid(d.kind, d.stage)} · ${w.line}`),
      ...(noRound && !args.waitingOn ? ["", `${noRound} other deal${noRound === 1 ? "" : "s"} in play ha${noRound === 1 ? "s" : "ve"} no round on the table.`] : [])].join("\n"),
  };
}

// ── board ───────────────────────────────────────────────────────────────────────

const BOARD_FORM = {
  stage: z.enum(DEAL_STAGES).optional().describe("Only the deals at this stage."),
  kind: z.enum(DEAL_KINDS).optional().describe("Only the deals of this kind."),
};

/** The deals board, as his Deals screen shows it: the same read (dealBoard.ts), each deal one line, figures first. */
async function boardOf(businessId: number, _row: RecordRow | null, args: Record<string, unknown>) {
  const { dealBoard } = await import("./dealBoard");
  const rows = await dealBoard(businessId, { stage: args.stage as string | undefined, kind: args.kind as DealKind | undefined });
  const missed = rows[0]?.notRead ?? [];
  if (!rows.length) return { text: `No deal is on the book${args.stage ? ` at ${stageSaid(String(args.kind ?? ""), args.stage)}` : ""}${args.kind ? ` of kind ${said(args.kind)}` : ""}.` };
  const meta = (r: (typeof rows)[number]) => [
    r.stageLabel, r.spaceGone ? `FLAG: ${r.spaceGone}` : null, r.property?.address, r.numbers.rate, r.numbers.size, r.numbers.turnLabel,
    r.summary.onTable ? `${r.summary.onTable.name ?? "round on the table"}${r.summary.onTable.headline ? `: ${r.summary.onTable.headline}` : ""}` : r.summary.agreed ? `agreed: ${r.summary.agreed}` : null,
    r.summary.toRead ? `${r.summary.toRead} to read` : null, r.holder?.who ? `with ${r.holder.who}` : null,
  ].filter(Boolean).join(" · ");
  return {
    text: [`**${rows.length} deal${rows.length === 1 ? "" : "s"}** on the board:`, "", ...rows.map((r) => `- #${r.id} **${r.title}** · ${meta(r)}`),
      ...(missed.length ? ["", notDone(`Could not be read just now: ${missed.join(", ")}.`)] : [])].join("\n"),
    card: { kind: "list", title: "Deals", rows: rows.map((r) => ({ name: r.title, meta: meta(r), right: r.numbers.turnLabel ?? undefined })), total: rows.length, links: [{ label: "Open Deals", link: "/deals" }] },
    listed: rows.map((r) => r.id),
  };
}

export const DEAL_VIEWS: Record<string, ViewSpec> = {
  board: {
    one: false, form: BOARD_FORM,
    describe: "the deals board as his Deals screen shows it: every deal on the book with its stage and step, building, rate, size, whose move, the round on the table or what was agreed, what is to read and who has it",
    example: { say: "show me my deals board" },
    run: boardOf,
  },
  status: {
    one: true, form: STATUS_FORM,
    describe: "where one deal stands (targetId; several deals: ids, each in turn): stage and its own list of steps, why it ended, its facts, what was agreed, the round on the table and who it waits on, who is on it, both sides, its closing, showings, lead, search, follow-ups and tasks, what is filed to read and held for his yes, his own commission",
    example: { say: "where are we on Bayfront?" },
    run: statusOf,
  },
  history: {
    one: true, describe: "one deal's negotiation, round by round and term by term: who opened at what, how each term moved, where it stands",
    example: { say: "walk me through the Wiegman negotiation" },
    run: historyOf,
  },
  waiting: {
    one: false, describe: "the deals in play with a round on the table, who each waits on and for how long, longest first", form: WAITING_FORM,
    example: { say: "what's waiting on me?", args: { waitingOn: "me" } },
    run: waitingBook,
  },
};

/**
 * WHAT IS HOLDING UP A DEAL (the owner's order BUILD-1030, F4): the one answer to that question, by code from typed records (holdingUp:
 * who it waits on, what needs attention and who is responsible for each). Null: no such deal.
 */
export async function holdingUpDeal(businessId: number, input: { dealId: number }, nowMs = Date.now()): Promise<{ dealId: number; title: string; lines: string[] } | null> {
  const d = await dealRec(businessId, input.dealId);
  if (!d) return null;
  const rounds = await roundsOf(businessId, d.id);
  return { dealId: d.id, title: d.title, lines: await holdingUp(businessId, d, waitingOf(d, rounds, nowMs)) };
}
