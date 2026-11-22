/** TEXT THE MODEL WROTE, ON A PUBLIC PAGE THE SERVER BUILDS, IS ESCAPED BY EVERY ESCAPER THE PAGES USE. */
import { describe, expect, it } from "vitest";

describe("a public page", () => {
  it("shows hostile words as words", async () => {
    const escapers = [(await import("../../server/micrositePublic")).esc, (await import("../../server/pageDesign")).esc, (await import("../../server/verticals/realestate/clientPage")).esc];
    for (const esc of escapers) {
      const out = esc(`<script>alert("x")</script><img src=x onerror='y'>&`);
      expect(out).not.toMatch(/<script|<img/);
      expect(out).not.toContain(`"x"`);
      expect(out).toContain("&lt;script");
    }
  });
});
