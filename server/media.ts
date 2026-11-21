/**
 * Media helpers, the ONE video-detection helper for the server, plus a
 * vendor-free video **trim** ("clip") built on the machine's own ffmpeg
 * binary. No paid vendor, no Dockerfile, no queue service.
 *
 * ── Why this is safe to run on the web process ──────────────────────────────
 * A pure trim uses `-c copy`, a **stream copy**, not a re-encode. ffmpeg
 * demuxes and re-muxes the existing packets: sub-second and I/O-bound, not
 * CPU-bound. (The "video needs a worker + queue" framing is priced for
 * re-encoding and overlays, which we do NOT do here.) Even so, we guard with:
 *   • a hard concurrency limit (reject-when-busy, never spawn N encoders)
 *   • a max source size, a max clip duration, and a hard ffmpeg kill-timeout
 *   • an SSRF allow-list so `sourceUrl` can only ever be OUR OWN storage
 *
 * ⚠️ **KEYFRAME CAVEAT (`-c copy`).** A stream copy cannot cut mid-GOP: it can
 * only start at a keyframe. ffmpeg snaps the requested start back to the
 * nearest preceding keyframe, so the real clip can begin **up to one GOP
 * early**, commonly 2–5s for phone/camera footage, occasionally more for
 * long-GOP screen recordings. This is inherent to trimming without re-encoding
 * and is the price of "free + instant". We accept it: there is deliberately NO
 * re-encode path. A frame-accurate cut would need `libx264`, the library FFmpeg's
 * own legal page names as what makes a build GPL instead of LGPL, so removing it
 * makes "Cram uses no GPL-only component" true of the code itself rather than
 * of whichever binary happens to be installed. It was also the CPU-heavy path this
 * design set out to avoid, so the licensing and the performance argument agree.
 *
 * ⚠️ **Storage-key extension is load-bearing.** `businesses.brandPhotoUrls` is an
 * untyped `jsonb` FLAT array of URL strings with no media typing, a video is
 * distinguished from a photo ONLY by its file extension (see `isVideo`). So an
 * output clip MUST keep a video extension in its storage key or it becomes
 * invisible to every consumer (microsite hero, Settings tiles) and, worse,
 * would be picked up as a still image. `storagePut` appends its uniqueness
 * hash BEFORE the final dot, so the extension survives.
 *
 * OUT OF SCOPE (deferred): text/logo **overlays**. Overlays require filter
 * graphs and a full re-encode, that is genuinely CPU-heavy and is where a
 * managed vendor (Cloudinary/Shotstack) would earn its cost. Revisit then.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ENV } from "./_core/env";
import { optionalRead, backgroundWriteFailed } from "./notRead";
import { storagePut } from "./storage";

// ─────────────────────────────────────────────────────────────────────────────
// Media typing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Video file extensions we recognise. Kept in one place because
 * `businesses.brandPhotoUrls` has NO media typing, extension IS the type.
 */
const VIDEO_EXT_RE = /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i;

/**
 * True when a URL points at a video. **The single shared definition**, use
 * this instead of re-inlining the regex. (`micrositePublic.ts` still carries a
 * local copy of the same regex; consolidate it when that file is next touched.)
 */
export function isVideo(url: unknown): boolean {
  return typeof url === "string" && VIDEO_EXT_RE.test(url); // parse-only: a file name's extension
}

/** Lowercased extension of a video URL ("mp4"), or null when it isn't a video. */
export function videoExtension(url: string): string | null {
  const m = VIDEO_EXT_RE.exec(url);
  return m ? m[1]!.toLowerCase() : null;
}

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  ogg: "video/ogg",
};

// ─────────────────────────────────────────────────────────────────────────────
// Limits, every one of these is enforced, not advisory
// ─────────────────────────────────────────────────────────────────────────────

/** Max bytes we will download as a clip source. Matches the 50 MB upload cap. */
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
/** Longest clip we will produce (stream copy). */
export const MAX_CLIP_SECONDS = 120;
/** Shortest clip worth making, guards against zero-length ffmpeg output. */
export const MIN_CLIP_SECONDS = 0.5;
/** Sanity ceiling on a start offset (24h) so nonsense input dies at validation. */
const MAX_OFFSET_SECONDS = 24 * 60 * 60;
/** Hard wall-clock kill for the ffmpeg child (stream copy is normally <1s). */
export const FFMPEG_TIMEOUT_MS = 60_000;
/** Timeout for downloading the source from our own storage. */
const DOWNLOAD_TIMEOUT_MS = 60_000;

// ─────────────────────────────────────────────────────────────────────────────
// Feature flag
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Ship-behind-a-flag gate. Read from `process.env` at CALL time (not module
 * load) so a restart picks it up and tests can flip it.
 *
 * NOTE: this deliberately reads `process.env` directly rather than going
 * through `server/_core/env.ts`, env.ts is owned by a parallel workstream
 * right now. Move `MEDIA_CLIPPING_ENABLED` into `ENV` when convenient.
 *
 * Flag: **MEDIA_CLIPPING_ENABLED**, set to "1"/"true"/"yes"/"on" to enable.
 * Unset/anything else → the mutation refuses and the UI hides the Trim button.
 */
export function isClippingEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test((process.env.MEDIA_CLIPPING_ENABLED ?? "").trim()); // parse-only: coercing a typed yes/no argument
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

export type ClipErrorCode =
  | "disabled"
  | "invalid_input"
  | "forbidden_source"
  | "busy"
  | "too_large"
  | "download_failed"
  | "ffmpeg_missing"
  | "ffmpeg_failed"
  | "timeout"
  | "empty_output";

/** Typed failure so the tRPC layer can map to a sensible HTTP/TRPC code. */
export class ClipError extends Error {
  constructor(
    readonly code: ClipErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ClipError";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Input validation (pure, unit-tested)
// ─────────────────────────────────────────────────────────────────────────────

export type ClipRangeCheck =
  | { ok: true; durationSec: number }
  | { ok: false; error: string };

/**
 * Validate a requested [start, end] window. Pure: no I/O, no env.
 * Rejects NaN/Infinity, negatives, inverted or zero-length ranges, and
 * anything longer than the cap for the chosen mode.
 */
export function validateClipRange(
  startSec: unknown,
  endSec: unknown,
): ClipRangeCheck {
  const maxLen = MAX_CLIP_SECONDS;
  if (typeof startSec !== "number" || !Number.isFinite(startSec)) {
    return { ok: false, error: "Start time must be a number." };
  }
  if (typeof endSec !== "number" || !Number.isFinite(endSec)) {
    return { ok: false, error: "End time must be a number." };
  }
  if (startSec < 0 || endSec < 0) return { ok: false, error: "Times cannot be negative." };
  if (startSec > MAX_OFFSET_SECONDS || endSec > MAX_OFFSET_SECONDS) {
    return { ok: false, error: "Times are out of range." };
  }
  if (endSec <= startSec) return { ok: false, error: "The end must come after the start." };

  // Round to ms so float noise can't sneak past the caps by 1e-9.
  const durationSec = Math.round((endSec - startSec) * 1000) / 1000;
  if (durationSec < MIN_CLIP_SECONDS) {
    return { ok: false, error: `Clips must be at least ${MIN_CLIP_SECONDS}s long.` };
  }
  if (durationSec > maxLen) {
    return { ok: false, error: `Clips can be at most ${maxLen}s long.` };
  }
  return { ok: true, durationSec };
}

// ─────────────────────────────────────────────────────────────────────────────
// SSRF allow-list (pure, unit-tested)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The URL prefixes a clip source may start with: the PUBLIC object paths of our
 * own Supabase buckets. Brand videos land in the media bucket; the image bucket
 * is included because that's where non-video brand uploads go and we'd rather
 * the allow-list describe "our storage" than one bucket.
 */
export function allowedSourcePrefixes(): string[] {
  const base = (ENV.supabaseUrl ?? "").replace(/\/+$/, ""); // parse-only: a URL's trailing slash
  if (!base) return [];
  const buckets = [ENV.supabaseMediaBucket, ENV.supabaseImageBucket].filter(Boolean);
  return buckets.map((b) => `${base}/storage/v1/object/public/${b}/`);
}

/**
 * **SSRF gate.** The mutation is authenticated, but an authenticated tenant
 * must still not be able to point the server at `http://169.254.169.254/`
 * (cloud metadata), `http://localhost:5432`, or any other internal address.
 *
 * So we do NOT sanitise-and-hope: the URL must, after WHATWG normalisation,
 * start with one of OUR OWN public-storage prefixes. Normalisation is what
 * makes prefix matching sound here, `new URL()` resolves `..` segments and
 * canonicalises the host, so neither `…/public/business-media/../../secret`
 * nor `https://our-host.evil.com/…` nor `https://evil.com/?x=https://our-host/…`
 * can match. Embedded credentials (`https://user:pass@host/`) are rejected
 * outright rather than normalised away.
 *
 * Because the host must EQUAL ours, there is no attacker-controlled hostname to
 * resolve, DNS-rebinding isn't reachable through this path.
 *
 * Pure: pass `prefixes` explicitly in tests.
 */
export function isAllowedSourceUrl(
  raw: unknown,
  prefixes: string[] = allowedSourcePrefixes(),
): boolean {
  if (typeof raw !== "string" || !raw) return false;
  if (!prefixes.length) return false; // storage not configured → allow nothing

  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false; // no credential-smuggling
  // Must be a video: this endpoint has no business fetching anything else.
  if (!isVideo(u.href)) return false;
  return prefixes.some((p) => u.href.startsWith(p));
}

// ─────────────────────────────────────────────────────────────────────────────
// Concurrency guard (pure-ish, unit-tested)
// ─────────────────────────────────────────────────────────────────────────────

export type Semaphore = {
  /** Take a slot, or null when full. Call the returned fn to release. */
  tryAcquire(): (() => void) | null;
  /** Slots currently held. */
  readonly active: number;
  readonly limit: number;
};

/**
 * Dead-simple in-process semaphore with **reject-when-busy** (no waiting queue
 *, a queue on a single web process just converts "busy" into "timeout").
 * Deploy is ONE Railway process, so N simultaneous requests must not spawn N
 * ffmpeg children and OOM the box.
 *
 * Release is idempotent: double-calling a release fn cannot corrupt the count.
 */
export function createSemaphore(limit: number): Semaphore {
  const cap = Math.max(1, Math.floor(limit));
  let active = 0;
  return {
    get active() {
      return active;
    },
    get limit() {
      return cap;
    },
    tryAcquire() {
      if (active >= cap) return null;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}

/** Process-wide clip concurrency. 1 by default; override with MEDIA_CLIP_CONCURRENCY. */
export const clipSemaphore = createSemaphore(
  Number.parseInt(process.env.MEDIA_CLIP_CONCURRENCY ?? "", 10) || 1,
);

// ─────────────────────────────────────────────────────────────────────────────
// ffmpeg
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Where ffmpeg is. No ffmpeg ships with this project (the prebuilt package is GPL-3.0, and this
 * project is MIT): video trim uses the machine's own copy. Set `FFMPEG_BIN` to its path, or have
 * `ffmpeg` on the PATH. With neither, a trim fails with a clear "ffmpeg_missing" error and
 * everything else works.
 */
async function resolveFfmpegPath(): Promise<string> {
  const fromEnv = (process.env.FFMPEG_BIN ?? "").trim();
  return fromEnv || "ffmpeg";
}

/**
 * Build the ffmpeg argv for a trim. Pure, unit-tested so the flag order can't
 * silently regress.
 *
 * `-ss` sits BEFORE `-i` on purpose: that's *input* seeking, which jumps
 * straight to the nearest keyframe instead of decoding from 0 (the difference
 * between instant and "why is this 40 seconds"). `-t <duration>` (rather than
 * `-to <timestamp>`) sits after `-i` because with input seeking the output
 * clock restarts at 0, which makes `-to` ambiguous and `-t` unambiguous.
 */
export function buildFfmpegArgs(opts: {
  inputPath: string;
  outputPath: string;
  startSec: number;
  durationSec: number;
}): string[] {
  const { inputPath, outputPath, startSec, durationSec } = opts;
  const outExt = path.extname(outputPath).replace(/^\./, "").toLowerCase(); // parse-only: a file name's extension
  const args = ["-hide_banner", "-loglevel", "error", "-y"];

  // STREAM COPY ONLY, never an encode. Two reasons, and both matter:
  //
  //  1. Licensing. A re-encode meant `libx264`, which is the one library FFmpeg's own
  //     legal page singles out as making a build GPL rather than LGPL. Copying packets
  //     uses no encoder at all, so this path runs on a plain LGPL build and Cram
  //     touches no GPL-only component. That's now a property of the CODE, not of how
  //     someone configured the binary.
  //  2. Cost. Encoding is the CPU-heavy path; copying is close to instant.
  //
  // Trade-off, stated honestly: cuts snap to the nearest keyframe, so a trim can start
  // up to a keyframe interval early. That is the price of not re-encoding, and it is
  // the right price for social clips.
  args.push("-ss", String(startSec), "-i", inputPath, "-t", String(durationSec));
  args.push("-c", "copy", "-avoid_negative_ts", "make_zero");

  // `-movflags +faststart` is an MP4/MOV muxer-private option, passing it to
  // the webm/ogg muxer makes ffmpeg complain, so only add it where it applies.
  if (outExt === "mp4" || outExt === "m4v" || outExt === "mov") {
    args.push("-movflags", "+faststart");
  }
  args.push(outputPath);
  return args;
}

/** Run ffmpeg with a hard timeout; SIGKILL the child if it overruns. */
async function runFfmpeg(bin: string, args: string[], timeoutMs: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });

    let stderr = "";
    let timedOut = false;
    let settled = false;

    child.stderr?.on("data", (d: Buffer) => {
      // Bound what we keep, a broken input can spew megabytes of warnings.
      if (stderr.length < 4000) stderr += d.toString("utf8");
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    const finish = (err?: ClipError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };

    child.on("error", (err) =>
      finish(new ClipError("ffmpeg_missing", `Could not start ffmpeg: ${err.message}`)),
    );
    child.on("close", (code) => {
      if (timedOut) {
        finish(new ClipError("timeout", `Trimming timed out after ${Math.round(timeoutMs / 1000)}s.`));
      } else if (code === 0) {
        finish();
      } else {
        finish(
          new ClipError("ffmpeg_failed", `ffmpeg exited ${code}: ${stderr.trim().slice(0, 500) || "no output"}`),
        );
      }
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Download
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch the source into memory with a HARD byte cap. We check Content-Length
 * first (cheap rejection) and then keep counting while streaming, because a
 * missing or lying Content-Length must not become an unbounded allocation.
 */
async function downloadCapped(url: string, maxBytes: number): Promise<Buffer> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: "error" });
  } catch (err) {
    throw new ClipError(
      "download_failed",
      `Could not download the source video: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new ClipError("download_failed", `Could not download the source video (HTTP ${res.status}).`);
  }

  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ClipError("too_large", `Source video is larger than ${Math.round(maxBytes / 1048576)} MB.`);
  }
  if (!res.body) throw new ClipError("download_failed", "The source video was empty.");

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch((e) => backgroundWriteFailed("stopping the video download", e));
      throw new ClipError("too_large", `Source video is larger than ${Math.round(maxBytes / 1048576)} MB.`);
    }
    chunks.push(Buffer.from(value));
  }
  if (!total) throw new ClipError("download_failed", "The source video was empty.");
  return Buffer.concat(chunks);
}

// ─────────────────────────────────────────────────────────────────────────────
// The clip
// ─────────────────────────────────────────────────────────────────────────────

export type ClipInput = {
  /** Tenant scope, the clip is stored under this business's prefix. */
  businessId: number;
  /** MUST be one of our own public storage URLs (see isAllowedSourceUrl). */
  sourceUrl: string;
  startSec: number;
  endSec: number;
};

export type ClipResult = {
  url: string;
  key: string;
  durationSec: number;
  bytes: number;
  /** False when the cut was snapped to a keyframe (i.e. the stream-copy path). */
  frameAccurate: boolean;
};

/**
 * Trim `sourceUrl` to [startSec, endSec] and upload the result to the public
 * `business-media` bucket. Returns the new public URL.
 *
 * Temp files ALWAYS get cleaned up (success, failure, or timeout) and the
 * concurrency slot is ALWAYS released, both live in the same `finally`.
 *
 * The caller is responsible for tenant checks beyond the storage prefix (the
 * router additionally requires the source to be in this business's brandPhotoUrls).
 */
export async function clipVideo(input: ClipInput): Promise<ClipResult> {
  const { businessId, sourceUrl } = input;

  // 1. Validate the range before touching the network.
  const range = validateClipRange(input.startSec, input.endSec);
  if (!range.ok) throw new ClipError("invalid_input", range.error);

  // 2. SSRF gate, only our own storage, and only something video-shaped.
  if (!isAllowedSourceUrl(sourceUrl)) {
    throw new ClipError(
      "forbidden_source",
      "That video isn't in your media library, only uploaded brand videos can be trimmed.",
    );
  }
  if (!Number.isInteger(businessId) || businessId <= 0) {
    throw new ClipError("invalid_input", "Missing business.");
  }

  // Stream copy carries the source's existing codecs untouched, so the output must
  // stay in a container that can hold them → keep the source container.
  const outExt = videoExtension(sourceUrl) ?? "mp4";

  // 3. Take a concurrency slot or bail immediately.
  const release = clipSemaphore.tryAcquire();
  if (!release) {
    throw new ClipError("busy", "Another clip is being made right now, try again in a moment.");
  }

  let workDir: string | null = null;
  try {
    workDir = await mkdtemp(path.join(tmpdir(), "cram-clip-"));
    const inputPath = path.join(workDir, `source.${outExt}`);
    const outputPath = path.join(workDir, `clip.${outExt}`);

    const sourceBytes = await downloadCapped(sourceUrl, MAX_SOURCE_BYTES);
    await writeFile(inputPath, sourceBytes);

    const bin = await resolveFfmpegPath();
    const args = buildFfmpegArgs({
      inputPath,
      outputPath,
      startSec: input.startSec,
      durationSec: range.durationSec,
    });
    await runFfmpeg(bin, args, FFMPEG_TIMEOUT_MS);

    const info = await stat(outputPath).catch((e) => optionalRead("the clip's output file (none means ffmpeg wrote nothing)", e));
    if (!info || info.size === 0) {
      // Typically: the requested window sits past the end of the source.
      throw new ClipError("empty_output", "That selection produced an empty clip, try a different range.");
    }
    const outBytes = await readFile(outputPath);

    // Keep the video extension in the key (brandPhotoUrls types media by extension
    // alone). storagePut inserts its hash before the dot, so ".mp4" survives.
    const stored = await storagePut(
      `clips/${businessId}/clip-${Date.now()}.${outExt}`,
      outBytes,
      MIME_BY_EXT[outExt] ?? "video/mp4",
      { bucket: ENV.supabaseMediaBucket },
    );

    return {
      url: stored.url,
      key: stored.key,
      durationSec: range.durationSec,
      bytes: outBytes.length,
      // Always a keyframe-snapped cut now, the frame-accurate re-encode is gone.
      // Kept in the result so existing callers/UI copy don't have to change.
      frameAccurate: false,
    };
  } finally {
    release();
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch((e) => backgroundWriteFailed("removing the temporary video folder", e));
  }
}
