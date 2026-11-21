/**
 * Which vertical module an account gets, if any.
 *
 * THE RULE THIS ENFORCES
 *
 * A vertical module exists only where a real customer in that trade told us what their
 * work is. Real estate has one because a broker sat on a call and described three
 * engagement types, off-market listings, association forms and a negotiation nobody can
 * reconstruct from fifty emails. That is where deals, terms, templates and addenda came
 * from.
 *
 * Nothing else has one. Not because other trades do not have workflows, but because we
 * have not been told what they are, and the alternative to being told is inventing, which
 * produces a product built for a business that does not exist. A music venue was given a
 * package here once, complete with door splits and settlement sheets, written from
 * nothing but a general sense of how venues work. The actual prospect in that trade runs
 * a membership business with twenty empty desks and had never mentioned a door split.
 *
 * So: no call, no module. An account with no module gets the horizontal product, which
 * is front office, growth, customers, content and co-marketing, and which is a complete
 * product on its own.
 *
 * WHAT HANGS OFF THIS
 *
 * Everything vertical. The orchestrator tools, the navigation, the mobile tab, the
 * document kinds. One switch, so there is one thing to reason about and one thing to
 * test, and verticalBoundary.test.ts fails if a vertical surface becomes reachable
 * without passing through here.
 */
import { outsideScope } from "./tenant";
import type { BlanksToFill } from "./verticals/types";
import type { customers, tasks } from "../drizzle/schema";
import { getAllBusinesses, getBusinessById, getDb } from "./db";
import { kindsFor } from "./records/registry";
import type { RecordKind } from "./records/types";
import type { Gap } from "./gaps";
import { verticalKey } from "./verticals";
import { moduleById, moduleIds } from "./verticals/registry";
import { capabilitiesFor, capabilityFor, capabilityOwner, capabilityReads, onlyDrafts } from "./capabilities/registry";

export type VerticalModule = string;

export function isVerticalModule(key: string | null | undefined): key is VerticalModule {
  // parse-only: membership in a typed list of ids, keys or enum values
  return !!key && moduleIds().includes(key);
}

// A business's trade changes roughly never, and this is consulted on every turn.
const TTL_MS = 5 * 60_000;
const cache = new Map<number, { mod: VerticalModule | null; at: number }>();

/** The same, but a business that cannot be read THROWS: for a caller where "no module" would be the wrong answer. */
async function moduleForBusinessStrict(businessId: number): Promise<VerticalModule | null> {
  const hit = cache.get(businessId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.mod;
  const biz = await getBusinessById(businessId);
  if (!biz) throw new Error("The business could not be read.");
  const key = verticalKey(biz as never);
  const mod = isVerticalModule(key) ? key : null;
  cache.set(businessId, { mod, at: Date.now() });
  return mod;
}

/**
 * The account's trade. A business that cannot be read THROWS (G8, the owner, 10-17: a failed read is never
 * "no trade"): a caller that took null for "no module" told an account its trade's tools did not exist. It never
 * fails open either: no module is handed to an account we could not identify; the caller says it could not read.
 */
export async function moduleForBusiness(businessId: number): Promise<VerticalModule | null> {
  const hit = cache.get(businessId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.mod;
  const biz = await getBusinessById(businessId);
  const key = biz ? verticalKey(biz as never) : null;
  const mod = isVerticalModule(key) ? key : null;
  cache.set(businessId, { mod, at: Date.now() });
  return mod;
}

/**
 * THE SAME, AND WHETHER IT COULD BE READ (the desk, 10-10, from the build lane's sweep). A failed lookup gets no
 * module on purpose (above): failing open would hand another trade's screens to an account we could not
 * identify. But "no module" was all a caller got, so on a failed read the trade's screens left the side list
 * with nothing said. The caution stays: no module. What is added is that the caller is told it was not read.
 */
export async function moduleReadFor(businessId: number): Promise<{ mod: VerticalModule | null; read: boolean }> {
  const hit = cache.get(businessId);
  if (hit && Date.now() - hit.at < TTL_MS) return { mod: hit.mod, read: true };
  try {
    const biz = await getBusinessById(businessId);
    const key = biz ? verticalKey(biz as never) : null;
    const mod = isVerticalModule(key) ? key : null;
    cache.set(businessId, { mod, at: Date.now() });
    return { mod, read: true };
  } catch (e) {
    console.error(`[trade] biz=${businessId}: the account's trade could not be read, so its screens are not shown: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { mod: null, read: false };
  }
}

/**
 * The contacts this business's trade asks for a review, or null when the trade has no rule
 * (every contact may be asked). A lookup that FAILS throws: answering "no rule" then would put
 * every contact on the list, the tenants and vendors a trade's rule exists to leave out (the
 * review of Bug 229, 10-01). Each caller says it could not read. Shared code asks here and
 * names no trade.
 */
export async function reviewAudienceFor(businessId: number): Promise<{ ids: Set<number>; who: string; since?: Map<number, number>; recentWho?: string } | null> {
  // The business's trade is read strictly too: a failed read answered "no trade", which is "no
  // rule", which is every contact (the reader, 10-01).
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  if (!mod?.reviewAudience) return null;
  const a = await mod.reviewAudience(businessId);
  // The newest day each became one, in milliseconds.
  const since = a.since ? new Map<number, number>() : undefined;
  for (const s of a.since ?? []) { const ms = Date.parse(s.on); if (Number.isFinite(ms) && ms > (since!.get(s.id) ?? -Infinity)) since!.set(s.id, ms); }
  return { ids: new Set(a.ids), who: a.who, ...(since ? { since } : {}), ...(a.recentWho ? { recentWho: a.recentWho } : {}) };
}

/**
 * This business's trade's own test for a row it keeps in the notes store that is no note of his (a client's saved
 * search, the trade's own records: types.ts ownNote). A business with no trade has none. The trade is read
 * strictly: a read that fails throws, because answering "none" then would list a client's search among his notes
 * and let Forget remove it. Shared code asks here and names no trade.
 */
/**
 * Where a contact stands in the trade's own records, in its words; null when the account has no trade or its
 * trade has nothing to say (verticals/types.ts contactStanding). A read that FAILS is said as not read, never
 * left out as if there were nothing to say (his rule of 10-08).
 */
export async function contactStandingFor(businessId: number, contactId: number): Promise<string | null> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.contactStanding) return null;
  try { return (await mod.contactStanding(businessId, contactId)).trim() || null; }
  catch (e) {
    console.error(`[trade] biz=${businessId}: where contact ${contactId} stands could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return "what they are on could not be read just now";
  }
}

/** Whether an email address is one of the trade's own typed values (verticals/types.ts addressOnRecord); false with no trade. Throws on failure. */
export async function addressOnRecordFor(businessId: number, address: string): Promise<boolean> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.addressOnRecord ? mod.addressOnRecord(businessId, address) : false;
}

/** Why a tick must not close this row, in the trade's words (verticals/types.ts doneRefused); null when it may. */
export async function doneRefusedFor(businessId: number, task: { title: string; instructions?: string | null; recordKind?: string | null; record?: unknown }): Promise<string | null> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.doneRefused?.(task) ?? null;
}

/** The answer to it, recorded by the trade; null when the trade asks nothing on this row. */
export async function doneAnswerFor(biz: { id: number; name: string; timezone?: string | null }, task: { id: number; title: string; status: string; instructions: string | null; recordKind?: string | null; record?: unknown }, choice: string, who: "crew" | "owner" | "manager"): Promise<string | null> {
  const mod = moduleById(await moduleForBusinessStrict(biz.id));
  return mod?.doneAnswer && mod.doneAsks?.(task) ? mod.doneAnswer(biz, task, choice, who) : null;
}

/**
 * What each contact is to the account's trade, by contact id (verticals/types.ts contactRoles); null when the trade
 * says nothing. A read that FAILS throws, for the caller to say it was not read.
 */
/** What the trade took a contact off as they were taken off the list (G3.4): its own words; [] when it keeps nothing. Throws on failure. */
export async function contactRemovedFor(businessId: number, contactId: number): Promise<string[]> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.contactRemoved ? mod.contactRemoved(businessId, contactId) : [];
}

/** What of the trade's moved onto the kept contact in a merge (G3.4); [] when it keeps nothing. Throws on failure. */
export async function contactMergedFor(businessId: number, keepId: number, dropId: number): Promise<string[]> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.contactMerged ? mod.contactMerged(businessId, keepId, dropId) : [];
}

export async function contactRolesFor(businessId: number): Promise<Map<number, string[]> | null> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.contactRoles ? mod.contactRoles(businessId) : null;
}

export async function ownNoteFor(businessId: number): Promise<(n: { id?: number; body: string; subjectKey?: string | null; subjectLabel?: string | null }) => boolean> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  const kept = mod?.keptNoteIds ? await mod.keptNoteIds(businessId) : new Set<number>();
  return (n) => !!mod?.ownNote?.(n) || (n.id != null && kept.has(n.id));
}

/**
 * How this business's trade holds an appointment's messages for the owner's yes, or null when
 * they go at once (Improvement 70). Read from the business row the caller already holds. A row
 * that does not carry the business's trade (only an id and a name) is read again here by its
 * id, and a read that fails THROWS: "no trade" would mean "send it", and a message is never
 * sent because something could not be read (the read of 10-01).
 */
export async function appointmentMessagesOf(biz: { id: number } & Record<string, unknown>) {
  const whole = "industry" in biz || "vertical" in biz ? biz : await getBusinessById(biz.id);
  if (!whole) throw new Error("The business could not be read.");
  const key = verticalKey(whole as never);
  return (isVerticalModule(key) ? moduleById(key)?.appointmentMessages : null) ?? null;
}

/**
 * The trade's own records that follow an appointment (G3.6; types.ts appointmentFollows), or null when it keeps none. A read
 * that fails throws: an appointment is never moved with its showing left behind because the trade could not be read.
 */
export async function appointmentFollowsOf(businessId: number) {
  return moduleById(await moduleForBusiness(businessId))?.appointmentFollows ?? null;
}

/**
 * Every kind of record this business has: the horizontal ones every business shares,
 * then its trade's. Shared code asks here and never reaches into a trade for them.
 */
export async function recordsFor(businessId: number): Promise<RecordKind[]> {
  return kindsFor(moduleById(await moduleForBusiness(businessId)));
}

/** The trade module itself, for code that runs a turn outside the chat route (the eval). */
export async function moduleObjectFor(businessId: number) {
  return moduleById(await moduleForBusiness(businessId));
}

/** May this account use this tool: a trade's capability only for that trade's businesses; everything else is everyone's. */
export async function toolIsAllowed(businessId: number, tool: string): Promise<boolean> {
  const owner = capabilityOwner(tool);
  if (!owner || owner === "horizontal") return true;
  return (await moduleForBusiness(businessId)) === owner;
}


/**
 * What this account's trade finds MISSING across its whole book, and what it read to
 * decide that.
 *
 * The seam for the cross-book reader (server/whatsOutstanding.ts). It lives HERE, at a
 * registration point, for the same reason everything else about a module does: shared
 * code asks one function and never names a trade, so the second trade contributing its
 * own gaps is a field on its module object and no edit here at all.
 *
 * An account with no module gets an empty answer, which is correct and not a degraded
 * one: the four horizontal questions are a complete reading for a business whose work we
 * have never been told the shape of. A finder that throws is swallowed to empty, a
 * trade's reader failing must not take down the horizontal half of the same reply.
 */
/** The trade's own lines for "what changed since", through the same seam as its gaps. */
export async function moduleRecentFor(businessId: number, sinceMs: number, untilMs?: number): Promise<string[]> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.recent) return [];
  try {
    return await mod.recent(businessId, sinceMs, untilMs);
  } catch (e: unknown) {
    console.warn(`[recent] ${mod.id} could not read its book: ${e instanceof Error ? e.message : "unknown"}`);
    return [];
  }
}

/** The same, read strictly: null when the account's trade keeps no records of its own; a read that fails THROWS. */
export async function moduleRecentStrict(businessId: number, sinceMs: number, untilMs?: number): Promise<string[] | null> {
  const mod = moduleById(await moduleForBusinessStrict(businessId));
  return mod?.recent ? mod.recent(businessId, sinceMs, untilMs) : null;
}

export type { TeamWorkItem, FlowStep } from "./verticals/types";

/** The trade's open work with who has each piece, for the Team view (New feature 83). [] for a trade with none. */
export async function moduleTeamWorkFor(businessId: number): Promise<import("./verticals/types").TeamWorkItem[]> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.team) return [];
  return mod.team.held(businessId);
}

/** A person taken off the account: the trade gives their open work back to the owner. */
export async function modulePersonRemoved(businessId: number, userId: number, ownerId: number): Promise<number> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.team) return 0;
  return mod.team.personRemoved(businessId, userId, ownerId);
}

/** The trade's next step for each record a turn touched, or every open one (`all`). [] for a trade with no map. */
export async function moduleNextStepsFor(
  businessId: number, which: { calls: Array<{ tool: string; args: Record<string, unknown> }>; sinceMs: number } | "all",
): Promise<import("./verticals/types").FlowStep[]> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.nextSteps) return [];
  try {
    return await mod.nextSteps(businessId, which);
  } catch (e: unknown) {
    console.warn(`[next] ${mod.id} could not read its records: ${e instanceof Error ? e.message : "unknown"}`);
    return [];
  }
}

export async function moduleGapsFor(
  businessId: number,
  nowMs: number,
): Promise<{ gaps: Gap[]; checked: string[]; unread?: string[] }> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.gaps) return { gaps: [], checked: [] };
  try {
    return { gaps: await mod.gaps(businessId, nowMs), checked: mod.gapsChecked ?? [] };
  } catch (e: unknown) {
    console.warn(`[gaps] ${mod.id} could not read its book: ${e instanceof Error ? e.message : "unknown"}`);
    // Said, not dropped (the test lane, 10-07): an empty list here read as "those are handled".
    return { gaps: [], checked: [], unread: mod.gapsChecked ?? [] };
  }
}


/**
 * What the account's trade is holding for the owner's yes, for the horizontal sent log.
 * Through the switch, so `sentLog.ts` never imports a vertical; a trade with no module,
 * or a module with no holds, answers with nothing.
 */
export async function fireHeldFor(businessId: number, id: string, /** Who pressed Send, signed in on this account. */ by?: number): Promise<{ sent: boolean; reason?: string; note?: string; already?: boolean }> {
  const mod = moduleById(await moduleForBusiness(businessId));
  if (!mod?.fireHeld) return { sent: false, reason: "Nothing on this account can fire a held draft." };
  return mod.fireHeld(businessId, id, by);
}

/** A flyer from the trade's own records, or null when the trade has none (make_flyer). */
export async function makeFlyerFor(biz: { id: number; name: string }, args: { about?: string; note?: string; dealId?: string; mediaIds?: Array<number | string>; look?: string; facts?: unknown; leaveOff?: unknown }, said: string): Promise<string | null> {
  const mod = moduleById(await moduleForBusiness(biz.id));
  return mod?.makeFlyer ? mod.makeFlyer(biz, args, said) : null;
}

export async function skipHeldFor(businessId: number, id: string): Promise<boolean> {
  const mod = moduleById(await moduleForBusiness(businessId));
  return mod?.skipHeld ? mod.skipHeld(businessId, id) : false;
}

/** Papers waiting on the owner's values, through the switch (New feature 32). */
/**
 * `notRead` (both below): called when the trade, or its own read, could not be read (the desk, 10-10). The answer
 * is then still an empty list, as it was, so nothing else breaks; a caller that would state "nothing is waiting"
 * from it passes `notRead` and says it could not be read instead. A working read returns exactly what it did.
 */
export async function blanksToFillFor(businessId: number, notRead?: () => void): Promise<BlanksToFill[]> {
  const lost = (what: string) => (e: unknown): null => { console.error(`[blanks to fill] biz=${businessId}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); notRead?.(); return null; };
  const mod = moduleById(await moduleForBusiness(businessId).catch(lost("the trade")));
  return (await mod?.blanksToFill?.(businessId).catch(lost("the papers waiting on his values"))) ?? [];
}

export async function heldSendsFor(businessId: number, notRead?: () => void): Promise<Array<{ id: string; what: string; to: { name: string; detail?: string }; at: Date; note?: string }>> {
  const lost = (what: string) => (e: unknown): null => { console.error(`[held sends] biz=${businessId}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); notRead?.(); return null; };
  const mod = moduleById(await moduleForBusiness(businessId).catch(lost("the trade")));
  return (await mod?.heldSends?.(businessId).catch(lost("the messages held for his yes"))) ?? [];
}

// ── The next step's two questions (Improvement 46, second version) ───────────────


/** Why this next step cannot be pressed as it stands, from the trade's own records; null when it can or nobody can say. */
export async function stepNotReadyFor(businessId: number, step: { tool: string; say: string; on?: { type: string; id: number }; document?: string }): Promise<string | null> {
  const mod = moduleById(await moduleForBusiness(businessId));
  return mod?.stepNotReady ? mod.stepNotReady(businessId, step) : null;
}

/**
 * Is this record still open. The records every business has are answered here (a task not
 * done, a contact or a file that exists); a trade's own are asked of the trade. Null when
 * nobody can say, which hides nothing.
 */
/** A record's short name for a button through its trade (VerticalModule.shortName); `person`: the person a message goes to. Null: the trade has none. */
export async function shortNameFor(businessId: number, type: string, id: number, opts: { person?: boolean } = {}): Promise<string | null> {
  const mod = moduleById(await moduleForBusiness(businessId));
  return mod?.shortName ? mod.shortName(businessId, type, id, opts) : null;
}

export async function recordOpenFor(businessId: number, type: string, id: number): Promise<boolean | null> {
  if (!(await getDb())) return null;
  // Each record read through its contract's store, by its #id.
  const { rowOf } = await import("./entities/store");
  if (type === "task") {
    // A task taken off his list (removedAt, G3.5) is not open, though its row is kept.
    const { TASK } = await import("./entities/horizontal/task");
    const row = await rowOf<typeof tasks.$inferSelect>(TASK, businessId, id);
    return !!row && row.status !== "done" && row.status !== "merged" && row.status !== "cancelled" && row.removedAt == null;
  }
  if (type === "contact") {
    // A contact that was removed is gone, though its row is kept.
    const { CONTACT } = await import("./entities/horizontal/contact");
    const row = await rowOf<typeof customers.$inferSelect>(CONTACT, businessId, id);
    return !!row && row.deletedAt == null;
  }
  if (type === "file") {
    // A file he took off is out of the contract's reads (removable).
    const { UPLOAD } = await import("./entities/horizontal/upload");
    return !!(await rowOf(UPLOAD, businessId, id));
  }
  const mod = moduleById(await moduleForBusiness(businessId));
  return mod?.recordOpen ? mod.recordOpen(businessId, type, id) : null;
}

/** The ways to start something new on a new chat (Improvement 127): the trade's, then every business's. */
export async function startsOfBusiness(businessId: number): Promise<import("../shared/flowTip").FlowStart[]> {
  const mod = moduleById(await moduleForBusiness(businessId));
  return (await import("./featureTips")).startsFor(mod?.starts);
}

/** The flows of this business, its trade's first (Improvements 110 and 112). */
export async function flowsOfBusiness(businessId: number): Promise<import("../shared/flowTip").FlowTip[]> {
  const mod = moduleById(await moduleForBusiness(businessId));
  return (await import("./featureTips")).flowsFor(mod?.flows);
}

/** The example questions for this business's tools: the shared ones, then its trade's. */
export async function tryItFor(businessId: number): Promise<Record<string, string>> {
  // Each read's question is its declaration's `tryIt` (server/capabilities/define.ts), everyone's and his trade's.
  const mod = moduleById(await moduleForBusiness(businessId));
  return Object.fromEntries(capabilitiesFor(mod as never).flatMap((c) => (c.tryIt ? [[c.name, c.tryIt] as const] : [])));
}


/** Does this tool ONLY DRAFT for this business (a document, or a message held for his yes): its capability says so. */
export async function isDraftOnlyFor(businessId: number, tool: string): Promise<boolean> {
  const cap = capabilityFor(moduleById(await moduleForBusiness(businessId)), tool);
  return !!cap && onlyDrafts(cap);
}

/**
 * Is this tool a READ for this business: one of the shared reads, or a capability of its own that writes nothing.
 * "Runs without asking" is a different thing (a yes that sends runs without asking).
 */
export async function isReadToolFor(businessId: number, tool: string, sharedReads: readonly string[]): Promise<boolean> {
  // parse-only: membership in a typed list of ids, keys or enum values
  if (sharedReads.includes(tool)) return true;
  return capabilityReads(moduleById(await moduleForBusiness(businessId))).has(tool);
}
