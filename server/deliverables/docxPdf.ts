/**
 * A firm's own .docx, rendered to PDF by a WORD ENGINE, so the letterhead stays theirs.
 *
 * The first real letter came out of mammoth → HTML → Chromium with the logo at
 * pixel size, every tab-aligned row collapsed, and the footer (address, phone, BRE number)
 * missing altogether, because mammoth reads the body loosely and nothing else. The owner's
 * one-word review was "??????????". Nobody who handles other people's letterhead renders
 * it from HTML: DocuSign converts the upload with a Word engine, Dealpath keeps the file
 * in Word. The engine that does this for free is LibreOffice, and it is what this runs.
 *
 * Three ways in, tried in order, each one honest about not being there:
 *
 *   1. GOTENBERG_URL       a Gotenberg sidecar (LibreOffice in a container, kept warm,
 *                          queued): POST the file, get the PDF. The right shape on Railway.
 *   2. soffice on the box  SOFFICE_PATH, or a well-known install path, or `soffice` on PATH.
 *                          One conversion at a time per profile directory, or the second
 *                          one exits 1 and writes nothing; a corrupt input hangs rather than
 *                          fails, so every call has a kill timeout.
 *   3. neither             returns null and the caller falls back to the HTML preview,
 *                          which is a preview and is labelled as one.
 *
 * Fonts decide fidelity more than anything else: a missing Calibri becomes Liberation and
 * the pagination shifts. The deploy installs fonts-liberation, carlito and caladea for that
 * reason (see railpack.json).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { optionalRead, backgroundWriteFailed } from "../notRead";

const CONVERT_TIMEOUT_MS = 90_000;

/** Where LibreOffice usually lives when nobody set SOFFICE_PATH. */
const KNOWN_SOFFICE = [
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
  "/usr/bin/soffice",
  "/usr/bin/libreoffice",
  "/usr/lib/libreoffice/program/soffice",
  "/Applications/LibreOffice.app/Contents/MacOS/soffice",
];

export function sofficePath(): string | null {
  const set = process.env.SOFFICE_PATH?.trim();
  if (set) return existsSync(set) ? set : null;
  for (const p of KNOWN_SOFFICE) if (existsSync(p)) return p;
  return null;
}

/** Which engine a conversion would use right now, for logs and for the reply's honesty. */
export function docxPdfEngine(): "gotenberg" | "soffice" | null {
  if (process.env.GOTENBERG_URL?.trim()) return "gotenberg";
  if (sofficePath()) return "soffice";
  return null;
}

// One conversion at a time. LibreOffice shares a profile per process and two at once
// on the same profile is the documented way to get a silent empty result.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch((e) => optionalRead("an earlier conversion in the queue (its caller was told)", e));
  return next;
}

async function viaGotenberg(bytes: Buffer, fileName: string): Promise<Buffer | null> {
  // parse-only: trailing slash on a URL
  const base = process.env.GOTENBERG_URL!.replace(/\/+$/, "");
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(bytes)]), fileName);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CONVERT_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/forms/libreoffice/convert`, { method: "POST", body: form, signal: ctrl.signal });
    if (!res.ok) {
      console.error(`[docx-pdf] gotenberg ${res.status}: ${await res.text().then((t) => t.slice(0, 200), (e) => optionalRead("the converter error text", e))}`);
      return null;
    }
    const out = Buffer.from(await res.arrayBuffer());
    return out.length ? out : null;
  } catch (e) {
    console.error(`[docx-pdf] gotenberg failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function viaSoffice(bytes: Buffer, fileName: string): Promise<Buffer | null> {
  const bin = sofficePath();
  if (!bin) return null;
  return serial(async () => {
    const dir = await mkdtemp(join(tmpdir(), "docx-pdf-"));
    try {
      // parse-only: safe file name and extension
      const safe = fileName.replace(/[^\w.-]+/g, "-").replace(/\.docx$/i, "") + ".docx";
      const src = join(dir, safe);
      await writeFile(src, bytes);
      // A profile of its own, reused across calls, so nothing fights the desktop install
      // (or another worker) over the default one.
      const profile = join(tmpdir(), "docx-pdf-profile");
      const args = [
        "--headless", "--norestore", "--nologo", "--nodefault",
        // parse-only: file path separators
        `-env:UserInstallation=file:///${profile.replace(/\\/g, "/")}`,
        "--convert-to", "pdf", "--outdir", dir, src,
      ];
      await new Promise<void>((resolve, reject) => {
        execFile(bin, args, { timeout: CONVERT_TIMEOUT_MS, windowsHide: true }, (err, _out, stderr) => {
          if (err) reject(new Error(`${err.message}${stderr ? ` :: ${String(stderr).slice(0, 200)}` : ""}`));
          else resolve();
        });
      });
      // parse-only: file extension
      const pdf = await readFile(join(dir, safe.replace(/\.docx$/i, ".pdf")));
      return pdf.length ? pdf : null;
    } catch (e) {
      console.error(`[docx-pdf] soffice failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch((e) => backgroundWriteFailed("removing the temporary PDF folder", e));
    }
  });
}

/**
 * The PDF of a Word file, as Word would print it. Null when no engine is available or
 * the conversion failed, and the caller decides what to hand over instead.
 */
export async function docxToPdf(bytes: Buffer, fileName = "document.docx"): Promise<Buffer | null> {
  if (!bytes?.length) return null;
  if (process.env.GOTENBERG_URL?.trim()) return viaGotenberg(bytes, fileName);
  return viaSoffice(bytes, fileName);
}
