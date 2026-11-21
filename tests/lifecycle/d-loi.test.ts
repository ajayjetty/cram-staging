/**
 * SCENARIO D, THE LOI FROM SAVED DEAL DATA (the owner's order, 10-20: "LOI from saved data not chat memory"). His own Word form is
 * filed as his lease LOI form and its blanks named (template file, template check: the model's calls, night-1019 bridge res-14,
 * res-15), the deal's terms are recorded and agreed, and fill_document loi fills the form. The drafted letter's bytes are read back from the
 * file store (storageStandIn.ts: in memory, the app's own put and get) and its words compared with the rows in the database. The
 * sentence fill_document loi is called with names other figures: the letter must print the stored ones.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { answerHeld, docx, newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));
import { stored } from "./storageStandIn";

const FORM = [
  "LETTER OF INTENT TO LEASE", "Date: [Date]", "Landlord: [Landlord Name]", "Tenant: [Tenant Name]", "Premises: [Premises Address]",
  "Base Rent: [Base Rent]", "Term: [Lease Term]", "Free Rent: [Free Rent]", "Tenant Improvements: [TI Allowance]", "Options to Renew: [Renewal Options]",
  "Annual Increases: [Annual Increase]", "This letter is not binding.",
];
const BLANKS = { "[Date]": { field: "$today", name: "Date" }, "[Landlord Name]": { field: "$landlordName", name: "Landlord" }, "[Tenant Name]": { field: "$tenantName", name: "Tenant" },
  "[Premises Address]": { field: "$propertyAddress", name: "Premises" }, "[Base Rent]": { field: "baseRate", name: "Base rent" }, "[Lease Term]": { field: "term", name: "Term" },
  "[Free Rent]": { field: "freeRent", name: "Free rent" }, "[TI Allowance]": { field: "tiAllowance", name: "TI allowance" }, "[Renewal Options]": { field: "optionPeriod", name: "Options" },
  "[Annual Increase]": { field: "annualIncrease", name: "Annual increases" } };

let bizId = 0, dealId = 0, templateId = 0;
let letter = "", drafted = "";

describe("D (LOI): the letter of intent is filled from the deal's saved data", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("dloi"));
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Kestrel Bakery", stated: ["name"] } }, "Kestrel Bakery");
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Kestrel Bakery'`, [bizId]);
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Kestrel Bakery at 633 Lorimer St", clientId: client.id, address: "633 Lorimer St", city: "San Carlos", stated: ["address", "city"] } }, "open a deal for Kestrel at 633 Lorimer");
    dealId = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "deal_party", op: "add", patch: { dealId, person: { name: "Lorimer Commons LLC" }, role: "landlord" } }, "the landlord is Lorimer Commons LLC");
    await tool(bizId, "change_record", { kind: "termsRound", op: "propose", patch: { dealId, authoredBy: "them",
      baseRate: "$4.25 NNN", baseRateValue: 4.25, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn", term: "10 years", termValue: 10, termUnit: "years",
      freeRent: "9 months free", freeRentValue: 9, freeRentUnit: "months", tiAllowance: "$200,000 TI", tiAllowanceValue: 200000, tiAllowanceUnit: "usd",
      optionPeriod: "two 5-year options", optionPeriodValue: 5, optionPeriodUnit: "years", annualIncrease: "3% annual escalations", annualIncreaseValue: 3, annualIncreaseUnit: "percent" } }, "their terms");
    const settle = await tool(bizId, "change_record", { kind: "termsRound", op: "settle", patch: { dealId, acceptedOn: "2026-10-20", baseRate: "$4.10", baseRateValue: 4.1, baseRateUnit: "usd_per_sf_month" } }, "we settled at $4.10");
    if (settle.held) await answerHeld(bizId, "yes");
    // His Word form, put in his file store as the upload route does, then filed and its blanks named.
    const bytes = await docx(FORM);
    const { storagePut } = await import("../../server/storage");
    const { key } = await storagePut(`docs/${bizId}/Kestrel-LOI-form.docx`, bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const up = await upload(bizId, "Sablewood-LOI.docx", bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", key);
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "lease_proposal" } }, "my LOI form");
    const filed = await tool(bizId, "change_record", { kind: "template", op: "file", patch: { uploadId: up.id, kind: "loi_lease", name: "Our LOI", stated: ["kind"] } }, "file it as my LOI form");
    templateId = (await one<{ id: number }>(`select id from "documentTemplates" where "businessId" = $1 order by id desc limit 1`, [bizId]).catch(() => ({ id: 0 }))).id;
    expect(templateId, filed.text).toBeGreaterThan(0);
    const checked = await tool(bizId, "change_record", { kind: "template", targetId: templateId, op: "check", patch: { blanks: BLANKS } }, "those are its blanks");
    const before = new Set(stored.keys());
    // The sentence names other figures: only the saved terms may be printed.
    const out = await tool(bizId, "fill_document", { document: "loi", loi: { dealId, letter: "lease", templateId } }, "Draft the LOI for Kestrel, I think it was $3.95 and 7 years?");
    drafted = `${checked.text}\n${out.text}`;
    const key2 = await until("the drafted letter in his file store", async () => [...stored.keys()].filter((k) => !before.has(k)), (k) => k.length > 0, 60_000).catch(() => [] as string[]);
    if (key2.length) {
      const { extractWordText } = await import("../../server/documents");
      letter = await extractWordText(stored.get(key2[key2.length - 1])!.bytes);
    }
  });

  it("DL1 a letter was drafted and filed on the deal", async () => {
    expect(letter, drafted).not.toBe("");
    const d = await rows<{ id: number; fileKey: string | null }>(`select id, "fileKey" from deliverables where "businessId" = $1 and "fileKey" is not null`, [bizId]);
    expect(d.length, drafted).toBeGreaterThan(0);
  });

  it("DL2 its parties and premises are the deal's, by its records", () => {
    expect(letter).toMatch(/Tenant: Kestrel Bakery/);
    expect(letter).toMatch(/Landlord: Lorimer Commons LLC/);
    expect(letter).toMatch(/Premises: 633 Lorimer St/);
  });

  it("DL3 every term printed is the agreed, stored one (never the sentence's $3.95 or 7 years)", async () => {
    const t = await one<Record<string, unknown>>(`select * from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    expect(Number(t.baseRateValue)).toBe(4.1);
    expect(letter).not.toMatch(/3\.95|7 years/);
    expect(letter).toMatch(/Base Rent: .*\$4\.10/);
    expect(letter, "the agreed rate keeps its basis").toMatch(/Base Rent: .*NNN/i);
    expect(letter).toMatch(/Term: .*(10 years|ten \(10\) years|120 months)/i);
    expect(letter).toMatch(/Free Rent: .*9 months/i);
    expect(letter).toMatch(/Tenant Improvements: .*\$200,000/);
    expect(letter).toMatch(/Options to Renew: .*two 5-year options/i);
    expect(letter).toMatch(/Annual Increases: .*3/);
  });

  it("DL4 no blank of the form is left as written", () => {
    for (const b of Object.keys(BLANKS)) expect(letter, b).not.toContain(b);
    expect(letter, "no blank left in brackets").not.toMatch(/\[[A-Z][^\]]*\]/);
  });
});
