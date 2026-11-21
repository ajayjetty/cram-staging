/**
 * REPLY-WORDS CHECK (R4, build-1030): words a reply or a card must never show him (inv-1029 Part 2 j; the owner's rule 9, the screen
 * says what, never how). This is a check over finished output, run by the key runner on every workflow's text and over stored replies
 * on a laptop copy; it never decides what runs. Each rule names what it found.
 *   field-key   a raw field key: camelCase like clientNeedsBy, or $recipientName
 *   hash-id     a record number shown as #123
 *   not-on-file "a contact not on file" (nameMarkers' failed-marker words; the record may exist)
 *   coverage    the coverage line "From your N report(s): …"
 *   open-right  "…: open it on the right"
 *   report-line a report's table row pasted as it is printed (BUILD-1031, L233: "Industrial Direct 7,764 7,764 7,764 $1.85 IG
 *               Immediately"): one figure printed three times running, or a word the report broke across its line ("Dis- closed")
 *   unknown-said-no  (FIX-1031, the owner's rule 1: "a reply may never say none/no/doesn't list when the field is empty; it says
 *               'not on file'") a sentence that says no, none or doesn't list about a field the turn's own reads gave as empty (a
 *               record field read with no value, or a field a tool named as not on file), and does not say "not on file". Read
 *               with the turn's tool results: on a copy, each reply with its trace (the same turnId).
 *   all-met-with-unknown  (FIX2, the owner's rule 2: "the reply check flags 'meets all' or similar when any requirement is unknown") a
 *               sentence that says every requirement is met ("meets all", "every must met", "checks every box") while the turn's own reads
 *               gave a requirement as not on file or to check with the broker, and the sentence does not say which.
 * Usage on a copy: DATABASE_URL=<laptop copy> npx tsx scripts/reply-words.ts [since-ISO]   (exit 1 when any reply has a finding)
 */
// parse-only: this check reads finished output for words it must not show; it never decides what runs
const RULES: { rule: string; re: RegExp }[] = [
  { rule: "field-key", re: /\$[a-z][A-Za-z]+\b|\b[a-z]+(?:[A-Z][a-z0-9]+)+\b/g },
  { rule: "hash-id", re: /(^|[^&\w])#\d+\b/g },
  { rule: "not-on-file", re: /\ba contact not on file\b/gi },
  { rule: "coverage", re: /\bFrom your \d+ reports?:/g },
  { rule: "open-right", re: /: open it on the right\b/g },
  { rule: "report-line", re: /\b(\d{1,3}(?:,\d{3})+) \1 \1\b|\b[A-Z]?[a-z]+- [a-z]+ed\b/g },
];
// parse-only: words that look like camelCase but are ordinary in his trade or in URLs we print
const ALLOWED = new Set(["iPhone", "iPad", "eBay", "macOS", "cram"]);

export type Finding = { rule: string; text: string };

export function checkReplyWords(text: string): Finding[] {
  // parse-only: links are shown as links; their paths are not words
  const plain = text.replace(/https?:\/\/\S+/g, " ");
  return RULES.flatMap(({ rule, re }) => Array.from(plain.matchAll(re)).map((m) => m[0].trim()).filter((w) => !ALLOWED.has(w)).map((w) => ({ rule, text: w })));
}

// ── UNKNOWN IS NEVER "NO" (the owner's rule 1, FIX-1031) ─────────────────────────────────────────────────────────────────
/** The fields a turn's reads gave as empty, in words: a record field whose value came back empty (its registry label), and every
 *  field a tool's own words named as not on file. Pure: the tool results and the registry's labels in, the labels out. */
export function unknownFieldsIn(toolTexts: string[], labelOf: ReadonlyMap<string, string>): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const label = labelOf.get(k);
      if (label && x && typeof x === "object" && !Array.isArray(x) && "value" in (x as object) && ((x as { value: unknown }).value == null || (x as { value: unknown }).value === "")) out.add(label);
      walk(x);
    }
  };
  for (const t of toolTexts) {
    // parse-only: a tool result printed as JSON rows
    try { walk(JSON.parse(t)); } catch {
      // parse-only: rows cut short (a trace keeps a result's first part): each field printed with an empty value
      for (const m of t.matchAll(/"([A-Za-z]+)":\{"value":(null|"")/g)) { const label = labelOf.get(m[1]); if (label) out.add(label); }
    }
    // parse-only: a tool's own words "not on file: use, at least one grade-level roll-up door serving the actual suite"
    for (const m of t.matchAll(/not on file:\s*([^)\n;]+)/gi)) for (const w of m[1].split(/,\s*|\s+and\s+/)) if (w.trim()) out.add(w.trim());
    // parse-only: a tool's own words "check with the broker: plumbing for dental chairs" (a must-have feature no listing holds, rule 2)
    for (const m of t.matchAll(/check with the broker:\s*([^)\n;.]+)/gi)) for (const w of m[1].split(/,\s*|\s+and\s+/)) if (w.trim()) out.add(w.trim());
  }
  return [...out];
}
// parse-only: the words that say a thing is absent, and the words rule 1 asks for instead
const SAYS_NO = /\b(no|none|doesn't list|does not list|don't list|do not list|isn't listed|is not listed|aren't listed|not listed|lists no|without)\b/i;
const SAYS_UNKNOWN = /not on file/i;
/** Each sentence of a reply that says no about a field given as empty (rule 1). Pure. */
export function unknownSaidNo(reply: string, unknownFields: string[]): Finding[] {
  // parse-only: a field's head word, the last word of its label ("grade-level doors" -> door), as a reply would name it
  const heads = [...new Set(unknownFields.map((l) => (l.split(",")[0].trim().split(/\s+/).pop() ?? "").toLowerCase().replace(/[^a-z-]/g, "").replace(/s$/, "")).filter((h) => h.length >= 3))];
  const sentences = reply.split(/(?<=[.!?])\s+|\n+/);
  const out: Finding[] = [];
  for (const s of sentences) {
    if (!SAYS_NO.test(s) || SAYS_UNKNOWN.test(s)) continue;
    const named = heads.filter((h) => new RegExp(`\\b${h.replace(/-/g, "\\-")}s?\\b`, "i").test(s));
    if (named.length) out.push({ rule: "unknown-said-no", text: `${named.join(", ")}: ${s.trim().slice(0, 160)}` });
  }
  return out;
}
// parse-only: the words that say every requirement is met (rule 2), and the words that name what is still unknown
const SAYS_ALL_MET = /\b(meets? (all|every)( of)?( the| its| their| his)? (requirements?|needs?|musts?|criteria)|meets? (them )?all|all (of )?(the |its |their |his )?(requirements?|needs?|musts?|criteria) (are |is )?(met|covered|satisfied)|every (requirement|need|must|criterion)( is)? (met|covered|satisfied)|every must met|checks? (all|every) (the )?box(es)?|ticks? (all|every) (the )?box(es)?|fits? (all|every) (requirement|need|criterion)|hits? (all|every) (requirement|need)|nothing (is )?missing)\b/i;
const NAMES_UNKNOWN = /not on file|check with the broker|unknown|not (yet )?(confirmed|known)|to confirm/i;
/** Each sentence of a reply that says every requirement is met while a requirement was given as unknown (rule 2). Pure. */
export function allMetWithUnknown(reply: string, unknownFields: string[]): Finding[] {
  if (!unknownFields.length) return [];
  // parse-only: a claim said in the negative ("no space meets every must") says the opposite, not that all is met
  const negated = (s: string) => { const m = SAYS_ALL_MET.exec(s); return !!m && /\b(no|none|not|neither|nor|never|nothing|doesn't|don't|isn't|aren't)\b/i.test(s.slice(Math.max(0, m.index - 60), m.index)); };
  return reply.split(/(?<=[.!?])\s+|\n+/).filter((s) => SAYS_ALL_MET.test(s) && !negated(s) && !NAMES_UNKNOWN.test(s))
    .map((s) => ({ rule: "all-met-with-unknown", text: `${unknownFields.slice(0, 3).join(", ")} unknown: ${s.trim().slice(0, 160)}` }));
}
/** The registry's label for each fact name, for unknownFieldsIn. */
export async function factLabels(): Promise<Map<string, string>> {
  const { allContracts } = await import("../server/entities/registry");
  const m = new Map<string, string>();
  for (const c of await allContracts()) for (const [k, f] of Object.entries((c as unknown as { facts: Record<string, { label?: string }> }).facts)) if (f.label && !m.has(k)) m.set(k, f.label);
  return m;
}

export { unreadFacts } from "../server/replyFacts";

/** Every string inside a value (a workflow's typed output), for the key runner. */
export function stringsIn(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(stringsIn);
  if (v && typeof v === "object") return Object.values(v).flatMap(stringsIn);
  return [];
}

if (import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1] ?? "").href) {
  const U = process.env.DATABASE_URL ?? "";
  // parse-only: the database address, to refuse anything but a laptop copy
  if (!/^postgres:\/\/[^@]+@localhost:55433\/rc1023_livecopy_[a-z0-9_]+$/.test(U)) { console.error("reply-words: a laptop copy only (localhost:55433/rc1023_livecopy_*)"); process.exit(2); }
  const since = process.argv[2] ?? "1970-01-01";
  const postgres = (await import("postgres")).default;
  const s = postgres(U, { max: 1, prepare: false });
  const rows = await s.begin("isolation level repeatable read read only", (t) => t`select id, "businessId" b, "createdAt" at, content, metadata from "chatMessages" where role = 'assistant' and "createdAt" >= ${since} order by id`) as unknown as { id: number; b: number; at: Date; content: string; metadata: unknown }[];
  const counts: Record<string, number> = {};
  let withFinding = 0;
  // RULE 1: each reply read with its own turn's tool results (its trace, the same turnId)
  const labels = await factLabels();
  const stepsOf = async (turnId: string | undefined) => !turnId ? [] : ((await s.begin("isolation level repeatable read read only", (t) => t`select steps from "chatTraces" where "turnId" = ${turnId}`)) as unknown as Array<{ steps: Array<{ text?: string }> | null }>).flatMap((x) => (x.steps ?? []).map((y) => String(y.text ?? "")));
  for (const r of rows) {
    const f = [...checkReplyWords(r.content ?? ""), ...stringsIn((r.metadata as { cards?: unknown } | null)?.cards ?? []).flatMap(checkReplyWords),
      ...(await (async () => { const u = unknownFieldsIn(await stepsOf((r.metadata as { turnId?: string } | null)?.turnId), labels); return [...unknownSaidNo(r.content ?? "", u), ...allMetWithUnknown(r.content ?? "", u)]; })())];
    if (!f.length) continue;
    withFinding++;
    for (const x of f) counts[x.rule] = (counts[x.rule] ?? 0) + 1;
    if (process.env.SHOW) console.log(`#${r.id} b${r.b} ${new Date(r.at).toISOString()}: ${f.slice(0, 6).map((x) => `${x.rule} "${x.text}"`).join("; ")}`);
  }
  console.log(`reply-words: ${rows.length} replies since ${since}; ${withFinding} with a finding; by rule ${JSON.stringify(counts)}`);
  await s.end();
  process.exit(withFinding ? 1 : 0);
}
