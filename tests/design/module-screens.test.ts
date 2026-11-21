/**
 * A screen of a switched-off module is not reachable by its address (client/src/shell/modulesOn.ts).
 */
import { describe, expect, it } from "vitest";
import { moduleOfScreen, screenAllowed } from "../../client/src/shell/modulesOn";

const DEFAULT_ON = ["file-reading", "form-filling", "real-estate"];

describe("screens of switched-off modules", () => {
  it("knows which module a screen belongs to", () => {
    expect(moduleOfScreen("/receptionist")).toBe("phone-answering");
    expect(moduleOfScreen("/app/chats")).toBe("inbox");
    expect(moduleOfScreen("/marketer")).toBe("front-of-house");
    expect(moduleOfScreen("/design-studio")).toBe("front-of-house");
    expect(moduleOfScreen("/app")).toBeNull();
    expect(moduleOfScreen("/app/settings")).toBeNull();
    expect(moduleOfScreen("/designers")).toBeNull();
  });

  it("shows a core screen always and a module screen only while its module is on", () => {
    for (const core of ["/", "/signin", "/app", "/app/deals", "/app/settings"]) expect(screenAllowed(core, DEFAULT_ON), core).toBe(true);
    for (const off of ["/receptionist", "/app/chats", "/marketer", "/reputation", "/paid-ads", "/social-media", "/audit"]) expect(screenAllowed(off, DEFAULT_ON), off).toBe(false);
    expect(screenAllowed("/app/chats", [...DEFAULT_ON, "inbox"])).toBe(true);
    // Before the server has answered, nothing is hidden on a guess.
    expect(screenAllowed("/marketer", null)).toBe(true);
  });
});
