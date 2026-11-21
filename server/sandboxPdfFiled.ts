/**
 * A PDF CLAUDE'S CODE WROTE IN A CHAT'S SANDBOX IS FILED IN HIS LIBRARY (the owner's word, 10-11, the quick path for the
 * realtor's brochure). A file Claude's code leaves in its output folder comes back to us as a file id (sandboxFiles.ts);
 * only the report reader ever read one back. A brochure Claude laid out in a chat's sandbox came back to nobody: no
 * Library row, nothing he could open. Now each PDF a turn's code wrote is kept privately and filed as a document, as a
 * packet already is (one PDF kept as bytes, served at /d/<slug>.pdf), and the turn carries the usual card: Open, Download
 * PDF. Any other file it wrote (a Word file, a sheet) is kept in his files as an upload is, by its #id, with a Download on
 * the card (account 43, 10-26: a Word form Claude's code made was "not filed", and Claude told him twice it was below the chat).
 * Nothing is sent to anyone; filing a document he can read needs no yes, as a drafted one needs none.
 *
 * A photo it wrote (jpg, png, webp, by its own bytes) is kept in his photo library as an upload is (the desk's go
 * 10-12), so his pages can use photos cut out of his own files at once.
 *
 * Shared code: every business. It names no trade.
 */
import { randomUUID } from "node:crypto";
import { ENV } from "./_core/env";
import { addTurnCard } from "./_core/turnPayload";
import { insertBusinessDocument, insertDeliverable, insertMediaAsset } from "./db";
import { downloadSandboxFile, fileIdsWritten, sandboxFileName } from "./sandboxFiles";
import { storagePut } from "./storage";
import type { ListCard, MediaCard } from "../shared/cards";
import { backgroundWriteFailed } from "./notRead";

/** A kept file's type by its ending, for its download (the upload route's own types). */
const MIME_OF: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv", txt: "text/plain", md: "text/markdown", json: "application/json", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The kind a filed PDF of Claude's own making is kept as (served like a packet, server/verticals/realestate/public.ts). */
export const MADE_PDF_KIND = "made_pdf";

/** A readable, unguessable last part of its address: "file-<its name>-<12 random hex>", within the column's 64. Format only. Pure. */
export function madePdfSlug(fileName: string): string {
  const random = randomUUID().replace(/-/g, "").slice(0, 12); // parse-only: UUID dashes
  // parse-only: a file's own name to the words of an address
  const words = fileName.toLowerCase().replace(/\.pdf$/, "").split(/[^a-z0-9]+/).filter(Boolean).join("-");
  const room = 64 - random.length - "file-".length - 1;
  const head = words.slice(0, Math.max(0, room)).replace(/-+$/, ""); // parse-only: file name dashes
  return `file-${head ? `${head}-` : ""}${random}`;
}

const absolute = (path: string): string => `${ENV.appUrl.replace(/\/+$/, "")}${path}`; // parse-only: URL syntax
const isPdf = (name: string, bytes: Buffer | undefined): boolean =>
  name.toLowerCase().endsWith(".pdf") && !!bytes && bytes.subarray(0, 5).toString("latin1") === "%PDF-";

/**
 * A photo by its own first bytes, never its name: a jpg, png or webp, with its type and ending. Pure.
 */
export function photoKind(bytes: Buffer | undefined): { mime: string; ext: string } | null {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}
/** At most this many photos a turn, each at most the upload's own limit (routers/library.ts MAX_PHOTO_MB). */
export const MAX_CODE_PHOTOS = 40;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** True for a reply of Claude's in which code ran (a code execution result among its blocks): only then can it have written a file. Pure. */
export function ranCode(content: unknown): boolean {
  return Array.isArray(content) && content.some((b) => String((b as { type?: unknown } | null)?.type ?? "").endsWith("code_execution_tool_result"));
}

/**
 * The PDFs this turn's code wrote, filed, and the card that says so. `replies`: the raw replies in which code ran. `dealId`: the one deal the turn worked on, when it
 * worked on exactly one; the document is filed under it. Never throws: a file that cannot be read or kept is said on the
 * card as not filed, and the turn's answer stands.
 */
export async function fileWrittenPdfs(businessId: number, replies: unknown[], dealId: number | null): Promise<{ filed: number; kept: number; notFiled: string[]; photos: number }> {
  const ids = Array.from(new Set(replies.flatMap((c) => fileIdsWritten(c))));
  if (!ids.length) return { filed: 0, kept: 0, notFiled: [], photos: 0 };
  // A file the code wrote again under the same name in this turn is one file, the last one written (the same form zipped twice was
  // listed twice, 10-26). Its name from its metadata only, so nothing is fetched twice.
  const lastOf = new Map<string, string>();
  for (const id of ids) lastOf.set(await sandboxFileName(id).catch(() => id), id);
  const once = new Set(lastOf.values());
  const rows: ListCard["rows"] = [];
  const links: NonNullable<ListCard["links"]> = [];
  const notFiled: string[] = [];
  let filed = 0;
  /** Files other than a PDF or a photo, kept in his files (uploads). */
  let kept = 0;
  // Photos it wrote, kept in his photo library as an upload is: pending, so the same
  // photo reader captions them, and marked "code", which every page and picker counts as his own.
  const photos: MediaCard["items"] = [];
  for (const id of ids) {
    if (!once.has(id)) continue;
    let got: { name: string; bytes?: Buffer };
    try { got = await downloadSandboxFile(id); } catch (e) {
      console.error(`[sandbox pdf] biz=${businessId}: a file the code wrote could not be fetched: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      notFiled.push("a file the work wrote (it could not be fetched just now)");
      continue;
    }
    const name = (got.name || "document.pdf").trim();
    const photo = photoKind(got.bytes);
    if (photo) {
      if (photos.length >= MAX_CODE_PHOTOS) { notFiled.push(`${name} (only ${MAX_CODE_PHOTOS} photos are kept at a time)`); continue; }
      if (got.bytes!.length > MAX_PHOTO_BYTES) { notFiled.push(`${name} (larger than 8 MB)`); continue; }
      try {
        // A photo taken out of one of his documents is stored private (the owner's yes, 10-25): a public copy only on public use.
        const stored = await (await import("./photoPublic")).storePrivate(`library/${businessId}/code-${Date.now()}-${photos.length}.${photo.ext}`, got.bytes!, photo.mime);
        const row = await insertMediaAsset({
          businessId, kind: "photo", url: stored.url, privateAt: stored.privateAt, storageKey: stored.key, mime: photo.mime, sizeBytes: got.bytes!.length,
          uploadedVia: "code", status: "pending",
        } as never);
        const id = (row as { id?: number } | undefined)?.id;
        photos.push({ url: stored.url, kind: "image", label: id ? `Photo #${id}` : name, alt: name });
      } catch (e) {
        console.error(`[sandbox photo] biz=${businessId}: ${name} could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        notFiled.push(`${name} (it could not be kept just now)`);
      }
      continue;
    }
    if (!isPdf(name, got.bytes)) {
      // KEPT IN HIS FILES AS AN UPLOAD IS (10-26): its bytes in the private documents bucket, its text read as an upload's is, so
      // he can download it and a turn can open it, or keep a form as his template, by its #id; made in his chat, it is filed as one sent
      // there is (uploadedVia chat: in the Library, on the Knowledge shelf only on his word). Nothing of it is imported or sent.
      if (!got.bytes?.length) { notFiled.push(`${name} (it was empty)`); continue; }
      try {
        const mimeType = MIME_OF[name.toLowerCase().split(".").pop() ?? ""] ?? "application/octet-stream"; // parse-only: file extension
        const text = await (await import("./documents")).extractDocumentTextAndPages(name, mimeType, got.bytes)
          .then((r) => r.text.replace(/\u0000/g, "")).catch(() => ""); // parse-only: NUL bytes Postgres cannot store
        const { key } = await storagePut(`docs/${businessId}/code-${Date.now()}-${name}`, got.bytes, mimeType, { bucket: ENV.supabaseDocsBucket });
        if (!key) throw new Error("no key back from the store");
        const doc = await insertBusinessDocument({
          businessId, fileName: name, mimeType, charCount: text.length, extractedText: text, fileKey: key, fileSize: got.bytes.length, uploadedVia: "chat",
        } as never) as { id?: number } | undefined;
        if (!doc?.id) throw new Error("no file row back");
        if (text) void import("./retrieval/fileIndex").then((m) => m.indexDocument(businessId, { id: doc.id!, fileName: name, extractedText: text })).catch((e) => backgroundWriteFailed("indexing a filed document for search", e));
        rows.push({ name, right: "in your files" });
        links.push({ label: `Download ${name}`, url: absolute(`/api/business-file/${doc.id}?download=1`), primary: links.length === 0, icon: "download" });
        kept += 1;
      } catch (e) {
        console.error(`[sandbox file] biz=${businessId}: ${name} could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        notFiled.push(`${name} (it could not be kept just now)`);
      }
      continue;
    }
    try {
      const { key } = await storagePut(`made/${businessId}/${Date.now()}-${filed}.pdf`, got.bytes!, "application/pdf", { bucket: ENV.supabaseDocsBucket });
      if (!key) throw new Error("no key back from the store");
      const slug = madePdfSlug(name);
      const title = name.replace(/\.pdf$/i, ""); // parse-only: file extension
      const made = await insertDeliverable({
        businessId, kind: MADE_PDF_KIND, title: title.slice(0, 200), status: "ready", slug,
        fileKey: key, fileName: name, ...(dealId ? { dealId } : {}),
      } as never) as { id?: number } | undefined;
      // As made, for a send asked with it (0217), as fileDocument notes every other.
      if (made?.id) (await import("./_core/turnPayload")).noteDocumentMade(made.id);
      const url = absolute(`/d/${slug}.pdf`);
      rows.push({ name: title, right: "filed in Library" });
      links.push({ label: ids.length === 1 ? "Open" : `Open ${title}`, url, primary: links.length === 0, icon: "file" });
      links.push({ label: ids.length === 1 ? "Download PDF" : `Download ${title}`, url: `${url}?download=1`, icon: "download" });
      filed += 1;
    } catch (e) {
      console.error(`[sandbox pdf] biz=${businessId}: ${name} could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      notFiled.push(`${name} (it could not be kept just now)`);
    }
  }
  for (const n of notFiled) rows.push({ name: n, right: "not filed", tone: "gap" });
  if (photos.length) {
    addTurnCard({
      kind: "media", title: photos.length === 1 ? "1 photo filed in your photo library" : `${photos.length} photos filed in your photo library`,
      items: photos, note: "Kept as your own photos, ready for your pages and posts. Nothing has been sent.",
    } as MediaCard);
  }
  // The documents' card, when there is a document or a file not filed to say.
  if (filed || kept || notFiled.length || !photos.length) addTurnCard({
    kind: "list",
    // Beside photos kept, a card of only what was not filed says that, never "Nothing was filed" (the test lane, 10-12).
    title: filed + kept === 1 ? (filed ? `${rows[0].name}, filed in Library` : `${rows[0].name}, in your files`) : filed + kept ? `${filed + kept} files kept`
      : photos.length ? (notFiled.length === 1 ? "1 file not filed" : `${notFiled.length} files not filed`) : "Nothing was filed",
    rows, total: rows.length,
    ...(links.length ? { links } : {}),
    note: `${filed ? "In Library, Documents. " : ""}${kept ? "In your files. " : ""}Nothing has been sent.`,
  } as ListCard);
  return { filed, kept, notFiled, photos: photos.length };
}
