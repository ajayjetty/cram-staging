/**
 * STEP 6, THE SITE TOOLS DECIDE NOTHING (the owner, 10-21): each site tool stays its own tool, with its hold; which page, what
 * phrase and where a photo goes are Claude's. Expected results are the values this test passes:
 *  - the page audit states every live page with its age: a page changed 10 days ago and one changed 200 days ago are both
 *    listed, oldest first, and a draft is not; a past date a page states is named. No age rule leaves one out.
 *  - rewrite_on_page with no pages, a page with no phrase, or a page that is not his, rewrites nothing.
 */
import { describe, expect, it } from "vitest";
import { newBusiness } from "./helpers";

describe("step 6: the site tools take Claude's choices", () => {
  it("the page audit lists every live page with its age, oldest first", async () => {
    const { stalePages } = await import("../../server/goalActions/stalePages");
    const now = Date.parse("2026-10-21T12:00:00Z");
    const day = 86_400_000;
    const out = stalePages([
      { id: 1, title: "Fresh", slug: "fresh", status: "published", updatedAt: new Date(now - 10 * day), createdAt: new Date(now - 300 * day) },
      { id: 2, title: "Old", slug: "old", status: "published", updatedAt: new Date(now - 200 * day), createdAt: new Date(now - 300 * day), endDate: "2026-09-30" },
      { id: 3, title: "Draft", slug: "draft", status: "draft", updatedAt: new Date(now - 400 * day), createdAt: new Date(now - 400 * day) },
    ], now);
    expect(out.map((p) => [p.id, p.ageDays])).toEqual([[2, 200], [1, 10]]);
    expect(out[0].reasons.join(" ")).toContain("2026-09-30");
  });

  it("rewrite_on_page rewrites nothing without the pages and their phrases", async () => {
    const { bizId } = await newBusiness("s6-site");
    const { withBusinessScope } = await import("../../server/tenant");
    const { getBusinessById } = await import("../../server/db");
    const { execRewriteOnPage } = await import("../../server/goalActions/onPage");
    const biz = await withBusinessScope(bizId, () => getBusinessById(bizId));
    expect(await withBusinessScope(bizId, () => execRewriteOnPage(biz as never, 0, {}))).toMatch(/No page was rewritten/);
    expect(await withBusinessScope(bizId, () => execRewriteOnPage(biz as never, 0, { pages: [{ id: 5 }] }))).toMatch(/No page was rewritten/);
    expect(await withBusinessScope(bizId, () => execRewriteOnPage(biz as never, 0, { pages: [{ id: 99999, phrase: "emergency plumber" }] }))).toMatch(/not a published page/);
  });
});
