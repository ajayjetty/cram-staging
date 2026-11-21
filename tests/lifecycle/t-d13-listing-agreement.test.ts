/**
 * D13: HIS LISTING AGREEMENT FILLS ITS SIZE, ASKING AND TYPE FROM THE LISTING DEAL (the owner's yes, 10-21; trace 4043: "Size",
 * "Asking" and "Type of listing" had no field to go on though the deal holds 6,000 SF and $2.60 NNN, and the job kept no reason).
 * His Word form filed and its blanks named (the calls as Claude makes them, on the fields now offered), then filled as a packet.
 * Expected: the filled form prints "Asking: $2.60/SF/mo NNN", "Type of listing: Lease", "Size: 6,000 square feet", no blank left.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { docx, newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));
import { stored } from "./storageStandIn";

const FORM = ["EXCLUSIVE LISTING AGREEMENT", "Date: [Date]", "Property: [Property Address]", "Type of listing: [Lease or Sale]", "Size: [Square Feet]", "Asking: [Asking Rent or Price]", "Broker: Sablewood Commercial Group"];
const BLANKS = { "[Date]": { field: "$today", name: "Date" }, "[Property Address]": { field: "$propertyAddress", name: "Property" }, "[Lease or Sale]": { field: "$listingType", name: "Type of listing" },
  "[Square Feet]": { field: "premises", name: "Size" }, "[Asking Rent or Price]": { field: "$asking", name: "Asking" } };

let bizId = 0, text = "", said = "";

describe("D13: a listing agreement filled from the listing deal", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("d13"));
    const opened = await tool(bizId, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", title: "88 Kestrel Way", address: "88 Kestrel Way", city: "San Carlos", spaceSf: 6000,
      askingValue: 2.6, askingUnit: "per_sf_month", askingBasis: "nnn", asking: "$2.60 NNN", stated: ["address", "city", "spaceSf", "asking"] } }, "list 88 Kestrel Way for lease, 6,000 SF at $2.60 NNN");
    const dealRows = await rows<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId]);
    if (dealRows.length !== 1) throw new Error(opened.text);
    const dealId = dealRows[0].id;
    const bytes = await docx(FORM);
    const { storagePut } = await import("../../server/storage");
    const { key } = await storagePut(`docs/${bizId}/listing-agreement.docx`, bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const up = await upload(bizId, "Sablewood-listing-agreement-form.docx", bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", key);
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "listing_agreement" } }, "my listing agreement form");
    await tool(bizId, "change_record", { kind: "template", op: "file", patch: { uploadId: up.id, kind: "listing_agreement", name: "Sablewood listing agreement", stated: ["kind"] } }, "file it");
    const templateId = (await one<{ id: number }>(`select id from "documentTemplates" where "businessId" = $1 order by id desc limit 1`, [bizId])).id;
    const checked = await tool(bizId, "change_record", { kind: "template", targetId: templateId, op: "check", patch: { blanks: BLANKS } }, "those are its blanks");
    const before = new Set(stored.keys());
    const out = await tool(bizId, "fill_document", { document: "packet", packet: { forms: [templateId], dealId } }, "Fill my listing agreement for 88 Kestrel");
    said = `${checked.text}\n${out.text}`;
    const keys = await until("the filled form in his file store", async () => [...stored.keys()].filter((k) => !before.has(k)), (k) => k.length > 0, 60_000).catch(() => [] as string[]);
    if (keys.length) {
      const { extractWordText } = await import("../../server/documents");
      for (const k of keys) { try { text += `${await extractWordText(stored.get(k)!.bytes)}\n`; } catch { /* a PDF beside it */ } }
    }
  });

  it("prints the listing's asking, type and size", () => {
    expect(text, said).toMatch(/Asking: \$2\.60\/SF\/mo NNN/);
    expect(text).toMatch(/Type of listing: Lease/);
    expect(text).toMatch(/Size: .*6,000 square feet/);
    expect(text, "no blank left in brackets").not.toMatch(/\[[A-Z][^\]]*\]/);
  });

});
