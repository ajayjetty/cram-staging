/**
 * THE WORKSPACE'S NOW, ONLY THIS CHAT'S WORK (the owner's priority, 10-21, part 1; M18: every chat showed "reading" while any one
 * file was read). Pure (workspaceLines.ts). Expected:
 *  - this chat's answer being written, with its current step in his words and its clock;
 *  - this chat's file being read, with its clock from the upload and how long its reports usually take; a waiting one said so;
 *  - another chat's running work and its file never shown here; this chat's own work by its own words, its read said once;
 *  - nothing running: no line.
 */
import { describe, expect, it } from "vitest";
import { clockSaid, nowLines } from "@/shell/workspaceLines";

const T0 = 1_000_000_000_000;
const reads = { since: 1, finished: false, listings: 0, line: "", usual: { low: 6, high: 6 }, files: [
  { documentId: 450, fileName: "Retail_Portfolio_V2.pdf", state: "reading" as const, uploadedAt: T0, saved: 0 },
  { documentId: 451, fileName: "Industrial_Q3.pdf", state: "waiting" as const, saved: 0 },
] };

describe("p2: the workspace's NOW", () => {
  it("says only this chat's work, in plain words, with its clocks", () => {
    const lines = nowLines({
      thread: 7, now: T0 + 130_000, workAt: T0 + 128_000,
      turn: { since: T0 + 100_000, step: "Looking up your San Carlos listings" },
      reads,
      work: [
        { id: 1, label: "reading Retail_Portfolio_V2.pdf", thread: 7, elapsedSeconds: 120 },
        { id: 2, label: "drafting the LOI", thread: 7, elapsedSeconds: 40 },
        { id: 3, label: "reading Another_Chat.pdf", thread: 9, elapsedSeconds: 300 },
      ],
    }).map((l) => l.text);
    expect(lines).toEqual([
      "Working on your answer: looking up your San Carlos listings, 30 s",
      "Reading Retail_Portfolio_V2.pdf: 2 min 10 s, usually about 6 min",
      "Industrial_Q3.pdf: waiting its turn",
      // While one of this chat's files is read, its clock is the one clock on the panel: other work is said by its words alone.
      "Drafting the LOI",
    ]);
    expect(lines.join("\n")).not.toContain("Another_Chat");
    expect(lines.join("\n")).not.toMatch(/—/);
  });

  it("says nothing for another chat's work, and nothing when nothing runs", () => {
    expect(nowLines({ thread: 8, now: T0, workAt: T0, turn: null, reads: null, work: [{ id: 3, label: "reading Another_Chat.pdf", thread: 9, elapsedSeconds: 300 }] })).toEqual([]);
    expect(clockSaid(45_000)).toBe("45 s");
    expect(clockSaid(130_000)).toBe("2 min 10 s");
  });
});
