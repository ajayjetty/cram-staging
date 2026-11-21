/**
 * File storage. Two places a file can be kept, chosen by the FILE_STORAGE setting:
 *
 *   local     this machine's disk, under FILE_STORAGE_DIR (default data/files). The default when no storage key is set, so a
 *             fresh install needs no outside service. Files are served by this server (server/_core/localFiles.ts): the
 *             public buckets openly, a private file only by a signed address that expires.
 *   supabase  Supabase Storage (REST API, no SDK dependency), as described below.
 *
 * Replaces the dead Manus "Forge" S3 helper. Generated images go to a PUBLIC
 * bucket (served by their public URL); uploaded business documents go to a
 * PRIVATE bucket (served via short-lived signed URLs). Config (see env.ts):
 *   SUPABASE_URL               , derived from DATABASE_URL when unset
 *   SUPABASE_SERVICE_ROLE_KEY  , backend-only secret (never sent to the client)
 *   SUPABASE_IMAGE_BUCKET      , default "generated-images" (public)
 *   SUPABASE_DOCS_BUCKET       , default "business-documents" (private)
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ENV } from "./_core/env";

// ── Files on this machine's disk ──────────────────────────────────────────────────────────────

const isLocal = () => ENV.fileStorage === "local";
/** The folder every local file lives under. */
export function localRoot(): string { return path.resolve(ENV.fileStorageDir); }
/** The buckets anyone may read by address; every other bucket needs a signed address. */
export function isPublicBucket(bucket: string): boolean { return bucket === ENV.supabaseImageBucket || bucket === ENV.supabaseMediaBucket; }
/** A stored key ("bucket/path") as a path on disk; throws when it would leave the folder. */
export function localPathOf(key: string): string {
  const root = localRoot();
  const full = path.resolve(root, normalizeKey(key));
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error(`Invalid storage key "${key}".`);
  return full;
}
function signingSecret(): string {
  const secret = (process.env.LINK_SIGNING_SECRET ?? "").trim() || (process.env.JWT_SECRET ?? "").trim();
  if (!secret) throw new Error("A private file's address cannot be signed: JWT_SECRET is not set.");
  return secret;
}
const signatureOf = (key: string, expires: number) => createHmac("sha256", signingSecret()).update(`${key}\n${expires}`).digest("hex");
/** Whether a signed address for a private local file is genuine and not yet expired. */
export function localSignatureHolds(key: string, expires: number, signature: string): boolean {
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
  const want = Buffer.from(signatureOf(key, expires));
  const got = Buffer.from(String(signature ?? ""));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** True when Supabase Storage is configured; callers can fall back if not. */
/** Said when a file cannot be stored because of our own server's settings: never a setting's name (Bug 241). */
/** A file the storage service did not take: no provider's name, and no claim about whose side it is on. */
export const FILE_NOT_KEPT = "The file could not be kept just now";
export const FILE_CANNOT_BE_KEPT = "A file cannot be kept just now, for a reason on our side, not yours";

export function isStorageConfigured(): boolean {
  return isLocal() || (!!ENV.supabaseUrl && !!ENV.supabaseServiceKey);
}

function cfg() {
  // parse-only: trailing slash on a URL
  const base = ENV.supabaseUrl.replace(/\/+$/, "");
  const key = ENV.supabaseServiceKey;
  if (!base || !key) {
    // The settings' names are for the log; the error may be shown to the owner (Bug 241).
    console.error("[Storage] not configured: SUPABASE_SERVICE_ROLE_KEY (and SUPABASE_URL or DATABASE_URL) must be set");
    throw new Error(`${FILE_CANNOT_BE_KEPT}.`);
  }
  return { base, key };
}

function normalizeKey(relKey: string): string {
  // parse-only: leading slashes on a storage key
  return relKey.replace(/^\/+/, "");
}

/**
 * THE NAME A FILE IS STORED UNDER (Bug 282). The owner's file name went into the stored key as
 * it is, and the key into the address as it is. An address ends at a "#" or a "?": "Amendment
 * #2.pdf" and "Amendment #3.pdf" were both stored as "Amendment ", the later one over the
 * earlier, and each read back whichever was stored last. And the storage service takes only
 * plain characters in a key, so a name with an accent or in another script was refused and
 * the file kept no stored original at all.
 *
 * So the STORED name is made of plain characters only: letters without accents, digits, a
 * space, and . _ - ( ). Anything else becomes "_". The name he sees is the file's own name,
 * kept on its record as he gave it; this is only where the bytes live, and the random suffix
 * added below keeps two files apart whatever their names share. Pure.
 */
export function storedName(relKey: string): string {
  // parse-only: safe characters in a storage key
  return relKey.split("/").map((part) => Array.from(part).map((ch) => (PLAIN.includes(ch) ? ch : "_")).join("")).join("/");
}
const PLAIN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ._-()";

/**
 * A stored key as it goes into an address. Every key written from now on is plain
 * (`storedName`), and is encoded part by part. A key written BEFORE this that holds a "#", a
 * "?" or a "%" is sent exactly as it always was: that is where its bytes are (under the
 * cut-off name, for a "#" or a "?"), and encoding it would look somewhere they are not. Pure.
 */
export function keyInAddress(key: string): string {
  // parse-only: URL characters in a storage key
  if (key.includes("#") || key.includes("?") || key.includes("%")) return key;
  return key.split("/").map((part) => encodeURIComponent(part)).join("/");
}

/**
 * EVERY STORED FILE HAS A KEY OF ITS OWN (the owner 10-24: "uploads with the same name may overwrite each other in storage. That's data
 * loss"). The whole random id (128 bits) goes into every key, where 8 characters (32 bits) went before; and the write below never
 * replaces an object that is already there (x-upsert false): a key already taken is refused and said, never written over. Keys written
 * before keep their 8 characters and are read as they are (siteWork.ts fileNameOf reads both).
 */
export const KEY_SUFFIX_CHARS = 32;
function appendHashSuffix(relKey: string): string {
  // parse-only: dashes out of a UUID
  const hash = randomUUID().replace(/-/g, "");
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

/**
 * Upload bytes to a Supabase Storage bucket. Returns the storage `key`
 * ("bucket/path", persist this for private objects) and the public `url`
 * (valid only when the bucket is public, use it directly for images).
 */
export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
  opts: { bucket?: string } = {},
): Promise<{ key: string; url: string }> {
  const bucket = opts.bucket || ENV.supabaseImageBucket;
  const objectPath = appendHashSuffix(storedName(normalizeKey(relKey)));
  const body = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  if (isLocal()) {
    const key = `${bucket}/${objectPath}`;
    const file = localPathOf(key);
    try {
      await mkdir(path.dirname(file), { recursive: true });
      // Never over a stored file: "wx" refuses a name already taken.
      await writeFile(file, body, { flag: "wx" });
    } catch (e) {
      console.error(`[storage] could not write ${key} to ${localRoot()}: ${(e as Error)?.message}`);
      throw new Error(`${FILE_NOT_KEPT}.`);
    }
    return { key, url: `${ENV.supabaseUrl}/storage/v1/object/public/${bucket}/${keyInAddress(objectPath)}` };
  }
  const { base, key: serviceKey } = cfg();

  const resp = await fetch(`${base}/storage/v1/object/${bucket}/${keyInAddress(objectPath)}`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": contentType,
      // Never over a stored object (the owner 10-24): a key already taken is refused, the file not kept, and that is said.
      "x-upsert": "false",
    },
    body,
  });
  if (!resp.ok) {
    const msg = await resp.text().catch(() => resp.statusText);
    // The service's own answer goes to the log; he reads plain words with no provider's name in
    // them (Bug 241, and its read of 10-01: this reached two screens as "Supabase storage upload
    // failed ..."). Whose side the reason is on is not known here (a file may be too large), so
    // it is not said.
    console.error(`[storage] upload of ${bucket}/${objectPath} failed (${resp.status}): ${String(msg).slice(0, 400)}`);
    throw new Error(`${FILE_NOT_KEPT}.`);
  }
  return {
    key: `${bucket}/${objectPath}`,
    url: `${base}/storage/v1/object/public/${bucket}/${keyInAddress(objectPath)}`,
  };
}

/**
 * Short-lived signed URL for a PRIVATE object. `key` is the "bucket/path"
 * returned by storagePut. Default expiry 1 hour.
 */
export async function storageGetSignedUrl(key: string, expiresInSeconds = 3600): Promise<string> {
  if (isLocal()) {
    const norm = normalizeKey(key);
    if (!norm.includes("/")) throw new Error(`Invalid storage key "${key}" (expected "bucket/path").`); // parse-only: a storage key has a bucket and a path
    localPathOf(norm);
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    return `${ENV.supabaseUrl}/storage/v1/object/sign/${keyInAddress(norm)}?expires=${expires}&token=${signatureOf(norm, expires)}`;
  }
  const { base, key: serviceKey } = cfg();
  const norm = normalizeKey(key);
  const slash = norm.indexOf("/");
  if (slash === -1) throw new Error(`Invalid storage key "${key}" (expected "bucket/path").`);
  const bucket = norm.slice(0, slash);
  const objectPath = norm.slice(slash + 1);

  const resp = await fetch(`${base}/storage/v1/object/sign/${bucket}/${keyInAddress(objectPath)}`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });
  if (!resp.ok) {
    const msg = await resp.text().catch(() => resp.statusText);
    throw new Error(`Supabase signed URL failed (${resp.status}): ${msg}`);
  }
  const { signedURL } = (await resp.json()) as { signedURL: string };
  return `${base}/storage/v1${signedURL}`;
}

/**
 * Read a private object's BYTES back.
 *
 * Needed because a template is not something we display, it is something we open, fill in
 * and hand back as a new file. The signed-URL path is for showing a document to a person;
 * this is for the server working on one.
 */
export async function storageGetBytes(key: string): Promise<Buffer> {
  if (isLocal()) {
    try { return await readFile(localPathOf(key)); }
    catch (e) { throw new Error(`Could not read ${key} from storage: ${(e as Error)?.message}`); }
  }
  const { base, key: serviceKey } = cfg();
  const norm = normalizeKey(key);
  const resp = await fetch(`${base}/storage/v1/object/${keyInAddress(norm)}`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!resp.ok) {
    const msg = await resp.text().catch(() => resp.statusText);
    throw new Error(`Could not read ${key} from storage (${resp.status}): ${msg}`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

/**
 * THE STORAGE SERVICE'S OWN WORD THAT AN OBJECT IS NOT THERE (Bug 247). It does not answer 404
 * for a missing object: it answers 400 with its own status inside the body
 * ({"statusCode":"404","error":"not_found","message":"Object not found"}), so "already gone"
 * was thrown as a failure and the clean-up of old public copies counted ten of them as failed,
 * run after run. Read from the body's own fields; a body that is not that shape is not "gone". Pure.
 */
export function saysNotThere(status: number, body: string): boolean {
  if (status === 404) return true;
  try {
    const o = JSON.parse(body) as { statusCode?: unknown; error?: unknown; message?: unknown };
    return String(o?.statusCode ?? "") === "404" || o?.error === "not_found" || o?.message === "Object not found";
  } catch {
    return false;
  }
}

/**
 * Remove one stored object. `key` is the "bucket/path" storagePut returned. Used for a copy
 * that must stop existing: a document's old PDF once the document has changed (Improvement 40).
 * An object that is already gone is not an error: false is returned for it, true for one that
 * was there and is removed.
 */
export async function storageRemove(key: string): Promise<boolean> {
  if (isLocal()) {
    if (!normalizeKey(key).includes("/")) throw new Error(`Invalid storage key "${key}" (expected "bucket/path").`); // parse-only: a storage key has a bucket and a path
    try { await unlink(localPathOf(key)); return true; }
    catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return false;
      throw new Error(`Could not remove ${key} from storage: ${(e as Error)?.message}`);
    }
  }
  const { base, key: serviceKey } = cfg();
  const norm = normalizeKey(key);
  // parse-only: a storage key's bucket/path shape
  if (!norm.includes("/")) throw new Error(`Invalid storage key "${key}" (expected "bucket/path").`);
  const resp = await fetch(`${base}/storage/v1/object/${keyInAddress(norm)}`, {
    method: "DELETE",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (resp.ok) return true;
  const msg = await resp.text().catch(() => resp.statusText);
  if (saysNotThere(resp.status, msg)) return false;
  throw new Error(`Could not remove ${key} from storage (${resp.status}): ${msg}`);
}
