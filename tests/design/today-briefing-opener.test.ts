/**
 * A BRIEFING WITH NO OPENER TEXT HAS NO OPENER (issue #11).
 *
 * The stand-in model answers a side call with an empty string, by design. A successful
 * call with no text must leave the opener empty and must not store or render an error
 * sentence on Today, in the briefing text or in the morning email.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderBriefingEmail, renderBriefingText, writeOpener } from "../../server/briefing";

const payload = {
  dateISO: "2026-12-30",
  opener: "",
  since: [{ agentType: "system", line: "One new contact" }],
  needsYes: [],
  today: [],
  week: {},
};

describe("Today briefing opener", () => {
  it("stays empty when the model returns no text", async () => {
    const previous = process.env.MODEL_MODE;
    process.env.MODEL_MODE = "stand-in";
    try {
      const opener = await writeOpener({ name: "Juniper Street Commercial (demo)" }, payload as never);
      expect(opener).toBe("");
    } finally {
      if (previous === undefined) delete process.env.MODEL_MODE;
      else process.env.MODEL_MODE = previous;
    }
  });

  it("does not put an error sentence in the briefing text or email", () => {
    const text = renderBriefingText(payload as never);
    expect(text).not.toContain("Opener not written");
    expect(text.startsWith("Since yesterday:")).toBe(true);
    const email = renderBriefingEmail(payload as never, { businessName: "Juniper Street Commercial (demo)", colorPrimary: "#4f46e5" } as never);
    expect(email.text).not.toContain("Opener not written");
    expect(email.html).not.toContain("Opener not written");
  });

  it("Today leaves out the opener paragraph when both the opener and the link are empty", () => {
    const today = readFileSync("client/src/shell/Today.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(today).toContain('const opener = data?.briefing?.content.split("\\n\\n")[0] ?? "";');
    expect(today).toContain("{data.briefing && (opener || data.briefing.open) && (");
  });
});
