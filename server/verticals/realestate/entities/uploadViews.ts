/**
 * WHICH OF HIS UPLOADS BELONG TOGETHER, FROM WHAT IS INSIDE THEM, AS A VIEW OF HIS FILES (New feature 80; the old group_files,
 * rebuilt on the descriptions, 10-18). The realtor's own test, 10-01: group the uploads that relate to the same property,
 * client, transaction or deal, say for each link what in the documents made it, never from the file names, and change nothing.
 *
 * CLAUDE READS AND GROUPS; CODE CHECKS (query_records kind upload view groups, viewArgs groups/alone/fileIds). Before he sees
 * anything:
 *   - a file must be one of his uploads, named by its #id;
 *   - a tie names the words in THAT file that tie it; one with no words is dropped and said;
 *   - a group with fewer than two files whose ties hold is not shown as a group;
 *   - a file with no text in it (a scan) is placed by the words Claude passes for it, as it read them by sight in the same
 *     turn, and said as having no text; one placed nowhere is named as not read;
 *   - in a chat turn, every readable file placed must have been opened in it (a report whose rows are in his listings is
 *     known by its rows); one that was not is named, and nothing is grouped;
 *   - every upload in the set the answer left out is named, so nothing is skipped quietly.
 * The answer is written here from what held. Nothing is created or changed, and no model is called here.
 */
import { z } from "zod";
import type { ViewSpec } from "../../../records/types";
import { getBusinessDocumentList, getBusinessDocumentOf } from "../../../db";
import { isScan } from "../../../documentLimits";
import { filesOpenedThisTurn } from "../../../turnFiles";
import { couldNotRead } from "../../../notRead";

type Upload = { id: number; fileName: string; mimeType?: string | null; fileSize?: number | null; createdAt: Date | string; kept: number };

/** Said beside a scan placed by what was seen on it: the file holds no text of its own. */
const NO_TEXT = " (a scan with no text in the file; placed by what is seen on it)";

// parse-only: whitespace and line breaks
const text = (v: unknown, max = Number.MAX_SAFE_INTEGER): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const short = (s: string) => s;

const FILE_ID = z.number().int().positive();
const GROUPS_FORM = {
  groups: z.array(z.object({
    what: z.string().trim().min(1).max(160).describe("What ties them: the property, client, transaction or deal, in plain words."),
    files: z.array(z.object({
      fileId: FILE_ID.describe("The upload's #id."),
      words: z.array(z.string().trim().min(1)).min(1).describe("The exact words in THIS file that tie it, as the file has them (for a scan, as read by sight)."),
    }).strict()).min(1),
  }).strict()).optional().describe("Each group of two or more of his uploads, every file with its own words that tie it."),
  alone: z.array(z.object({ fileId: FILE_ID, why: z.string().trim().optional() }).strict()).optional().describe("Files read that belong with no other, each with why."),
  fileIds: z.array(FILE_ID).optional().describe("The uploads he asked about, by #id; absent: all of them."),
};

type Group = { what: string; files: Array<{ fileId: number; words: string[] }> };
type Checked = { what: string; files: Array<{ id: number; words: string[]; noText?: boolean }> };

/** The groups as they hold: a file must be his; a group keeps the files with words; under two is no group. Pure. */
function checkGroups(groups: Group[], his: (id: number) => boolean, nameOf: (id: number) => string, unreadable: Set<number>): { kept: Checked[]; dropped: string[]; looked: Set<number> } {
  const kept: Checked[] = [];
  const dropped: string[] = [];
  const looked = new Set<number>();
  for (const g of groups) {
    const what = text(g.what, 160) || "related";
    const files = new Map<number, string[]>();
    for (const f of g.files) {
      if (!his(f.fileId)) { dropped.push(`a file that is not one of your uploads was named for "${what}"`); continue; }
      looked.add(f.fileId);
      // The words Claude gives for the tie, as given (the owner, 10-05: nothing checks them against the file).
      const said = f.words.map((w) => text(w)).filter(Boolean);
      if (!said.length) { dropped.push(`no words from ${nameOf(f.fileId)} were given for "${what}"`); continue; }
      files.set(f.fileId, [...(files.get(f.fileId) ?? []), ...said]);
    }
    if (files.size >= 2) kept.push({ what, files: Array.from(files, ([id, words]) => ({ id, words, ...(unreadable.has(id) ? { noText: true } : {}) })) });
    else if (files.size === 1) dropped.push(`"${what}" holds only ${nameOf(files.keys().next().value!)} once its words were checked, so it is not shown as a group`);
  }
  return { kept, dropped, looked };
}

async function groups(businessId: number, args: Record<string, unknown>, tz: string): Promise<string> {
  let all: Upload[];
  try { all = (await getBusinessDocumentList(businessId)) as unknown as Upload[]; } catch { return "I could not read your uploads just now. Nothing was grouped; ask again in a moment."; }
  if (!all.length) return "You have no uploads on file. Drop the files into the conversation and ask again.";
  const byId = new Map(all.map((u) => [u.id, u]));
  // Two uploads with one name are told apart by the day each came.
  const dup = new Set(all.filter((u) => all.some((o) => o.id !== u.id && o.fileName === u.fileName)).map((u) => u.id));
  const nameOf = (id: number) => {
    const u = byId.get(id);
    if (!u) return "a file";
    return dup.has(id) ? `${u.fileName} (uploaded ${new Date(u.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz })})` : u.fileName;
  };
  const unreadable = new Set(all.filter((u) => u.kept < 20 || isScan(u.fileName, u.mimeType, u.kept, u.fileSize ?? null)).map((u) => u.id));
  // The set he asked about: the uploads named, or every one.
  const named = ((args.fileIds as number[] | undefined) ?? []).filter((n) => byId.has(n));
  const set = named.length ? named : all.map((u) => u.id);
  const given = (args.groups as Group[] | undefined) ?? [];
  const aloneGiven = (args.alone as Array<{ fileId: number; why?: string }> | undefined) ?? [];
  const wanted = new Set<number>(given.flatMap((g) => g.files.map((f) => f.fileId)).filter((id) => byId.has(id)));
  // READ IN THIS TURN, OR NOT GROUPED (t5a, 10-05). Outside a turn (the MCP door) nothing is known of it.
  const openedNow = filesOpenedThisTurn();
  if (openedNow) {
    const placed = new Set(wanted);
    for (const a of aloneGiven) if (byId.has(a.fileId)) placed.add(a.fileId);
    const notOpened = Array.from(placed).filter((id) => !openedNow.has(id) && !unreadable.has(id));
    // A REPORT READ INTO HIS LISTINGS IS KNOWN BY ITS ROWS, NOT BY OPENING ITS PDF (a tester's live turns, 10-08).
    let known = new Set<number>();
    if (notOpened.length) {
      try { known = new Set((await (await import("../reportRows")).filesInListings(businessId, notOpened))?.ids ?? []); } catch (e) {
        console.error(`[upload groups] biz=${businessId}: which reports are in his listings could not be read: ${(e as Error)?.message}`);
        return couldNotRead("which of these reports are already in your listings");
      }
    }
    const unopened = notOpened.filter((id) => !known.has(id));
    if (unopened.length) {
      return `Not run: nothing was grouped, because ${unopened.length === 1 ? "this file was" : "these files were"} not opened in this turn: ${unopened.map((id) => `${nameOf(id)} (file #${id})`).join("; ")}. `
        + "Open every one with read_file (or open_files) in one round, then ask for the groups again with the words each file holds.";
    }
  }
  // A failed read stops here: a file's words are never checked as if it had none.
  for (const id of Array.from(wanted)) {
    try { await getBusinessDocumentOf(businessId, id); } catch (e) {
      console.error(`[upload groups] biz=${businessId}: file ${id} could not be read: ${(e as Error)?.message}`);
      return couldNotRead(nameOf(id));
    }
  }
  const { kept, dropped, looked } = checkGroups(given, (id) => byId.has(id), nameOf, unreadable);
  const alone: Array<{ id: number; why: string }> = [];
  for (const a of aloneGiven) {
    if (!byId.has(a.fileId)) continue;
    looked.add(a.fileId);
    if (kept.some((g) => g.files.some((f) => f.id === a.fileId))) continue;
    alone.push({ id: a.fileId, why: text(a.why) });
  }
  const grouped = new Set(kept.flatMap((g) => g.files.map((f) => f.id)));
  const isPlaced = (id: number) => grouped.has(id) || alone.some((a) => a.id === id);
  const notRead = set.filter((id) => unreadable.has(id) && !isPlaced(id));
  const notLooked = set.filter((id) => !looked.has(id) && !unreadable.has(id));
  const loose = set.filter((id) => looked.has(id) && !grouped.has(id) && !alone.some((a) => a.id === id) && !unreadable.has(id));
  if (!kept.length && !alone.length) {
    return [
      "Nothing was grouped: no group had two or more of your uploads, each with the words that tie it.",
      ...(dropped.length ? ["What did not hold:", ...dropped.map((d) => `- ${d}`)] : []),
      "Open the files with the file reader and give, for each file in a group, the exact words in it that tie it.",
    ].join("\n");
  }
  const lines: string[] = [`**${kept.length} group${kept.length === 1 ? "" : "s"} of your uploads, from what is inside them** (${set.length} file${set.length === 1 ? "" : "s"} in the set; nothing was changed):`];
  kept.forEach((g, i) => {
    lines.push("", `**${i + 1}. ${g.what}** (${g.files.length} files)`);
    for (const f of g.files) lines.push(`- ${nameOf(f.id)}${f.noText ? NO_TEXT : ""}: ${f.words.map((w) => `"${short(w)}"`).join("; ")}`);
  });
  if (alone.length) lines.push("", "**Stand alone:**", ...alone.map((a) => `- ${nameOf(a.id)}${unreadable.has(a.id) ? NO_TEXT : ""}${a.why ? `: ${a.why}` : ""}`));
  if (loose.length) lines.push("", "**Not shown to belong anywhere**:", ...loose.map((id) => `- ${nameOf(id)}`));
  if (notRead.length) lines.push("", "**Could not be read** (no text in the file, likely a scan):", ...notRead.map((id) => `- ${nameOf(id)}`));
  if (notLooked.length) {
    lines.push("", `**Not looked at in this answer** (${notLooked.length}):`, ...notLooked.map((id) => `- ${nameOf(id)}`),
      "Ask again for these and they are read and placed.");
  }
  if (dropped.length) lines.push("", "**Left out:**", ...dropped.map((d) => `- ${d}`));
  return lines.join("\n");
}

export const UPLOAD_VIEWS: Record<string, ViewSpec> = {
  groups: {
    one: false, form: GROUPS_FORM,
    describe: "which of his uploads belong together, from what is inside them: open the files first, then pass groups (each file with its own words that tie it) and alone; nothing is changed",
    example: { say: "group the documents I uploaded by what is inside them", args: { groups: [{ what: "1400 Harlan St", files: [{ fileId: 301, words: ["1400 Harlan Street"] }, { fileId: 305, words: ["Premises: 1400 Harrison"] }] }] } },
    run: async (biz, _row, args, ctx) => ({ text: await groups(biz, args, ctx.tz) }),
  },
};
