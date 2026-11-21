/**
 * A REDLINED WORD FILE'S TRACKED CHANGES, READ FROM THE FILE ITSELF (Improvement 57).
 *
 * A negotiated letter or lease comes back as a Word file with tracked changes. The text we keep of
 * a Word file is its final text, so what the other side struck and what they added was lost. Here
 * the file's own markup is read: each insertion (w:ins, w:moveTo) and deletion (w:del, w:moveFrom),
 * with who made it and when, grouped where a strike and an addition sit together as one
 * replacement, with the sentence it is in. Kept at the end of the stored text under its own heading,
 * so read_file shows it and read_redline (the trade's) can record it as that side's round.
 *
 * Reading a format we did not write, not his words: nothing here decides what a change means. Pure
 * but for opening the file.
 */
import PizZip from "pizzip";

export type TrackedChange = {
  n: number;
  /** What was struck, and what was added: either may be empty, not both. */
  struck: string;
  added: string;
  author: string | null;
  /** The day the change was made, as the file records it (YYYY-MM-DD), when it does. */
  on: string | null;
  /** The paragraph it is in, as it reads with the change, whole. */
  context: string;
};

export const CHANGES_HEADING = "# Tracked changes in this file";

const decode = (s: string) => s
  // parse-only: XML entities
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  // parse-only: XML entities
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, "&");
const attr = (attrs: string, name: string): string | null => {
  // parse-only: a DOCX XML attribute
  const m = new RegExp(`\\bw:${name}="([^"]*)"`).exec(attrs);
  return m ? decode(m[1]) : null;
};
/** The text of a run of markup: its w:t and w:delText, tabs as spaces. */
const textOf = (xml: string): string => {
  let out = "";
  // parse-only: DOCX XML structure
  for (const m of Array.from(xml.matchAll(/<w:(t|delText)(?:\s[^>]*)?>([^<]*)<\/w:\1>|<w:tab\/>|<w:br\/>/g))) out += m[2] !== undefined ? decode(m[2]) : " ";
  return out;
};

/** The tracked changes in a document.xml. Pure. */
export function changesInXml(xml: string): TrackedChange[] {
  const out: TrackedChange[] = [];
  // A change mark with nothing inside (a paragraph mark inserted, kept in its formatting) carries no
  // words, and left in, the pattern below would run on from it into the plain text after it.
  // parse-only: DOCX XML structure
  xml = xml.replace(/<w:(ins|del|moveFrom|moveTo)\b[^>]*\/>/g, "");
  // parse-only: DOCX XML structure
  for (const p of Array.from(xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g))) {
    type Seg = { kind: "plain" | "ins" | "del"; text: string; author: string | null; on: string | null };
    const segs: Seg[] = [];
    // parse-only: DOCX XML structure
    for (const m of Array.from(p[0].matchAll(/<w:(ins|del|moveFrom|moveTo)\b([^>]*)>([\s\S]*?)<\/w:\1>|<w:(t)(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g))) {
      if (m[1]) {
        const kind = m[1] === "ins" || m[1] === "moveTo" ? "ins" : "del";
        segs.push({ kind, text: textOf(m[3]), author: attr(m[2], "author"), on: (attr(m[2], "date") ?? "").slice(0, 10) || null });
      } else segs.push({ kind: "plain", text: m[5] !== undefined ? decode(m[5]) : " ", author: null, on: null });
    }
    if (!segs.some((s) => s.kind !== "plain" && s.text.trim())) continue;
    // parse-only: whitespace
    const final = segs.filter((s) => s.kind !== "del").map((s) => s.text).join("").replace(/\s+/g, " ").trim();
    // parse-only: whitespace
    const original = segs.filter((s) => s.kind !== "ins").map((s) => s.text).join("").replace(/\s+/g, " ").trim();
    // Neighbouring strikes and additions are one change: "4.25" struck and "4.10" added is a replacement.
    let cur: { struck: string; added: string; author: string | null; on: string | null } | null = null;
    const close = () => {
      if (cur && (cur.struck.trim() || cur.added.trim())) {
        const context = (cur.added.trim() ? final : original);
        out.push({ n: out.length + 1, struck: cur.struck.trim(), added: cur.added.trim(), author: cur.author, on: cur.on, context });
      }
      cur = null;
    };
    for (const s of segs) {
      if (s.kind === "plain") { if (s.text.trim()) close(); continue; }
      cur ??= { struck: "", added: "", author: s.author, on: s.on };
      if (s.kind === "del") cur.struck += s.text; else cur.added += s.text;
    }
    close();
  }
  return out;
}

/** The tracked changes of a .docx, read from its own markup. Empty when it has none or cannot be opened. */
export function trackedChanges(buffer: Buffer): TrackedChange[] {
  try {
    const xml = new PizZip(buffer).file("word/document.xml")?.asText();
    return xml ? changesInXml(xml) : [];
  } catch {
    return [];
  }
}

/** Straight quotes in a change's own words become curly ones, so our quotes around them stay ours. */
// parse-only: quotes inside a quoted line
const q = (s: string) => `"${s.replace(/"/g, "\u201d")}"`;
const day = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : null);

/** One change as a line of the stored text. Pure. */
export function changeLine(c: TrackedChange): string {
  const what = c.struck && c.added ? `replaced ${q(c.struck)} with ${q(c.added)}` : c.added ? `added ${q(c.added)}` : `struck ${q(c.struck)}`;
  // parse-only: brackets out of a name shown in brackets
  const who = `${c.author ? `by ${c.author.replace(/[()]/g, "")}` : "no name recorded"}${c.on ? ` on ${day(c.on)}` : ""}`;
  return `- ${c.n}. ${what} (${who}), in: ${q(c.context)}`;
}

/** The section kept at the end of a Word file's text. Empty when there are no changes. Pure. */
export function changesSection(changes: TrackedChange[]): string {
  if (!changes.length) return "";
  return [`${CHANGES_HEADING} (${changes.length}): what was struck and what was added, with who and when, as the file records them.`, ...changes.map(changeLine)].join("\n");
}

const LINE = /^- (\d+)\. (?:replaced "([^"]*)" with "([^"]*)"|added "([^"]*)"|struck "([^"]*)") \((?:by ([^()]*?)|no name recorded)(?: on ([A-Z][a-z]+ \d{1,2}, \d{4}))?\), in: "([^"]*)"$/;

/** The changes back from a stored text's section, as written by changesSection. Pure. */
export function changesFromText(text: string): TrackedChange[] {
  const at = text.lastIndexOf(CHANGES_HEADING);
  if (at < 0) return [];
  const out: TrackedChange[] = [];
  for (const line of text.slice(at).split("\n").slice(1)) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    out.push({ n: Number(m[1]), struck: m[2] ?? m[5] ?? "", added: m[3] ?? m[4] ?? "", author: m[6] ?? null, on: m[7] ?? null, context: m[8] });
  }
  return out;
}
