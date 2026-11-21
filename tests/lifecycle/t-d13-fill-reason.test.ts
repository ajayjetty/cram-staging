/**
 * WHY A FORM WAS NOT FILLED IS KEPT (pass 2, D13, 10-21: job #3165 kept only "I could not fill Sablewood listing agreement"; the
 * error itself was neither logged nor returned, packetWork.ts caught it and kept the form's name). His form filed and named,
 * then its file gone from the store before the fill. Expected: not filled, and the result carries why, for Claude to say.
 */
import { describe, expect, it, vi } from "vitest";
import { docx, newBusiness, one, rows, tool } from "./helpers";

vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));
import { stored } from "./storageStandIn";

const FORM = ["EXCLUSIVE LISTING AGREEMENT", "Property: [Property Address]", "Broker: Sablewood Commercial Group"];

describe("D13: a form not filled", () => {
  it("keeps why", async () => {
    const { bizId } = await newBusiness("d13b");
    await tool(bizId, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", title: "42 Wren Court", address: "42 Wren Court", city: "San Carlos", stated: ["address", "city"] } }, "list 42 Wren Court for lease");
    const dealId = (await rows<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId]))[0].id;
    const bytes = await docx(FORM);
    const { storagePut } = await import("../../server/storage");
    const { key } = await storagePut(`docs/${bizId}/listing-agreement.docx`, bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const { upload } = await import("./helpers");
    const up = await upload(bizId, "Sablewood-listing-agreement-form.docx", bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", key);
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "listing_agreement" } }, "my listing agreement form");
    await tool(bizId, "change_record", { kind: "template", op: "file", patch: { uploadId: up.id, kind: "listing_agreement", name: "Sablewood listing agreement", stated: ["kind"] } }, "file it");
    const templateId = (await one<{ id: number }>(`select id from "documentTemplates" where "businessId" = $1 order by id desc limit 1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "template", targetId: templateId, op: "check", patch: { blanks: { "[Property Address]": { field: "$propertyAddress", name: "Property" } } } }, "that is its blank");
    stored.clear();
    const out = await tool(bizId, "fill_document", { document: "packet", packet: { forms: [templateId], dealId } }, "Fill my listing agreement for 42 Wren Court");
    expect(out.text).toContain("I could not fill Sablewood listing agreement");
    expect(out.text).toMatch(/why each was not filled, as the fill said it: Sablewood listing agreement: \S/);
  });
});
