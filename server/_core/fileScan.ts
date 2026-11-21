/**
 * AN OPTIONAL VIRUS SCAN ON EVERY UPLOADED FILE.
 *
 * Cram ships no scanner. Set FILE_SCAN_CMD to a command on this machine that takes a file's path as its last argument,
 * exits 0 for a clean file and 1 for an infected one (ClamAV's `clamscan --no-summary` and `clamdscan` both do). Every
 * upload is then written to a private temporary file, scanned, and removed. An infected file is refused. A scanner that
 * cannot be run, or that answers anything else, also refuses the file: with a scan asked for, an unscanned file is not
 * let through. Unset (the default), nothing is scanned.
 *
 * This file imports nothing of ours.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SCAN_TIMEOUT_MS = 60_000;
export const FILE_INFECTED = "This file was refused: the virus scanner found something in it.";
export const FILE_NOT_SCANNED = "This file was refused: it could not be scanned just now.";

/** Why an uploaded file is refused by the scan; null when it is clean, or when no scan is set up. */
export async function fileRefusedByScan(bytes: Buffer): Promise<string | null> {
  const cmd = (process.env.FILE_SCAN_CMD ?? "").trim();
  if (!cmd) return null;
  const parts = cmd.split(" ").filter(Boolean); // parse-only: a command line split at its spaces
  const dir = await mkdtemp(path.join(tmpdir(), "cram-scan-"));
  const file = path.join(dir, "upload");
  try {
    await writeFile(file, bytes, { mode: 0o600 });
    const code = await new Promise<number | null>((done) => {
      let over = false;
      const child = spawn(parts[0], [...parts.slice(1), file], { stdio: "ignore" });
      const timer = setTimeout(() => { if (!over) { over = true; child.kill("SIGKILL"); done(null); } }, SCAN_TIMEOUT_MS);
      child.on("error", () => { if (!over) { over = true; clearTimeout(timer); done(null); } });
      child.on("close", (c) => { if (!over) { over = true; clearTimeout(timer); done(c); } });
    });
    if (code === 0) return null;
    if (code === 1) return FILE_INFECTED;
    console.error(`[file scan] the scanner did not give an answer (exit ${code === null ? "none" : code}); the file was refused`);
    return FILE_NOT_SCANNED;
  } catch (e) {
    console.error(`[file scan] the scan could not be made: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return FILE_NOT_SCANNED;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch((e) => { console.warn(`[file scan] the temporary copy was not removed: ${(e as Error)?.message ?? e}`); });
  }
}
