/**
 * YOUR OWN WORD FORM, FILLED FROM WHAT IS ON FILE, END TO END. A made-up letter form is filed and its blanks linked once; then the letter is
 * filled with no model call. The Word file that comes out is opened and read: every value is the stored one, never the one said in passing.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { docx, newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.mock("../../server/storage", async (o) => (await import("./storageStandIn")).storageStandIn(await o()));
import { stored } from "./storageStandIn";

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const LINES: Array<[label: string, field: string]> = [["Date", "$today"], ["Landlord", "$landlordName"], ["Tenant", "$tenantName"], ["Premises", "$propertyAddress"], ["Base Rent", "baseRate"], ["Term", "term"]];
/** The same letter with its blanks printed as lines ("Tenant: ________"), or named in brackets ("Tenant: [Tenant Name]"). */
const form = (blank: (label: string) => string) => ["LETTER OF INTENT TO LEASE", ...LINES.map(([l]) => `${l}: ${blank(l)}`), "This letter is not binding."];
const named = (label: string) => `[${label} Here]`;

let bizId = 0, dealId = 0, templates = 0;
const change = (kind: string, op: string, patch: Record<string, unknown>, said: string, targetId?: number) => tool(bizId, "change_record", { kind, op, patch, ...(targetId ? { targetId } : {}) }, said);

const ask = async (templateId: number, said: string) => (await tool(bizId, "fill_letter", { dealIds: [dealId], contactIds: [], templateIds: [templateId], uploadIds: [], companyIds: [], listingIds: [], addressedTo: [], additionalTerms: [], clientSide: "as_form", draftLabel: [] }, said)).text;

/** A Word form sent in the chat and filed as his letter form. */
async function fileForm(name: string, lines: string[]): Promise<number> {
  const bytes = await docx(lines);
  const { storagePut } = await import("../../server/storage");
  const { key } = await storagePut(`docs/${bizId}/${name}.docx`, bytes, WORD);
  const up = await upload(bizId, `${name}.docx`, bytes, WORD, key);
  await change("upload", "name", { kind: "lease_proposal" }, "my letter form", up.id);
  const filed = await change("template", "file", { uploadId: up.id, kind: "loi_lease", name, stated: ["kind"], ...(templates++ ? { sameForm: "keep_both" } : {}) }, "file it as my letter form, keep both");
  return (await one<{ id: number }>(`select id from "documentTemplates" where "businessId" = $1 and name = $2`, [bizId, name]).catch(() => { throw new Error(filed.text); })).id;
}

/** The letter asked for, and its Word file's text. */
async function fill(templateId: number, said: string): Promise<{ id: number; text: string; reply: string }> {
  const before = new Set(stored.keys());
  const reply = await ask(templateId, said);
  const [key] = await until("the letter's file", async () => [...stored.keys()].filter((k) => !before.has(k)), (k) => k.length > 0, 30_000).catch(() => { throw new Error(reply); });
  const { extractWordText } = await import("../../server/documents");
  const { id } = await one<{ id: number }>(`select id from deliverables where "businessId" = $1 and kind = 'loi' order by id desc limit 1`, [bizId]);
  return { id, text: await extractWordText(stored.get(key)!.bytes), reply };
}

describe("your own Word form", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("own-form"));
    await tool(bizId, "new_client", { name: "Kestrel Bakery", kind: "company", company: [], samePerson: [false] }, "add Kestrel Bakery");
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Kestrel Bakery'`, [bizId]);
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const space = await change("market_listing", "create", { address: "633 Lorimer St", space: "B", town: "San Carlos", sfMin: 2800, sfMax: 2800 }, "2,800 SF at 633 Lorimer St, suite B");
    const listingId = Number(space.text.match(/listing #(\d+)/)?.[1]);
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const opened = await tool(bizId, "open_deal", { clientId: [client.id], clientSaid: [], kind: "tenant_rep", listingIds: [listingId], facts }, "open a deal for Kestrel Bakery at 633 Lorimer");
    dealId = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId]).catch(() => { throw new Error(opened.text); })).id;
    await change("deal_party", "add", { dealId, person: { name: "Lorimer Commons LLC" }, role: "landlord" }, "the landlord is Lorimer Commons LLC");
    const terms = await tool(bizId, "save_round", { dealId, side: "ours", wordTerms: [], dates: [], dropped: [], note: [], status: [], ourCommission: [], companyIds: [], then: [], increaseCap: [], figures: [
      { term: "baseRate", words: "$4.25 NNN", figure: 4.25, unit: "usd_per_sf_month", basis: "nnn", plain: [true], count: [] },
      { term: "term", words: "10 years", figure: 10, unit: "years", basis: "none", plain: [true], count: [] }] }, "offer $4.25 NNN for 10 years");
    expect(await one(`select "baseRateValue"::float as rate from "dealTerms" where "dealId" = $1`, [dealId]), terms.text).toEqual({ rate: 4.25 });
  });

  const holds = (text: string, rent: string, reply: string) => {
    expect(text, reply).toContain("Tenant: Kestrel Bakery");
    expect(text).toContain("Landlord: Lorimer Commons LLC");
    expect(text).toContain("Premises: 633 Lorimer St");
    expect(text).toContain(`Base Rent: ${rent}`);
    expect(text).toMatch(/Term: .*10/);
    expect(text).toContain("This letter is not binding.");
    expect(text).not.toMatch(/3\.95|7 years|____|\[[A-Z]/);
  };
  const link = (templateId: number, blanks: unknown[]) => tool(bizId, "link_form_blanks", { templateId, formKind: "loi_lease", formTitle: "Letter of Intent to Lease", confirmed: true, blanks }, "yes, that map is right");
  let printed = 0;

  it("sent in chat, says its printed blanks by place, is linked once, and is filled with the stored values, not the ones said in passing", async () => {
    printed = await fileForm("Our letter", form(() => "____________"));
    const first = await ask(printed, "Draft the letter for Kestrel");
    const places = (JSON.parse(first.split("\n").find((l) => l.startsWith('{"data"'))!) as { data: { toPlace: Array<{ place: number; line: string }> } }).data.toPlace;
    expect(places.map((p) => p.line.split(":")[0])).toEqual(LINES.map(([l]) => l));
    const linked = await link(printed, places.map(({ place }) => ({ place, field: LINES[place][1], everyPlace: false, as: "as_on_file", unit: "none", name: [], fill: "deal", dateNeeds: "none" })));
    expect(linked.text).toContain("Linked 6 of the 6 blanks");
    const { text, reply } = await fill(printed, "Draft the letter for Kestrel, I think it was $3.95 and 7 years?");
    holds(text, "$4.25", reply);
  });

  it("with its blanks named in brackets, is handed over to be read, and fills the same", async () => {
    const id = await fileForm("Our bracket letter", form(named));
    expect(await ask(id, "Draft the letter for Kestrel")).toContain("[Tenant Here]");
    await change("template", "check", { blanks: Object.fromEntries(LINES.map(([l, field]) => [named(l), { field, name: l }])) }, "those are its blanks", id);
    await link(id, []);
    const { text, reply } = await fill(id, "Draft the letter for Kestrel");
    holds(text, "$4.25", reply);
  });

  it("filled again, moves the waiting email to the new letter; when it cannot, it says the email may carry the old one", async () => {
    const before = await fill(printed, "Draft it again");
    const { id: draftId } = await one<{ id: number }>(`insert into drafts ("businessId", kind, version, status, content) values ($1, 'email', 1, 'draft', 'The letter is attached.') returning id`, [bizId]);
    const { id: linkId } = await one<{ id: number }>(`insert into "draftLinks" ("businessId", "draftId", "documentId") values ($1, $2, $3) returning id`, [bizId, draftId, before.id]);
    const carries = async () => (await one<{ documentId: number }>(`select "documentId" from "draftLinks" where id = $1`, [linkId])).documentId;
    const next = await fill(printed, "And again");
    expect(next.id).not.toBe(before.id);
    expect(await carries()).toBe(next.id);
    expect(next.reply).not.toContain("may still carry the earlier letter");

    await rows(`alter table "draftLinks" rename to "draftLinks__away"`);
    let unread: string;
    try { unread = (await fill(printed, "Once more")).reply; } finally { await rows(`alter table "draftLinks__away" rename to "draftLinks"`); }
    expect(await carries()).toBe(next.id);
    expect(unread).toContain("may still carry the earlier letter");
  });
});
