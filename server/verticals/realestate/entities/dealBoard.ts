/**
 * THE DEALS BOARD, ONE READ FOR THE SCREEN AND THE CHAT (spec 6.3 and 13.3, 10-19: a screen never calls a different function
 * than the chat for the same job). Each deal on the book with where it stands: its building, the round on the table and who
 * moved last, what was agreed, the rate, size and whose move, its step on its own stage list, who has it, what is filed to read.
 * The Deals screen (deals.list) returns these rows as they are; query_records runs it as the deal kind's view `board`
 * (dealViews.ts), said as a list. Nothing here writes.
 *
 * A READ THAT FAILS IS NOT "NONE", AND ONE PART UNREADABLE DOES NOT TAKE THE BOARD (the desk, 10-10; his rule of 10-08): the deals
 * themselves must be read (that failing fails the board); each other part that cannot be read is named on every row
 * (`notRead`), so the screen keeps the deals and says in that part's place that it could not be read.
 */
import { nameWithoutDashes } from "../../../../shared/noDashes";
import { stageLabel, stageNow } from "../../../../shared/dealStage";
import { isEndedStage } from "../../../../shared/dealStage";
import { dealKindSaid } from "../../../../shared/dealWords";
import { listDeals, listProperties, partiesByDeal, type DealKind } from "../deals";
import { dealNumbers, foldRounds, roundNames, standing, termHeadline, versionsByDeal, type listVersions } from "../dealTerms";
import { dealSizeFrom, isListing, isOwnListingDeal, roundsWithListingAsking } from "../listingDeals";
import { dealHolders, severalPeople } from "../teamHolders";
import { trackView, trackWithStage } from "../dealStages";
import { openReviews } from "../../../reviewQueue";

/** A part of a row of the board that is read on its own, and named on the row when it could not be read. */
export type DealBoardPart = "terms" | "toRead" | "building" | "holder" | "steps";

/** The deals board: every deal on the book (or of one stage or kind), each with where it stands. */
export async function dealBoard(businessId: number, opts: { stage?: string; kind?: DealKind } = {}) {
  const rowsP = listDeals(businessId, opts);
  const notRead: DealBoardPart[] = [];
  const part = <T,>(name: DealBoardPart, p: Promise<T>, empty: T): Promise<T> => p.catch((e: unknown) => {
    if (!notRead.includes(name)) notRead.push(name); // parse-only: membership in a typed list, our own keys or ids
    console.error(`[deals] biz=${businessId} the board's ${name} could not be read: ${(e as Error)?.message ?? String(e)}`);
    return empty;
  });
  // Every round of every deal and the open review items, in two reads for the whole book (it was an N+1 that took six
  // seconds on the pooler), all at once: each round trip to the pooler is about half a second from here.
  const [rows, openItems, byDeal, places] = await Promise.all([
    rowsP,
    part("toRead", openReviews(businessId, 500), [] as Awaited<ReturnType<typeof openReviews>>),
    part("terms", versionsByDeal(businessId), new Map<number, Awaited<ReturnType<typeof listVersions>>>()),
    // The building each deal is on, one read for all of them: the row reads "500 Halwick St · $1.85/SF/mo NNN · 4,934 SF".
    part("building", listProperties(businessId), [] as Awaited<ReturnType<typeof listProperties>>),
  ]);
  const placeOf = new Map(places.map((p) => [p.id, p] as const));
  // Who has each deal, when more than one person signs in (New feature 83). Null on a one-person account.
  const holders = await part("holder", (async () => ((await severalPeople(businessId)) ? await dealHolders(businessId, rows) : null))(), null);
  const toRead = new Map<number, number>();
  openItems.forEach((r) => { if (r.subjectType === "deal" && r.subjectId) toRead.set(r.subjectId, (toRead.get(r.subjectId) ?? 0) + 1); });
  // THE LISTING'S OWN ASKING FROM ITS COLUMNS FIRST (listingDeals.ts roundsWithListingAsking): a listing keeps its asking on
  // the deal, and the row shows it as it did when it was a round. Who is on each listing tells its own deal from a company's;
  // unread, the rows are shown from their rounds alone.
  const listingIds = rows.filter((d) => isListing(d.kind)).map((d) => d.id);
  const peopleOn = await part("terms", partiesByDeal(businessId, listingIds), null as Awaited<ReturnType<typeof partiesByDeal>> | null);
  // THE ASKING OF THE LISTING ON THE MARKET A TENANT OR BUYER REP DEAL IS ON (#110): the listing's own terms, shown on the row while
  // no round is on the deal; never a round of theirs. One read of those listings, by their ids.
  const marketIds = Array.from(new Set(rows.map((d) => (d as { marketListingId?: number | null }).marketListingId).filter((n): n is number => typeof n === "number")));
  const asks = await part("terms", (async () => {
    if (!marketIds.length) return new Map<number, string>();
    const [{ MARKET_LISTING_STORE }, { inList }, { listings }, { marketAskingSaid }] = await Promise.all([import("./index"), import("../../../inList"), import("../../../../drizzle/schema"), import("./dealOps")]);
    const found = await MARKET_LISTING_STORE.find(businessId, {}, { where: [inList(listings.id, marketIds)] });
    if (!Array.isArray(found)) throw new Error(found.refused);
    return new Map(found.map((m) => [m.id, m] as const)) as unknown as Map<number, Parameters<typeof marketAskingSaid>[0]>;
  })(), new Map());
  const askingOf = async (d: (typeof rows)[number]): Promise<string | null> => {
    const m = asks.get(/* rule4-ok: an id that matches no record when none is kept, never said */ (d as { marketListingId?: number | null }).marketListingId ?? -1);
    // A space no longer available shows its mark in the asking's place, never an asking as if it were free (10-23).
    const gone = (m as { facts?: { offMarketAs?: unknown; offMarketOn?: unknown } } | undefined)?.facts;
    if (gone?.offMarketAs) return `Space ${gone.offMarketAs === "leased" ? "leased" : "no longer available"}${gone.offMarketOn ? ` ${(await import("../../../entities/display")).daySaid(String(gone.offMarketOn))}` : ""}`;
    return m ? (await import("./dealOps")).marketAskingSaid(m as never, d.kind) || null : null;
  };
  // EACH DEAL'S NEXT STEP AND WHAT IS WRONG WITH IT (dealFlags.ts; the owner's phone redesign, 10-22): his open steps on the deals,
  // by their #ids, one read for the book, read on his clock.
  // THE NEXT STEP IS EACH ROW'S OWN READ (Flow 11, 10-23; dealNextStep.ts, the one rule): its soonest open step or upcoming booking.
  const [{ zoneOf }, flagsMod] = await Promise.all([import("../zone"), import("./dealFlags")]);
  const tz = await zoneOf(businessId);
  const today = flagsMod.dayIn(tz, new Date());
  // His weeks before a listing is stale (plan item a; 4 unless he changed it).
  const staleWeeks = await (await import("../freshness")).staleWeeksOf(businessId);
  const titleOf = new Map(rows.map((d) => [d.id, d.title] as const));
  const roundsOf = (d: (typeof rows)[number]) => (peopleOn ? roundsWithListingAsking(d, byDeal.get(d.id) ?? [], isOwnListingDeal(d.kind, peopleOn.get(d.id) ?? [])) : byDeal.get(d.id) ?? []);
  return Promise.all(rows.map(async (d) => {
    const shown = roundsOf(d);
    const listingAsks = shown.length ? null : await askingOf(d);
    const s = standing(foldRounds(shown, d.kind));
    const place = d.propertyId ? placeOf.get(d.propertyId) : undefined;
    const next = flagsMod.nextOfRead(d as { nextStep?: string | null; nextStepAt?: string | Date | null }, tz, today);
    // The listing on the market it is on, as its contract reads it (a Projection: its typed facts).
    const listing = asks.get(/* rule4-ok: an id that matches no record when none is kept, never said */ (d as { marketListingId?: number | null }).marketListingId ?? -1) as { facts?: { notInFileAt?: string | null; notInLatestSince?: string | null; lastSeenAt?: string | null } } | undefined;
    const lostTo = (d as { lostToDealId?: number | null }).lostToDealId ?? null;
    return {
      ...d,
      // A TITLE IS SAID WITH NO DASH (the owner 11-05, rule 9): "Client, 12 Main Street"; the stored title is not changed.
      title: nameWithoutDashes(d.title ?? ""),
      kindSaid: dealKindSaid(d.kind),
      property: place ? { address: place.address, city: place.city, buildingSf: place.buildingSf } : null,
      summary: {
        rounds: s.rounds,
        // What the round on the table is called, in the chat's own words (Bug 301: the card said "Your offer" of a listing's asking).
        onTable: s.onTable ? { from: s.onTable.authoredBy, name: roundNames(d.kind, shown).get(s.onTable.id) ?? null, headline: termHeadline(s.onTable.fullTerms), at: s.onTable.createdAt } : null,
        agreed: s.agreed ? termHeadline(s.agreed.fullTerms) : null,
        toRead: toRead.get(d.id) ?? 0,
      },
      // Rate, size and whose turn, for the row (Improvement 8).
      numbers: ((n) => (listingAsks && !n.rate ? { ...n, rate: listingAsks } : n))(dealNumbers(s as never, dealSizeFrom(d, place?.buildingSf))),
      // The listing on the market's own asking, while no round is on the deal (#110): its terms, no offer.
      ...(listingAsks ? { listingAsks } : {}),
      holder: holders?.get(d.id) ?? null,
      // THE ONE STAGE, BY THE ONE LABEL MAP (L29): the row, the panel and the phone say the stage, never a second step beside it.
      stage: stageNow(d.kind, d.stage),
      stageLabel: stageLabel(d.kind, d.stage),
      step: null,
      // ITS SPACE NO LONGER AVAILABLE (L52): the typed flag, said on the row (spaceGone.ts); null when none. The web board and the
      // chat's board view read it here; the same fact is also one of the row's flags below (space_gone), for the phone's card.
      spaceGone: d.spaceGoneAs ? (await import("../spaceGone")).spaceGoneSaid(d) : null,
      // His next step on it, in his words with its day; what is wrong with it, each a typed kind and its line.
      nextStep: next ? { line: next.line, on: next.on } : null,
      flags: flagsMod.flagsOf({ kind: d.kind, stage: d.stage, outcome: d.outcome ?? null, archivedAt: d.archivedAt ?? null, deletedAt: d.deletedAt ?? null, lostToDealId: lostTo, agreementEnd: (d as { agreementEnd?: string | null }).agreementEnd ?? null,
        spaceGoneAs: d.spaceGoneAs ?? null, spaceGoneOn: d.spaceGoneOn ?? null },
        { lostToTitle: lostTo ? titleOf.get(lostTo) ?? null : null, listingNotInFileAt: listing?.facts?.notInFileAt ?? null, next, tz, today,
          listingNotInLatestSince: listing?.facts?.notInLatestSince ?? null, listingLastSeenAt: listing?.facts?.lastSeenAt ?? null, staleWeeks }),
      // The parts of this row that could not be read just now; the screen says so in each one's place.
      notRead,
    };
  }));
}

