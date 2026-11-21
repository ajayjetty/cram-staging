/**
 * HIS CHATGPT, CLAUDE OR GEMINI HISTORY, MADE READABLE (New feature 86; the owner, 10-03: "if they
 * use existing systems like ChatGPT or Gemini, is there a way we can get them on ours").
 *
 * He exports his history from the other app and drops the file in. This turns it into ONE readable
 * document, each conversation with its title, its day, his words and the replies, newest first,
 * filed as "Chat history (ChatGPT)". Nothing is learned here and no model is called: in the chat,
 * "what did you learn from my ChatGPT history?" has the model read it with the file reader and
 * offer what it found, each kept only on his yes (the remember tool). It is never read to callers.
 *
 * The formats, from outside guides (neither company publishes a schema; ~/Downloads/
 * RESEARCH-integrations-84-to-88.md): ChatGPT, a zip with conversations.json, an array of
 * conversations whose messages are a tree under `mapping`, the shown thread walked back from
 * `current_node`; Claude, a zip with conversations.json, an array with `chat_messages` of
 * `sender` and `text`; Gemini, Google Takeout's My Activity for Gemini Apps, a log of prompts
 * (MyActivity.json), not threads. Read defensively: anything not in these shapes is not a chat
 * export, and the file is read as any other upload.
 */
import { createInflateRaw } from "node:zlib";

export type ChatSource = "ChatGPT" | "Claude" | "Gemini";
export type ChatExport = {
  source: ChatSource; text: string; conversations: number; kept: number;
  /** The export was larger than is read: only the first conversations in the file were read. */
  cut?: { readMb: number };
};

/**
 * THE MOST OF AN EXPORT THAT IS READ (the desk, 10-04): a real ChatGPT export can hold a
 * conversations.json of hundreds of MB, and a crafted zip can expand without end. The entry is
 * inflated as a stream and stopped at this many bytes, checked while reading, never after.
 */
export const EXPORT_READ_LIMIT = 64 * 1024 * 1024;
type Turn = { who: string; text: string };
type Conversation = { title: string; at: number; turns: Turn[] };

/** The label an imported history is filed under; the Connections screen counts these. */
export const chatHistoryLabel = (source: ChatSource) => `Chat history (${source})`;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (ms: number) => (ms ? new Date(ms).toISOString().slice(0, 10) : "undated");

/** ChatGPT: the shown thread of one conversation, walked back from its current node. Pure. */
function chatgptConversation(c: Record<string, unknown>): Conversation | null {
  const mapping = c.mapping as Record<string, { parent?: string | null; message?: { author?: { role?: string }; content?: { parts?: unknown[] }; create_time?: number } }> | undefined;
  if (!mapping || typeof mapping !== "object") return null;
  const turns: Turn[] = [];
  let id = str(c.current_node);
  const seen = new Set<string>();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    const m = mapping[id].message;
    const role = m?.author?.role;
    const text = (m?.content?.parts ?? []).filter((p): p is string => typeof p === "string").join("\n").trim();
    if (text && (role === "user" || role === "assistant")) turns.push({ who: role === "user" ? "You" : "ChatGPT", text });
    id = str(mapping[id].parent);
  }
  turns.reverse();
  return turns.length ? { title: str(c.title) || "Untitled", at: Number(c.update_time ?? c.create_time ?? 0) * 1000, turns } : null;
}

/** Claude: one conversation's messages in order. Pure. */
function claudeConversation(c: Record<string, unknown>): Conversation | null {
  const msgs = Array.isArray(c.chat_messages) ? (c.chat_messages as Array<Record<string, unknown>>) : null;
  if (!msgs) return null;
  const turns = msgs.map((m) => ({ who: m.sender === "human" ? "You" : "Claude", text: str(m.text).trim() })).filter((t) => t.text);
  return turns.length ? { title: str(c.name) || "Untitled", at: Date.parse(str(c.updated_at) || str(c.created_at)) || 0, turns } : null;
}

/** Gemini (Takeout My Activity): each entry is one prompt, with the reply when the export kept it. Pure. */
function geminiEntries(rows: Array<Record<string, unknown>>): Conversation[] {
  // parse-only: the Takeout export's header field naming the app
  return rows.filter((r) => /gemini/i.test(str(r.header))).map((r) => {
    // parse-only: the Takeout export's fixed title prefix
    const asked = str(r.title).replace(/^Prompted\s+/i, "").trim();
    // parse-only: strips HTML tags and whitespace
    const reply = Array.isArray(r.safeHtmlItem) ? (r.safeHtmlItem as Array<{ html?: string }>).map((x) => str(x.html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).join("\n") : "";
    return { title: asked.slice(0, 80) || "Untitled", at: Date.parse(str(r.time)) || 0, turns: [{ who: "You", text: asked }, ...(reply ? [{ who: "Gemini", text: reply }] : [])] };
  }).filter((c) => c.turns[0].text);
}

/** Which app an export's JSON came from, and its conversations. Null when it is not a chat export. Pure. */
export function conversationsOf(json: unknown): { source: ChatSource; list: Conversation[] } | null {
  if (!Array.isArray(json) || !json.length || typeof json[0] !== "object" || json[0] === null) return null;
  const first = json[0] as Record<string, unknown>;
  const rows = json as Array<Record<string, unknown>>;
  if ("mapping" in first && "current_node" in first) return { source: "ChatGPT", list: rows.map(chatgptConversation).filter((c): c is Conversation => !!c) };
  if ("chat_messages" in first) return { source: "Claude", list: rows.map(claudeConversation).filter((c): c is Conversation => !!c) };
  // parse-only: the Takeout export's header field naming the app
  if ("header" in first && "time" in first && rows.some((r) => /gemini/i.test(str(r.header)))) return { source: "Gemini", list: geminiEntries(rows) };
  return null;
}

/** The conversations as one document, newest first, up to `limit` characters. Pure. */
export function renderConversations(source: ChatSource, list: Conversation[], limit: number): ChatExport {
  const sorted = [...list].sort((a, b) => b.at - a.at);
  const parts: string[] = [`${chatHistoryLabel(source)}: ${list.length} conversation${list.length === 1 ? "" : "s"}, newest first.`];
  let size = parts[0].length;
  let kept = 0;
  for (const c of sorted) {
    const block = [`\n## ${c.title} (${day(c.at)})`, ...c.turns.map((t) => `${t.who}: ${t.text}`)].join("\n");
    if (size + block.length > limit) break;
    parts.push(block);
    size += block.length;
    kept++;
  }
  if (kept < list.length) parts.push(`\n(${list.length - kept} older conversation${list.length - kept === 1 ? " was" : "s were"} left out: more than is kept in one document.)`);
  return { source, text: parts.join("\n"), conversations: list.length, kept };
}

/**
 * ONE ENTRY OF A ZIP, READ AT MOST `cap` BYTES (pure Node, no library that inflates whole). The
 * central directory gives each entry's name, method, size and where its data starts; a stored
 * entry is sliced, a deflated one is inflated as a stream that stops at the cap. Null when the
 * zip cannot be read or holds no entry the matcher wants.
 */
export async function zipEntry(buf: Buffer, wanted: (name: string) => boolean, cap: number): Promise<{ name: string; data: Buffer; cut: boolean } | null> {
  // The end of central directory record: its signature, read from the end (a comment may follow it).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const entries = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    at += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) return null;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, Math.min(buf.length, start + compressed));
    if (method === 0) return { name, data: raw.subarray(0, cap), cut: raw.length > cap };
    if (method !== 8) return null;
    return await new Promise((done) => {
      const out: Buffer[] = [];
      let size = 0, cut = false, settled = false;
      const finish = () => { if (!settled) { settled = true; done({ name, data: Buffer.concat(out), cut }); } };
      const inflate = createInflateRaw();
      inflate.on("data", (chunk: Buffer) => {
        if (cut) return;
        const room = cap - size;
        if (chunk.length >= room) { out.push(chunk.subarray(0, room)); size = cap; cut = true; inflate.destroy(); finish(); return; }
        out.push(chunk); size += chunk.length;
      });
      inflate.on("end", finish);
      inflate.on("close", finish);
      inflate.on("error", () => { if (!settled) { settled = true; done(out.length ? { name, data: Buffer.concat(out), cut: true } : null); } });
      inflate.end(raw);
    });
  }
  return null;
}

/**
 * The complete items of a JSON array whose end may be cut off: each top-level object is taken whole,
 * and one cut in the middle is dropped. Strings and escapes are followed so a brace inside a
 * message is not a brace. A format, not a reading. Pure.
 */
export function arrayItems(text: string): unknown[] {
  const out: unknown[] = [];
  let i = text.indexOf("[");
  if (i < 0) return out;
  let depth = 0, start = -1, inStr = false, esc = false;
  for (i = i + 1; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "{" || ch === "[") { if (depth === 0) start = i; depth++; continue; }
    if (ch === "}" || ch === "]") {
      if (depth === 0) break;
      depth--;
      if (depth === 0 && start >= 0) {
        try { out.push(JSON.parse(text.slice(start, i + 1))); } catch { /* a malformed item is left out */ }
        start = -1;
      }
    }
  }
  return out;
}

/** An uploaded file as a chat export, or null when it is not one. A zip is opened; a bare JSON is read. At most `cap` bytes of it are read. */
export async function readChatExport(buffer: Buffer, fileName: string, limit: number, cap = EXPORT_READ_LIMIT): Promise<ChatExport | null> {
  const name = fileName.toLowerCase();
  let raw: Buffer;
  let cut = false;
  try {
    if (buffer.subarray(0, 2).toString("latin1") === "PK") {
      // parse-only: the export's file names inside the zip
      const entry = await zipEntry(buffer, (n) => /(^|\/)conversations\.json$/i.test(n) || /Gemini Apps\/MyActivity\.json$/i.test(n), cap);
      if (!entry) return null;
      raw = entry.data; cut = entry.cut;
    } else if (name.endsWith(".json")) {
      raw = buffer.subarray(0, cap); cut = buffer.length > cap;
    } else {
      return null;
    }
  } catch {
    return null;
  }
  const text = raw.toString("utf8");
  let json: unknown;
  if (cut) json = arrayItems(text);
  else {
    try { json = JSON.parse(text); } catch { return null; }
  }
  const found = conversationsOf(json);
  if (!found || !found.list.length) return null;
  const done = renderConversations(found.source, found.list, limit);
  if (!cut) return done;
  const readMb = Math.round(cap / (1024 * 1024));
  return {
    ...done,
    cut: { readMb },
    text: `${done.text}\n\n(The export is larger than the ${readMb} MB that is read: the first ${found.list.length.toLocaleString("en-US")} conversations in the file were read, and the rest were left out.)`,
  };
}
