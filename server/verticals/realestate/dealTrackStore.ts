/**
 * A DEAL'S STAGE LIST, KEPT AS TYPED COLUMNS AND ROWS (step 6, 10-19; dealStages.ts StageTrack; contracts
 * entities/dealTrack.ts).
 *
 * The deal's own stage list and what is kept with it were one JSON value (deals.stageTrack). Now each single part is a typed
 * column of the deal's own row (the step, where it was closed from, their agreement read, his status, the ties of a signing,
 * how its name follows its address), and each list is rows of its own: its moves (dealStageMoves), its showings
 * (dealShowings, who attends dealShowingAttendees) and his earlier statuses (dealStatusHistory). The code works on one
 * StageTrack value as before: `withTracks` puts it on the deal rows read, from their columns and their rows;
 * `trackColumns` and `writeTrackLists` write it back, in the deal's own write (`dealUpdateWithTrack`,
 * `dealWriteWithTrack`). Nothing is deleted: a row the value no longer has is marked removedAt.
 */
import { and, eq, gte, isNull } from "drizzle-orm";
import { dealShowingAttendees, dealShowings, dealStageMoves, dealStatusHistory, deals } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { inOneTransaction, afterCommit, outsideTransaction } from "../../tenant";
import { rowsOf, storeOf, type EntityStore, type StoreCtx, type UpdateCtx, type Written } from "../../entities/store";
import { syncChildRows } from "../../entities/childSync";
import { readTrack, type DealShowing, type StageMove, type StageTrack } from "./dealStages";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
async function db(): Promise<Db> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return d;
}

/** The deal's typed columns its stage list is made of. */
export type TrackColumns = Pick<typeof deals.$inferSelect, "trackStage" | "trackClosedFrom" | "agreementReadUploadId" | "agreementReadFileName" | "agreementReadAt"
  | "agreementReadScanned" | "statusSaid" | "statusSaidAt" | "letDealId" | "tiedListingId" | "lostToDealId" | "titleFrom" | "titleFollowedFrom" | "titleFollowedTo" | "titleFollowedAt">;
/** The columns, to select them where a reader picks its columns. */
export const TRACK_COLUMNS = {
  trackStage: deals.trackStage, trackClosedFrom: deals.trackClosedFrom, agreementReadUploadId: deals.agreementReadUploadId, agreementReadFileName: deals.agreementReadFileName,
  agreementReadAt: deals.agreementReadAt, agreementReadScanned: deals.agreementReadScanned, statusSaid: deals.statusSaid, statusSaidAt: deals.statusSaidAt,
  letDealId: deals.letDealId, tiedListingId: deals.tiedListingId, lostToDealId: deals.lostToDealId, titleFrom: deals.titleFrom,
  titleFollowedFrom: deals.titleFollowedFrom, titleFollowedTo: deals.titleFollowedTo, titleFollowedAt: deals.titleFollowedAt,
};
/** A deal row with its stage list on it. */
export type Tracked<T> = Omit<T, "stageTrackJson"> & { stageTrack: StageTrack };

/** A moment kept as text (ISO) as the column takes it; none for none. Pure. */
const moment = (s: string | null | undefined): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const iso = (d: Date | string | null | undefined): string => (d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : "");

/** A stage list's single parts as the deal's columns. Pure. */
export function trackColumns(t: StageTrack): TrackColumns {
  return {
    trackStage: t.stage, trackClosedFrom: t.closedFrom ?? null,
    agreementReadUploadId: t.agreementRead?.uploadId ?? null, agreementReadFileName: t.agreementRead ? t.agreementRead.fileName : null,
    agreementReadAt: moment(t.agreementRead?.at), agreementReadScanned: t.agreementRead ? t.agreementRead.scanned === true : null,
    statusSaid: t.status?.said ?? null, statusSaidAt: moment(t.status?.at),
    letDealId: t.letDealId ?? null, tiedListingId: t.listingId ?? null, lostToDealId: t.lostToDealId ?? null,
    titleFrom: t.titleFrom ?? null,
    titleFollowedFrom: t.titleFollowedAddress?.from ?? null, titleFollowedTo: t.titleFollowedAddress?.to ?? null, titleFollowedAt: moment(t.titleFollowedAddress?.at),
  };
}

/** A deal's lists, from their rows. */
type TrackLists = { history: StageMove[]; showings: DealShowing[]; statusHistory: Array<{ said: string; at: string; until: string }> };
const NO_LISTS: TrackLists = { history: [], showings: [], statusHistory: [] };

/** The stage list from the deal's columns and its lists' rows. Pure. */
export function trackOf(c: TrackColumns, l: TrackLists = NO_LISTS): StageTrack {
  return readTrack({
    stage: c.trackStage, history: l.history,
    ...(c.agreementReadUploadId != null ? { agreementRead: { uploadId: c.agreementReadUploadId, fileName: c.agreementReadFileName ?? "", at: iso(c.agreementReadAt), ...(c.agreementReadScanned ? { scanned: true } : {}) } } : {}),
    ...(c.trackClosedFrom ? { closedFrom: c.trackClosedFrom } : {}),
    ...(l.showings.length ? { showings: l.showings } : {}),
    ...(c.statusSaid ? { status: { said: c.statusSaid, at: iso(c.statusSaidAt) } } : {}),
    ...(l.statusHistory.length ? { statusHistory: l.statusHistory } : {}),
    ...(c.letDealId != null ? { letDealId: c.letDealId } : {}), ...(c.tiedListingId != null ? { listingId: c.tiedListingId } : {}),
    ...(c.lostToDealId != null ? { lostToDealId: c.lostToDealId } : {}),
    ...(c.titleFrom ? { titleFrom: c.titleFrom } : {}),
    ...(c.titleFollowedFrom != null && c.titleFollowedTo != null ? { titleFollowedAddress: { from: c.titleFollowedFrom, to: c.titleFollowedTo, at: iso(c.titleFollowedAt) } } : {}),
  });
}

/** Each deal's lists, by its id, in order, what a later write took off left out. A read that fails throws. */
async function listsOf(businessId: number, dealIds: number[]): Promise<Map<number, TrackLists>> {
  const out = new Map<number, TrackLists>();
  if (!dealIds.length) return out;
  const one = (id: number) => { let l = out.get(id); if (!l) { l = { history: [], showings: [], statusHistory: [] }; out.set(id, l); } return l; };
  // Each list through its contract by the deal's (or the showing's) typed id; one a later write took off (removedAt, no
  // search of theirs) left out. In their order.
  const { DEAL_STAGE_MOVE, DEAL_SHOWING, DEAL_SHOWING_ATTENDEE, DEAL_STATUS_SAID } = await import("./entities/dealTrack");
  const byPlace = <R extends { position: number }>(parent: (r: R) => number) => (a: R, b: R) => parent(a) - parent(b) || a.position - b.position;
  const moves = (await rowsOf<typeof dealStageMoves.$inferSelect>(DEAL_STAGE_MOVE, businessId, { dealId: dealIds }, { where: [isNull(dealStageMoves.removedAt)] }))
    .sort(byPlace((r) => r.dealId));
  for (const m of moves) one(m.dealId).history.push({ stage: m.stage, at: iso(m.at), reason: m.reason, by: m.by as StageMove["by"] });
  const shows = (await rowsOf<typeof dealShowings.$inferSelect>(DEAL_SHOWING, businessId, { dealId: dealIds }, { where: [isNull(dealShowings.removedAt)] }))
    .sort(byPlace((r) => r.dealId));
  const people = shows.length ? (await rowsOf<typeof dealShowingAttendees.$inferSelect>(DEAL_SHOWING_ATTENDEE, businessId, { showingId: shows.map((s) => s.id) }, { where: [isNull(dealShowingAttendees.removedAt)] }))
    .sort(byPlace((r) => r.showingId)) : [];
  for (const s of shows) {
    const who = people.filter((p) => p.showingId === s.id).map((p) => ({ contactId: p.contactId, name: p.name }));
    one(s.dealId).showings.push({
      id: s.showingNo, status: s.status as DealShowing["status"], on: s.recordedOn,
      ...(s.at ? { at: iso(s.at) } : {}), ...(s.day ? { day: s.day } : {}), ...(s.feedback != null ? { feedback: s.feedback } : {}),
      ...(s.appointmentId != null ? { appointmentId: s.appointmentId } : {}), ...(who.length ? { attendees: who } : {}),
    });
  }
  const said = (await rowsOf<typeof dealStatusHistory.$inferSelect>(DEAL_STATUS_SAID, businessId, { dealId: dealIds }, { where: [isNull(dealStatusHistory.removedAt)] }))
    .sort(byPlace((r) => r.dealId));
  for (const h of said) one(h.dealId).statusHistory.push({ said: h.said, at: iso(h.at), until: iso(h.until) });
  return out;
}

/** The deal rows read, each with its stage list on it (its columns and its lists' rows). A read that fails throws. */
export async function withTracks<T extends TrackColumns & { id: number }>(businessId: number, rows: T[]): Promise<Array<Tracked<T>>> {
  const lists = await listsOf(businessId, rows.map((r) => r.id));
  return rows.map((r) => {
    const { stageTrackJson: _old, ...row } = r as T & { stageTrackJson?: unknown };
    return { ...row, stageTrack: trackOf(r, lists.get(r.id)) } as unknown as Tracked<T>;
  });
}
/** One deal row read, with its stage list on it; null stays null. */
export async function withTrack<T extends TrackColumns & { id: number }>(businessId: number, row: T | null | undefined): Promise<Tracked<T> | null> {
  return row ? (await withTracks(businessId, [row]))[0] : null;
}

/** A link kind's store (2.10 B: its rows go through its own store only): the one made for its contract, or made now (storeOf). */
type LinkName = "dealStageMove" | "dealShowing" | "dealShowingAttendee" | "dealStatusSaid";
async function linkStore(name: LinkName): Promise<EntityStore> {
  // Read when used, as withTracks reads them (the contracts' module imports this one).
  const m = await import("./entities/dealTrack");
  const c = { dealStageMove: m.DEAL_STAGE_MOVE, dealShowing: m.DEAL_SHOWING, dealShowingAttendee: m.DEAL_SHOWING_ATTENDEE, dealStatusSaid: m.DEAL_STATUS_SAID }[name];
  return storeOf(c as never);
}

/**
 * A DEAL'S LISTS WRITTEN AS THEIR ROWS (in the transaction of the deal's own write), each through its link kind's own store (2.10 part B:
 * dealStageMove, dealShowing with its dealShowingAttendee, dealStatusSaid; entities/childSync.ts): each item at its place, written over
 * where it differs, an item the list no longer has marked taken off, never deleted (rule 5). Each row's change line is kept under the
 * deal change's own key (ctx), so the deal change and its rows are one change. `ctx`: what he said, the change set's key, the transaction.
 */
export async function writeTrackLists(businessId: number, dealId: number, track: StageTrack, ctx: StoreCtx = {}): Promise<void> {
  const t = readTrack(track);
  const child: StoreCtx = { ...(ctx.said != null ? { said: ctx.said } : {}), ...(ctx.idempotencyKey ? { idempotencyKey: ctx.idempotencyKey } : {}), ...(ctx.tx ? { tx: ctx.tx } : {}) };
  await syncChildRows(await linkStore("dealStageMove"), businessId, "dealId", dealId,
    t.history.map((m) => ({ stage: m.stage, at: moment(m.at), reason: m.reason, by: m.by })), child, "a deal's stage moves");
  const shows = t.showings ?? [];
  const showIds = await syncChildRows(await linkStore("dealShowing"), businessId, "dealId", dealId,
    shows.map((x) => ({ showingNo: x.id, status: x.status, at: moment(x.at), day: x.day ?? null, recordedOn: x.on, feedback: x.feedback ?? null, appointmentId: x.appointmentId ?? null })),
    child, "a deal's showings");
  for (let i = 0; i < shows.length; i++) {
    await syncChildRows(await linkStore("dealShowingAttendee"), businessId, "showingId", showIds[i],
      (shows[i].attendees ?? []).map((a) => ({ contactId: a.contactId, name: a.name })), child, "a showing's people");
  }
  await syncChildRows(await linkStore("dealStatusSaid"), businessId, "dealId", dealId,
    (t.statusHistory ?? []).map((h) => ({ said: h.said, at: moment(h.at), until: moment(h.until) })), child, "a deal's status sayings");
}

/** Values or columns with a stage list in them: the list's single parts as columns, and the list itself to write its rows. Pure. */
function splitTrack(values: Record<string, unknown> | undefined): { values: Record<string, unknown> | undefined; track: StageTrack | null } {
  if (!values || !("stageTrack" in values)) return { values, track: null };
  const { stageTrack, ...rest } = values;
  const track = readTrack(stageTrack);
  return { values: { ...rest, ...trackColumns(track) }, track };
}

/**
 * A DEAL'S STORE UPDATE THAT MAY CARRY ITS STAGE LIST (`columns.stageTrack`, a StageTrack): the list's single parts written
 * as the deal's columns in the same statement, its lists as their rows, in one transaction.
 */
export async function dealUpdateWithTrack(store: EntityStore, businessId: number, id: number, facts: Record<string, unknown>, ctx: UpdateCtx): Promise<Written> {
  const { values: columns, track } = splitTrack(ctx.columns);
  if (!track) return siteTold(businessId, id, await store.update(businessId, id, facts, ctx), ctx.columns);
  return siteTold(businessId, id, await inOneTransaction(businessId, async () => {
    const w = await store.update(businessId, id, facts, { ...ctx, columns });
    if (w.ok) await writeTrackLists(businessId, id, track, ctx);
    return w;
  }), ctx.columns);
}

/**
 * EVERY WRITE OF A DEAL PASSES HERE (these two funnels): when the deal is a listing on his site, or the write puts it on or takes it off,
 * the site is told (sitePages.ts siteChanged: the sitemap read again, and on his setting only the search engines). Never in the way of
 * the write: it runs after, and a failure is logged.
 */
function siteTold(businessId: number, id: number, w: Written, columns?: Record<string, unknown>): Written {
  if (!w.ok) return w;
  // Once the write is on file (inside a change set, when it commits): read then, never the state before it.
  afterCommit(() => { void outsideTransaction(async () => {
    void import("./sitePages").then((m) => m.siteChangedIfOnSite(businessId, id, !!columns && "onSiteAt" in columns))
      .catch((e) => console.error(`[site] biz=${businessId} deal ${id}: the site was not told of the change: ${(e as Error)?.message ?? e}`));
    // A held post made from this deal whose event no longer stands (the win undone, the listing off his site) is withdrawn at once.
    void import("../../heldSteps").then((m) => m.withdrawStaleFor(businessId, id))
      .catch((e) => console.error(`[held] biz=${businessId} deal ${id}: its held posts were not re-checked: ${(e as Error)?.message ?? e}`));
  }); });
  return w;
}
/** The same for a write given as columns (EntityStore.write): `values.stageTrack` a StageTrack. */
export async function dealWriteWithTrack(store: EntityStore, businessId: number, id: number, values: Record<string, unknown>, ctx: UpdateCtx): Promise<Written> {
  const split = splitTrack(values);
  if (!split.track) return siteTold(businessId, id, await store.write(businessId, id, values, ctx), values);
  return inOneTransaction(businessId, async () => {
    const w = await store.write(businessId, id, split.values ?? {}, ctx);
    if (w.ok) await writeTrackLists(businessId, id, split.track!, ctx);
    return siteTold(businessId, id, w, values);
  });
}

/** The deals of this business with a showing on this calendar entry, by their ids. A read that fails throws. */
export async function dealsWithShowingOn(businessId: number, appointmentId: number): Promise<number[]> {
  // Through the showing's own store (2.10 B), its rows taken off left out.
  const rows = await (await linkStore("dealShowing")).find(businessId, { appointmentId: [appointmentId] });
  if (!Array.isArray(rows)) throw new Error(`a deal's showings could not be read: ${rows.refused}`);
  return Array.from(new Set(rows.map((r) => Number(r.facts.dealId))));
}
