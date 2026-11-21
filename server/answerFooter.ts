/**
 * THE ONE FOOTER UNDER AN ANSWER (FIX3, the owner 10-31: "one footer function for every answer path (query answers, uploads, surveys,
 * documents); it names only the file(s) the answer's rows came from"; core check T6). Every line that says which files an answer rests on,
 * or that a file he sent is kept, is made here and nowhere else (scripts/check-footer-class-1031.ts fails any other):
 *  - query answers (answers.ts query_sql): the files its rows came from, by their typed #ids (filesOfDocuments);
 *  - uploads (routers.ts finishTurn): each file he sent, read back from its stored row, kept in Knowledge or filed in the Library;
 *  - surveys and the survey document (surveyWork.ts, rendered by render.ts): the files its rows came from, said for the client;
 *  - the shortlist (searchOps.ts op shortlist): the files its rows were read from, and what no report on file covers.
 * A file is named only when a row of the answer came from it: none given, no file is named (never every report on file). What no report
 * covers is typed (towns, a size) and said as it is; it names no file. Pure, but for the one read of file names by #id.
 */
import { sql } from "drizzle-orm";
import { getDb } from "./db";

export type AnswerFooter = {
  /** The files the answer's rows came from, by stored name: "From your file a.xlsx." */
  from?: string[];
  /** The files he sent with his message, read back from their stored rows: "Kept in Knowledge: ..." / "Filed in your Library: ...". */
  sent?: Array<{ fileName: string; onKnowledgeShelf?: boolean | null }>;
  /** The pictures he sent that are kept in Knowledge, by count. */
  pictures?: number;
  /** The client reads it (a survey, a brief): "the market report", never "your file". */
  forClient?: boolean;
  /** What the search asks that no report covers (typed): towns no report on file covers, and a size no report it rests on lists. */
  notCovered?: { towns: string[]; size: string | null };
};

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const once = (xs: string[]) => Array.from(new Set(xs.map((n) => n.trim()).filter(Boolean)));

/** The footer, one line per part, in this order: where the rows came from, what is not covered, what he sent is kept. "" when none. Pure. */
export function answerFooter(f: AnswerFooter): string {
  const lines: string[] = [];
  const from = once(f.from ?? []);
  if (from.length) lines.push(`From ${f.forClient ? "the market report" : "your file"}${from.length === 1 ? "" : "s"} ${and(from)}.`);
  const towns = once(f.notCovered?.towns ?? []), size = f.notCovered?.size ?? null;
  if (!f.forClient && (towns.length || size)) {
    const fresh = [...towns, ...(size ? [size] : [])];
    lines.push([towns.length ? `No report on file covers ${and(towns)}.` : "", size ? `No report it rests on lists spaces of ${size}.` : "", `Ask for a fresh export of ${fresh.join(", ")}.`].filter(Boolean).join(" "));
  }
  const sent = f.sent ?? [];
  // A document only sent with his words is filed in the Library, in Knowledge only on his word (the owner, 10-23, D8; upload.ts ON_KNOWLEDGE_SHELF).
  const kept = [...once(sent.filter((d) => d.onKnowledgeShelf !== false).map((d) => d.fileName)), ...(f.pictures ? [`${f.pictures} ${f.pictures === 1 ? "picture" : "pictures"}`] : [])];
  const filed = once(sent.filter((d) => d.onKnowledgeShelf === false).map((d) => d.fileName));
  const keptSaid = [kept.length ? `Kept in Knowledge: ${and(kept)}.` : "", filed.length ? `Filed in your Library: ${and(filed)}.` : ""].filter(Boolean).join(" ");
  if (keptSaid) lines.push(keptSaid);
  return lines.join("\n");
}

/** The stored names of his uploads by their typed #ids (not taken off), in #id order: what an answer's rows came from. */
export async function filesOfDocuments(businessId: number, documentIds: number[]): Promise<string[]> {
  if (!documentIds.length) return [];
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  const rows = (await d.execute(sql`SELECT "fileName" FROM "businessDocuments" WHERE "businessId" = ${businessId} AND id IN (${sql.join(documentIds.map((id) => sql`${id}`), sql`, `)}) AND "removedAt" IS NULL ORDER BY id`)) as unknown as Array<{ fileName: string | null }>;
  return rows.map((r) => r.fileName ?? "");
}
