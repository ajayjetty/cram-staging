/**
 * READ A REDLINED LETTER OR LEASE (Improvement 57).
 *
 * The other side sends the letter or the lease back as a Word file with tracked changes. Its
 * changes are read from the file's own markup when it is uploaded (server/redline.ts) and kept with
 * its text. This tool lists them beside the deal's terms; Claude says which change moves which
 * term, in the change's own added words; each is checked against the file's changes and the ones
 * that hold go on as that side's round, through the round's own door, so every rule a round
 * keeps (a lost deal, a signed deal, the same round twice) holds for a redline too. A change that
 * moves no term is left in the file and said.
 *
 *   read_redline {fileId, dealId}                     the changes, and the terms they are read against
 *   read_redline {fileId, dealId, terms:[{field,value}]}   their round, from the changes that say it
 */
import { resultLine } from "../../sendResult";
import { getBusinessDocumentOf } from "../../db";
import { roundWhose } from "./entities/vocabularies";
import { changeLine, changesFromText, trackedChanges, type TrackedChange } from "../../redline";
import { dealOfCall } from "./dealWork";
import { getDeal } from "./deals";
import { lastAgreed, latestVersion } from "./dealTerms";

type Biz = { id: number; name: string; timezone?: string | null };
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** The changes of an upload: from its stored text, else read again from the stored Word file. */
async function changesOf(businessId: number, doc: { fileName: string; extractedText?: string | null; fileKey?: string | null }): Promise<TrackedChange[]> {
  const kept = changesFromText(doc.extractedText ?? "");
  // parse-only: file extension or MIME type
  if (kept.length || !/\.docx$/i.test(doc.fileName) || !doc.fileKey) return kept;
  // Uploaded before its changes were kept: read once from the file itself.
  try {
    const { storageGetBytes } = await import("../../storage");
    return trackedChanges(await storageGetBytes(doc.fileKey));
  } catch (e) {
    console.warn(`[redline] biz=${businessId} ${doc.fileName}: the stored file could not be read for its changes: ${(e as Error)?.message}`);
    return [];
  }
}

const termsLine = (t: Record<string, unknown> | null | undefined) =>
  Object.entries(t ?? {}).filter(([, v]) => str(v)).map(([k, v]) => `${k} ${str(v)}`).join("; ") || "none on file";

export async function execReadRedline(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  // parse-only: an id as typed (#12) read as a number
  const fileId = Number(str(args.fileId).replace(/^\D+/, ""));
  if (!Number.isInteger(fileId) || fileId <= 0) return "Which file is the redline? Pass its fileId from the list of uploads. Nothing was read.";
  const doc = (await getBusinessDocumentOf(biz.id, fileId)) as { fileName: string; extractedText?: string | null; fileKey?: string | null } | undefined;
  if (!doc) return `There is no upload #${fileId}. Nothing was read.`;
  const asked = Array.isArray(args.terms) ? (args.terms as Array<Record<string, unknown>>) : [];
  const ref = str(args.deal);
  const found = await dealOfCall(biz.id, ref || undefined, undefined, args.dealId as never, asked.length ? "write" : "read");
  if ("ask" in found) return found.ask;
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that deal on the record.";

  const changes = await changesOf(biz.id, doc);
  if (!changes.length) {
    return `${doc.fileName} has no tracked changes I can read: it was saved with its changes accepted, or it is not a Word file with changes. Nothing was recorded on ${deal.title}.\n\n${resultLine({ noTrackedChanges: { uploadId: fileId } }, [{ job: "read_redline", ids: { dealId: deal.id } }])}`;
  }
  const from = str(args.from).toLowerCase() === "us" ? "us" : "them";

  // The changes, read against the terms on file: Claude says which change moves which term.
  if (!asked.length) {
    const [latest, agreed] = await Promise.all([latestVersion(biz.id, deal.id, deal.kind), lastAgreed(biz.id, deal.id, deal.kind)]);
    const authors = Array.from(new Set(changes.map((c) => c.author).filter(Boolean)));
    return [
      `${doc.fileName} has ${changes.length} tracked change${changes.length === 1 ? "" : "s"}${authors.length ? `, by ${authors.join(" and ")}` : ""}, read from the file itself:`,
      ...changes.map(changeLine),
      "",
      `The terms on ${deal.title}: agreed, ${termsLine(agreed?.terms as never)}; latest, ${termsLine(latest?.terms as never)}.`,
      `Nothing is recorded yet.`,
      "",
      resultLine({ changes: changes.length, termsTake: { field: "<the term, by its key on a round of terms>", value: "<its new figure or words>", change: "<the change's number in the list>" } }, [{ job: "read_redline", ids: { dealId: deal.id } }]),
    ].join("\n");
  }

  // Their round, from the changes that say it: each value in one change's added words.
  const terms: Record<string, string> = {};
  const used = new Set<number>();
  const left: string[] = [];
  for (const t of asked) {
    const field = str(t.field);
    const value = str(t.value);
    if (!field || !value) continue;
    // Which change it comes from is Claude's typed number (the owner, 10-05: no value is looked for in the file's words).
    // parse-only: an id as typed (#12) read as a number
    const n = Number(String(t.change ?? "").replace(/^#/, "").trim());
    const c = changes.find((x) => x.n === n);
    if (!c) { left.push(`${field} "${value}": pass which change it comes from (change: its number in the list)`); continue; }
    terms[field] = value;
    used.add(c.n);
  }
  if (!Object.keys(terms).length) {
    return [`Nothing was recorded on ${deal.title}: no term named a change in ${doc.fileName}.`, ...left.map((l) => `- ${l}`)].join("\n");
  }
  const nums = Array.from(used).sort((a, b) => a - b);
  // Through the round's own door: its quote guard reads these words, the changes' own.
  const fromFile = `Their redline of ${doc.fileName} adds: ${changes.filter((c) => used.has(c.n)).map((c) => `"${c.added}"`).join("; ")}`;
  const { roundOnItsDoor } = await import("./entities/dealOps");
  const recorded = await roundOnItsDoor(biz.id, deal.id, terms, undefined, from === "them" ? "them" : "us",
    `From the tracked changes in ${doc.fileName}: change${nums.length === 1 ? "" : "s"} ${nums.join(", ")}.`, fromFile);
  const untouched = changes.filter((c) => !used.has(c.n)).map((c) => c.n);
  return [
    recorded,
    "",
    `Read from the tracked changes in ${doc.fileName}: change${nums.length === 1 ? "" : "s"} ${nums.join(", ")} went on as ${roundWhose(deal.kind, from)} round${from === "them" ? "" : " (your side)"}.${untouched.length ? ` Change${untouched.length === 1 ? "" : "s"} ${untouched.join(", ")} moved no term and ${untouched.length === 1 ? "stays" : "stay"} in the file.` : ""}`,
    ...(left.length ? ["Not recorded:", ...left.map((l) => `- ${l}`)] : []),
  ].join("\n");
}
