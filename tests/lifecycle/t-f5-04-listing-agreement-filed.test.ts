/**
 * F5/04 (the bridge, 10-22; pass 2's D13): "Fill my listing agreement for 88 Kestrel". His form was filed (template, blanks
 * named) and fill_document packet {dealId, forms:[the form]} failed: 'Failed query: insert into "deliverablePapers" ...' and the
 * whole fill rolled back, so no document was kept. The cause: the listing's own deal keeps its asking on the deal and has no
 * round, so the letter is shown a stand-in round of id 0 (listingDeals.ts askingStandIn), and generate.ts returned that 0 as
 * roundId; packetWork wrote it to deliverablePapers.termsRoundId, whose foreign key to dealTerms (migration 0076) refused it.
 * Expected now: the form and the packet are each a document on file for the deal, each with its paper row, and termsRoundId
 * null (no round on file); the database's own refusal of a 0 is shown first, as the cause.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { docx, newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));

const FORM = ["EXCLUSIVE LISTING AGREEMENT", "Date: [Date]", "Owner: [Owner Name]", "Property: [Property Address]", "Type of listing: [Lease or Sale]", "Size: [Square Feet]", "Asking: [Asking Rent or Price]", "Broker: Sablewood Commercial Group"];
const BLANKS = { "[Date]": { field: "$today", name: "Date" }, "[Owner Name]": { field: "$landlordName", name: "Owner" }, "[Property Address]": { field: "$propertyAddress", name: "Property" },
  "[Lease or Sale]": { field: "$listingType", name: "Type of listing" }, "[Square Feet]": { field: "premises", name: "Size" }, "[Asking Rent or Price]": { field: "$asking", name: "Asking" } };

let bizId = 0, userId = 0, dealId = 0, templateId = 0, said = "";

describe("F5/04: his listing agreement filled and kept as a document", () => {
  beforeAll(async () => {
    ({ bizId, userId } = await newBusiness("f504"));
    await tool(bizId, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", title: "88 Kestrel Way", address: "88 Kestrel Way", city: "San Carlos", spaceSf: 6000,
      askingValue: 2.6, askingUnit: "per_sf_month", askingBasis: "nnn", asking: "$2.60 NNN", stated: ["address", "city", "spaceSf", "asking"] } }, "list 88 Kestrel Way for lease, 6,000 SF at $2.60 NNN");
    dealId = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId])).id;
    const bytes = await docx(FORM);
    const { storagePut } = await import("../../server/storage");
    const { key } = await storagePut(`docs/${bizId}/listing-agreement.docx`, bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const up = await upload(bizId, "Sablewood-listing-agreement-form.docx", bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", key);
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "listing_agreement" } }, "my listing agreement form");
    await tool(bizId, "change_record", { kind: "template", op: "file", patch: { uploadId: up.id, kind: "listing_agreement", name: "Sablewood listing agreement", stated: ["kind"] } }, "file it");
    templateId = (await one<{ id: number }>(`select id from "documentTemplates" where "businessId" = $1 order by id desc limit 1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "template", targetId: templateId, op: "check", patch: { blanks: BLANKS } }, "those are its blanks");
  });

  it("the cause: the database refuses termsRoundId 0 (no such round)", async () => {
    expect(await rows(`select id from "dealTerms" where "dealId" = $1`, [dealId])).toHaveLength(0);
    const d = await one<{ id: number }>(`insert into deliverables ("businessId", kind, title, status, slug, "dealId") values ($1, 'form', 'probe', 'ready', $2, $3) returning id`, [bizId, `probe-${Date.now()}`, dealId]);
    let why = "";
    try { await rows(`insert into "deliverablePapers" ("businessId", "deliverableId", "termsRoundId") values ($1, $2, 0)`, [bizId, d.id]); } catch (e) { why = (e as Error).message; }
    console.log(`the database's refusal of termsRoundId 0: ${why}`);
    expect(why).toMatch(/foreign key constraint/);
    expect(why).toMatch(/termsRoundId/);
    await rows(`update deliverables set status = 'failed' where id = $1`, [d.id]);
  });

  it("fill_document packet {dealId, forms:[his form]}: the form and the packet are kept, each with its paper", async () => {
    // Before his yes to the blank map (D4), the packet shows the map and fills nothing.
    const ask = await tool(bizId, "fill_document", { document: "packet", packet: { dealId, forms: [templateId] } }, "Fill my listing agreement for 88 Kestrel");
    expect(ask.text).toMatch(/Does this map read right\?|blank_map/);
    expect(await rows(`select id from deliverables where "businessId" = $1 and title <> 'probe'`, [bizId])).toHaveLength(0);
    // His yes on the form screen stamps the confirmed map through the template's one write door (templatesRouter confirmMap).
    const { writeTemplate } = await import("../../server/verticals/realestate/entities/template");
    const { withBusinessScope } = await import("../../server/tenant");
    await withBusinessScope(bizId, () => writeTemplate(bizId, templateId, { mapConfirmedAt: new Date(), mapConfirmedBy: userId } as never));
    const out = await tool(bizId, "fill_document", { document: "packet", packet: { dealId, forms: [templateId] } }, "Yes, fill the listing agreement for 88 Kestrel");
    said = out.text;
    const docs = await until("the filled form and its packet on file", () => rows<{ id: number; kind: string; title: string; dealId: number; templateId: number | null }>(
      `select id, kind, title, "dealId", "templateId" from deliverables where "businessId" = $1 and title <> 'probe' order by id`, [bizId]), (r) => r.length >= 2, 120_000);
    const papers = await rows<{ deliverableId: number; termsRoundId: number | null; packetKey: string | null; blanks: string[] | null }>(
      `select "deliverableId", "termsRoundId", "packetKey", blanks from "deliverablePapers" where "businessId" = $1 order by id`, [bizId]);
    console.log(`fill said:\n${said}\ndocuments: ${JSON.stringify(docs)}\npapers: ${JSON.stringify(papers)}`);
    expect(docs.map((d) => d.kind)).toEqual(["form", "packet"]);
    expect(docs.every((d) => d.dealId === dealId)).toBe(true);
    expect(docs[0].templateId).toBe(templateId);
    expect(papers.map((p) => p.deliverableId)).toEqual(docs.map((d) => d.id));
    expect(papers.every((p) => p.termsRoundId === null)).toBe(true);
  });
});
