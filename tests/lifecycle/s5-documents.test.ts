/**
 * STEP 5, FILL_DOCUMENT (the owner's order 10-21): the one model-facing document tool; the work underneath decides nothing.
 * Expected results are the records this test saves and the ids it passes, never a run of the old tools:
 *  - a survey of the two listings passed, 12 Elm St then 410 Quarry Rd: filed with exactly those two, in that order (the
 *    composer's cover note needs the model, which no test reaches; the properties are filed before it, as they are kept).
 *  - a survey with no listings: refused by its form, no survey filed.
 *  - a client page for Kestrel's search of 410 Quarry Rd alone: that one listing on it; with no listings, refused, no page.
 *  - a letter passed terms: refused by its form (terms go on the deal by change_record first); no round written.
 *  - a letter with no deal: the deals are listed and nothing is drafted, though the last turn worked on one.
 *  - a packet with no forms: nothing filled, his forms are not taken from the deal's last packet.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

let bizId = 0, quarry = 0, elm = 0, search = 0, deal = 0;
const docs = async (kind: string) => rows<{ id: number }>(`select id from deliverables where "businessId" = $1 and kind = $2 order by id`, [bizId, kind]);
const fill = (input: Record<string, unknown>, said = "make it") => tool(bizId, "fill_document", input, said);

describe("step 5: fill_document", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("s5"));
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "410 Quarry Rd", zip: "94070", town: "San Carlos", sfMin: 2750, sfMax: 2750, availability: "Available now" } }, "2,750 SF at 410 Quarry Rd, available now");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 3100, sfMax: 3100, availability: "Available now" } }, "3,100 SF at 12 Elm St, available now");
    const ls = await rows<{ id: number; address: string }>(`select id, address from listings where "businessId" = $1`, [bizId]);
    quarry = ls.find((l) => l.address === "410 Quarry Rd")!.id;
    elm = ls.find((l) => l.address === "12 Elm St")!.id;
    await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Kestrel Bakery" }, sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"], stated: ["sizeMinSf", "sizeMaxSf", "areas"], said: "2,500 to 3,500 SF in San Carlos" } }, "new client");
    const s = await one<{ id: number; clientContactId: number }>(`select id, "clientContactId" from searches where "businessId" = $1`, [bizId]);
    search = s.id;
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Kestrel at 410 Quarry", clientId: s.clientContactId, searchId: s.id, address: "410 Quarry Rd", city: "San Carlos" } }, "open a deal for Kestrel");
    deal = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId])).id;
  });

  it("a survey holds exactly the listings passed, in the order passed", async () => {
    const out = await fill({ document: "survey", survey: { listings: [elm, quarry], searchId: search } }, "make the survey of Elm and Quarry");
    const made = await docs("availability_survey");
    expect(made, out.text).toHaveLength(1);
    const { readDocumentValues } = await import("../../server/verticals/realestate/documentValues");
    const { withBusinessScope } = await import("../../server/tenant");
    const v = await withBusinessScope(bizId, () => readDocumentValues(bizId, [made[0].id], ["survey"]));
    const props = (v.get(made[0].id)?.survey?.properties ?? []) as Array<{ address?: string }>;
    expect(props.map((p) => p.address), out.text).toEqual(["12 Elm St", "410 Quarry Rd"]);
  });

  it("a survey with no listings is refused, and none is filed", async () => {
    const before = (await docs("availability_survey")).length;
    const out = await fill({ document: "survey", survey: { searchId: search } }, "make the survey");
    expect(out.refused, out.text).toBe(true);
    expect((await docs("availability_survey")).length).toBe(before);
  });

  it("a client page shows exactly the listings passed; none passed, none made", async () => {
    const none = await fill({ document: "client_page", client_page: { searchId: search } }, "a page for Kestrel");
    expect(none.refused, none.text).toBe(true);
    expect(await docs("client_page")).toHaveLength(0);
    const out = await fill({ document: "client_page", client_page: { searchId: search, listings: [quarry] } }, "a page for Kestrel with Quarry");
    const made = await docs("client_page");
    expect(made, out.text).toHaveLength(1);
    const { readDocumentValues } = await import("../../server/verticals/realestate/documentValues");
    const { withBusinessScope } = await import("../../server/tenant");
    const v = await withBusinessScope(bizId, () => readDocumentValues(bizId, [made[0].id]));
    const shown = (v.get(made[0].id)?.pageRows ?? []) as Array<{ address?: string }>;
    expect(shown.map((p) => p.address), out.text).toEqual(["410 Quarry Rd"]);
  });

  it("a letter passed terms is refused, and no round is written", async () => {
    const before = (await rows(`select id from "dealTerms" where "dealId" = $1`, [deal])).length;
    const out = await fill({ document: "loi", loi: { dealId: deal, letter: "lease", terms: { baseRate: "$3.95" } } }, "draft the LOI at 3.95");
    expect(out.refused, out.text).toBe(true);
    expect((await rows(`select id from "dealTerms" where "dealId" = $1`, [deal])).length).toBe(before);
  });

  it("a letter with no deal lists the deals and drafts nothing", async () => {
    const out = await fill({ document: "loi", loi: { letter: "lease" } }, "draft the LOI");
    expect(out.text).toContain(`#${deal}`);
    expect(await docs("loi")).toHaveLength(0);
  });

  it("a packet with no forms fills nothing", async () => {
    const out = await fill({ document: "packet", packet: { dealId: deal } }, "fill the packet again");
    expect(out.text).toMatch(/nothing was filled|no forms on file/i);
    expect(await docs("packet")).toHaveLength(0);
  });
});
