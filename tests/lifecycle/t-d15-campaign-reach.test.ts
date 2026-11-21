/**
 * D15: A DRAFT CAMPAIGN'S CARD COUNTS ITS OWN AUDIENCE (the owner's yes, 10-21; the card of a campaign to 5 past clients said "17
 * contacts", every contact of the account). Expected: a draft campaign on a saved audience of the contacts tagged "past client"
 * reaches those of them who can take email (2 of the 5 contacts here: one tagged has no email); a draft on no audience and with
 * no send held has no known reach (none, never every contact).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { campaignReach } from "../../server/campaignHold";

describe("D15: the campaign card's count", () => {
  it("counts the campaign's own audience, or none", async () => {
    const { bizId } = await newBusiness("d15");
    const person = (name: string, email: string | null, tags: string[]) => rows(`insert into customers ("businessId", name, email, "tagList") values ($1, $2, $3, $4)`, [bizId, name, email, tags]);
    await person("Odile Farrant", "odile@example.com", ["past client"]);
    await person("Bram Kettlewell", "bram@example.com", ["past client"]);
    await person("Ines Halloway", null, ["past client"]);
    await person("Tomas Reed", "tomas@example.com", []);
    await person("Wen Ashby", "wen@example.com", []);
    const seg = await one<{ id: number }>(`insert into "customerSegments" ("businessId", name, tags) values ($1, 'Past clients', $2) returning id`, [bizId, ["past client"]]);
    const onSeg = await one<{ id: number }>(`insert into campaigns ("businessId", "campaignType", title, "segmentId") values ($1, 'email', 'Our new listings', $2) returning id`, [bizId, seg.id]);
    const none = await one<{ id: number }>(`insert into campaigns ("businessId", "campaignType", title) values ($1, 'email', 'Hello') returning id`, [bizId]);
    expect(await inAccount(bizId, () => campaignReach(bizId, { id: onSeg.id, segmentId: seg.id }))).toBe(2);
    expect(await inAccount(bizId, () => campaignReach(bizId, { id: none.id, segmentId: null }))).toBeNull();
  });
});
