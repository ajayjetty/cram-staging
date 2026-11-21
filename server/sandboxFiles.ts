/**
 * HIS FILES, OPENED BY CLAUDE IN ITS CODE SANDBOX (the sandbox file tool, 10-04, the owner's call).
 *
 * A question about an uploaded file is answered the way ChatGPT and Claude answer one: Claude runs
 * code over the real file (Python it writes for the file) in Anthropic's sandbox, which
 * has no internet, and reads only what its code prints. Our own readers stay underneath for filling
 * his records.
 *
 * Each upload goes to Claude's Files API once: its original bytes from our storage (never its text in
 * its place), set to expire
 * after 90 days, so his files are not kept there for good. Its id is kept as a row of sandboxFiles under one record of
 * kind "sandbox" per business (private by its kind: in no list of tasks, server/taskRecord.ts PRIVATE_RECORD_KINDS), and sent
 * again once it has expired. File ids are only ever ours: Claude names his files by our upload ids,
 * and code maps those to the business's own.
 *
 * What Claude is handed per file:
 *   container_upload   in the sandbox, to open with code: every spreadsheet, CSV, Word file, text,
 *                      and a PDF with text in it
 *   file_document      a scan (a PDF with almost no text), which Claude reads by sight, AND the same file in the
 *                      sandbox too (the realtor's brochure, 10-11: the photos in a scan could not be placed by code)
 */
import { noteFileOpened } from "./turnFiles";
import type { SandboxFileContent } from "./_core/llm";
import { claudeClientOptions, claudeKey } from "./_core/claudeClient";
import { and, desc, eq, isNull, max, sql } from "drizzle-orm";
import { sandboxFiles, tasks } from "../drizzle/schema";
import { getBusinessDocumentOf, getDb, getTasksOfKind } from "./db";
import { createTask } from "./taskStore";
import { inOneTransaction } from "./tenant";
import { isScan } from "./documentLimits";
import { backgroundWriteFailed, optionalRead } from "./notRead";

export const SANDBOX_PREFIX = "Sandbox files";
/** Ninety days, the longest the Files API keeps a file it was told to expire. */
export const EXPIRES_SECONDS = 7_776_000;
/** A file kept less than a day longer than this is sent again rather than risk it expiring mid-turn. */
const MARGIN_MS = 24 * 3600_000;

/**
 * One file of his in the sandbox: which of his it is (an upload or a photo, by its #id), the provider's file id, when it
 * expires, and the name it was sent under when that is not his own. Kept as a row of sandboxFiles (step 6, 10-19).
 */
type Kept = { kind: "upload" | "photo"; ref: number; fileId: string; expiresAt: number; name?: string };
/** The in-memory key of a file of his: an upload by its id, a photo as "photo <id>", so the two never cross. Pure. */
const keyOf = (kind: Kept["kind"], ref: number): string => (kind === "photo" ? `photo ${ref}` : String(ref));
export type Uploader = (file: { bytes: Buffer; name: string; mimeType: string }) => Promise<{ id: string; expiresAt: number }>;

let uploader: Uploader | null = null;

/**
 * A FILE CLAUDE'S CODE WROTE IN ITS SANDBOX, BACK ON OUR SERVER (10-07; tried live once, on the owner's
 * yes: scripts/sandbox-file-back-check.ts). A file left in the command's output folder ($OUTPUT_DIR)
 * comes back as a file id on that command's result; the Files API hands over its name and its bytes.
 */
export type Downloader = (fileId: string) => Promise<{ name: string; text: string; /** The file as it is, for one that is not text (a PDF). */ bytes?: Buffer }>;
let downloader: Downloader | null = null;
export async function downloadSandboxFile(fileId: string): Promise<{ name: string; text: string; bytes?: Buffer }> {
  if (downloader) return downloader(fileId);
  const { default: Sdk } = await import("@anthropic-ai/sdk");
  const files = new Sdk(claudeClientOptions(claudeKey())).beta.files;
  const meta = (await files.retrieveMetadata(fileId)) as { filename?: string };
  const got = await files.download(fileId);
  // The bytes as they are, and the same read as text (the report reader's files are text): a PDF needs the bytes (10-11).
  const bytes = Buffer.from(await got.arrayBuffer());
  return { name: String(meta.filename ?? ""), text: bytes.toString("utf8"), bytes };
}

/** The name a file Claude's code wrote was left under, from its metadata only (no bytes): for a caller that keeps one name's file (L102b). */
export async function sandboxFileName(fileId: string): Promise<string> {
  if (downloader) return (await downloader(fileId)).name;
  const { default: Sdk } = await import("@anthropic-ai/sdk");
  const meta = (await new Sdk(claudeClientOptions(claudeKey())).beta.files.retrieveMetadata(fileId)) as { filename?: string };
  return String(meta.filename ?? "");
}

/** The ids of the files Claude's code left in its output folder, from a reply's own blocks, in the order written. Pure. */
export function fileIdsWritten(content: unknown): string[] {
  const ids: string[] = [];
  for (const b of Array.isArray(content) ? (content as Array<{ type?: string; content?: { content?: Array<{ file_id?: unknown }> } }>) : []) {
    if (!String(b?.type ?? "").endsWith("code_execution_tool_result")) continue;
    for (const f of Array.isArray(b.content?.content) ? b.content!.content! : []) if (typeof f?.file_id === "string" && f.file_id) ids.push(f.file_id);
  }
  return ids;
}

const MIME: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  csv: "text/csv", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain", md: "text/markdown", json: "application/json", xml: "application/xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
};
const extOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();

/**
 * THE NAME A FILE GOES TO THE FILES API UNDER (the realtor's "Corvane-10:4.pdf", 10-06: every
 * upload of it was refused, 400 "filename: includes a forbidden character", and its read kept 0).
 * parse-only: a character-set rule on a file name's format, never a reading of what it means. Every
 * character outside letters, digits, space, dot, dash, underscore and parentheses becomes "-", the
 * extension kept. Our records keep his own name everywhere; only the copy sent is named this. Pure.
 */
export function safeFileName(name: string): string {
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1] ?? "";
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  const safe = base.replace(/[^A-Za-z0-9 ._()-]/g, "-").replace(/^[\s.]+|\s+$/g, "").slice(0, 200) || "file"; // parse-only: whitespace tidy
  return ext ? `${safe}.${ext}` : safe;
}
/**
 * WHERE A FILE OF HIS IS IN THE SANDBOX, AS ITS PATH (the speed work, 10-26: told only "in your sandbox as LOI Template.docx", Claude's
 * code ran `find /` over the sandbox's whole disk for it, 47 s and 37 s of two turns). A file put in by its id lands in a folder of its
 * own under /files/input (every live run so far: /files/input/<16 hex>/<its name>); the folder's name is the provider's, so the path is
 * given with that one folder as a wildcard, which the shell opens at once. Pure.
 */
export const SANDBOX_INPUT = "/files/input";
export const sandboxPathOf = (name: string): string => `${SANDBOX_INPUT}/*/${name}`;
/** How a file in the sandbox is named to Claude: its path, to open as it is, never searched for. Pure. */
export const inSandboxSaid = (name: string): string =>
  `in your sandbox at ${sandboxPathOf(name)} (the * is its one folder: in Python glob.glob(${JSON.stringify(sandboxPathOf(name))})[0], in the shell ${SANDBOX_INPUT}/*/${JSON.stringify(name)}; never search the disk for it)`;

/** What his file is called in the sandbox: the name it was sent under (his own, for one sent before names were made safe). Pure. */
export const sandboxNameOf = (fileName: string, kept?: { name?: string }): string => (kept ? kept.name ?? fileName : safeFileName(fileName));

/** The Files API upload the product uses (for the live check, scripts/sandbox-live-check.ts). */
export async function filesApiUploader(): Promise<Uploader> { return filesApi(); }

async function filesApi(): Promise<Uploader> {
  if (uploader) return uploader;
  const { default: Sdk, toFile } = await import("@anthropic-ai/sdk");
  const files = new Sdk(claudeClientOptions(claudeKey())).files;
  return async ({ bytes, name, mimeType }) => {
    const f = await files.upload({ file: await toFile(bytes, name, { type: mimeType }), expires_in_seconds: EXPIRES_SECONDS });
    const at = (f as { expires_at?: string | null }).expires_at;
    return { id: f.id, expiresAt: at ? Date.parse(at) : Date.now() + EXPIRES_SECONDS * 1000 };
  };
}


/**
 * Every file id kept for the account. EVERY ROW IS READ TOGETHER, the newest winning for a file that is in more than
 * one (Bug 703, as case 124's "Listing columns"): two rows could be made by two opens at the same moment, and only
 * the newest was read, so a file whose id sat in the older row was sent to the Files API again. Nothing stored is
 * merged or removed; the read takes them together.
 */
async function keptIds(businessId: number): Promise<Record<string, Kept>> {
  // A cache of ids already sent: unread, a file is sent to the sandbox again, nothing is lost.
  const rows = (await getTasksOfKind(businessId, "sandbox").catch((e) => optionalRead("the sandbox file ids already kept", e))) ?? [];
  const kept: Record<string, Kept> = {};
  if (!rows.length) return kept;
  // Through the file row's own store (2.10 B, tasks), in their order.
  const { rowsOf } = await import("./entities/store");
  const { SANDBOX_FILE } = await import("./entities/horizontal/task");
  const files = ((await rowsOf<typeof sandboxFiles.$inferSelect>(SANDBOX_FILE, businessId, { taskId: rows.map((r) => r.id) })
    .catch((e) => optionalRead("the sandbox file ids already kept", e))) ?? []).sort((a, b) => a.position - b.position);
  // Oldest row first, so a newer row's id for the same file takes its place.
  for (const r of [...rows].reverse()) {
    for (const f of files) {
      if (f.taskId !== r.id || (f.fileKind !== "upload" && f.fileKind !== "photo")) continue;
      kept[keyOf(f.fileKind, f.fileRef)] = { kind: f.fileKind, ref: f.fileRef, fileId: f.providerFileId, expiresAt: f.expiresAt.getTime(), ...(f.sentAs ? { name: f.sentAs } : {}) };
    }
  }
  return kept;
}

/** One store at a time for an account, inside this process: each waits for the one before it. */
const storing = new Map<number, Promise<unknown>>();

/**
 * Adds the ids just sent to the account's row. Throws the database's own error.
 *
 * FOUND OR ADDED, AND WRITTEN, IN ONE STEP UNDER ONE LOCK FOR THE ACCOUNT (Bug 703, the desk, 10-10; the test lane's
 * flows showed a second "Sandbox files" row once, under load). The row was looked for and, when none was found,
 * added, in two steps: two opens at the same moment on an account with no row each added one. And each open rewrote
 * the WHOLE row from what it had read, so two at the same moment could lose one file's id. Now two stores take
 * turns: inside this process each waits for the one before it, and in the database the step runs in one transaction
 * holding a lock of the account's own, so another process waits too. Only the ids this open sent are added; with a
 * row already there it is the NEWEST that is written; an older row an account may hold is left exactly as it is.
 * The uploads themselves are made before, outside the lock.
 */
async function storeKeptIds(businessId: number, sent: Record<string, Kept>): Promise<void> {
  const before = storing.get(businessId) ?? Promise.resolve();
  const mine = before.catch((e) => backgroundWriteFailed("the store before this one of the sandbox file ids", e)).then(() => storeInOneStep(businessId, sent));
  storing.set(businessId, mine);
  try { await mine; } finally { if (storing.get(businessId) === mine) storing.delete(businessId); }
}

async function storeInOneStep(businessId: number, sent: Record<string, Kept>): Promise<void> {
  // One transaction: every getDb() inside is it, and the task's store joins it.
  await inOneTransaction(businessId, async () => {
    const tx = await getDb();
    if (!tx) throw new Error("Database not available");
    // The account's own lock for this row, held to the end of the transaction (two numbers: ours, and the account).
    await tx.execute(sql`select pg_advisory_xact_lock(${SANDBOX_LOCK}, ${businessId})`);
    const [newest] = await tx.select({ id: tasks.id }).from(tasks)
      .where(and(eq(tasks.businessId, businessId), eq(tasks.recordKind, "sandbox"), isNull(tasks.removedAt))).orderBy(desc(tasks.createdAt)).limit(1);
    // The row the ids are kept under, made through the task's store when there is none; each id a row of sandboxFiles.
    const taskId = newest?.id ?? (await createTask(businessId, { title: SANDBOX_PREFIX, description: "Which of your files Claude's code sandbox has, so each is sent once.", status: "done", recordKind: "sandbox" })).id;
    // Its files through their own store (R3, 2.10 B): the last place read from its rows, each file put on its key.
    const { storeOf, rowsOf } = await import("./entities/store");
    const { SANDBOX_FILE } = await import("./entities/horizontal/task");
    const onFile = await rowsOf<{ position: number }>(SANDBOX_FILE, businessId, { taskId });
    let position = onFile.reduce((m, r) => Math.max(m, r.position + 1), 0);
    const store = storeOf(SANDBOX_FILE);
    for (const k of Object.values(sent)) {
      const w = await store.put(businessId, { taskId, position, fileKind: k.kind, fileRef: k.ref, providerFileId: k.fileId, expiresAt: new Date(k.expiresAt).toISOString(), sentAs: k.name ?? null });
      if (!w.ok) throw new Error(`the sandbox's ${k.kind} #${k.ref} was not kept: ${w.refused}`);
      if ((w as { created?: boolean }).created) position++;
    }
  });
}

/** Our own number for the lock above; the account's id is the second. */
const SANDBOX_LOCK = 771_043;

/**
 * The Files API id of one upload of his, sent now when it never was or has expired. The file itself or
 * nothing: no text stands in for a file that is not stored (the owner, 10-05: nothing stands in). Throws
 * the storage's or the Files API's own error.
 */
async function fileIdOf(doc: { id: number; fileName: string; mimeType?: string | null; fileKey?: string | null }, kept: Record<string, Kept>): Promise<string> {
  const have = kept[keyOf("upload", doc.id)];
  if (have && have.expiresAt - Date.now() > MARGIN_MS) return have.fileId;
  if (!doc.fileKey) throw new Error("the file itself was never stored (only its text was kept when it came in)");
  const bytes = await import("./storage").then((m) => m.storageGetBytes(doc.fileKey!));
  if (!bytes) throw new Error(`the stored file could not be read from storage (${doc.fileKey})`);
  const mimeType = doc.mimeType || MIME[extOf(doc.fileName)] || "application/octet-stream";
  const sentAs = safeFileName(doc.fileName);
  const up = await (await filesApi())({ bytes, name: sentAs, mimeType });
  kept[keyOf("upload", doc.id)] = { kind: "upload", ref: doc.id, fileId: up.id, expiresAt: up.expiresAt, ...(sentAs !== doc.fileName ? { name: sentAs } : {}) };
  return up.id;
}

/**
 * Opens his uploads for Claude: each one his, sent once, handed over as the sandbox or a page to
 * read. Says by name what could not be opened. File ids never leave the server's own records.
 */
/**
 * HOW MANY FILES THE SANDBOX TAKES AT ONCE. The provider refuses a request that adds more ("Cannot add more than
 * 16 files to a session at once"): a tester's question across 27 files, 10-08, was refused whole and he was shown
 * the line for an outage. The limit is the provider's; the files past it are named to Claude with the way to read
 * them (their stored text, by read_file), never dropped without a word.
 */
export const SANDBOX_FILES_AT_ONCE = 16;

/**
 * THE PHOTOS HE SENT WITH A MESSAGE, IN THE SANDBOX TOO (the realtor's second try, 10-11 evening: eleven photos for a
 * brochure went to his library, only the first five were shown as pictures, and none could be opened by code). Each
 * photo is sent to the Files API once, from its stored bytes, and put in the sandbox by its id; its id is kept in the
 * same record as the uploads', as a photo's (sandboxFiles.fileKind), so a photo's id and an upload's never cross. Counted against what
 * the sandbox takes at once, after the files. A photo with no stored bytes is named, never stood in for.
 */
export async function openPhotosForSandbox(businessId: number, photos: Array<{ id: number; name: string | null; storageKey: string | null }>,
  room = SANDBOX_FILES_AT_ONCE,
): Promise<{ parts: SandboxFileContent[]; opened: string[]; notOpened: string[]; count: number }> {
  const had = await keptIds(businessId);
  const kept: Record<string, Kept> = { ...had };
  const parts: SandboxFileContent[] = [];
  const opened: string[] = [];
  const notOpened: string[] = [];
  let count = 0;
  for (const p of photos) {
    const label = p.name || `picture ${p.id}`;
    if (count >= Math.max(0, room)) { notOpened.push(`${label}: not put in the sandbox, which takes ${SANDBOX_FILES_AT_ONCE} files at once`); continue; }
    const key = keyOf("photo", p.id);
    let fileId: string;
    try {
      const have = kept[key];
      if (have && have.expiresAt - Date.now() > MARGIN_MS) fileId = have.fileId;
      else {
        if (!p.storageKey) throw new Error("the picture itself was never stored");
        const bytes = await import("./storage").then((m) => m.storageGetBytes(p.storageKey!));
        if (!bytes) throw new Error("the stored picture could not be read from storage");
        const { imageMime } = await import("./turnImages");
        const mimeType = imageMime(bytes) ?? MIME[extOf(label)] ?? "application/octet-stream";
        const ext = mimeType.startsWith("image/") ? `.${mimeType.slice(6).replace("jpeg", "jpg")}` : "";
        const sentAs = safeFileName(extOf(label) ? label : `${label}${ext}`);
        const up = await (await filesApi())({ bytes, name: sentAs, mimeType });
        kept[key] = { kind: "photo", ref: p.id, fileId: up.id, expiresAt: up.expiresAt, name: sentAs };
        fileId = up.id;
      }
    } catch (e) {
      const why = (e as Error)?.message ?? String(e);
      console.warn(`[sandbox] biz=${businessId} photo ${p.id} could not be put in the sandbox: ${why}`);
      notOpened.push(`${label} (it could not be put in the sandbox. The error: ${why})`);
      continue;
    }
    parts.push({ type: "container_upload", file_id: fileId, name: label });
    count += 1;
    opened.push(`${label} (${inSandboxSaid(kept[key]?.name ?? label)})`);
  }
  const sent = Object.fromEntries(Object.entries(kept).filter(([id, k]) => had[id] !== k));
  if (Object.keys(sent).length) await storeKeptIds(businessId, sent).catch((e) => backgroundWriteFailed("keeping the sandbox file ids", e));
  return { parts, opened, notOpened, count };
}

export async function openForSandbox(businessId: number, uploadIds: number[],
  /** How many more files this turn's sandbox can take (SANDBOX_FILES_AT_ONCE less what the turn has put in it). */ room = SANDBOX_FILES_AT_ONCE,
): Promise<{ parts: SandboxFileContent[]; opened: string[]; notOpened: string[]; /** The ids left out for want of room, for the caller's own note. */ noRoom: number[]; /** How many files were opened, each once (a scan is two parts). */ count: number }> {
  const had = await keptIds(businessId);
  const kept: Record<string, Kept> = { ...had };
  const parts: SandboxFileContent[] = [];
  const opened: string[] = [];
  const notOpened: string[] = [];
  const noRoom: number[] = [];
  let count = 0;
  // Every file he sent (the owner, 10-05), as far as the sandbox takes at once; the rest are named with how to read them.
  for (const id of Array.from(new Set(uploadIds))) {
    if (count >= Math.max(0, room)) { noRoom.push(id); continue; }
    let doc: { id: number; fileName: string; label?: string | null; mimeType?: string | null; fileKey?: string | null; fileSize?: number | null; extractedText?: string | null } | undefined;
    try { doc = (await getBusinessDocumentOf(businessId, id)) as typeof doc; }
    catch (e) {
      console.warn(`[sandbox] biz=${businessId} upload ${id} could not be read: ${(e as Error)?.message}`);
      notOpened.push(`upload #${id} (it could not be read just now; it may well be his, never say it is not)`);
      continue;
    }
    if (!doc) { notOpened.push(`upload #${id} (not one of his files)`); continue; }
    const name = doc.label || doc.fileName;
    const scan = extOf(doc.fileName) === "pdf" && isScan(doc.fileName, doc.mimeType, (doc.extractedText ?? "").trim().length, doc.fileSize == null ? null : Number(doc.fileSize));
    let fileId: string;
    try { fileId = await fileIdOf(doc, kept); }
    catch (e) {
      const why = (e as Error)?.message ?? String(e);
      console.warn(`[sandbox] biz=${businessId} upload ${id} could not be opened: ${why}`);
      notOpened.push(`${name} (it could not be opened. The error: ${why})`);
      continue;
    }
    // A SCAN GOES BOTH WAYS WITH THE ONE ID (the realtor's turn, 10-11: a brochure from a scanned PDF of photos; the scan was
    // only shown as pages, so code could not pull its photos out). Shown as pages to read, and in the sandbox for code; one
    // file, counted once against what the sandbox takes at once. Nothing new is uploaded or stored.
    const inBox = sandboxNameOf(doc.fileName, kept[keyOf("upload", doc.id)]);
    if (scan) parts.push({ type: "file_document", file_id: fileId, name });
    parts.push({ type: "container_upload", file_id: fileId, name });
    count += 1;
    opened.push(scan ? `${name} (a scan: shown to you as pages to read, and ${inSandboxSaid(inBox)})` : `${name} (${inSandboxSaid(inBox)})`);
    noteFileOpened(doc.id);
  }
  // The ids are kept whatever happened to the others: a file sent is never sent again for nothing.
  const sent = Object.fromEntries(Object.entries(kept).filter(([id, k]) => had[id] !== k));
  if (Object.keys(sent).length) await storeKeptIds(businessId, sent).catch((e) => backgroundWriteFailed("keeping the sandbox file ids", e));
  if (noRoom.length) {
    const names = await Promise.all(noRoom.map(async (id) => {
      let d: { fileName?: string; label?: string | null } | undefined;
      try { d = (await getBusinessDocumentOf(businessId, id)) as typeof d; }
      catch (e) { console.warn(`[sandbox] biz=${businessId} upload ${id}'s name could not be read: ${(e as Error)?.message}`); return `a file whose name could not be read just now (fileId ${id})`; }
      return `${d?.label || d?.fileName || "a file"} (fileId ${id})`;
    }));
    notOpened.push(`${names.join("; ")}: not put in the sandbox, which takes ${SANDBOX_FILES_AT_ONCE} files at once. Read ${noRoom.length === 1 ? "its" : "their"} stored text with read_file and the fileId, in the same round: that is the way to read across many files`);
    console.warn(`[sandbox] biz=${businessId} ${noRoom.length} file(s) left out of the sandbox: it takes ${SANDBOX_FILES_AT_ONCE} at once`);
  }
  return { parts, opened, notOpened, noRoom, count };
}
