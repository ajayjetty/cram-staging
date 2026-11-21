/**
 * A microsite's HARD FACTS, the single source of truth for every specific a page
 * is allowed to state.
 *
 * WHY THIS EXISTS
 * ---------------
 * The generator used to be free to write specifics from whatever context it had.
 * A stale promo that had leaked into the business's memory ("teeth whitening for
 * $100 for one week") came straight back out as a hero line on a page the owner
 * never priced, a fabricated commitment on a PUBLIC page, under their name.
 *
 * So the rule is now structural, not a prompt instruction:
 *
 *   1. Specifics live ONLY here. Price, dates, times, capacity, CTA.
 *   2. The generator is told these are the ONLY facts it may state, and it does not
 *      see them as prose it can embellish, they are rendered from this record.
 *   3. Rendering is DETERMINISTIC. An absent field renders NOTHING. There is no
 *      "call for pricing", no invented deadline, no placeholder.
 *   4. Editing a field re-renders the page without re-running the LLM, so an edit
 *      can never introduce a new hallucination.
 *
 * That last point is what makes the page dynamic: the owner (or the crew, via chat)
 * can change the date, the price, or the CTA at any time and the page updates
 * immediately and truthfully.
 */

/** Everything a page may assert, by the page contract's own names. Every field optional, absent means "don't say it". */
export type MicrositeDetails = {
  /** Free-text price as the owner said it ("£100", "from £80"). Never normalised or
   *  invented, if the owner didn't give a price, the page shows no price. */
  price?: string | null;
  /** What the price covers, when that isn't obvious ("per session"). */
  priceUnit?: string | null;
  /**
   * THE PAGE IS FREE, as a typed flag (rule 14, 10-17): its own column, microsites."priceFree", never read out of the
   * price's words. The page says "Free" from this; the price field stays as he wrote it.
   */
  free?: boolean | null;
  /** ISO yyyy-mm-dd. Used for both a one-day event and a range start. */
  startDate?: string | null;
  endDate?: string | null;
  /** Free-text clock times ("9am", "9:00"). Kept as text, owners write them a dozen ways. */
  startTime?: string | null;
  endTime?: string | null;
  /** Where, when it isn't simply the business address. */
  location?: string | null;
  /** Cap on attendees/slots, when the owner stated one. */
  capacity?: number | null;
  /** Button label + what it does. `form` posts to the built-in lead form. */
  ctaLabel?: string | null;
  ctaType?: "form" | "call" | "link" | null;
  ctaHref?: string | null;
  /** Terms/conditions the owner explicitly stated. Never generated. */
  terms?: string | null;
  /** Anything else the owner wants stated as fact, verbatim. */
  notes?: string | null;
  /**
   * THE PAGE'S OWN KEY FIGURES, as he stated them or as his records hold them (the owner's word, 10-11 night: a listing
   * page led by generic promotion because there was nowhere for its size, rate and price to go). Each a label and a
   * value, verbatim ("Size": "9,000 SF"). Allowed as figures on the page and drawn first. A page that carries them is
   * about one thing: it shows only its own photos, not the business's hours or brand gallery.
   */
  keyFacts?: Array<{ label: string; value: string }> | null;
  /**
   * THE PAGE'S OWN TABLES of facts on file (the owner's word, 10-12: a listing's tenants and financials below its key
   * figures). Each a heading, its column names and its rows of cells, verbatim, as his records hold them ("Tenants":
   * Name / Size / Lease ends / Rent). A cell not on file is left empty, never filled in. Allowed as figures on the page.
   */
  tables?: Array<{ heading: string; columns: string[]; rows: string[][] }> | null;
};

/*
 * THE FACTS ARE THE PAGE'S OWN COLUMNS (G3.8, 10-17): each one above is a typed fact of the page's contract
 * (entities/horizontal/page.ts), kept in its own column and checked by the store when it is written (a day a real day, a
 * cap a whole number, a link http or https, a run's last day on or after its first). A page row is read through
 * pages.ts pageView, never from the old details object; the tolerant reader of that object lived only in the one-time
 * copy (scripts/copy-g3-8-1017.ts).
 */

/**
 * Human date for page copy: "Sat 25 Jul", a range, or a deadline. Locale-stable (en-GB).
 *
 * ⚠️ An END date with no START is a DEADLINE, not a date. It used to render identically to
 * a start date, an offer running "until the 30th" produced a page reading "Sun 30 Aug",
 * which a customer reads as the day it happens, i.e. the one day they can't use it. The
 * only honest reading of "there is a finish and no beginning" is that it is running now,
 * and "until Sun 30 Aug" says exactly that without stamping on a start date nobody gave.
 *
 * That's also where real urgency comes from. The temptation with a lone start date is to
 * add "limited time only", but with no end date that phrase is a deadline we invented, and
 * `turnBrief.briefBlock` already bans it by name for that reason. A stated finish earns the
 * urgency; an unstated one doesn't get to borrow it.
 */
export function formatDateRange(start?: string | null, end?: string | null): string | null {
  const fmt = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  };
  if (start && end && end !== start) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return fmt(start);
  if (end) return `until ${fmt(end)}`;
  return null;
}

export function formatTimeRange(start?: string | null, end?: string | null): string | null {
  if (start && end) return `${start} – ${end}`;
  return start || end || null;
}

/**
 * The currency prices render in.
 *
 * A single constant on purpose: the product operates in the US only right now, so a
 * price is a dollar price. Address-based inference was built and then removed, a
 * dormant detector is worse than none, because the next person switches it on without
 * revisiting whether the product actually sells outside the US.
 *
 * When that changes, this is the one place to widen, and `formatPrice` already takes
 * the symbol as an argument so nothing else has to move.
 */
export const CURRENCY = "$";

/** True when the owner's price is already explicit, a symbol, a code, or "free". */
function priceHasUnit(price: string): boolean {
  return /[$£€₹¥]/.test(price) || /\b(usd|gbp|eur|inr|aud|cad|free|poa)\b/i.test(price); // parse-only: display of a price: a currency mark already on it
}

/**
 * Present a price the way a visitor should read it. Display-only: the owner's stored
 * text is never rewritten, so what they typed is what they can edit back.
 *
 *  "100"      ->  "$100"      (a bare number is the common case and looks broken raw)
 *  "$149"     ->  "$149"      (already explicit, left exactly alone)
 *  "from 80"  ->  "from $80"  (symbol goes on the number, not the phrase)
 *  "Free"     ->  "Free"      (never gets a currency symbol)
 *
 * Non-dollar symbols are still RECOGNISED, not produced: if an owner typed "£80" we
 * leave it be rather than mangling it into "$£80".
 */
export function formatPrice(price?: string | null, currency: string = CURRENCY): string | null {
  const raw = String(price ?? "").trim();
  if (!raw) return null;
  if (priceHasUnit(raw)) return raw;
  // Prefix the first number in the string, so "from 80" and "80" both read correctly.
  const m = raw.match(/\d[\d,.]*/); // parse-only: display of a price: the first figure gets the currency mark
  if (!m) return raw; // no number at all ("on request") — leave the owner's words alone
  return raw.replace(m[0], `${currency}${m[0]}`);
}

/**
 * The ONLY facts the generator may state, rendered as an explicit allow-list for the
 * prompt. Anything not in here must be omitted from the copy, that instruction plus
 * deterministic rendering is what closes the hallucination hole.
 */
export function detailsForPrompt(d: MicrositeDetails): string {
  const lines: string[] = [];
  if (d.free) lines.push("Price: free");
  else if (d.price) lines.push(`Price: ${d.price}${d.priceUnit ? ` ${d.priceUnit}` : ""}`);
  const dates = formatDateRange(d.startDate, d.endDate);
  if (dates) lines.push(`Dates: ${dates}`);
  const times = formatTimeRange(d.startTime, d.endTime);
  if (times) lines.push(`Times: ${times}`);
  if (d.location) lines.push(`Location: ${d.location}`);
  if (d.capacity) lines.push(`Capacity: ${d.capacity}`);
  if (d.ctaLabel) lines.push(`Call to action: ${d.ctaLabel}`);
  if (d.terms) lines.push(`Terms: ${d.terms}`);
  if (d.notes) lines.push(`Also true: ${d.notes}`);
  for (const f of d.keyFacts ?? []) lines.push(`${f.label}: ${f.value}`);
  for (const t of d.tables ?? []) {
    lines.push(`${t.heading} (${t.columns.join(" / ")}):`);
    for (const row of t.rows) lines.push(`  ${row.map((c) => c || "not on file").join(" / ")}`);
  }

  if (!lines.length) {
    return `NO SPECIFICS SUPPLIED. You must NOT state any price, date, time, deadline, capacity or discount anywhere in the copy, not even vaguely ("limited time", "this month", "call for pricing", "starting at"). Write the page so it reads naturally and completely WITHOUT them. The owner will add specifics afterwards and the page will update itself.`;
  }
  return `The ONLY specifics you may state (verbatim, do not round, embellish or add to them):\n${lines.map((l) => `  - ${l}`).join("\n")}\nDo NOT state any other price, date, time, deadline, capacity or discount. If something isn't listed above, it is NOT known and must be left out entirely.`;
}
