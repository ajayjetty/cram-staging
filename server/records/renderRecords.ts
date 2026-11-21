/**
 * EVERY LIST OF RECORDS IS PRINTED BY CODE (plan 11-03, item 2.3; the owner 11-03: at 11:17 a live reply named three deals by their client
 * person and called a deal on file "a deal not on file"; the card under it was right, the lines were Claude's).
 *
 * One entry point, `printFound`, for every reader that has a kind's rows (query_records today; read_records once batch A ships it). The
 * lines are the list card's own rows (listCard.ts listCardOf): each record by its registry name (its contract's labelField, the row's
 * label), then its second line exactly as the card shows it. One source, so the card and the lines cannot disagree, and every fact the
 * card shows is on the line. The list goes on the turn (turnPayload.ts addTurnPrinted) and into the message's words by code (routers.ts
 * finishTurn). Claude writes no record line. A record that exists is never said to be not on file: a row is printed from the record read.
 */
import type { Fact, RecordKind } from "./types";
import { printedLine, type PrintedList } from "../../shared/printedList";
import { listCardOf } from "./listCard";
import { addTurnPrinted } from "../_core/turnPayload";
import { FOR_CLAUDE_MARK } from "../whichOne";

/** The list a read found, as printed: the card's rows, in its order. Null when the kind has no list card (a picture card). Pure. */
type PrintOpts = { fields?: string[]; sortField?: string; tz: string; nowMs: number; /** What the kind says beside each row (listCard.ts besideOf). */ beside?: { label: string; values: Map<number, string> } };
export function printedOf(kind: RecordKind, ordered: Fact[], opts: PrintOpts): PrintedList | null {
  const card = listCardOf(kind, ordered, { ...opts, withBody: false });
  if (card.kind !== "list") return null;
  const rows = card.rows.flatMap((r) => (typeof r.id === "number" ? [{ id: r.id, line: printedLine({ name: r.name, cells: r.meta ? [r.meta] : [] }) }] : []));
  return { kind: kind.kind, noun: { one: kind.label, many: kind.plural }, ids: rows.map((r) => r.id), lines: rows.map((r) => r.line) };
}

/**
 * THE ONE HOOK: a reader that has a kind's rows prints them. Returns what it printed (the data a tool result carries beside its rows:
 * kind, ids, lines), or null outside a chat turn or for a kind with no list card. The rows are already this account's, read by the
 * caller; businessId is taken so every caller passes the same shape.
 */
export function printFound(_businessId: number, kind: RecordKind, ordered: Fact[], opts: PrintOpts): { kind: string; ids: number[]; lines: string[] } | null {
  const list = printedOf(kind, ordered, opts);
  if (!list || !list.lines.length) return null;
  if (!addTurnPrinted(list)) return null;
  return { kind: list.kind, ids: list.ids, lines: list.lines };
}

/**
 * A TOOL'S OWN ANSWER ABOUT RECORDS, PRINTED AS ITS CODE BUILT IT (a view, a client's summary, a comparison, a digest): its lines go in the
 * answer's words, and the same lines are the data its result carries. A paragraph marked for Claude alone is never printed for him.
 * Returns the lines printed ([] outside a chat turn or for none).
 */
export function printSaid(kind: string, text: string, ids: number[] = []): string[] {
  const lines = ownerLines(text);
  return lines.length && addTurnPrinted({ kind, ids, lines }) ? lines : [];
}

/**
 * An answer's text as he reads it, line by line: every paragraph but one marked for Claude alone (whichOne.ts forClaude's mark), and no
 * record's #id (the screen says what, never how): our own "#123" marks, with the brackets or the space that held them, are not printed.
 * Pure.
 */
/**
 * AN ANSWER'S TEXT AS CLAUDE READS IT (1dg, the desk on batch A: the match result reached Claude as "278 Haven St (Mountain View)", its
 * "(#225632)" stripped with the screen's, so no brochure, letter or email could name the place it showed): every paragraph but one marked
 * for Claude alone (2.3: no instruction text), with every record's #id as the tool wrote it. The screen's lines drop the ids (ownerLines,
 * rule 9); what Claude reads never does. Pure.
 */
export function modelText(text: string): string {
  return String(text ?? "").split("\n\n").filter((p) => !p.trim().startsWith(FOR_CLAUDE_MARK)).join("\n\n").trim();
}

export function ownerLines(text: string): string[] {
  const kept = String(text ?? "").split("\n\n").filter((p) => !p.trim().startsWith(FOR_CLAUDE_MARK)).join("\n\n").trim();
  // parse-only: our own "#<id>" mark, written by our own code beside a record's name; no word is read
  return kept ? kept.split("\n").map((l) => l.replace(/ ?\(#\d+\)/g, "").replace(/#\d+ ?/g, "").replace(/ {2,}/g, " ")) : [];
}

/**
 * WHO A TOOL'S PRINTED RESULT IS WRITTEN FOR, TYPED AT THE TOOL (R1 fix 1, the owner 11-04: the match result's lines written for Claude,
 * "name every one in your answer" and the not-fits by #id, reached his screen): "owner_and_claude", its lines are printed under the reply
 * and handed to Claude; "claude_only", Claude reads it and nothing of it is printed (its rows are on the card under the reply).
 */
export type ResultReader = "owner_and_claude" | "claude_only";

/**
 * A READ TOOL'S RESULT (plan 11-03, 2.3; MASTER (2)): its answer printed by code (printSaid), and the same lines as the data it hands
 * Claude, marked printed. No sentence to Claude.
 */
export function printedResult(kind: string, text: string, ids: number[], reader: ResultReader): string {
  // The screen gets its lines (no ids) only from a result its tool marks for the owner; Claude reads the tool's own text, every
  // record's #id kept (1dg). A result marked for Claude is never printed for him (R1 fix 1, the owner 11-04).
  if (reader === "owner_and_claude") printSaid(kind, text, ids);
  return readResult(modelText(text), { kind, ...(ids.length ? { ids } : {}) });
}

/**
 * THE ONE RESULT SHAPE (DECISIONS 1ar; server/capabilities/result.ts resultForModel, the build lane's, batch A): the answer as code printed
 * it, then one JSON line holding the data and the next steps. Written literally here until that file lands; then this calls it. Pure.
 */
export type NextStep = { job: string; kind?: string; ids?: Record<string, number>; args?: Record<string, unknown> };
export function readResult(answer: string, data: Record<string, unknown>, next: NextStep[] = []): string {
  return [answer, JSON.stringify({ data, next })].filter(Boolean).join("\n");
}
