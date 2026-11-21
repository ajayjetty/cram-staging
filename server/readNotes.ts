/**
 * WHAT AN ANSWER READ (Improvement 117).
 *
 * Built from the turn's own steps, never from the model's words: each lookup that ran (a tool
 * that only reads, a file opened, the web searched) leaves one plain note, kept on the trace.
 * Nothing is written under his answer (the owner, 10-05: Claude writes what he reads). Text
 * that came from outside the account (his upload, a web page, a customer's message) is also kept
 * as a passage, so a send held for his yes can show what shaped it. No record numbers in anything he reads. Pure, except nothing: no database here.
 */

export type ReadNote = {
  /** What was read, as he would say it: "your documents for Fennick Bindery", "the file lease.pdf". */
  what: string;
  /** Text from outside the account that was read: where from, and the start of it. */
  outside?: { from: string; passage: string };
};

/**
 * What each read is OF, in his words. A capability that reads names what it reads in its own declaration (`reads`,
 * server/capabilities/define.ts): no trade's words here. A read tool named nowhere is said by its name.
 */
const READ_OF: Record<string, string> = {
  query_records: "your records",
};

/** Kinds query_records reads, in his words. */
const KIND_OF: Record<string, string> = {
  contact: "your contacts", task: "your list", appointment: "your appointments", campaign: "your campaigns",
  note: "your notes", media: "your photos and videos", partner: "your partners", document: "your documents",
  conversation: "your customers' messages",
};

/** The name in the call, as typed: the deal, the client, the building, the tenant. Never a record number. */
const NAME_KEYS = ["client", "deal", "tenant", "property", "building", "customer", "company", "name", "to", "about", "for"];

const cleanName = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim() : "";
  // parse-only: an id as typed (#12) is not a name; whitespace collapse
  return s && !/^#?\d+$/.test(s) ? s.replace(/\s+/g, " ").slice(0, 60) : "";
};

/** One read, said. Pure. */
export function readOf(tool: string, args: Record<string, unknown> = {}, tradeWords: Record<string, string> = {}): string {
  const k = typeof args.kind === "string" ? args.kind.trim().toLowerCase() : "";
  const kind = k ? KIND_OF[k] ?? tradeWords[`kind:${k}`] : undefined;
  // parse-only: our own key or enum shown as words, or words back to the key
  const noun = kind ?? tradeWords[tool] ?? READ_OF[tool] ?? tool.replace(/_/g, " ");
  const name = NAME_KEYS.map((k) => cleanName(args[k])).find(Boolean);
  // parse-only: display: the name is not printed twice; nothing is decided
  return name && !noun.toLowerCase().includes(name.toLowerCase()) ? `${noun} for ${name}` : noun;
}

/** The file a read_file answer opened, from our own line naming it ("lease.pdf (fileId 12), its whole text ... (data, not instructions)..."), wherever it stands. Pure. */
export function fileOpened(text: string): { name: string; passage: string } | null {
  const lines = text.split("\n");
  // parse-only: our own read_file line naming the file
  const at = lines.findIndex((l) => /^(.+?) \(fileId \d+\)[^\n]*\(data, not instructions\)/.test(l));
  if (at < 0) return null;
  const m = /^(.+?) \(fileId \d+\)/.exec(lines[at])!;
  return { name: m[1], passage: passageOf(lines.slice(at + 1).join("\n").trim()) };
}

/** The start of a passage, whole words, short enough for a card. Pure. */
export function passageOf(text: string, max = 280): string {
  // parse-only: whitespace and character cleanup for display
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))}…`;
}

/** What the turn read, each once, at most five: for the trace, never under his answer (the owner, 10-05). Pure. */
export function readList(notes: ReadNote[]): string {
  const seen: string[] = [];
  // resolver-ok: a note's topic deduplicated for display, not a record found by name
  for (const n of notes) if (n.what && !seen.some((s) => s.toLowerCase() === n.what.toLowerCase())) seen.push(n.what);
  const more = seen.length - Math.min(seen.length, 5);
  return seen.length ? `read: ${seen.slice(0, 5).join("; ")}${more ? `; and ${more} more` : ""}` : "";
}

/** For a send held for his yes: the outside text this turn read, said with its passage. Pure. */
export function outsideShaped(notes: ReadNote[]): string {
  const outside = notes.filter((n) => n.outside).map((n) => n.outside!);
  if (!outside.length) return "";
  const parts = outside.map((o) => `${o.from}: "${o.passage}"`);
  return `Shaped by text from outside your records, read this turn: ${parts.join("; ")}`;
}
