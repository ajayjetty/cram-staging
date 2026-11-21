/**
 * A PAGE SAYS ONLY WHAT IS ON FILE, WITH NO EM DASH (pass 2, N11, 10-21: page #291 called a suite on Industrial Road "industrial
 * space", "configured for immediate occupancy" (available 2027-01-01) and "utilities ... included" for Full Service, and its
 * heading read "282 Foundry Road, Suite 100C, San Carlos"). The writer's call stood in: it is handed the page's instruction
 * and gives back copy with dashes. Expected:
 *  - the instruction says the place and the offer are only as stated, a street's name says nothing of the space, and no dashes;
 *  - the page kept has no em dash in its words; a dash between words is a comma.
 */
import { describe, expect, it, vi } from "vitest";
import { newBusiness, inAccount } from "./helpers";

const told: string[] = [];
vi.mock("../../server/_core/llm", async (o) => ({
  ...(await o()),
  invokeLLM: async (p: { messages?: Array<{ role: string; content: unknown }> }) => {
    told.push(String(p.messages?.find((m) => m.role === "user")?.content ?? ""));
    return { choices: [{ message: { content: JSON.stringify({
      targetKeyword: "suite for lease San Carlos", metaDescription: "2,868 SF at 282 Foundry Road — San Carlos.", heroHeadline: "Suite 100C — San Carlos", heroSubhead: "2,868 SF available January 1, 2027.", ctaText: "Ask about it",
      sections: [{ type: "rich_text", heading: "282 Foundry Road, Suite 100C — San Carlos", body: "A 2,868 SF suite — available January 1, 2027." }],
    }) }, finish_reason: "stop" }] };
  },
}));

describe("N11: a page's words", () => {
  it("are only as stated, with no em dash", async () => {
    const { bizId } = await newBusiness("n11");
    const { getBusinessById } = await import("../../server/db");
    const { withBusinessScope } = await import("../../server/tenant");
    const { generateMicrosite } = await import("../../server/routers/microsites");
    const biz = await inAccount(bizId, () => getBusinessById(bizId));
    const site = await withBusinessScope(bizId, () => generateMicrosite(biz, "event", "282 Foundry Road, Suite 100C, San Carlos", "a page for the suite",
      { keyFacts: [{ label: "Size", value: "2,868 SF" }, { label: "Lease", value: "Full Service" }, { label: "Available", value: "January 1, 2027" }] } as never));
    expect(told[0]).toContain("THE PLACE AND THE OFFER ARE ONLY AS STATED");
    expect(told[0]).toContain("a street called\nIndustrial Road is not an industrial space");
    expect(told[0]).toContain("No em dashes and no en dashes as punctuation");
    const words = JSON.stringify({ h: site.heroHeadline, s: site.heroSubhead, m: site.metaDescription, sections: site.sections });
    expect(words).not.toContain("—");
    expect((site.sections as Array<{ heading?: string }>)[0].heading).toBe("282 Foundry Road, Suite 100C, San Carlos");
  });
});
