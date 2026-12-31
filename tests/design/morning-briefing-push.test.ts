import { describe, expect, it } from "vitest";
import { morningBriefingPushBody } from "../../server/briefing";

const noYes = [] as Array<{ icon: string; label: string; link: string }>;
const noList = undefined as Array<{ taskId: number; title: string; level: "urgent" | "soon" | "normal"; reason: string; captured: boolean }> | undefined;
const oneYes = [{ icon: "check", label: "Send the lease", link: "/app/today" }];
const oneTask = [{ taskId: 1, title: "Call the owner", level: "normal" as const, reason: "on your list", captured: false }];

describe("morning briefing push body (#23)", () => {
  it("needs a yes: counts approvals, and adds the list count when there is one", () => {
    expect(morningBriefingPushBody({ needsYes: oneYes, yourList: noList, opener: "" })).toBe("1 thing needs your yes.");
    expect(morningBriefingPushBody({ needsYes: oneYes, yourList: oneTask, opener: "" })).toBe("1 thing needs your yes, and 1 on your list.");
    expect(
      morningBriefingPushBody({
        needsYes: [...oneYes, ...oneYes],
        yourList: [...oneTask, ...oneTask],
        opener: "",
      }),
    ).toBe("2 things need your yes, and 2 on your list.");
  });

  it("list only: counts the things on your list today", () => {
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: oneTask, opener: "" })).toBe("1 thing on your list today.");
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: [...oneTask, ...oneTask], opener: "" })).toBe("2 things on your list today.");
  });

  it("opener only: uses the trimmed opener, cut at 120 characters", () => {
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: noList, opener: "  Two deals moved to LOI today.  " })).toBe("Two deals moved to LOI today.");
    const long = "x".repeat(130);
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: noList, opener: long })).toBe("x".repeat(120));
  });

  it("all empty: returns null so the scheduler sends no push at all", () => {
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: [], opener: "" })).toBeNull();
    expect(morningBriefingPushBody({ needsYes: noYes, yourList: noList, opener: "   " })).toBeNull();
  });
});
