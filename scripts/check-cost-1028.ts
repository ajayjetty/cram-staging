/**
 * THE COST FIXES OF 10-27 (a user's turns 4 and 5 on a test account), KEPT IN THE BUILD. A build check ($0, no database, no model): fails
 * with what it found, then checks the pure rules on cases.
 *  A1 a list of rows comes back by rows, never cut by characters (the desk 10-31, the owner's rule 1): its whole page (its limit), the total
 *     and the offset of the next; both query tools take an offset, so every row stays reachable.
 *  A2 a read asked again in the turn is the read already made: whether a call ran is a typed mark the runner sets, never the answer's words
 *     (client search #1740's needs view says "Its last ranking could not be read just now" and was read three times a turn).
 *  B  an embeddings call that fails tells the team, once an hour for each kind of failure, never stopping the turn.
 * Not covered: an answer that is not a list of rows (a view, a file's text) is still read whole; why Claude reported failures no result
 * said (A3) waits for the turns' stored notes.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");

// A1 (check-rule change, the desk 10-31, the owner's rule 1: a page by rows, never by characters; T28's 7-row read was cut at 3 rows)
const { sqlPage } = await import("../server/capabilities/horizontal/answers");
const rows = Array.from({ length: 500 }, (_, i) => ({ suite_id: 1000 + i, text: "y".repeat(300) }));
const paged = sqlPage({ columns: ["suite_id", "text"], rows, rowCount: 500, more: true, offset: 0, total: 620, sources: rows.map((r) => ({ of: "suite" as const, id: r.suite_id, documentId: 1, document: "a.pdf", page: 1 })), ms: 1 });
const head = JSON.parse(paged.split("\n\n")[0]) as { rows: unknown[]; nextOffset: number; sources: unknown[]; more: boolean };
if (head.rows.length !== 500 || head.nextOffset !== 500 || head.sources.length !== 500 || !head.more || paged.indexOf("offset 500") < 0) fails.push("A1: a long SQL answer is not its whole page of rows, with their sources, and the offset of the next");
const whole = sqlPage({ columns: ["suite_id", "text"], rows: rows.slice(0, 120), rowCount: 120, more: false, offset: 0, total: 120, sources: [], ms: 1 });
if ((JSON.parse(whole) as { rows: unknown[] }).rows.length !== 120) fails.push("A1: an SQL answer within its page is cut");
const short = sqlPage({ columns: ["a"], rows: [{ a: 1 }], rowCount: 1, more: false, offset: 0, total: 1, sources: [], ms: 1 });
if (short !== JSON.stringify({ columns: ["a"], rows: [{ a: 1 }], rowCount: 1, more: false, offset: 0, total: 1, sources: [], ms: 1 })) fails.push("A1: a short SQL answer is changed");
const sqlRun = src("server/answers/querySql.ts"), qr = src("server/records/queryRecords.ts"), qt = src("server/records/queryTool.ts");
if (sqlRun.indexOf("OFFSET ${from} LIMIT ${ROW_LIMIT + 1}") < 0 || src("server/capabilities/horizontal/answers.ts").indexOf("offset: z.number().int().min(0).optional()") < 0) fails.push("A1: query_sql has no offset to read the next rows");
if (qr.indexOf("order by ${order} limit ${pageSize} offset ${start}") < 0 || qt.indexOf('offset: z.number().optional().describe("The row to start from, from 0') < 0) fails.push("A1: query_records has no offset to read the next rows");
if (qt.indexOf("rowsThatFit") >= 0 || qt.indexOf("out.nextOffset = from + out.rows.length;") < 0 || qt.indexOf("limit: PAGE, offset: ids.length,") < 0) fails.push("A1: a query_records page is cut by characters, gives no next offset, or its card misses records past the offset");
// A1, offset only (the desk 10-28): a page counted as (n-1) x limit skipped the rows a cut page before it did not show (36's listings: rows 21-50). With A3 (rel-cost1028b) the refusal is marked not done, as every refusal is; with 1em 4, refused whole (refusedCall).
if (/^\s*page\??:/m.test(qr.slice(qr.indexOf("export type QueryArgs"), qr.indexOf("export type QueryOut"))) || /\bpage: z\./.test(qt) || qt.indexOf('if (args && "page" in args) return { text: refusedCall(JSON.stringify({ refused: [') < 0 || qt.indexOf("out.page") >= 0) fails.push("A1: query_records still takes a page, or a page passed is read instead of turned back");
// A1, the card made once (the desk 10-28): each later page read every id of the kind again and rebuilt the whole card (a copy's walk of 36's
// listings over 7.5 h); a page past offset 0 is its own rows, and the card stays the first page's. The list remembered in memory
// (rememberList) is deleted by item 2.8: the list shown is kept with the conversation (shownListRows), never by this tool.
if (qt.indexOf("const more = out.offset > 0;") < 0 || qt.indexOf("!more && out.hasMore ? await allIds(businessId, typed, kinds, tz) : out.rows.map((r) => r.id)") < 0
  || qt.indexOf("rememberList(") >= 0 || qt.indexOf("if (ordered.length && !more) {") < 0 || qt.indexOf("out.hasMore || out.offset > 0 ? await allIds") >= 0) fails.push("A1: a later page reads every record again and rebuilds the card");

// A2
const loop = src("server/chatRouter.ts");
if (loop.indexOf("didNotRun(") >= 0 || loop.indexOf('!notRunCalls.has(String(call.id ?? ""))) ranThisTurn.set(key, rounds);') < 0) fails.push("A2: whether a call ran is read from its answer's words");
if ((loop.match(/, true\)/g) ?? []).length < 10 || loop.indexOf("say(forTheModel(out.text) + taste, !!step.refused);") < 0) fails.push("A2: a place that answers nothing ran does not mark the call as not run");

// B
const emb = src("server/retrieval/embeddings.ts");
if (emb.indexOf('await tellTeam(`embeddings:${kind}`, "Search by meaning failed",') < 0 || emb.indexOf("60 * 60_000);") < 0) fails.push("B: a failed embeddings call does not tell the team once an hour per kind");
// Muted (EMBEDDINGS_ALARM not on, the owner 10-28): a log line and return, nothing awaited; on: the send is never awaited.
if (emb.indexOf("function failureAlarm(kind: string, what: string): void {\n  if (!ENV.embeddingsAlarmOn) {") < 0 || emb.indexOf("    return;\n  }\n  void (async () => {\n    const { tellsLive }") < 0) fails.push("B: the embeddings alarm can hold up the turn, or is not muted unless EMBEDDINGS_ALARM is on");

if (fails.length) { console.error(`check-cost-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-cost-1028: long lists a page by rows, with the next offset; a repeat read is the read made; a failed embeddings call tells the team");
process.exit(0);
