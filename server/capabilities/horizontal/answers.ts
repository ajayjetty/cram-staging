/**
 * QUERY_SQL, THE TOOL (UPLOAD-PLAN phase 5, the owner's approval 10-22): one SELECT of Claude's own over his views, run by
 * server/answers/querySql.ts as a read-only role behind the account wall, 5 s and 500 rows at most. query_records stays as it is;
 * for a structured question Claude may use either. Searching files by meaning (search_files) stays for free text.
 * A job of its area (server/router/jobs.ts TOOL_AREA); its views are the schema sheet in the instructions (answers/sheet.ts), a
 * trade's own views from its module (answerSheets).
 */
import { z } from "zod";
import { defineCapability, type Capability } from "../define";
import { SHEET_HEADING } from "../../answers/sheet";
import { QUERY_SQL, type SqlAnswer } from "../../answers/querySql";
import { forClaude } from "../../whichOne";

type Rows = Extract<SqlAnswer, { rows: unknown }>;
/**
 * A PAGE BY ROWS, NEVER BY CHARACTERS (the owner's rule 1, the desk 10-31): the rows of the query's page (ROW_LIMIT) come whole with their
 * sources; when more are on file, the offset the next rows start at is given, and the same SQL with that offset reads them. Pure.
 */
export function sqlPage(out: Rows): string {
  if (!out.more) return JSON.stringify(out);
  const next = out.offset + out.rows.length;
  return `${JSON.stringify({ ...out, nextOffset: next })}\n\n${forClaude(`these are rows ${out.offset + 1} to ${next} of ${out.total}; the rest are on file: call query_sql again with the same sql and offset ${next} for the next rows (an ORDER BY keeps the pages in one order).`)}`;
}

const QUERY_SQL_CAPABILITY = defineCapability({
  name: QUERY_SQL,
  label: "Looking it up in your records",
  module: "horizontal", crew: "jett", agent: "system",
  catalog: "Use when the owner asks a structured question of his records (which suites, how many, totals, ranges, comparisons) that one SQL SELECT over his views answers.",
  input: {
    sql: z.string().min(1),
    offset: z.number().int().min(0).optional(),
  },
  tier: "record",
  reads: "his records", insideOnly: true,
  why: "Reading changes nothing",
  run: async (ctx, input) => {
    const { execQuerySql } = await import("../../answers/querySql");
    const out = await execQuerySql(ctx.biz.id, String(input.sql ?? ""), Number(input.offset ?? 0));
    if ("refused" in out) return { refused: `The query was turned back, nothing ran: ${out.refused.join("; ")}.` };
    if ("failed" in out) return { refused: `The query did not run: ${out.failed}.` };
    // WHAT THE ANSWER RESTS ON (plan item b; B4): the files the rows came from (their sources, and a document_id column the query itself
    // returned), by typed #ids, named in the one footer (answerFooter.ts, FIX3), for every business.
    const docIds = Array.from(new Set([
      ...out.sources.map((s) => s.documentId),
      ...(out.columns.indexOf("document_id") >= 0 ? out.rows.map((r) => Number((r as Record<string, unknown>).document_id)) : []),
    ].filter((n): n is number => Number.isInteger(n) && (n as number) > 0)));
    const { answerFooter, filesOfDocuments } = await import("../../answerFooter");
    const basedOn = answerFooter({ from: await filesOfDocuments(ctx.biz.id, docIds) }) || null;
    // THE ROWS ARE PRINTED BY CODE UNDER THE REPLY (plan 11-03, 2.3; querySql.ts printSqlRows): the rows stay the data.
    await (await import("../../answers/querySql")).printSqlRows(out);
    // With cost-1028's paging (sqlPage): the line rides on the page given, whole or the first rows that fit.
    return sqlPage(basedOn ? { ...out, basedOn, basedOnIs: "the files these rows came from, by name" } as typeof out : out);
  },
});

export const ANSWER_CAPABILITIES: Capability[] = [QUERY_SQL_CAPABILITY];
