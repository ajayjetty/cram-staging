/**
 * THE CARDS UNDER ONE ANSWER, AS THE SCREEN SHOWS THEM (L110, the owner's screen 10-23, rules 1 and 9). The one place these
 * rules live; the server applies it where both screens read an answer's cards (routers.ts getFeed) and where the panel reads
 * its next steps (workspace.ts), so the web and the phone show the same (rule 10). What the turn stored is kept whole: this
 * only chooses what is shown.
 *  1. AT MOST TWO BUTTONS ON A CARD (the owner, 10-23): a card's next steps (`actions`, and a Next card's rows beside them)
 *     are its first two, in the order Claude ranked them.
 *  3. A search card the answer named none of (its note's `shown`) is not shown; its records stay on the stored card.
 *  2. A CARD OF RECORDS ONLY READ ON THE WAY IS NOT SHOWN (the owner, 10-23: "1 round of terms", "1 person on a deal" and the
 *     deal's own view under an answer about three deals): a card that shows records read (CardAbout.read) is left out when
 *     every record on it is on another card of the same answer that shows at least as much, or is part of a deal another card
 *     shows (a round, a person on it; the deal opened shows them), or is a deal a change made in the answer opens. One card for one record: of two read cards with the same
 *     records, the later read is shown. A change made is never left out, nor a card with no typed records (CardAbout).
 * By the cards' typed records (kind, #id, the deal each is part of); no word of a card is read. Pure.
 */
import type { CardAbout } from "./cards";

/** The most next-step buttons a card shows (the owner, 10-23). */
export const BUTTONS_ON_A_CARD = 2;

type Loose = { kind?: unknown; actions?: unknown; rows?: unknown; oneTap?: unknown; next?: unknown; about?: unknown; opens?: unknown };

const aboutOf = (c: Loose): CardAbout | null => {
  const a = c.about as CardAbout | undefined;
  return a && Array.isArray(a.records) ? a : null;
};
/** A record's own key; a deal by its deal's #id, whichever kind of deal shows it (a listing's, a rep's). */
const key = (r: CardAbout["records"][number]) => (r.isDeal ? `deal:${r.id}` : `${r.kind}:${r.id}`);

/** A search card the answer's note named none of (total 0, its records kept under rest). */
const isNamedNone = (c: Loose): boolean => c.kind === "list" && (c as { total?: unknown }).total === 0 && !!(c as { rest?: unknown }).rest && !!aboutOf(c)?.read;
/** A Next card (nextSteps.ts nextCard), by its own marks: its rows are its buttons. */
const isNext = (c: Loose): boolean => c.kind === "list" && (c.oneTap === true || c.next === true);

/** The deals a card shows whole: the deals on it, and the deal it opens. */
function dealsShown(c: Loose): Set<number> {
  const out = new Set<number>();
  for (const r of aboutOf(c)?.records ?? []) if (r.isDeal) out.add(r.id);
  const opened = Number((c.opens as { deal?: unknown } | undefined)?.deal);
  if (Number.isInteger(opened) && opened > 0) out.add(opened);
  return out;
}

/**
 * 4. A NEXT CARD'S LINE UNDER A BUTTON IS CODE'S, FROM STORED RECORDS (L143, the owner 10-24: "Send Maya the confirmation, she still has
 *    the old Tuesday time", never sent). A row's meta is shown only when marked fromRecords (nextSteps.ts nextCard); one written by Claude,
 *    on cards kept before 10-24 too, is not shown. The stored card is kept whole. Pure.
 */
export function reasonsByCode<C extends Loose>(c: C): C {
  if (!isNext(c) || !Array.isArray(c.rows)) return c;
  return { ...c, rows: (c.rows as Array<Record<string, unknown>>).map((r) => (r && r.meta != null && r.fromRecords !== true ? (({ meta: _m, ...rest }) => rest)(r) : r)) };
}

/**
 * 5. A NEXT CARD'S BUTTONS ARE CODE'S (the owner 10-25: "code builds each label from a fixed action list + the record's name"). A button
 *    with no typed action (server/stepActions.ts) was written by Claude before 10-25 and is not shown, with its row; a Next card left
 *    with none is not shown. The stored card is kept whole. Pure.
 */
export function labelsByCode<C extends Loose>(c: C): C | null {
  if (!isNext(c) || !Array.isArray(c.actions)) return c;
  const keep = (c.actions as Array<Record<string, unknown>>).map((a) => !!a && typeof a.action === "string" && !!a.action);
  if (keep.every(Boolean)) return c;
  const actions = (c.actions as unknown[]).filter((_, i) => keep[i]);
  if (!actions.length) return null;
  return { ...c, actions, ...(Array.isArray(c.rows) ? { rows: (c.rows as unknown[]).filter((_, i) => keep[i]) } : {}) };
}

/** The card with at most BUTTONS_ON_A_CARD buttons: a Next card's rows go with its buttons. Pure. */
export function withTwoButtons<C extends Loose>(c: C): C {
  const actions = Array.isArray(c.actions) ? c.actions : null;
  if (!actions || actions.length <= BUTTONS_ON_A_CARD) return c;
  const rows = isNext(c) && Array.isArray(c.rows) ? { rows: (c.rows as unknown[]).slice(0, BUTTONS_ON_A_CARD) } : {};
  return { ...c, actions: actions.slice(0, BUTTONS_ON_A_CARD), ...rows };
}

/**
 * ONE RECORD, ONE CHANGE CARD (L122, the owner 10-23: three deals opened and then updated in one answer showed six cards). The
 * done change cards of one answer that open the same record (`opens`, change.ts card) are one card, where the first stood: its
 * title, every change on it (a field changed twice says its first before and its last after), the links of both, and at most
 * BUTTONS_ON_A_CARD buttons. A change waiting for his yes is never joined to one made. By the cards' typed marks only. Pure.
 */
export function oneCardPerChange<C extends Loose>(cards: ReadonlyArray<C>): C[] {
  type Diff = { kind?: unknown; opens?: unknown; status?: { label?: unknown } | null; changes?: Array<{ field: string; before?: string; after: string }>; links?: Array<{ label: string; link: string }>; actions?: unknown[] };
  const target = (c: C): string | null => {
    const d = c as Diff & { record?: { kind?: unknown; id?: unknown } };
    if (d.kind !== "diff" || d.status?.label !== "Done") return null;
    // The record it opens on the right, else its own record (change.ts card, L134): a contact added and then tied is one card.
    if (d.opens && typeof d.opens === "object") return JSON.stringify(Object.entries(d.opens as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : 1)));
    return d.record && d.record.id != null ? JSON.stringify([["record", `${String(d.record.kind)}#${String(d.record.id)}`]]) : null;
  };
  const out: C[] = [];
  const at = new Map<string, number>();
  for (const c of cards) {
    const k = target(c);
    if (k == null || !at.has(k)) { if (k != null) at.set(k, out.length); out.push(c); continue; }
    const i = at.get(k)!, was = out[i] as unknown as Diff, now = c as unknown as Diff;
    const changes = [...(was.changes ?? [])];
    for (const ch of now.changes ?? []) {
      const j = changes.findIndex((x) => x.field === ch.field);
      if (j >= 0) changes[j] = { ...ch, ...(changes[j].before !== undefined ? { before: changes[j].before } : {}) }; else changes.push(ch);
    }
    const links = [...(was.links ?? []), ...(now.links ?? []).filter((l) => !(was.links ?? []).some((x) => x.link === l.link))];
    const actions = [...(Array.isArray(was.actions) ? was.actions : []), ...(Array.isArray(now.actions) ? now.actions : [])].slice(0, BUTTONS_ON_A_CARD);
    out[i] = { ...(out[i] as object), changes, ...(links.length ? { links } : {}), actions } as unknown as C;
  }
  return out;
}

/** The answer's cards as the screen shows them (see the head of this file), in their order. Pure. */
export function answerCards<C extends Loose>(cards: ReadonlyArray<C>): C[] {
  const list = oneCardPerChange(cards).map(labelsByCode).filter((c): c is C => !!c).map(withTwoButtons).map(reasonsByCode);
  const shows = list.map((c) => new Set((aboutOf(c)?.records ?? []).map(key)));
  const deals = list.map(dealsShown);
  // Whether card j shows at least what card i does and goes before it: a change made, more records, or the later read.
  const stronger = (j: number, i: number): boolean => {
    const aj = aboutOf(list[j]);
    if (!aj?.read) return true;
    return shows[j].size > shows[i].size || (shows[j].size === shows[i].size && j > i);
  };
  return list.filter((c, i) => {
    // 3. A SEARCH CARD THE ANSWER NAMED NONE OF IS NOT SHOWN (the owner 10-24: a question on one tour showed a card of 14 deals): its
    //    records stay under `rest` on the stored card (queryTool.ts showAnswered). By the typed count, never a word.
    if (isNamedNone(c)) return false;
    const a = aboutOf(c);
    if (!a?.read || !a.records.length || isNext(c)) return true;
    const covered = a.records.every((r) => list.some((_, j) => j !== i && (
      (shows[j].has(key(r)) && stronger(j, i))
      // A part of a deal another card shows (a round, a person on it).
      || (!r.isDeal && r.deal != null && deals[j].has(r.deal))
      // A deal read on the way that a change made in the answer opens.
      || (r.isDeal === true && deals[j].has(r.id) && !aboutOf(list[j])?.read))));
    return !covered;
  });
}
