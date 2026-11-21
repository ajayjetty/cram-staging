/**
 * WHAT EACH MODEL CALL OF A CHAT TURN WAS SENT AND GAVE BACK, PART BY PART (the owner's order, 10-21: "trace exactly what is sent
 * to Claude on every model round: conversation history, tool responses, record counts, payload sizes, input/cache/output tokens
 * and time. Find where context is being repeatedly included or unnecessarily expanded"). One chatRounds row a call that runs
 * inside a chat turn (a turn id is set), from the request as sent and Claude's own counts; nothing in the request is changed.
 *
 *  - system: the system text; tools: those sent up front (the fixed head, up to its hour mark, then those carried from his last
 *    turns), and those left for tool search (deferred, never read until loaded);
 *  - history: the conversation before this turn's message; turn: this turn's message and every round after it; tool results:
 *    the results this turn's rounds sent back, counted inside the turn;
 *  - the two prints: of the tools up to their hour mark, and of the system text up to its own hour mark. These are meant to be
 *    the same turn after turn; a turn whose first round reads nothing from the store is compared with the turn before by them.
 *
 * Written in batches, outside any account's scope, as aiUsage is (usage.ts): each row carries its own business. Never throws:
 * a row that cannot be written is said in the log, and the turn goes on.
 */
import { createHash } from "node:crypto";
import { currentTurnId } from "./turnScope";
import { currentUsage } from "./usageScope";

type Block = { type?: string; text?: string; thinking?: string; name?: string; input?: unknown; content?: unknown; cache_control?: { ttl?: string } };
type Msg = { role: string; content: string | Block[] };
type Tool = { name?: string; cache_control?: { ttl?: string } };
type Usage = { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } | null };

const charsOf = (x: unknown): number => (typeof x === "string" ? x.length : JSON.stringify(x ?? "").length);
const print = (x: unknown): string => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const hourMarked = (x: { cache_control?: { ttl?: string } }) => x.cache_control?.ttl === "1h";
const blocks = (m: Msg): Block[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content);
const isToolResults = (m: Msg) => m.role === "user" && blocks(m).length > 0 && blocks(m).every((b) => b.type === "tool_result");

/** The parts of one request, measured. Pure. */
export function partsOf(body: { system?: Block[]; tools?: Tool[]; messages?: Msg[] }) {
  const system = body.system ?? [];
  const tools = body.tools ?? [];
  const messages = body.messages ?? [];
  const sent = tools;
  const headEnd = sent.findIndex(hourMarked);
  const head = headEnd >= 0 ? sent.slice(0, headEnd + 1) : [];
  const carried = headEnd >= 0 ? sent.slice(headEnd + 1) : sent;
  const sysEnd = system.map(hourMarked).lastIndexOf(true);
  // This turn begins at its own message: the last one of the owner's that is not a round's tool results.
  let turnAt = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user" && !isToolResults(messages[i])) { turnAt = i; break; }
  const history = messages.slice(0, turnAt);
  const turn = messages.slice(turnAt);
  const results = turn.filter(isToolResults).flatMap(blocks);
  return {
    systemChars: system.reduce((n, b) => n + charsOf(b.text), 0),
    toolsUpFrontChars: head.reduce((n, t) => n + charsOf(t), 0),
    toolsCarriedChars: carried.reduce((n, t) => n + charsOf(t), 0),
    toolsDeferredChars: 0, // no tool waits to be found: the column stays, its old rows kept
    toolsUpFront: head.length,
    toolsCarried: carried.map((t) => String(t.name ?? "")),
    historyChars: history.reduce((n, m) => n + charsOf(m.content), 0),
    historyMessages: history.length,
    turnChars: turn.reduce((n, m) => n + charsOf(m.content), 0),
    toolResultChars: results.reduce((n, b) => n + charsOf(b.content), 0),
    toolResults: results.length,
    toolsHeadPrint: head.length ? print(head) : null,
    systemHeadPrint: sysEnd >= 0 ? print(system.slice(0, sysEnd + 1)) : null,
  };
}

/** What Claude wrote back, measured. Pure. */
export function replyOf(content: Block[]) {
  const sum = (type: string, f: (b: Block) => unknown) => content.filter((b) => b.type === type).reduce((n, b) => n + charsOf(f(b) ?? ""), 0);
  return {
    thinkingChars: sum("thinking", (b) => b.thinking),
    textChars: sum("text", (b) => b.text),
    toolInputChars: sum("tool_use", (b) => b.input),
    toolsCalled: content.filter((b) => b.type === "tool_use" || b.type === "server_tool_use").map((b) => String(b.name ?? "")),
  };
}

const rounds = new Map<string, number>();
const pending: Array<Record<string, unknown>> = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const writes = () => !process.env.VITEST && process.env.NODE_ENV !== "test" && process.env.AI_USAGE_OFF !== "1";

/** One call of a chat turn, recorded. Only inside a turn (a turn id is set); never throws. */
export function recordRound(call: { model: string; purpose?: string; ms: number; firstWordMs?: number; body: unknown; content: unknown[]; usage: Usage | undefined; stopReason?: string | null;
  /** When each block of a streamed reply began, ms from the call's start, by its index; none for a call not streamed. */ blockAt?: number[];
  /** When each block of a streamed reply ended (content_block_stop), the same way. */ blockEnd?: number[] }): void {
  try {
    const turnId = currentTurnId();
    if (!turnId) return;
    const round = (rounds.get(turnId) ?? 0) + 1;
    rounds.set(turnId, round);
    if (rounds.size > 2000) rounds.delete(rounds.keys().next().value as string);
    const u = call.usage ?? {};
    const five = u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens ?? 0 : u.cache_creation_input_tokens ?? 0;
    const row = {
      businessId: currentUsage().businessId ?? null, turnId, round, model: call.model.slice(0, 96), purpose: call.purpose?.slice(0, 64) ?? null,
      ms: Math.round(call.ms), firstWordMs: call.firstWordMs != null ? Math.round(call.firstWordMs) : null,
      ...partsOf(call.body as never), ...replyOf(call.content as Block[]),
      inputTokens: u.input_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWrite5mTokens: five, cacheWrite1hTokens: u.cache_creation?.ephemeral_1h_input_tokens ?? 0, outputTokens: u.output_tokens ?? 0,
      stopReason: call.stopReason?.slice(0, 32) ?? null, createdAt: new Date(),
    };
    logCodeRuns(turnId, round, call.content as Block[], call.blockAt ?? [], call.blockEnd ?? []);
    console.log(`[round] turn=${turnId} r${round} ${row.ms}ms in=${row.inputTokens} read=${row.cacheReadTokens} write5m=${row.cacheWrite5mTokens} write1h=${row.cacheWrite1hTokens} out=${row.outputTokens} system=${row.systemChars} toolsHead=${row.toolsUpFrontChars} carried=${row.toolsCarriedChars} history=${row.historyChars}/${row.historyMessages} turn=${row.turnChars} results=${row.toolResultChars}/${row.toolResults} prints=${row.toolsHeadPrint}/${row.systemHeadPrint} called=${row.toolsCalled.join(",")}`);
    if (!writes()) return;
    pending.push(row);
    if (!timer) {
      timer = setTimeout(() => { timer = null; void flushRounds(); }, 5_000);
      timer.unref?.();
    }
  } catch (e) {
    console.warn(`[round] not recorded: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * EVERY CODE RUN OF A ROUND, IN THE LOG, WHOLE (the owner's order, 10-21: "Add logging for code execution inputs, outputs, and
 * individual timings. No behavior changes"). One line per run to the server's stdout: the turn, the round, the run's number in
 * the round, the tool (code_execution, bash_code_execution, text_editor_code_execution), the ms from the call's start when its
 * block began and ended (Claude writing the code) and when its result block began and ended (the code's result arriving), none
 * for a call not streamed or a part after a pause, the input and output
 * sizes in characters, and the input exactly as Claude sent it and the output exactly as it came (stdout, stderr, return code,
 * file ids), each whole as JSON. And one line per text block: its index, when it began and ended, its size. Logging only: nothing is
 * sent, written or changed. Never throws.
 */
export function logCodeRuns(turnId: string, round: number, content: Block[], blockAt: number[], blockEnd: number[] = []): void {
  try {
    const ms = (i: number) => (typeof blockAt[i] === "number" ? String(blockAt[i]) : "-");
    const end = (i: number) => (typeof blockEnd[i] === "number" ? String(blockEnd[i]) : "-");
    const resultAt = new Map<string, number>();
    content.forEach((b, i) => { const id = (b as { tool_use_id?: unknown }).tool_use_id; if (typeof id === "string" && String(b.type ?? "").endsWith("_tool_result")) resultAt.set(id, i); });
    let run = 0;
    content.forEach((b, i) => {
      if (b.type === "text") { console.log(`[round-text] turn=${turnId} r${round} block=${i} startMs=${ms(i)} endMs=${end(i)} chars=${(b.text ?? "").length}`); return; }
      if (b.type !== "server_tool_use") return;
      run++;
      const id = String((b as { id?: unknown }).id ?? "");
      const at = resultAt.get(id);
      const input = JSON.stringify(b.input ?? null);
      const output = at != null ? JSON.stringify((content[at] as { content?: unknown }).content ?? null) : "(no result in this reply)";
      console.log(`[code-run] turn=${turnId} r${round} run=${run} tool=${b.name ?? "?"} startMs=${ms(i)} endMs=${end(i)} resultMs=${at != null ? ms(at) : "-"} resultEndMs=${at != null ? end(at) : "-"} inChars=${input.length} outChars=${output.length} input=${input} output=${output}`);
    });
  } catch (e) {
    console.warn(`[code-run] not logged: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Write what is queued. Never throws: a failed write is said, never a turn's. */
export async function flushRounds(): Promise<void> {
  if (!pending.length) return;
  const rows = pending.splice(0, pending.length);
  try {
    const [{ getDb }, { chatRounds }, { outsideScope }] = await Promise.all([import("../db"), import("../../drizzle/schema"), import("../tenant")]);
    await outsideScope(async () => {
      const db = await getDb();
      if (!db) return;
      await db.insert(chatRounds).values(rows as never);
    });
  } catch (e: unknown) {
    console.warn(`[round] ${rows.length} rows not written: ${e instanceof Error ? e.message : "unknown"}`);
  }
}
