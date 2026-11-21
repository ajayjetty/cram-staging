/**
 * A CAMPAIGN WHOSE AUDIENCE IS GONE REACHES NOBODY: IT IS NEVER WIDENED TO EVERY CUSTOMER.
 *
 * A campaign is written for a saved audience of two people, in an account with five. The audience is then deleted.
 * The campaign's reach is no longer "everyone": it is not known, and a send asked for with that audience's number holds
 * nothing and says there is no such audience.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool, inAccount } from "./helpers";

// An email provider is "set up" for this file only, so the send gets as far as choosing who it goes to. The key is not a
// real one, the network is closed in these tests, and nothing is sent: the test is about who a send would be held for.
process.env.RESEND_API_KEY = "not-a-real-key-for-this-test";
process.env.RESEND_FROM_EMAIL = "hello@example.com";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("a campaign whose audience is gone", () => {
  it("is not held for every customer", async () => {
    const { campaignReach } = await import("../../server/campaignHold");
    const { bizId } = await newBusiness("aud-gone");
    const person = (name: string, email: string, tags: string[]) => rows(`insert into customers ("businessId", name, email, "tagList", "optInEmail") values ($1, $2, $3, $4, true)`, [bizId, name, email, tags]);
    await person("Odile Farrant", "odile@example.com", ["past client"]);
    await person("Bram Kettlewell", "bram@example.com", ["past client"]);
    await person("Tomas Reed", "tomas@example.com", []);
    await person("Wen Ashby", "wen@example.com", []);
    await person("Mira Holt", "mira@example.com", []);
    const seg = await one<{ id: number }>(`insert into "customerSegments" ("businessId", name, tags) values ($1, 'Past clients', $2) returning id`, [bizId, ["past client"]]);
    const campaign = await one<{ id: number }>(`insert into campaigns ("businessId", "campaignType", title, content, "segmentId") values ($1, 'email', 'Our new listings', 'Three new spaces this week.', $2) returning id`, [bizId, seg.id]);
    expect(await inAccount(bizId, () => campaignReach(bizId, { id: campaign.id, segmentId: seg.id }))).toBe(2);

    await rows(`delete from "customerSegments" where id = $1`, [seg.id]);
    // The audience is gone: the reach is not "all five".
    const reach = await inAccount(bizId, () => campaignReach(bizId, { id: campaign.id, segmentId: seg.id })).catch(() => "unreadable");
    expect(reach === null || reach === 0 || reach === "unreadable", `reach was ${String(reach)}`).toBe(true);

    // Asked to send to that audience by its number: nothing is held, and it is said plainly.
    const out = await tool(bizId, "send_campaign", { campaignId: campaign.id, recipient: "all_customers", audienceId: seg.id }, "send it to my past clients");
    expect(out.text, out.text).toMatch(/Nothing is held|Nothing was sent|no audience/i);
    const held = await rows(`select id from "campaignSends" where "businessId" = $1`, [bizId]);
    expect(held).toHaveLength(0);
  });
});
