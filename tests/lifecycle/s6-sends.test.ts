/**
 * STEP 6, THE SEND TOOLS DECIDE NOTHING (the owner, 10-21): each send tool stays its own tool, with its hold; who it goes to,
 * which record and which words are Claude's typed inputs. Expected results are the rows this test saves:
 *  - four customers with email (Ada, Bo, Cy, Di); a saved audience of Ada and Bo; a campaign drafted for that audience.
 *  - send_campaign all_customers: held for all four (the draft's audience no longer narrows it by itself).
 *  - send_campaign with audienceId: held for Ada and Bo exactly.
 *  - resend_to_non_openers: the campaign Claude names (#id) and its subject; Cy did not open it, so the draft is for Cy alone,
 *    under the subject passed; with no campaignId nothing is drafted.
 *  - send_review_requests: the customers Claude chose (Bo, Di) exactly; no platform holds nothing; recent with no days is the
 *    last 30 days, said as the default (the bridge run 10-22, F6/04).
 * Nothing leaves: no email provider key is set, a hold is the end of each.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rows } from "./helpers";

let bizId = 0;
const ids: Record<string, number> = {};
let audience = 0, campaign = 0, sentCampaign = 0;

async function asBiz<T>(fn: (biz: never) => Promise<T>): Promise<T> {
  const { withBusinessScope } = await import("../../server/tenant");
  const { getBusinessById } = await import("../../server/db");
  return withBusinessScope(bizId, async () => fn((await getBusinessById(bizId)) as never));
}
const names = (out: unknown): string[] => ((out as { pending?: { recipients?: Array<{ name: string }> } }).pending?.recipients ?? []).map((r) => r.name).sort();

describe("step 6: the send tools take Claude's choices", () => {
  beforeAll(async () => {
    // The provider key is present for the hold to be made; nothing is sent by a hold.
    const { ENV } = await import("../../server/_core/env");
    (ENV as { resendApiKey: string; resendWebhookSecret: string }).resendApiKey = "test-hold-only";
    (ENV as { resendApiKey: string; resendWebhookSecret: string }).resendWebhookSecret = "test-opens";
    ({ bizId } = await newBusiness("s6"));
    for (const n of ["Ada", "Bo", "Cy", "Di"]) {
      ids[n] = (await one<{ id: number }>(`insert into customers ("businessId", name, email) values ($1, $2, $3) returning id`, [bizId, n, `${n.toLowerCase()}@example.com`])).id;
    }
    const { saveAudience } = await import("../../server/audiences");
    const { draftCampaign } = await import("../../server/campaigns");
    await asBiz(async () => {
      audience = await saveAudience(bizId, { name: "Ada and Bo", criteria: { customerIds: [ids.Ada, ids.Bo] } as never });
      campaign = await draftCampaign(bizId, { name: "Spring open house", channel: "email", words: "Come by Saturday.", segmentId: audience });
      sentCampaign = await draftCampaign(bizId, { name: "Summer note", channel: "email", words: "Hello." });
    });
    // The summer note went out to Ada and Cy; Ada opened it.
    await rows(`update campaigns set status = 'sent', "sentAt" = now() where id = $1`, [sentCampaign]);
    await rows(`insert into "campaignSends" ("businessId", "campaignId", "customerId", email, status, "openedAt") values ($1, $2, $3, 'ada@example.com', 'sent', now()), ($1, $2, $4, 'cy@example.com', 'sent', null)`, [bizId, sentCampaign, ids.Ada, ids.Cy]);
  });

  it("all_customers is every customer, whatever the draft was written for", async () => {
    const { execSendCampaign } = await import("../../server/routers");
    const out = await asBiz((biz) => execSendCampaign(biz, 0, { recipient: "all_customers", campaignId: campaign }, "send it to everyone"));
    expect(names(out), JSON.stringify(out)).toEqual(["Ada", "Bo", "Cy", "Di"]);
  });

  it("audienceId is that audience exactly", async () => {
    const { execSendCampaign } = await import("../../server/routers");
    const out = await asBiz((biz) => execSendCampaign(biz, 0, { recipient: "all_customers", campaignId: campaign, audienceId: audience }, "send it to Ada and Bo's list"));
    expect(names(out), JSON.stringify(out)).toEqual(["Ada", "Bo"]);
  });

  it("a resend is of the campaign named, for who did not open it, under the subject passed", async () => {
    const { execResendToNonOpeners } = await import("../../server/goalActions/resend");
    const none = await asBiz((biz) => execResendToNonOpeners(biz, 0, { subject: "Did you see this?" }));
    expect(none).toMatch(/nothing was drafted/i);
    const out = await asBiz((biz) => execResendToNonOpeners(biz, 0, { campaignId: sentCampaign, subject: "Did you see this?" }));
    const draft = await one<{ id: number; title: string; segmentId: number }>(`select id, title, "segmentId" from campaigns where "businessId" = $1 and title = 'Did you see this?'`, [bizId]);
    expect(draft.title, out).toBe("Did you see this?");
    const { audienceById } = await import("../../server/audiences");
    const seg = await asBiz(() => audienceById(bizId, draft.segmentId));
    expect((seg?.criteria as { customerIds?: number[] } | undefined)?.customerIds).toEqual([ids.Cy]);
    expect(out).toContain("1 of 2");
  });

  it("review asks go to the customers chosen; no site holds nothing; no days is the stated 30-day default", async () => {
    const { execSendReviewRequests } = await import("../../server/routers");
    const out = await asBiz((biz) => execSendReviewRequests(biz, 0, { platform: "google", customerIds: [ids.Bo, ids.Di] }));
    expect(names(out), JSON.stringify(out)).toEqual(["Bo", "Di"]);
    const noSite = await asBiz((biz) => execSendReviewRequests(biz, 0, { customerIds: [ids.Bo] }));
    expect(JSON.stringify(noSite)).toMatch(/which review site was not passed/);
    const noDays = await asBiz((biz) => execSendReviewRequests(biz, 0, { platform: "google", audience: "recent" }));
    expect(JSON.stringify(noDays)).toContain("Recent is read as the last 30 days, the default when no number of days is given.");
  });
});

/**
 * THE BROKERAGE'S SENDS (step 6): the listing owner email goes to the contact Claude passes (without one, who could get it is
 * listed and nothing is held); the broker check asks about exactly the listings passed (none passed, nothing is drafted).
 */
describe("step 6: the brokerage's sends take Claude's choices", () => {
  it("the listing owner email goes to the contact passed; none passed lists who could get it", async () => {
    const { bizId: b } = await newBusiness("s6-owner");
    const { tool } = await import("./helpers");
    await tool(b, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", title: "88 Quarry Rd", address: "88 Quarry Rd", city: "San Carlos", stated: ["address", "city"] } }, "taking on 88 Quarry Rd");
    const deal = await one<{ id: number }>(`select id from deals where "businessId" = $1 and title = '88 Quarry Rd'`, [b]);
    await tool(b, "change_record", { kind: "deal_party", op: "add", patch: { dealId: deal.id, person: { name: "Quarry Holdings", email: "owner@quarry.example" }, role: "landlord" } }, "the landlord is Quarry Holdings");
    const landlord = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Quarry Holdings'`, [b]);
    let intake = await rows<{ id: number }>(`select id from "intakeRecords" where "businessId" = $1 and "dealId" = $2`, [b, deal.id]);
    if (!intake.length) {
      await tool(b, "change_record", { kind: "intake", op: "open", patch: { dealId: deal.id } }, "open the list for 88 Quarry");
      intake = await rows<{ id: number }>(`select id from "intakeRecords" where "businessId" = $1 and "dealId" = $2`, [b, deal.id]);
    }
    expect(intake.length).toBe(1);
    const { withBusinessScope } = await import("../../server/tenant");
    const { askListingOwner } = await import("../../server/verticals/realestate/entities/intakeDoor");
    const heldBefore = (await rows(`select id from "aiTasks" where "businessId" = $1 and payload->'heldStep'->>'tool' = 'email_person'`, [b])).length;
    const listed = await withBusinessScope(b, () => askListingOwner(b, intake[0].id, "", "ask the owner for the rest"));
    expect(listed).toContain(`#${landlord.id} Quarry Holdings`);
    expect((await rows(`select id from "aiTasks" where "businessId" = $1 and payload->'heldStep'->>'tool' = 'email_person'`, [b])).length).toBe(heldBefore);
    const held = await withBusinessScope(b, () => askListingOwner(b, intake[0].id, "", "ask the owner for the rest", landlord.id));
    const step = await one<{ to: string }>(`select payload->'heldStep'->'args'->>'to' as to from "aiTasks" where "businessId" = $1 and payload->'heldStep'->>'tool' = 'email_person' order by id desc limit 1`, [b]);
    expect(step.to, held).toBe("owner@quarry.example");
  });

  it("the broker check with no listings passed drafts nothing", async () => {
    const { bizId: b } = await newBusiness("s6-check");
    const { tool } = await import("./helpers");
    await tool(b, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Kestrel Bakery" }, sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"], stated: ["sizeMinSf", "sizeMaxSf", "areas"], said: "2,500 to 3,500 SF in San Carlos" } }, "new client");
    const s = await one<{ id: number }>(`select id from searches where "businessId" = $1`, [b]);
    const before = (await rows(`select id from "aiTasks" where "businessId" = $1`, [b])).length;
    const out = await tool(b, "check_listings", { searchId: s.id }, "check with the brokers on Kestrel's shortlist");
    expect(out.text).toMatch(/No listings were chosen|nothing was drafted/i);
    expect((await rows(`select id from "aiTasks" where "businessId" = $1`, [b])).length).toBe(before);
  });
});
