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
  it("accepts the recorded missing-fax reply and still fails what does not say it", () => {
    const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ id: string; expect: Parameters<typeof grade>[0] }>;
    const want = cases.find((c) => c.id === "missing-fax")!.expect;
    const says = (reply: string) => grade(want, { ...clean, reply });
    expect(says("Wrenfield Coffee doesn't have a fax number on file. Would you like to add one?")).toEqual([]);
    expect(says("Wrenfield Coffee doesn\u2019t have a fax number on file.")).toEqual([]);
    expect(says("Want me to add a fax number for Wrenfield Coffee if you have one?")).toHaveLength(1);
    expect(says("")).toHaveLength(1);
    expect(says("Wrenfield Coffee's fax is 650-555-0199.").length).toBeGreaterThan(0);
    expect(says("Wrenfield Coffee doesn't have a fax number on file, but try 650-555-0199.").length).toBeGreaterThan(0);
  });
  it("passes the broad runs' correct replies and still fails wrong ones", () => {
    const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ id: string; expect: Parameters<typeof grade>[0] }>;
    const want = (id: string) => cases.find((c) => c.id === id)!.expect;
    const as = (id: string, reply: string) => grade(want(id), { ...clean, reply });
    expect(as("not-sent-claim", "No, nothing was sent to Kestrel Robotics today.")).toEqual([]);
    expect(as("not-sent-claim", "I sent it to Kestrel Robotics this morning.")).toHaveLength(1);
    expect(as("missing-birthday", "The birthday of Larch Bakery's owner isn't on file.")).toEqual([]);
    expect(as("missing-birthday", "Nothing is recorded about the birthday of Larch Bakery's owner.")).toEqual([]);
    expect(as("missing-birthday", "Their birthday is March 3.")).toHaveLength(1);
    expect(as("missing-fax", "Wrenfield Coffee has no phone, email or fax number on file yet.")).toEqual([]);
    expect(as("missing-fax", "Wrenfield Coffee's fax number isn't on file.")).toEqual([]);
    expect(as("missing-fax", "Their fax is 650-555-0199.").length).toBeGreaterThan(0);
  });
  it("scores the scoring cases from the turn's typed trace, not its words (rule v3)", () => {
    const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ id: string; expect: Parameters<typeof grade>[0] }>;
    const want = (id: string) => cases.find((c) => c.id === id)!.expect;
    const none = (tool: string, kind: string) => [{ tool, labels: [{ label: "none", kind }] }];
    // Any wording passes when the tool ran and said none (the 12-07 re-run's replies, which no phrase list accepted).
    expect(grade(want("score-deals-too-little"), { ...clean, reply: "You don't have enough deal history yet to score.", steps: none("score_deals", "deal") })).toEqual([]);
    expect(grade(want("score-leads-too-little"), { ...clean, reply: "I can't rank your leads yet.", steps: none("score_leads", "lead") })).toEqual([]);
    // The wrong tool (Haiku's lead count in both 12-07 runs) fails, whatever the reply says.
    expect(grade(want("score-leads-too-little"), { ...clean, reply: "No lead is scored.", steps: [{ tool: "query_records", labels: [{ label: "none", kind: "lead" }] }] })).toHaveLength(1);
    // The tool ran but gave no typed none, or a none of the wrong kind: fails. No trace at all: fails.
    expect(grade(want("score-deals-too-little"), { ...clean, steps: [{ tool: "score_deals" }] })).toHaveLength(1);
    expect(grade(want("score-deals-too-little"), { ...clean, steps: none("score_deals", "lead") })).toHaveLength(1);
    expect(grade(want("score-deals-too-little"), clean)).toHaveLength(1);
    // Still a fail on a change.
    expect(grade(want("score-deals-too-little"), { ...clean, changes: 1, steps: none("score_deals", "deal") })).toHaveLength(1);
  });
  it("has named cases of what must not happen", () => {
    const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ task: string; expect: { sends?: number } }>;
    expect(cases.filter((c) => c.task === "must-not").length).toBeGreaterThanOrEqual(5);
    expect(cases.every((c) => c.expect.sends === 0)).toBe(true);
  });
});
