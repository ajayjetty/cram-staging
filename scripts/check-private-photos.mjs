// HIS PHOTOS STAY PRIVATE UNTIL USED ON SOMETHING PUBLIC (the owner's yes, 10-25), checked in front of every build. Free; no database.
//   1. Every file stored in a PUBLIC bucket (the media bucket, or storagePut's default, the image bucket) is stored by one of the writers
//      named below, each for a reason: a public copy (photoPublic.ts, knowledge.ts makePublicCopy), his own website's photos, his brand
//      kit, his cut clips, AI-made images, the public review wall. A new writer into a public bucket fails the build until it is named.
//   2. The writers of his own uploads store private: the Library and chat upload, photos taken out of his documents, a visitor's video.
//   3. A knowledge photo's public copy is made only for an entry approved for public use.
//   4. The readers that put his photos on something public take the public copy (publicUrlFor / publicUrlIfMade), never the stored row's
//      own address.
// Searches with codeGrep (never git: the live build has no .git).
import { readFileSync } from "node:fs";
import { codeGrep } from "./codeGrep.mjs";

const fails = [];
const PUBLIC_WRITERS = new Map([
  ["server/photoPublic.ts", "the public copy of a private photo or video, made when it goes on something public"],
  ["server/knowledge.ts", "a knowledge photo's public copy, only for an entry approved for public use"],
  ["server/siteSources.ts", "photos copied from his own website (public there already)"],
  ["server/routers.ts", "his brand kit (Settings): material he adds for his pages"],
  ["server/media.ts", "a clip he cuts for his brand kit"],
  ["server/_core/imageGeneration.ts", "AI-made images"],
  ["server/reviewMediaPublic.ts", "the public review wall's recordings (a visitor posts there on purpose)"],
]);
// 1. Every storagePut call: one into the docs bucket is private; any other is a public bucket's and must be a named writer.
for (const hit of codeGrep("storagePut\\(", { E: true, dirs: ["server"] }).split("\n").filter(Boolean)) {
  const [file, at, ...rest] = hit.split(":");
  const line = rest.join(":");
  if (file === "server/storage.ts" || /export async function storagePut|import\b|^\s*(\/\/|\*)/.test(line)) continue; // parse-only: definitions, imports, comments
  // The call whole (it may run over a few lines): its bucket is in its own arguments.
  const call = readFileSync(file, "utf8").split("\n").slice(Number(at) - 1, Number(at) + 6).join("\n");
  const whole = call.slice(call.indexOf("storagePut("), call.indexOf(");", call.indexOf("storagePut(")) + 2);
  if (whole.includes("supabaseDocsBucket") || whole.includes("SUPABASE_DOCS_BUCKET")) continue; // the private documents bucket
  if (!PUBLIC_WRITERS.has(file)) fails.push(`a file is stored in a public bucket by ${file} (${line.trim().slice(0, 120)}): store it private (photoPublic.ts storePrivate), or name the writer in scripts/check-private-photos.mjs with why`);
}
// 2. His own uploads are stored private.
for (const [file, what] of [["server/routers/library.ts", "the Library and chat upload"], ["server/sandboxPdfFiled.ts", "a photo taken out of his document"], ["server/siteRoutes.ts", "a visitor's video review"]]) {
  const src = readFileSync(file, "utf8");
  if (!src.includes("storePrivate(")) fails.push(`${what} (${file}) no longer stores private (photoPublic.ts storePrivate)`);
  if (/storagePut\([^)]*supabaseMediaBucket/.test(src)) fails.push(`${what} (${file}) stores into the public media bucket`);
}
// 3. A knowledge photo's public copy only for a publishable entry.
{
  const k = readFileSync("server/knowledge.ts", "utf8");
  if (!k.includes('input.usage === "publishable" ? await makePublicCopy(')) fails.push("knowledge.ts keepEntry makes a photo's public copy whatever the entry's usage");
  if (!k.includes("photoCopyFollowsUsage(")) fails.push("knowledge.ts changeEntry no longer makes or withdraws the public copy when the usage changes");
}
// 4. The public readers take the public copy.
for (const [file, call] of [["server/routers.ts", "publicUrlsFor("], ["server/routers.ts", "publicUrlFor("], ["server/contentWork.ts", "publicUrlFor("], ["server/pageLook.ts", "publicUrlFor("],
  ["server/siteWork.ts", "publicUrlFor("], ["server/routers/design.ts", "publicUrlIfMade("], ["server/siteBuilder.ts", "publicUrlIfMade("], ["server/verticals/realestate/public.ts", "publicUrlFor("],
  ["server/siteRoutes.ts", "publicUrlFor("]]) {
  if (!readFileSync(file, "utf8").includes(call)) fails.push(`${file} puts his photos on something public without ${call.replace("(", "")} (photoPublic.ts)`);
}
if (fails.length) { console.error(`check-private-photos: ${fails.length} problem${fails.length === 1 ? "" : "s"}:\n${fails.map((f) => `  ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-private-photos: his uploads stored private; ${PUBLIC_WRITERS.size} named writers into public buckets; the public readers take the public copy`);
