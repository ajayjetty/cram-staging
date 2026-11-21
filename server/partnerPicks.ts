/**
 * THE FIVE ON SCREEN (New feature 20).
 *
 * find_partners is a paid lookup (Google Places, held for the owner's yes). What it found is
 * numbered P1 to P5 for this conversation and kept here, with what was on screen for each: the
 * name, the address, the Google place id, the website and phone when the listing carried them,
 * why it fits and the suggested offer. "Track P1 and P3" in a later turn then acts on exactly
 * those businesses, read from here, with no second search.
 *
 * Kept in memory and in the conversationState table (server/conversationState.ts), per
 * conversation, like the list a trade prints (the `seen` key): a restart or a second server
 * keeps it. A list of nearby businesses stays true for a day, so it is answerable for a day;
 * after that "P2" is said to be gone rather than guessed at.
 *
 * Which picks are meant is Claude's typed choice (Improvement 34): numbers, never words read
 * here. Shared code: it names no trade.
 */
import type { ListCard } from "../shared/cards";
import type { SuggestedPartner } from "./routers/coMarketing";
import { convKey, persistConversationState, registerConversationState } from "./conversationState";

export type PartnerPick = {
  /** Its number on screen: P1 is 1. */
  n: number;
  name: string;
  address: string;
  placeId: string;
  /** Google's text search carries neither; they are filled when the partner is tracked. */
  website: string | null;
  phone: string | null;
  /** Why this kind of business fits, and the joint offer suggested for it. */
  why: string;
  offer: string;
  category: string;
  distanceMiles: number | null;
  fitScore: number;
};

export type PartnerPicks = { mode: "partner" | "customer"; focus: string; picks: PartnerPick[]; at: number };

const KEY = "partnerPicks";
/** A day: nearby businesses do not move overnight, and "P2" tomorrow still means that shop. */
const LIVE_MS = 24 * 60 * 60_000;
const held = new Map<string, PartnerPicks>();

/** Number what find_partners found, P1 first, and keep it for this conversation. */
export function rememberPartnerPicks(
  businessId: number, mode: "partner" | "customer", focus: string, found: SuggestedPartner[], now = Date.now(),
): PartnerPicks {
  const picks: PartnerPick[] = found.map((b, i) => ({
    n: i + 1,
    name: b.name,
    address: b.address ?? "",
    placeId: b.placeId ?? "",
    website: (b as { website?: string | null }).website ?? null,
    phone: (b as { phone?: string | null }).phone ?? null,
    why: b.whyFit ?? "",
    offer: b.suggestedOffer ?? "",
    category: b.category ?? "",
    distanceMiles: b.distanceMiles ?? null,
    fitScore: Number(b.fitScore) || 0,
  }));
  const list: PartnerPicks = { mode, focus, picks, at: now };
  held.set(convKey(businessId), list);
  persistConversationState(businessId, KEY, list);
  return list;
}

/** The list on screen in this conversation, or null when there is none or it has gone stale. */
export function partnerPicks(businessId: number, now = Date.now()): PartnerPicks | null {
  const list = held.get(convKey(businessId));
  if (!list) return null;
  if (now - list.at > LIVE_MS) {
    held.delete(convKey(businessId));
    persistConversationState(businessId, KEY, null);
    return null;
  }
  return list;
}

/** The closest pick by its stored distance, else the first (best fit), or null for an empty list. */
export function closestPick(list: PartnerPicks | null): PartnerPick | null {
  if (!list?.picks.length) return null;
  return [...list.picks].filter((p) => p.distanceMiles != null).sort((a, b) => a.distanceMiles! - b.distanceMiles!)[0] ?? list.picks[0]!;
}

/**
 * The businesses Claude named BY THEIR IDS (each one's Google place id, as find_partners gave it beside its line), from the
 * list kept for this conversation. An id not on the list comes back in `unknown`, as it was typed, so the reply can say so;
 * nothing is guessed in its place, and no number on screen is read.
 */
export function pickPartners(businessId: number, ids: unknown[], now = Date.now()): {
  list: PartnerPicks | null; found: PartnerPick[]; unknown: string[];
} {
  const list = partnerPicks(businessId, now);
  const found: PartnerPick[] = [];
  const unknown: string[] = [];
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    const hit = id ? list?.picks.find((p) => p.placeId !== "" && p.placeId === id) : undefined;
    if (!hit) { unknown.push(id || "?"); continue; }
    // parse-only: membership of a pick already found
    if (!found.includes(hit)) found.push(hit);
  }
  return { list, found, unknown };
}

/** Each business on the list with its id, for Claude: what track_partners takes. Pure. */
export function partnerPickIds(list: PartnerPicks): string {
  // rule4-ok: a map pick's id said as not given when the map gave none, never stored; not a shortlisted business's fact
  return list.picks.map((p) => `P${p.n} ${p.name}: ${p.placeId || "no id (cannot be tracked from this list)"}`).join("; ");
}

const miles = (d: number | null): string => (d != null ? `${d} mi` : "");

/** The list card the web shell and the phone both draw: "P1 Name", distance and why, the fit. */
export function partnerPicksCard(list: PartnerPicks): ListCard {
  const customers = list.mode === "customer";
  const all = list.picks.map((p) => `P${p.n}`);
  return {
    kind: "list",
    title: customers
      ? `${list.picks.length} nearby businesses that could buy from you`
      : `${list.picks.length} businesses near you worth partnering with`,
    ...(list.focus ? { subtitle: `For ${list.focus}` } : {}),
    rows: list.picks.map((p) => ({
      name: `P${p.n} ${p.name}`,
      meta: [miles(p.distanceMiles), p.why].filter(Boolean).join(" · "),
      right: String(p.fitScore),
    })),
    total: list.picks.length,
    rightLabel: "fit",
    actions: all.length ? [{ label: `Track all ${all.length}`, prompt: `Track ${all.slice(0, -1).join(", ")}${all.length > 1 ? " and " : ""}${all[all.length - 1]}` }] : [],
    note: "Nobody has been contacted.",
    agent: "co_marketing",
  };
}

/** The same list in words, for the reply and the next turn's history. */
export function partnerPicksLines(list: PartnerPicks): string {
  return list.picks
    .map((p) => `- P${p.n} ${p.name}${p.distanceMiles != null ? `, ${p.distanceMiles} mi` : ""}${p.why ? `: ${p.why}` : ""} (fit ${p.fitScore})`)
    .join("\n");
}

registerConversationState({
  key: KEY,
  load: (businessId, thread, value) => {
    const v = value as Partial<PartnerPicks> | null;
    const k = convKey(businessId, thread);
    if (v && typeof v.at === "number" && Array.isArray(v.picks)) held.set(k, v as PartnerPicks);
    else held.delete(k);
  },
  forget: (businessId, thread) => {
    for (const k of Array.from(held.keys())) {
      if (k.startsWith(`${businessId}:`) && (thread === -1 || k === convKey(businessId, thread))) held.delete(k);
    }
  },
});
