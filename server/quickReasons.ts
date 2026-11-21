/**
 * SEARCH AND REASON BUTTONS (R3, the owner's catalog v6, claude-notes notes/quick-questions-spec.md). Declared once here, beside the
 * instant buttons (quickQuestions.ts).
 *
 * SEARCH (S): his words, searched in his files and notes by words and by meaning (retrieval/search.ts). Every hit is a passage of one
 * record of his (its source type and #id); a hit with no record is not shown. When the search by meaning is not set up or fails, the
 * answer says so (the hits are then by his words only).
 *
 * REASON (R): one fixed question on the record he picked. Code reads and prints the facts (typed reads, the record's own store and the
 * instant buttons' answers); the model gets only those printed facts and the fixed question, and adds judgment. One call, no tools: it
 * saves nothing and sends nothing. A draft it writes (a follow-up, an outreach, a post) is text on screen; sending it is a separate step
 * held for his yes.
 *
 * Only the S and R buttons v6 lists are here. Workflows 1 and 14 have S; 2-7, 11 and 13 have R; 8, 9, 10 and 12 have none in v6.
 */
import type { RecordKind } from "./records/types";
import type { QuickRow } from "./quickQuestions";

export type Workflow = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
/** A blank he fills before the button runs: words, typed by him. */
export type Blank = { key: string; label: string };

export type SearchButton = { id: string; type: "search"; workflow: Workflow; label: string; blanks: Blank[]; sourceTypes: string[] };

/** What the reason button reads first, printed by code. */
type FactPart =
  | { subject: true }
  | { quick: string }
  | { rounds: true }
  | { sameTown: true }
  | { passages: true };
export type ReasonButton = {
  id: string; type: "reason"; workflow: Workflow; label: string;
  subject?: "client" | "deal" | "space" | "document"; blanks?: Blank[];
  /** The fixed question the model answers, from the facts only. */ ask: string;
  facts: FactPart[];
};

export const SEARCH_BUTTONS: SearchButton[] = [
  { id: "s_reports", type: "search", workflow: 1, label: "Which reports mention [feature] in [town]",
    blanks: [{ key: "feature", label: "Feature" }, { key: "town", label: "Town" }], sourceTypes: ["document"] },
  { id: "s_notes", type: "search", workflow: 14, label: "Find what I noted about [topic, person or space]",
    blanks: [{ key: "topic", label: "Topic, person or space" }], sourceTypes: ["note"] },
];

const DEAL_FACTS: FactPart[] = [{ subject: true }, { quick: "deal_people" }, { rounds: true }, { quick: "latest_letter" }];
const CLIENT_FACTS: FactPart[] = [{ subject: true }, { quick: "client_needs" }, { quick: "spaces_fit" }];

export const REASON_BUTTONS: ReasonButton[] = [
  { id: "r_space_vs_market", type: "reason", workflow: 2, label: "How does this space compare to the market?", subject: "space",
    ask: "Compare this space with the other spaces on file in its town: size, rent with its basis, availability. Say where it is stronger and weaker.", facts: [{ subject: true }, { sameTown: true }] },
  { id: "r_fair", type: "reason", workflow: 2, label: "Is this rent fair for this town?", subject: "space",
    ask: "Judge whether this space's rent is fair against the other spaces on file in its town. Compare like with like (basis and size).", facts: [{ subject: true }, { sameTown: true }] },
  { id: "r_client_compromise", type: "reason", workflow: 3, label: "What should this client compromise on to get more options?", subject: "client",
    ask: "From this client's needs and the near misses on file, say which one or two needs, if relaxed, would add the most options, and what each would add.", facts: CLIENT_FACTS },
  { id: "r_brief", type: "reason", workflow: 3, label: "Brief me on this client before a call", subject: "client",
    ask: "Brief the broker on this client before a call: what they need, where their search and deals stand, and what to ask them.", facts: [...CLIENT_FACTS, { quick: "client_deals" }] },
  { id: "r_fits_pros_cons", type: "reason", workflow: 4, label: "Pros and cons of the fits for this client", subject: "client",
    ask: "For each space that fits this client, give its pros and cons against the client's needs.", facts: CLIENT_FACTS },
  { id: "r_show_first", type: "reason", workflow: 4, label: "Which one would you show first and why", subject: "client",
    ask: "Pick the one space to show this client first and say why, against their needs.", facts: CLIENT_FACTS },
  { id: "r_holding", type: "reason", workflow: 5, label: "What's holding this deal up?", subject: "deal",
    ask: "Say what is holding this deal up and the next step that would move it.", facts: DEAL_FACTS },
  { id: "r_deal_summary", type: "reason", workflow: 5, label: "Summarize this deal for my partner", subject: "deal",
    ask: "Summarize this deal for the broker's partner: who, which space, where terms stand, what is next.", facts: DEAL_FACTS },
  { id: "r_counter", type: "reason", workflow: 6, label: "What should we counter?", subject: "deal",
    ask: "From the rounds of terms on file, suggest what to counter on each open term and why. Name each term as the facts name it.", facts: DEAL_FACTS },
  { id: "r_counter_vs_market", type: "reason", workflow: 6, label: "How does their counter compare to the market?", subject: "deal",
    ask: "Compare the other side's latest round with the deal's space and the terms on file. Say what is above or below what the facts support.", facts: DEAL_FACTS },
  { id: "r_lease_clauses", type: "reason", workflow: 7, label: "Check this lease for unusual clauses", subject: "document",
    ask: "Read this document's passages and list the clauses that are unusual or one-sided for the tenant, each with where it is and why it matters.", facts: [{ subject: true }, { passages: true }] },
  { id: "r_explain_clause", type: "reason", workflow: 7, label: "Explain this clause in plain words", subject: "document",
    blanks: [{ key: "clause", label: "Which clause (its words or number)" }],
    ask: "Explain the clause the broker named, from this document's passages, in plain words: what it requires and of whom.", facts: [{ subject: true }, { passages: true }] },
  { id: "r_broker_outreach", type: "reason", workflow: 11, label: "Draft an outreach to brokers about this client's need", subject: "client",
    ask: "Draft a short email to listing brokers describing this client's need, from the needs on file only. Do not name the client. It is a draft; nothing is sent.", facts: [{ subject: true }, { quick: "client_needs" }] },
  { id: "r_blog", type: "reason", workflow: 13, label: "Write a blog from this week's deals",
    ask: "Draft a short blog post from what changed this week. Name no client and no figure the facts do not hold. It is a draft; nothing is published.", facts: [{ quick: "changed_week" }] },
  { id: "r_post_listing", type: "reason", workflow: 13, label: "Draft a post about this listing", subject: "space",
    ask: "Draft a short social post about this space from its facts only. It is a draft; nothing is posted.", facts: [{ subject: true }] },
];

/** The contract each subject is read from. */
const SUBJECT_CONTRACT: Record<NonNullable<ReasonButton["subject"]>, string> = { client: "client_search", deal: "deal", space: "market_listing", document: "upload" };

export type ButtonAnswer = { title: string; rows: QuickRow[]; text?: string; said?: string };

/** One printed value: words, numbers, days, lists; a typed value with its unit. Pure. */
export function printValue(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) { const p = v.map(printValue).filter((x): x is string => !!x); return p.length ? p.join(", ") : null; }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("value" in o) { const val = printValue(o.value); return val == null ? null : [val, printValue(o.unit), printValue(o.basis)].filter(Boolean).join(" "); }
    return null;
  }
  return String(v);
}

/** A record printed by its own contract: its name, then each fact on file by its label. A fact with no value is left to "not on file" by omission. */
async function printRecord(businessId: number, contract: string, id: number): Promise<QuickRow[]> {
  const { storeFor } = await import("./entities/store");
  const s = storeFor(contract);
  const p = s ? await s.get(businessId, id) : null;
  if (!p) return [{ name: `${contract.replace("_", " ")} #${id}: not on file` }];
  const facts = (s!.contract.facts ?? {}) as Record<string, { label?: string; kind?: string }>;
  const rows: QuickRow[] = [{ name: String(p.label ?? "").trim() || `#${id}`, heading: true }];
  for (const [k, def] of Object.entries(facts)) {
    if (def?.kind === "ref") continue;
    const v = printValue((p.facts as Record<string, unknown>)[k]);
    if (v != null) rows.push({ name: def?.label ?? k, right: v });
  }
  return rows;
}

/** Typed rows of a kind, each printed by its own contract. */
async function printRead(businessId: number, kinds: RecordKind[], tz: string, args: { kind: string; where: Array<{ field: string; op: "eq"; value: unknown }> }, contract: string, heading: string): Promise<QuickRow[]> {
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const ids: number[] = [];
  for (;;) {
    const o = await execQueryRecordsTyped(businessId, { kind: args.kind, where: args.where, select: [], limit: 500, offset: ids.length }, kinds, tz);
    if (!("rows" in o)) return [{ name: `${heading}: could not be read just now (${"refused" in o ? o.refused.join("; ") : "not read"})` }];
    ids.push(...o.rows.map((r) => r.id));
    if (!o.hasMore || !o.rows.length) break;
  }
  if (!ids.length) return [{ name: `${heading}: none on file` }];
  const out: QuickRow[] = [{ name: heading, heading: true }];
  for (const id of ids) out.push(...await printRecord(businessId, contract, id));
  return out;
}

/** THE FACTS A REASON BUTTON READS, PRINTED BY CODE, in the order declared. */
export async function reasonFacts(businessId: number, b: ReasonButton, kinds: RecordKind[], tz: string, subject?: number): Promise<QuickRow[]> {
  if (b.subject && !(Number.isInteger(subject) && subject! > 0)) throw new Error(`pick a ${b.subject} first`);
  const rows: QuickRow[] = [];
  for (const part of b.facts) {
    if ("subject" in part) rows.push(...await printRecord(businessId, SUBJECT_CONTRACT[b.subject!], subject!));
    else if ("quick" in part) {
      const { answerQuick } = await import("./quickQuestions");
      const a = await answerQuick(businessId, part.quick, kinds, tz, subject);
      if (a) rows.push({ name: a.title, heading: true }, ...a.rows);
    } else if ("rounds" in part) rows.push(...await printRead(businessId, kinds, tz, { kind: "termsRound", where: [{ field: "dealId", op: "eq", value: subject! }] }, "termsRound", "Rounds of terms"));
    else if ("sameTown" in part) {
      const { storeFor } = await import("./entities/store");
      const town = printValue(((await storeFor("market_listing")?.get(businessId, subject!))?.facts as Record<string, unknown> | undefined)?.town);
      if (!town) { rows.push({ name: "Other spaces in its town: its town is not on file" }); continue; }
      rows.push(...await printRead(businessId, kinds, tz, { kind: "market_listing", where: [{ field: "town", op: "eq", value: town }] }, "market_listing", `Spaces on file in ${town}`));
    } else if ("passages" in part) rows.push(...await documentPassages(businessId, subject!));
  }
  return rows;
}

/** A document's passages, in order, as indexed (retrieval/index.ts): every one, nothing cut (rule 1). */
async function documentPassages(businessId: number, documentId: number): Promise<QuickRow[]> {
  const { getSql } = await import("./db");
  const sql = await getSql();
  if (!sql) throw new Error("the document's passages could not be read");
  const got = (await sql`SELECT "text", "ord" FROM "documentChunks" WHERE "businessId" = ${businessId} AND "sourceType" = 'document' AND "sourceId" = ${documentId} ORDER BY "ord" ASC`) as unknown as Array<{ text: string; ord: number }>;
  if (!got.length) return [{ name: "This document's words: not read yet" }];
  return [{ name: "The document's words", heading: true }, ...got.map((g) => ({ name: `Passage ${g.ord + 1}`, meta: g.text }))];
}

/** The facts as the model reads them: one line per row, headings set apart. Pure. */
export function factsText(rows: QuickRow[]): string {
  return rows.map((r) => (r.heading ? `\n## ${r.name}` : `- ${r.name}${r.right ? `: ${r.right}` : ""}${r.meta ? ` (${r.meta})` : ""}`)).join("\n").trim();
}

/** The fixed instruction every reason button carries. */
export const REASON_RULES = [
  "You answer one fixed question for a commercial real estate broker, from the facts below only.",
  "The facts were read from the broker's records by code. Use no figure, name, date or place that is not in them; when something the question needs is not in them, say it is not on file.",
  "You add judgment: compare, weigh, advise or draft. You save nothing and send nothing.",
  "Answer in plain sentences, short. No tables, no ids, no em dashes.",
].join(" ");

/** THE ANSWER TO A REASON BUTTON: the printed facts, then one model call with them and the fixed question. */
export async function answerReason(businessId: number, id: string, kinds: RecordKind[], tz: string, subject?: number, blanks: Record<string, string> = {}): Promise<ButtonAnswer | null> {
  const b = REASON_BUTTONS.find((x) => x.id === id);
  if (!b) return null;
  for (const bl of b.blanks ?? []) if (!String(blanks[bl.key] ?? "").trim()) throw new Error(`fill in ${bl.label.toLowerCase()} first`);
  const rows = await reasonFacts(businessId, b, kinds, tz, subject);
  const said = (b.blanks ?? []).map((bl) => `${bl.label}: ${String(blanks[bl.key]).trim()}`).join("\n");
  const { invokeLLM } = await import("./_core/llm");
  const r = await invokeLLM({
    purpose: `reason.${b.id}`,
    messages: [
      { role: "system", content: REASON_RULES },
      { role: "user", content: `Question: ${b.ask}${said ? `\n\nThe broker filled in:\n${said}` : ""}\n\nFacts:\n${factsText(rows)}` },
    ],
  });
  const content = r.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => ("text" in c ? c.text : "")).join("") : "";
  return { title: b.label, rows, text: text.trim() || "No answer came back. Nothing was saved." };
}

/** THE ANSWER TO A SEARCH BUTTON: every hit a passage of one of his records, named by that record. */
export async function answerSearch(businessId: number, id: string, blanks: Record<string, string>): Promise<ButtonAnswer | null> {
  const b = SEARCH_BUTTONS.find((x) => x.id === id);
  if (!b) return null;
  const words = b.blanks.map((bl) => String(blanks[bl.key] ?? "").trim());
  if (words.some((w) => !w)) throw new Error(`fill in ${b.blanks[words.findIndex((w) => !w)].label.toLowerCase()} first`);
  const { hybridSearchSaid } = await import("./retrieval/search");
  const { hits, meaning } = await hybridSearchSaid(businessId, words.join(" "), { sourceTypes: b.sourceTypes, limit: 20 });
  const rows: QuickRow[] = hits
    .filter((h) => Number.isInteger(h.sourceId) && h.sourceId > 0)
    .map((h) => ({ name: h.label || `${h.sourceType} #${h.sourceId}`, meta: h.text, record: { kind: h.sourceType, id: h.sourceId } }));
  const said = meaning === "searched" ? undefined : meaning === "unavailable" ? "Searched by your words only: search by meaning is not set up." : "Searched by your words only: search by meaning did not answer just now.";
  return { title: b.label, rows: rows.length ? rows : [{ name: "None found in your files" }], ...(said ? { said } : {}) };
}

/** THE FILES HE CAN PICK FOR A DOCUMENT BUTTON: his uploaded files, by name, newest first. */
export async function fileSubjects(businessId: number): Promise<Array<{ id: number; name: string }>> {
  const { fileStates } = await import("./retrieval/fileIndex");
  return (await fileStates(businessId)).map((f) => ({ id: f.id, name: f.fileName }));
}

/** Every S and R button, for the panel, by workflow. */
export const QUICK_BUTTONS = [...SEARCH_BUTTONS, ...REASON_BUTTONS].map((b) => ({
  id: b.id, type: b.type, workflow: b.workflow, label: b.label,
  ...("subject" in b && b.subject ? { subject: b.subject } : {}), blanks: b.blanks ?? [],
}));
