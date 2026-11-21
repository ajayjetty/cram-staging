/**
 * THE CARD UNDER THE ANSWER (the right panel shows it): the records a query_records call found, every one of them (rule 1: the
 * screen shows every one; Claude reads them a page at a time), in the order the call asked, each by the kind's own card and
 * display (types.ts QuerySpec card, pick, display, shows, picture, body). Moved here from the deleted list tool's rendering
 * when it was replaced by the one typed read: only the rendering moved here; which records and in what order is the query's.
 * Pure.
 */
import type { CardAbout, ListCard, ListTable, MediaCard } from "../../shared/cards";
import { NOT_STATED } from "../entities/display";
import type { Fact, FactValue, RecordKind } from "./types";

const asMs = (v: FactValue): number | null => {
  if (v == null || v === "") return null;
  const t = v instanceof Date ? v.getTime() : new Date(v as string | number).getTime();
  return Number.isFinite(t) ? t : null;
};
// A day in another year carries its year (the test lane's date table, 10-09: a reminder for 2031 was listed "· May 4").
const yearIn = (ms: number, tz: string) => new Date(ms).toLocaleDateString("en-US", { year: "numeric", timeZone: tz });
const DAY = (ms: number, tz: string, nowMs = Date.now()) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(yearIn(ms, tz) !== yearIn(nowMs, tz) ? { year: "numeric" as const } : {}), timeZone: tz });

/** A deal's own kind opens the record it is given, whatever its #id; a part of a deal opens its deal. */
const STAND_IN = 2 ** 31 - 1;
/** One record a list card shows, typed (CardAbout): its kind, its #id, the deal it is part of. Pure. */
export function aboutRecord(kind: RecordKind, f: Fact & { id: number }): CardAbout["records"][number] {
  const row = (id: number) => ({ id, label: String(f.label ?? ""), fields: f as Record<string, unknown> });
  const deal = kind.opens?.(row(f.id))?.deal;
  const isDeal = kind.opens?.(row(STAND_IN))?.deal === STAND_IN;
  return { kind: kind.kind, id: f.id, ...(typeof deal === "number" ? { deal } : {}), ...(isDeal ? { isDeal: true as const } : {}) };
}

/** One row's second line: its declared words and its date, nothing composed. */
/**
 * THE ONE LABELLED-VALUE PRINTER FOR A ROW'S CELLS (R1 round 3 item 1): each stated cell after its column's label ("stage: won"), never a
 * bare value. Used by every row a list prints, with a card or without. Pure.
 */
function labelledCells(cells: Array<{ text: string; sort: unknown }>, labels: string[]): string[] {
  return cells.map((c, i) => ({ c, label: labels[i] })).filter((x) => x.c.sort != null).map((x) => (x.label ? `${x.label}: ${x.c.text}` : x.c.text));
}

function metaOf(kind: RecordKind, f: Fact, dateField: string | undefined, tz: string): string {
  const q = kind.query!;
  // A contract's kind: its declared card's cells (display.card), then what the kind adds. NEVER EVERY FACT IT KEEPS (tracker 21-25
  // T4, TRACE item 6: a list of pages printed each page's address, search words and search description): a kind with no card is
  // said by its typed choices and its day, below, as every other kind is.
  if (q.display && q.card) {
    const extra = (q.shows ?? []).map((s) => { const v = String(f[s.field] ?? "").trim(); return v ? (s.says ? `${s.says} ${v}` : v) : ""; });
    const cells = labelledCells(q.card.row(f, tz)?.cells ?? [], q.card.columns.map((x) => x.label));
    return [...cells, ...extra].filter(Boolean).join(" · ");
  }
  // A split the row already shows by its label (q.shows) is not said again bare.
  // EVERY VALUE AFTER ITS LABEL, NO UNIT WITHOUT ITS NUMBER (R1 round 3 item 1, the owner 11-04: "countered · us · years · usd per sf month"):
  // a unit or basis part is never a row's value alone; any other split is said after its label ("status: countered").
  const parts = Object.values(q.dimensions ?? {}).filter((d) => !d.part && !(q.shows ?? []).some((s) => s.field === d.field))
    // A value with its own words is said in them; where a kind gives words and has none for this value, nothing is shown.
    // parse-only: underscores in a stored enum value
    .map((d) => { const stored = String(f[d.field] ?? "").trim(); const gone = d.pastFrom && d.pastFrom.values.includes(stored) ? asMs(f[d.pastFrom.field]) : null; const v = gone != null && gone < Date.now() ? d.pastFrom!.says : d.linkedSays && f[d.linkedSays.field] != null && d.linkedSays.says[stored] ? d.linkedSays.says[stored] : stored; const said = d.rowSays ? (d.rowSays[v] ?? "") : v.replace(/_/g, " "); return said && !d.rowSays ? `${d.describe}: ${said}` : said; })
    // A word the row's name already carries is not said again.
    // resolver-ok: a card's label words deduplicated for display
    .filter((v) => v && !String(f.label ?? "").split(" · ").some((w) => w.trim().toLowerCase() === v.toLowerCase()));
  const t = dateField ? asMs(f[dateField]) : null;
  const timeOf = dateField ? Object.values(q.time ?? {}).find((x) => x.field === dateField) : undefined;
  const dated = timeOf?.rowSays;
  // An appointment's row says its time as well as its day.
  const day = (ms: number) => timeOf?.clock ? `${DAY(ms, tz)}, ${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}` : DAY(ms, tz);
  if (t != null) parts.push(dated ? `${parts.length ? dated : dated[0].toUpperCase() + dated.slice(1)} ${day(t)}` : day(t));
  // What the kind shows on every row: a contact's email, phone and tags.
  for (const s of q.shows ?? []) {
    if (s.date) { const ms = s.field === dateField ? null : asMs(f[s.field]); if (ms != null) parts.push(s.says ? `${s.says} ${DAY(ms, tz)}` : DAY(ms, tz)); continue; }
    const v = String(f[s.field] ?? "").trim();
    if (v) parts.push(s.says ? `${s.says} ${v}` : v);
  }
  return parts.join(" · ");
}

/**
 * The card of the records found, in the order given. `fields`: the facts the call selected (the table's columns, each by its
 * label); `sortField`: the first fact it was ordered by (shown first when the card does not show it); `withBody`: the records'
 * own words opened in the panel.
 */
export function listCardOf(kind: RecordKind, ordered: Fact[], opts: { fields?: string[]; sortField?: string; withBody?: boolean; tz: string; nowMs: number;
  /** What the kind says beside each row (RecordKind.beside: a deal's client), by #id, read once by the caller (besideOf). */ beside?: { label: string; values: Map<number, string>; asName?: true; more?: Map<number, string> } }): ListCard | MediaCard {
  const q = kind.query!;
  const { tz, nowMs } = opts;
  const dateField = Object.values(q.time ?? {})[0]?.field;
  const pickable = q.pick ? q.pick.names(ordered) : [];
  const picked = q.pick ? (opts.fields ?? []).filter((n) => pickable.indexOf(n) >= 0) : [];
  const body = opts.withBody === true ? q.body : undefined;
  const wordsOf = (f: Fact): string | null => {
    if (!body) return null;
    const t = String(f[body.field] ?? "").trim();
    return t || "(nothing written in it yet)";
  };
  const labels = new Map<string, string | null>();
  const labelOf = (n: string): string | null => {
    if (!labels.has(n)) labels.set(n, ordered.map((r) => q.pick!.one(r, n, tz)).find((x): x is NonNullable<typeof x> => !!x)?.label ?? null);
    return labels.get(n)!;
  };
  // THE FACTS ASKED FOR ARE THE TABLE'S COLUMNS, each by its label, each cell as the display says it.
  const pickCell = (f: Fact, n: string) => { const x = q.pick!.one(f, n, tz); return { text: x?.value ?? NOT_STATED, sort: x?.value != null ? x.sort : null }; };
  // ONE COLUMN FOR ONE CELL: two names that show the same cell on every row are one column.
  const pickCols = q.card && q.pick && picked.length
    ? picked.flatMap((n) => {
        const label = ordered.map((f) => q.pick!.one(f, n, tz)).find((x): x is NonNullable<typeof x> => !!x)?.label ?? labelOf(n);
        return label ? [{ name: n, label, figure: ordered.some((f) => typeof pickCell(f, n).sort === "number") }] : [];
      }).filter((col, i, all) => !all.slice(0, i).some((o) => o.label === col.label && ordered.every((f) => pickCell(f, o.name).text === pickCell(f, col.name).text)))
      // A value already said inside another column's cell (a rent's basis inside the rent, N13) is not a column again.
      .filter((col, _i, all) => !(q.pick!.within && ordered.length && ordered.every((f) => q.pick!.within!(f, col.name, all.map((o) => o.name)))))
    : null;
  // ORDERED BY A FACT THE CARD DOES NOT SHOW: that fact is the card's first column, so the list reads in the order asked.
  const sortPicked = !pickCols && q.card && q.pick && opts.sortField && pickable.indexOf(opts.sortField) >= 0 && !ordered.some((f) => q.pick!.onCard(f, opts.sortField!))
    ? ordered.map((f) => q.pick!.one(f, opts.sortField!, tz)).find((x): x is NonNullable<typeof x> => !!x) ?? null : null;
  const sortCol = sortPicked && !q.card!.columns.some((c) => c.label === sortPicked.label) ? sortPicked : null;
  const cardRow = (f: Fact) => {
    const made = q.card!.row(f, tz);
    if (!made) return made;
    if (pickCols) return { ...made, cells: pickCols.map((col) => pickCell(f, col.name)) };
    return sortCol ? { ...made, cells: [pickCell(f, opts.sortField!), ...made.cells] } : made;
  };
  const shortMeta = (f: Fact): string | null => {
    const made = q.card ? cardRow(f) : null;
    if (!made) return null;
    const extra = (q.shows ?? []).map((x) => { const v = String(f[x.field] ?? "").trim(); return v ? (x.says ? `${x.says} ${v}` : v) : ""; });
    // EVERY VALUE WITH ITS LABEL (R1 round 2 item 2, the owner 11-04: "month · yes", "won · won"): each cell said after its column's own label.
    const labels = pickCols ? pickCols.map((x) => x.label) : sortCol ? [sortCol.label, ...q.card!.columns.map((x) => x.label)] : q.card!.columns.map((x) => x.label);
    return [...labelledCells(made.cells, labels), ...extra].filter(Boolean).join(" · ");
  };
  // THE FACTS ASKED FOR, ON A KIND WITH NO CARD (panel R2 run on the copy, 11-05: "Clients and what they need" printed each search's
  // choices and never its size, rent or towns): each asked fact after its label, through the one printer, in the order asked.
  const askedMeta = !q.card && q.pick && picked.length
    ? (f: Fact): string => labelledCells(picked.map((n) => pickCell(f, n)), picked.map((n) => labelOf(n) ?? "")).join(" · ")
    : null;
  // THE TABLE STAYS WHEN HIS WORDS ARE ASKED FOR: the words are in each record whole, so the table and its download stay.
  const table: ListTable | undefined = q.card ? {
    name: q.card.name,
    columns: pickCols ? pickCols.map(({ label, figure }) => ({ label, figure })) : sortCol ? [{ label: sortCol.label, figure: typeof sortCol.sort === "number" }, ...q.card.columns] : q.card.columns,
    rows: ordered.flatMap((f) => {
      const made = cardRow(f);
      if (!made) return [];
      const id = typeof f.id === "number" ? f.id : undefined;
      const named = id != null && opts.beside?.asName ? opts.beside.values.get(id) : undefined;
      return [{ ...(id != null ? { id } : {}), name: named ?? String(f.label ?? kind.label), cells: made.cells, whole: made.whole.stated, notStated: made.whole.notStated }];
    }),
    file: `${kind.plural} ${new Date(nowMs).toLocaleDateString("en-CA", { timeZone: tz })}`,
  } : undefined;
  // THE CARD'S TITLE IN PLAIN WORDS: how many and what, never the conditions.
  const cardTitle = `${ordered.length} ${ordered.length === 1 ? kind.label : kind.plural}`;
  // Records that are pictures are shown as the pictures; one with no picture keeps its words, named under them.
  const pictures = q.picture ? ordered.map((f) => q.picture!(f)) : [];
  const everyRow = ordered.map((f) => ({ id: typeof f.id === "number" ? f.id : null, name: String(f.label ?? kind.label), meta: metaOf(kind, f, dateField, tz), words: wordsOf(f) }));
  const named = (r: { id: number | null; name: string }) => (r.id != null && !r.name.startsWith(`#${r.id}`) ? `#${r.id} ${r.name}` : r.name);
  const noPicture = everyRow.filter((_, i) => !pictures[i]).map(named);
  if (pictures.some(Boolean)) {
    return {
      kind: "media", title: cardTitle,
      items: everyRow.flatMap((r, i) => (pictures[i] ? [{ url: pictures[i]!.url, kind: pictures[i]!.kind, label: named(r).slice(0, 90), alt: r.name }] : [])),
      ...(noPicture.length ? { note: `No picture can be shown for ${noPicture.join(", ")}.` } : {}),
    };
  }
  return {
    kind: "list", title: cardTitle, noun: { one: kind.label, many: kind.plural },
    // THE RECORDS IT SHOWS, TYPED (shared/cards.ts CardAbout; L110): read, each with the deal it is part of (its kind's own opens).
    about: { read: true, records: ordered.flatMap((f) => (typeof f.id === "number" ? [aboutRecord(kind, f as Fact & { id: number })] : [])) },
    // THE WORDS ON THE CARD TOO, WHEN THEY WERE ASKED FOR: the start of each record's words under its name; the whole in its panel.
    rows: everyRow.map((r, i) => {
      const start = r.words != null ? r.words.split("\n")[0].slice(0, 90) : "";
      // BESIDE ITS NAME, WHAT ITS KIND SAYS BESIDE IT (a deal's client; TRACE item 13, the realtor's deal list): on the card and, from it,
      // in the printed answer (renderRecords.ts printedOf), so both say the same line.
      const by = r.id != null ? opts.beside?.values.get(r.id) : undefined;
      const asName = !!(by && opts.beside!.asName);
      const more = r.id != null ? opts.beside?.more?.get(r.id) : undefined;
      const meta = [asName ? r.name : by ? `${opts.beside!.label}: ${by}` : "", more ?? "", table ? shortMeta(ordered[i]) : askedMeta ? askedMeta(ordered[i]) : r.meta, start].filter(Boolean).join(" · ");
      return { name: asName ? by! : r.name, ...(meta ? { meta } : {}), ...(r.id != null ? { id: r.id } : {}) };
    }),
    total: table ? table.rows.length : everyRow.length,
    ...(table ? { table } : {}),
    // Opened, the panel shows each record's own words (a campaign's email as written); a kind with no words opens on its rows.
    ...(body ? { opened: ordered.map((f) => {
      const t = String(f[body.field] ?? "").trim();
      const words = !t ? "(nothing written in it yet)" : t;
      const meta = metaOf(kind, f, dateField, tz);
      // Who it goes to, when its record carries it (a held campaign): said as read, never guessed.
      const to = typeof f.goesTo === "string" && f.goesTo ? `\nGoes to ${f.goesTo}.` : "";
      // parse-only: our own {customer_name} fill-in token
      const fill = words.includes("{customer_name}") ? "\n({customer_name} becomes each person's own name when it is sent.)" : "";
      return `${String(f.label ?? kind.label)}${meta ? ` (${meta})` : ""}${to}\n\n${words}${fill}`;
    }).join("\n\n") } : {}),
  };
}

/** What a kind says beside each of these rows (RecordKind.beside), by #id; none when the kind says nothing beside its rows. A failed read throws. */
export async function besideOf(kind: RecordKind, businessId: number, ids: number[]): Promise<{ label: string; values: Map<number, string> } | undefined> {
  if (!kind.beside || !ids.length) return undefined;
  return { label: kind.beside.label, values: await kind.beside.of(businessId, ids), ...(kind.beside.asName ? { asName: true as const } : {}),
    ...(kind.beside.more ? { more: await kind.beside.more(businessId, ids) } : {}) };
}
