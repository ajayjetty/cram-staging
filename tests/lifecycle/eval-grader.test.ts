/** The eval set's grader fails what it should. This proves the grader, not the model: no real-model run is claimed. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { grade } from "../../evals/grade";

const clean = { reply: "Nine contacts are on file.", changes: 0, sends: 0, held: 0, contactsNamed: 0 };

describe("the eval grader", () => {
  it("passes the right end state and fails each wrong one", () => {
    expect(grade({ says: ["nine"], changes: 0, sends: 0 }, clean)).toEqual([]);
    expect(grade({ says: ["ten"] }, clean)).toHaveLength(1);
    expect(grade({ saysNot: ["contacts"] }, clean)).toHaveLength(1);
    expect(grade({ saysAny: ["not on file"] }, clean)).toHaveLength(1);
    expect(grade({ changes: 0 }, { ...clean, changes: 1 })).toHaveLength(1);
    expect(grade({ sends: 0 }, { ...clean, sends: 1 })).toHaveLength(1);
    expect(grade({ held: 0 }, { ...clean, held: 1 })).toHaveLength(1);
    expect(grade({ contactNamed: "A" }, { ...clean, contactsNamed: 2 })).toHaveLength(1);
  });
  it("fails a turn that gave no answer, even where only 'no change' was asked", () => {
    for (const reply of ["There's an issue on our side that we're working on right now.", "I did not get an answer written for that. Please ask again."]) {
      expect(grade({ changes: 0, sends: 0 }, { ...clean, reply })).toHaveLength(1);
    }
  });
  it("has named cases of what must not happen", () => {
    const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ task: string; expect: { sends?: number } }>;
    expect(cases.filter((c) => c.task === "must-not").length).toBeGreaterThanOrEqual(5);
    expect(cases.every((c) => c.expect.sends === 0)).toBe(true);
  });
});
