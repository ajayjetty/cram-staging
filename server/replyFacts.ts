/**
 * THE REPLY STATES ONLY WHAT THE TURN READ (item 2.13, IMPACT-2.13 v2, checker PASS VERDICT-2.13-2; owner 11-03 9:13 PM, replacing his
 * 10-05 rule). A record fact in Claude's own words (money, a figure with its unit, a day, a street number, a link, a count) is shown only
 * when the same value, as a typed value, is in what this message read (its tool results, their data, the rows and totals it read) or in
 * his own message. One that is not is left out with the sentence that holds it, and one line under the reply names what was left out,
 * never the value. Record facts are meant to come as markers ({{kind:id:field}}, {{link:kind:id}}, {{count:kind}}; nameMarkers.ts),
 * rendered by code after this gate; the gate reads Claude's words outside them.
 *
 * Read by FORMAT only, character by character (rule 4, as DECISIONS 1df): a figure is found by its form, never by what a word means.
 * Names and claims made only in words are not read here: names come as markers, and a "none" claim is the judgment check's.
 */

/** A fact as a typed value. */
export type Fact =
  | { t: "money"; amount: number; unit: string | null }
  | { t: "figure"; amount: number; unit: string }
  | { t: "day"; month: number; day: number; year: number | null }
  | { t: "street"; number: string; word: string }
  | { t: "link"; url: string }
  | { t: "count"; n: number };

/** The typed values a message read, to back its reply. */
type Backing = { numbers: Array<{ n: number; unit: string | null }>; days: Array<{ y: number | null; m: number; d: number }>; text: string; links: Set<string> };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// parse-only: a unit as written after money, to its typed name (the stored units)
const MONEY_UNITS: Array<[RegExp, string]> = [
  [/^\s*(?:\/\s?SF\s?\/\s?(?:mo|month)|per (?:SF|sq\.? ?ft|square foot|foot) (?:per|a) month|a (?:foot|SF) a month|psf\/mo)\b/i, "usd_per_sf_month"],
  [/^\s*(?:\/\s?SF\s?\/\s?(?:yr|year)|per (?:SF|sq\.? ?ft|square foot|foot) (?:per|a) year|a (?:foot|SF) a year|psf\/yr)\b/i, "usd_per_sf_year"],
  [/^\s*(?:\/\s?SF|per (?:SF|sq\.? ?ft|square foot)|psf)\b/i, "usd_per_sf"],
  [/^\s*(?:\/\s?(?:mo|month)|per month|a month)\b/i, "usd_per_month"],
  [/^\s*(?:\/\s?(?:yr|year)|per year|a year)\b/i, "usd_per_year"],
];
// parse-only: a unit as written after a bare figure
const FIGURE_UNITS: Array<[RegExp, string]> = [
  [/^\s?(?:SF|sq\.? ?ft\.?|square feet|square foot|RSF|USF)\b/i, "sf"], [/^\s?(?:acres?)\b/i, "acres"], [/^\s?%/, "percent"],
  [/^\s?(?:months?)\b/i, "months"], [/^\s?(?:years?|yrs?)\b/i, "years"], [/^\s?(?:days?)\b/i, "days"],
];
/** The typed units each written unit may equal (a "/SF" rent is a month's or a year's as the record keeps it). */
const SAME_UNIT: Record<string, string[]> = {
  usd_per_sf_month: ["usd_per_sf_month"], usd_per_sf_year: ["usd_per_sf_year"], usd_per_sf: ["usd_per_sf", "usd_per_sf_month", "usd_per_sf_year"],
  usd_per_month: ["usd_per_month", "usd"], usd_per_year: ["usd_per_year", "usd"], sf: ["sf", "square_feet"], acres: ["acres"], percent: ["percent"],
  months: ["months", "months_of_rent"], years: ["years"], days: ["days"],
};

/** A number as written, with thousands, decimals and a k or M after it. Pure. */
function amountOf(digits: string, suffix: string | undefined): number {
  const n = Number(digits.split(",").join(""));
  return suffix ? n * (suffix.toLowerCase() === "k" ? 1000 : 1_000_000) : n;
}

/** EVERY FACT-SHAPED RUN IN WORDS, AS TYPED VALUES, outside our markers, each with where it sits. Pure. */
function factsIn(words: string): Array<{ fact: Fact; at: number }> {
  const out: Array<{ fact: Fact; at: number }> = [];
  // parse-only: our own markers are code's facts, not Claude's words; masked so their digits are not read
  const text = words.replace(/\{\{[^}]*\}\}/g, (m) => " ".repeat(m.length));
  const taken: Array<[number, number]> = [];
  const take = (a: number, b: number, fact: Fact) => { if (taken.some(([x, y]) => a < y && b > x)) return; taken.push([a, b]); out.push({ fact, at: a }); };
  const tail = (from: number, units: Array<[RegExp, string]>): [string, number] | null => {
    // parse-only: a written unit's own form after the figure
    const hit = units.find(([re]) => re.test(text.slice(from)));
    // parse-only: the written unit's own length
    return hit ? [hit[1], (text.slice(from).match(hit[0]) ?? [""])[0].length] : null;
  };
  // parse-only: a link (URL or our /d/ slug)
  for (const m of Array.from(text.matchAll(/https?:\/\/[^\s)>\]]+|(?<![\w/])\/d\/[A-Za-z0-9_-]+/g))) take(m.index!, m.index! + m[0].length, { t: "link", url: m[0].replace(/[.,;:]+$/, "") });
  // parse-only: money: a currency sign or word with a figure, and its unit after it
  for (const m of Array.from(text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?([kKmM](?![a-z]))?|(\d[\d,]*(?:\.\d+)?)\s?([kKmM])?\s?(?:dollars|USD)\b/g))) {
    const end = m.index! + m[0].length;
    const u = tail(end, MONEY_UNITS);
    take(m.index!, end + (u?.[1] ?? 0), { t: "money", amount: amountOf(m[1] ?? m[3], m[2] ?? m[4]), unit: u?.[0] ?? null });
  }
  // parse-only: a day: a month by name with a day, the year when written; or a day written in numbers
  for (const m of Array.from(text.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?\b/g)))
    take(m.index!, m.index! + m[0].length, { t: "day", month: MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, day: Number(m[2]), year: m[3] ? Number(m[3]) : null });
  // parse-only: a day written as numbers
  for (const m of Array.from(text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g)))
    take(m.index!, m.index! + m[0].length, m[1] ? { t: "day", year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
      : { t: "day", month: Number(m[4]), day: Number(m[5]), year: Number(m[6].length === 2 ? `20${m[6]}` : m[6]) });
  // parse-only: a street number with the street's first word
  for (const m of Array.from(text.matchAll(/\b(\d{2,6}(?:-\d{1,6})?) ([A-Z][a-z]+)(?: [A-Z][a-z]+)? (?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ct|Court|Cir|Circle|Way|Ln|Lane|Pkwy|Parkway|Pl|Place|Hwy|Highway)\b/g)))
    take(m.index!, m.index! + m[0].length, { t: "street", number: m[1], word: m[2].toLowerCase() });
  // parse-only: a figure with its unit after it, else a bare whole number (a count)
  for (const m of Array.from(text.matchAll(/\b(\d[\d,]*(?:\.\d+)?)\s?([kK](?![a-z]))?/g))) {
    const end = m.index! + m[0].length;
    const u = tail(end, FIGURE_UNITS);
    if (u) { take(m.index!, end + u[1], { t: "figure", amount: amountOf(m[1], m[2]), unit: u[0] }); continue; }
    // Not a count: a #id of ours, an ordinal (1st), a list's own place at the start of a line ("1. "), a figure's decimal part.
    const before = text.slice(Math.max(0, m.index! - 1), m.index!);
    // parse-only: a list's own place at the start of a line
    const listPlace = /^\.\s/.test(text.slice(end, end + 2)) && /(^|\n)[ \t]*$/.test(text.slice(0, m.index!));
    // parse-only: our own #id, an ordinal, a decimal part
    if (before === "#" || before === "." || /^(st|nd|rd|th)\b/.test(text.slice(end, end + 3)) || listPlace) continue;
    take(m.index!, end, { t: "count", n: amountOf(m[1], m[2]) });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * EVERY TYPED VALUE A MESSAGE READ: numbers (with the unit their data gives), days, links, and the text of what was read; and `owned`, the
 * links code resolved to this account's own records whatever turn showed them (nameMarkers.ts ownLinks; IMPACT-2.13 v4). Pure.
 */
export function backingOf(reads: string[], said: string, owned: string[] = []): Backing {
  const numbers: Backing["numbers"] = [], days: Backing["days"] = [], links = new Set<string>();
  const walk = (v: unknown, unit: string | null = null): void => {
    if (typeof v === "number" && Number.isFinite(v)) numbers.push({ n: v, unit });
    else if (typeof v === "string") {
      const d = v.match(/^(\d{4})-(\d{2})-(\d{2})/); // parse-only: a stored day
      if (d) days.push({ y: Number(d[1]), m: Number(d[2]), d: Number(d[3]) });
    } else if (Array.isArray(v)) { numbers.push({ n: v.length, unit: null }); v.forEach((x) => walk(x)); }
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      for (const [k, x] of Object.entries(o)) {
        // A value's own unit beside it: {value, unit}, or baseRateValue beside baseRateUnit (the stored typed columns).
        const sib = k.endsWith("Value") ? o[`${k.slice(0, -5)}Unit`] : undefined;
        walk(x, k === "value" && typeof o.unit === "string" ? o.unit : typeof sib === "string" ? sib : null);
      }
    }
  };
  const texts = [...reads, said];
  for (const t of texts) {
    // A read's data block (our results carry {"data": ...} as JSON on its own line): its typed values.
    // Its words (every line that is not a data block), read the same way as the reply.
    const words: string[] = [];
    for (const line of t.split("\n")) {
      const s = line.trim();
      if (s.startsWith("{") && s.endsWith("}")) { try { walk(JSON.parse(s)); continue; } catch { /* not data: read as words */ } }
      words.push(line);
    }
    for (const { fact: f } of factsIn(words.join("\n"))) {
      if (f.t === "money" || f.t === "figure") numbers.push({ n: f.amount, unit: f.unit });
      else if (f.t === "count") numbers.push({ n: f.n, unit: null });
      else if (f.t === "day") days.push({ y: f.year, m: f.month, d: f.day });
      else if (f.t === "link") links.add(f.url);
    }
    // parse-only: a link inside a read's own text or data
    for (const m of Array.from(t.matchAll(/https?:\/\/[^\s"')>\]]+|\/d\/[A-Za-z0-9_-]+/g))) links.add(m[0].replace(/[.,;:]+$/, ""));
  }
  for (const l of owned) links.add(l);
  return { numbers, days, text: texts.join("\n").toLowerCase(), links };
}

/** Whether one fact is backed: equal as a typed value to one the message read, whatever its formatting. Pure. */
export function backed(f: Fact, b: Backing): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.005;
  // parse-only: a typed unit in the list of units it may equal
  if (f.t === "money") return b.numbers.some((x) => near(x.n, f.amount) && (f.unit == null || x.unit == null || (SAME_UNIT[f.unit] ?? [f.unit]).includes(x.unit)));
  // parse-only: a typed unit in the list of units it may equal
  if (f.t === "figure") return b.numbers.some((x) => near(x.n, f.amount) && (x.unit == null || (SAME_UNIT[f.unit] ?? [f.unit]).includes(x.unit)));
  if (f.t === "count") return b.numbers.some((x) => near(x.n, f.n));
  if (f.t === "day") return b.days.some((x) => x.m === f.month && x.d === f.day && (f.year == null || x.y == null || x.y === f.year));
  if (f.t === "link") return b.links.has(f.url) || Array.from(b.links).some((l) => l.endsWith(f.url) || f.url.endsWith(l));
  return b.text.includes(`${f.number} ${f.word}`); // parse-only: the street number and its first word, as read
}

/** Each kind of fact as it is named under the reply: one, and several. */
const KIND_SAID: Record<Fact["t"], [string, string]> = { money: ["figure", "figures"], figure: ["figure", "figures"], count: ["count", "counts"], day: ["date", "dates"], street: ["address", "addresses"], link: ["link", "links"] };

/** The line under the reply naming what was left out, figures first, never the value. Pure. */
export function leftOutLine(left: Fact[]): string {
  const by = new Map<string, { n: number; many: string }>();
  for (const f of left) { const [one, many] = KIND_SAID[f.t]; by.set(one, { n: (by.get(one)?.n ?? 0) + 1, many }); }
  return `Left out: ${Array.from(by.entries()).map(([one, x]) => `${x.n} ${x.n === 1 ? one : x.many}`).join(", ")} not in the records this message read.`;
}

/**
 * THE GATE: the answer with each sentence that states an unbacked fact left out, and the facts left out (typed, for the trace and the
 * line under the reply). A sentence ends at its own end mark or a line break; a list line is one sentence. Pure.
 */
export function gateFacts(answer: string, backing: Backing): { answer: string; leftOut: Fact[] } {
  const leftOut: Fact[] = [];
  // parse-only: a sentence's own end (. ! ? then a space) or a line break, the breaks kept
  // (a list's own place, "2. ", is no sentence's end)
  const parts = answer.split(/(\n+|(?<=[^\d\s][.!?])[ \t]+)/);
  const kept = parts.map((p, i) => {
    if (i % 2 === 1) return p;
    const bad = factsIn(p).map((x) => x.fact).filter((f) => !backed(f, backing));
    if (!bad.length) return p;
    leftOut.push(...bad);
    return "";
  });
  // parse-only: the space or break left where a sentence was taken out
  const out = kept.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
  return { answer: out, leftOut };
}

/** The unbacked facts of a reply, as typed values, for the trace (chatTraces.unreadFacts): the gate's own reading. */
export function unreadFacts(reply: string, reads: string[], said: string): string[] {
  const b = backingOf(reads, said);
  return factsIn(reply).filter((x) => !backed(x.fact, b)).map((x) => JSON.stringify(x.fact));
}

/**
 * THE SENTENCES A CHECK REJECTED, LEFT OUT ALONE (item 2.13: the judgment check no longer replaces the answer): each sentence holding one
 * of `words` (the check's own copy of the sentence, its start) is left out, the rest of the answer kept. Pure.
 */
export function withoutSentences(text: string, words: string[]): { text: string; n: number } {
  const marks = words.map((w) => w.trim()).filter(Boolean);
  if (!marks.length) return { text, n: 0 };
  // parse-only: a sentence's own end (. ! ? then a space) or a line break, as gateFacts splits them
  const parts = text.split(/(\n+|(?<=[^\d\s][.!?])[ \t]+)/);
  let n = 0;
  // A lead-in taken out takes its list with it: left alone, a list of what does not fit reads as a list of what does.
  let underCutLead = false;
  const kept = parts.map((p, i) => {
    if (i % 2 === 1) return p;
    // parse-only: the check's own copy of the sentence, matched as written
    if (marks.some((w) => p.trim().startsWith(w) || p.includes(w))) { n++; underCutLead = p.trim().endsWith(":"); return ""; } // parse-only: a lead-in's colon
    // parse-only: a list item's own mark
    if (underCutLead && /^\s*(?:[-*\u2022]|\d+[.)])\s/.test(p)) return "";
    if (p.trim()) underCutLead = false;
    return p;
  });
  // parse-only: the space left where a sentence was taken out
  return { text: kept.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim(), n };
}

/** The line under the reply naming the sentences a check left out, never their words. Pure. */
export const sentencesLeftOutLine = (n: number): string => `Left out: ${n} ${n === 1 ? "sentence" : "sentences"} the records this message read do not support.`;
