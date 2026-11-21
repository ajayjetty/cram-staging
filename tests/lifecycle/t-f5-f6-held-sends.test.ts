/**
 * THE BRIDGE RUN 10-22, F5/05 AND F6/04: the same tool calls the stand-in made, on a throwaway database. Expected results are
 * the rows this test saves and reads back:
 *  - F1/01 opens Ravenwood Pottery's search; F1/03 files a survey of four listings for that search (no deal yet, so the
 *    survey's dealId is null); F1/05 opens the deal from the search (searches.dealId is the deal).
 *  - F5/05 email_document {dealId, toRole tenant, document survey, documentId <the survey>, toContactId <Ravenwood>}: the
 *    survey is found as the deal's own search's, and the email is HELD on a task (heldSends status held, never sent).
 *    Ravenwood's address in this test data is the owner's own (his instruction for test contacts with no email).
 *  - A survey made for ANOTHER client's search, named by its id on this deal: still not this deal's, nothing held.
 *  - F6/04 send_review_requests {platform google, audience recent}: with no days, recent is the last 30 days, said as the
 *    default; the clients seen in that window are in the ask, one seen 90 days ago is not; nothing is sent.
 * Nothing leaves: no email provider key is set and the network is cut (setup.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

let userId = 0;
/** One tool call inside the owner's own chat turn (the turn's signed-in person is him), as the chat makes it. */
async function asOwner(name: string, args: Record<string, unknown>, said: string) {
  const { withTurnPayload, setTurnUser } = await import("../../server/_core/turnPayload");
  return (await withTurnPayload(async () => { setTurnUser(userId); return tool(bizId, name, args, said); })).result;
}
let bizId = 0, search = 0, client = 0, survey = 0, deal = 0, otherSurvey = 0;
const listings: number[] = [];

describe("bridge 10-22: F5/05 survey email and F6/04 review asks are held", () => {
  beforeAll(async () => {
    ({ bizId, userId } = await newBusiness("f5f6"));
    const made = [
      ["1180 Foundry Rd", "San Carlos", 5200], ["2600 Spring St", "Redwood City", 5000],
      ["1450 Broadway", "Redwood City", 5600], ["775 Old Mill Rd", "San Carlos", 4500],
    ] as const;
    for (const [address, town, sf] of made) {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, town, sfMin: sf, sfMax: sf, availability: "Available now" } }, `${sf} SF at ${address}`);
    }
    for (const [address] of made) listings.push((await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, address])).id);
    // F1/01, as the stand-in passed it.
    const said = "New client Ravenwood Pottery, about 5,000 sf of flex in San Carlos or Redwood City, up to $1.75 NNN, need it by spring";
    await tool(bizId, "change_record", { op: "open", kind: "client_search", patch: { said, uses: ["flex"], areas: ["San Carlos", "Redwood City"], basis: "nnn", client: { name: "Ravenwood Pottery" }, stated: ["sizeMinSf", "sizeMaxSf", "sizeAbout", "rentValue", "basis", "areas", "uses"], rentValue: 1.75, sizeAbout: true, sizeMaxSf: 5000, sizeMinSf: 5000 } }, said);
    const s = await one<{ id: number; clientContactId: number }>(`select id, "clientContactId" from searches where "businessId" = $1`, [bizId]);
    search = s.id; client = s.clientContactId;
    // Test data only: a contact with no email is given the owner's own address.
    await rows(`update customers set email = 'owner@example.com', "optInEmail" = true where id = $1`, [client]);
    // F1/03: the survey for the search, before any deal.
    const f3 = await tool(bizId, "fill_document", { survey: { listings, searchId: search }, document: "survey" }, "Put the top five in a survey for them");
    const sv = await rows<{ id: number; dealId: number | null; searchId: number | null; status: string }>(`select id, "dealId", "searchId", status, "gateHeldUntilShared", "heldUntilShared", (sections is not null) as "hasSections" from deliverables where "businessId" = $1 and kind = 'availability_survey'`, [bizId]);
    console.log(`[F1/03] ${JSON.stringify(sv)}\n${f3.text}`);
    expect(sv, f3.text).toHaveLength(1);
    survey = sv[0].id;
    // The survey's cover note is the model's (none here): it is filed as the stand-in's run filed it, composed and private
    // for his look until he sends it (F1/03: "private, nothing sent").
    await rows(`update deliverables set sections = '[{"kind":"cover","text":"Four places that fit."}]'::jsonb, status = 'needs_owner', "gateHeldUntilShared" = true where id = $1`, [survey]);
    expect(sv[0].dealId).toBeNull();
    expect(sv[0].searchId).toBe(search);
    // F1/05: the deal opened from the search.
    const f5 = await tool(bizId, "change_record", { op: "open_deal", kind: "deal", patch: { city: "Redwood City", kind: "tenant_rep", title: "Ravenwood Pottery, 2600 Spring St", stated: [], address: "2600 Spring St", clientId: client, searchId: search, marketListingId: listings[1] } }, "They like the second one, open a deal");
    deal = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId])).id;
    expect((await one<{ dealId: number }>(`select "dealId" from searches where id = $1`, [search])).dealId, f5.text).toBe(deal);
    // Another client's search and its survey: never this deal's.
    await tool(bizId, "change_record", { op: "open", kind: "client_search", patch: { said: "Kestrel Bakery, 2,500 SF in San Carlos", client: { name: "Kestrel Bakery" }, areas: ["San Carlos"], sizeMinSf: 2500, sizeMaxSf: 2500, stated: ["sizeMinSf", "sizeMaxSf", "areas"] } }, "new client Kestrel");
    const other = (await one<{ id: number }>(`select id from searches where "businessId" = $1 and id <> $2`, [bizId, search])).id;
    await tool(bizId, "fill_document", { survey: { listings: [listings[0]], searchId: other }, document: "survey" }, "a survey for Kestrel");
    otherSurvey = (await one<{ id: number }>(`select id from deliverables where "businessId" = $1 and kind = 'availability_survey' and "searchId" = $2`, [bizId, other])).id;
  });

  it("F5/05: the survey of the deal's own search is found and the email is held, nothing sent", async () => {
    const status = (await one<{ status: string }>(`select status from deliverables where id = $1`, [survey])).status;
    const out = await asOwner("email_document", { dealId: deal, toRole: "tenant", document: "survey", documentId: survey, toContactId: client }, "Email the survey to Ravenwood's contact");
    console.log(`[F5/05] survey #${survey} status ${status}\n${out.text}`);
    expect(out.text).not.toMatch(/No survey made here is on file/);
    const held = await rows<{ status: string; sentAt: Date | null; documentId: number | null; dealId: number | null }>(
      `select status, "sentAt", "documentId", "dealId" from "heldSends" where "businessId" = $1`, [bizId]);
    console.log(`[F5/05] heldSends: ${JSON.stringify(held)}`);
    expect(held, out.text).toHaveLength(1);
    expect(held[0].status).toBe("held");
    expect(held[0].sentAt).toBeNull();
    expect(held[0].documentId).toBe(survey);
  });

  it("a survey of another client's search, named on this deal, is not this deal's: nothing held", async () => {
    const before = (await rows(`select id from "heldSends" where "businessId" = $1`, [bizId])).length;
    await rows(`update deliverables set sections = '[{"kind":"cover","text":"One place."}]'::jsonb, status = 'needs_owner', "gateHeldUntilShared" = true where id = $1`, [otherSurvey]);
    const out = await asOwner("email_document", { dealId: deal, document: "survey", documentId: otherSurvey, toContactId: client }, "email Kestrel's survey to Ravenwood");
    console.log(`[other search] ${out.text}`);
    expect(out.text).toMatch(/No availability survey made here is on file for \*\*Ravenwood Pottery, 2600 Spring St\*\*/);
    expect((await rows(`select id from "heldSends" where "businessId" = $1`, [bizId])).length).toBe(before);
  });

  it("F6/04: recent with no days is the last 30 days, said as the default; held for his yes, nothing sent", async () => {
    // Two clients seen lately, one 90 days ago; each with the owner's own address (test data; one address per contact
    // is the table's rule, so his own with a plus tag).
    for (const [name, ago, tag] of [["Odile Fairbairn", 5, "odile"], ["Garrick Lund", 20, "garrick"], ["Bram Kettlewell", 90, "bram"]] as const) {
      await rows(`insert into customers ("businessId", name, email, "optInEmail", "lastVisitDate") values ($1, $2, $3, true, now() - ($4 || ' days')::interval)`, [bizId, name, `owner+${tag}@example.com`, String(ago)]);
    }
    await rows(`update customers set "lastVisitDate" = now() - interval '200 days' where id = $1`, [client]);
    const args = { audience: "recent", platform: "google" };
    const { withBusinessScope } = await import("../../server/tenant");
    await import("../../server/routers");
    const { holdRefusalFor, holdNoteFor } = await import("../../server/holdNotes");
    const refused = await withBusinessScope(bizId, () => holdRefusalFor("send_review_requests", bizId, args, "Ask my recent clients for a Google review"));
    expect(refused).toBeNull();
    const note = await withBusinessScope(bizId, () => holdNoteFor("send_review_requests", bizId, args, "Ask my recent clients for a Google review"));
    console.log(`[F6/04] hold note: ${note}`);
    expect(note).toContain("Odile Fairbairn");
    expect(note).toContain("Garrick Lund");
    expect(note).not.toContain("Bram Kettlewell");
    expect(note).toContain("Recent is read as the last 30 days, the default when no number of days is given.");
    // As the chat holds it (chatRouter.ts, band 3): the step saved for his yes with that note, nothing run.
    const { saveHeldStep } = await import("../../server/heldSteps");
    const saved = await withBusinessScope(bizId, () => saveHeldStep(bizId, { tool: "send_review_requests", args, said: "Ask my recent clients for a Google review", why: "Reaches customers", shown: note }));
    const step = await one<{ tool: string; shown: string }>(`select payload->'heldStep'->>'tool' as tool, payload->'heldStep'->>'shown' as shown from "aiTasks" where id = $1`, [saved]);
    console.log(`[F6/04] held step #${saved}: ${JSON.stringify(step)}`);
    expect(step.tool).toBe("send_review_requests");
    const { execSendReviewRequests } = await import("../../server/routers");
    const { ENV } = await import("../../server/_core/env");
    (ENV as { resendApiKey: string }).resendApiKey = "test-hold-only";
    // What his yes would run: the recipient picker with exactly them, still waiting for his Send (nothing goes from here).
    const run = await withBusinessScope(bizId, async () => execSendReviewRequests((await (await import("../../server/db")).getBusinessById(bizId)) as never, 0, args));
    console.log(`[F6/04] at his yes: ${JSON.stringify(run)}`);
    const names = ((run as { pending?: { recipients?: Array<{ name: string }> } }).pending?.recipients ?? []).map((r) => r.name).sort();
    expect(names).toEqual(["Garrick Lund", "Odile Fairbairn"]);
    expect(JSON.stringify(run)).toContain("the default when no number of days is given");
    expect(((globalThis as { __lifecycleOutside?: string[] }).__lifecycleOutside ?? []).filter((u) => !u.includes("geocoding.geo.census.gov"))).toEqual([]);
  });
});
