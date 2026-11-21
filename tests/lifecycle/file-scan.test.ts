/**
 * THE OPTIONAL VIRUS SCAN ON UPLOADS (FILE_SCAN_CMD).
 *
 * A stand-in scanner (a small shell script, made for this test) answers "infected" for a file that holds the standard
 * antivirus test string and "clean" otherwise. With it set: a clean file passes, the test file is refused, and a scanner
 * that cannot be run refuses the file too. With nothing set, nothing is scanned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The industry's harmless test string for antivirus software, assembled here so this source file is not itself flagged.
const TEST_STRING = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join("");
let dir = "", scanner = "";
const before = process.env.FILE_SCAN_CMD;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "cram-scanner-"));
  scanner = join(dir, "stand-in-scanner.sh");
  writeFileSync(scanner, '#!/bin/sh\nif grep -q "EICAR-STANDARD-ANTIVIRUS-TEST-FILE" "$1"; then exit 1; fi\nexit 0\n');
  chmodSync(scanner, 0o755);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  if (before === undefined) delete process.env.FILE_SCAN_CMD; else process.env.FILE_SCAN_CMD = before;
});

describe("the optional virus scan", () => {
  it("scans nothing when no scanner is set", async () => {
    const { fileRefusedByScan } = await import("../../server/_core/fileScan");
    delete process.env.FILE_SCAN_CMD;
    expect(await fileRefusedByScan(Buffer.from(TEST_STRING))).toBeNull();
  });

  it("passes a clean file and refuses the test file", async () => {
    const { fileRefusedByScan, FILE_INFECTED } = await import("../../server/_core/fileScan");
    process.env.FILE_SCAN_CMD = scanner;
    expect(await fileRefusedByScan(Buffer.from("a rent roll with nothing wrong in it"))).toBeNull();
    expect(await fileRefusedByScan(Buffer.from(`some bytes ${TEST_STRING} more bytes`))).toBe(FILE_INFECTED);
  });

  it("refuses the file when the scanner cannot be run", async () => {
    const { fileRefusedByScan, FILE_NOT_SCANNED } = await import("../../server/_core/fileScan");
    process.env.FILE_SCAN_CMD = join(dir, "no-such-scanner");
    expect(await fileRefusedByScan(Buffer.from("a clean file"))).toBe(FILE_NOT_SCANNED);
  });
});
