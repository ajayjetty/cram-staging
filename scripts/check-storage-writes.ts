/**
 * NO STORED FILE IS EVER WRITTEN OVER (the owner 10-24: "uploads with the same name may overwrite each other in storage. That's data
 * loss"). A build check ($0, no database, no network: the storage service is a stand-in): fails with what it found.
 *  1. storagePut (the one writer of the file store) gives two files of the same name two keys, each with the whole random id;
 *  2. it never asks the store to replace an object (x-upsert false);
 *  3. no other code writes to the file store (no POST or PUT to its object address, no client upload, no x-upsert true);
 *  4. a stored key's file name reads back with either suffix (8 characters before 10-24, 32 after).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

process.env.SUPABASE_URL = "https://stand-in-storage.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "stand-in";
const fails: string[] = [];
const sent: Array<{ url: string; method?: string; upsert?: string }> = [];
globalThis.fetch = (async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
  sent.push({ url: String(url), method: init?.method, upsert: init?.headers?.["x-upsert"] });
  return new Response(JSON.stringify({ Key: "stand-in" }), { status: 200 });
}) as typeof fetch;
const { storagePut, KEY_SUFFIX_CHARS } = await import("../server/storage");
const { fileNameOf } = await import("../server/siteWork");

const a = await storagePut("docs/36/LOI Template.docx", Buffer.from("one"), "application/octet-stream", { bucket: "docs" });
const b = await storagePut("docs/36/LOI Template.docx", Buffer.from("two"), "application/octet-stream", { bucket: "docs" });
if (a.key === b.key) fails.push(`two files of one name were given one key: ${a.key}`);
// parse-only: the stored suffix of a key we just made
const suffix = (k: string) => (k.match(/_([0-9a-f]+)\.docx$/) ?? [])[1] ?? "";
if (suffix(a.key).length !== KEY_SUFFIX_CHARS || KEY_SUFFIX_CHARS < 32) fails.push(`a key carries ${suffix(a.key).length} random characters, not the whole id: ${a.key}`);
if (sent.some((s) => s.upsert !== "false")) fails.push(`a write asked the store to replace an object: ${JSON.stringify(sent.filter((s) => s.upsert !== "false"))}`);

const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|mjs|js)$/.test(n)) files.push(p); } }; // parse-only: source file extensions
walk("server"); walk("shared");
for (const f of files) {
  const src = readFileSync(f, "utf8");
  // parse-only: our own source, scanned for a write to the file store
  if (/["']x-upsert["']\s*:\s*["']true["']/.test(src)) fails.push(`${f} asks the file store to replace an object`);
  if (f !== join("server", "storage.ts") && src.indexOf("/storage/v1/object/") >= 0 && /method:\s*["'](POST|PUT)["']/.test(src)) fails.push(`${f} writes to the file store outside storagePut`);
  if (/\.storage\s*\.from\([^)]*\)\s*\.(upload|update)\(/.test(src)) fails.push(`${f} writes to the file store with a client upload`);
}
// 5. ONE DOCUMENT LIMIT EVERYWHERE (the owner 10-24: the phone said 10 MB, two routes took about 14 MB, the server 50): no route writes a
//    document's limit as its own number, and the phone reads it from the server (mobileApp.ts limits).
for (const f of files) {
  const src = readFileSync(f, "utf8");
  // parse-only: our own source, scanned for a document route's own size number
  if (/contentBase64:\s*z\.string\(\)[^,\n]*\.max\(\s*\d/.test(src)) fails.push(`${f} takes a document up to a number of its own, not the shared limit`);
}
if (readFileSync("server/routers/mobileApp.ts", "utf8").indexOf("limits: protectedProcedure.query(() => ({ documentMb: MAX_DOCUMENT_MB }))") < 0) fails.push("the phone is not sent the shared document limit");
if (fileNameOf("docs/36/LOI Template_e84ef9e9.docx") !== "LOI Template.docx") fails.push("a key written before 10-24 no longer reads back as its file name");
if (fileNameOf(`docs/36/Photo_${"a".repeat(32)}.jpg`) !== "Photo.jpg") fails.push("a key written now does not read back as its file name");
if (fails.length) { console.error(`check-storage-writes: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-storage-writes: every stored file gets a key of its own (${KEY_SUFFIX_CHARS} random characters), no write replaces an object, storagePut is the only writer (${files.length} files read)`);
