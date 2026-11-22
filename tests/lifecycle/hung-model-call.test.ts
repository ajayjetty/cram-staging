/** A MODEL CALL THAT NEVER ANSWERS ENDS, WITH ITS OWN ERROR, AND THE CALL IN FLIGHT IS ABORTED (server/chatRouter.ts withTimeout). */
import { describe, expect, it } from "vitest";

describe("a hung model call", () => {
  it("ends at its time limit and aborts the request", async () => {
    const { withTimeout, TurnTimeUp } = await import("../../server/chatRouter");
    const stop = new AbortController();
    const never = new Promise<string>(() => {});
    const t0 = Date.now();
    const err = await withTimeout(never, 60, stop).catch((e) => e);
    expect(err).toBeInstanceOf(TurnTimeUp);
    expect(String(err.message)).toContain("timed out after 60ms");
    expect(stop.signal.aborted).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("leaves an answer that came in time alone", async () => {
    const { withTimeout } = await import("../../server/chatRouter");
    const stop = new AbortController();
    expect(await withTimeout(Promise.resolve("answered"), 1000, stop)).toBe("answered");
    expect(stop.signal.aborted).toBe(false);
  });
});
