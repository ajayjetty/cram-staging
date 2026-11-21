/**
 * SCENARIO J, THE CARD SHOWS THE RECORDS THE ANSWER IS ABOUT (the owner's choice A, 10-20, #16/#19: five Tansy St listings on the card
 * while the answer named three; the not-counted group of a second search shown in place of the matches; "size" twice). The answer's
 * note names its records by id (`shown`); the card under it shows exactly those, in that order, with every other match kept one tap
 * away; its title says how many in plain words; a range picked by both its ends is one column. Read from the turn's own cards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { jsonl, read } from "./reportStandIn";

type Table = { columns: Array<{ label: string }>; rows: Array<{ id?: number; name: string }> };
type Card = { kind: string; title: string; total?: number; rows: Array<{ id?: number; name: string }>; table?: Table; rest?: { rows: Array<{ id?: number }>; tableRows?: Array<{ id?: number }> } };
let bizId = 0;
let ids: number[] = [];
let cards: Card[] = [];
let contactsSaid = "";

describe("J: the card under the answer shows the records it is about", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("j"));
    const s = await upload(bizId, "tansy.xlsx", await xlsx("S", ["Address"], [["1942 Tansy St"]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // Five Tansy St listings, as the upload pipeline's hand-back gives them (handBackOf); the first's second broker an extra.
    const at = (address: string, sf: number) => ({ address, city: "Hayward", postcode: "94545", sfMin: sf, sfMax: sf, contact: "Dana Whitlock", ...(address.startsWith("1942") ? { custom: { leasingCompanyBroker2: "Marco Ruiz" } } : {}) });
    read.forUpload.set(s.id, { spaces: jsonl([at("1942 Tansy St", 10000), at("1730 Tansy St", 5000), at("1742 Tansy St", 7000), at("1758 Tansy St", 8000), at("1960 Tansy St", 12000)]),
      about: JSON.stringify({ report: "listings", listings: 5, spaces: 5, buildings: [], fields: [] }) });
    await tool(bizId, "change_record", { kind: "upload", targetId: s.id, op: "name", patch: { kind: "market_export" } }, "my Tansy sheet");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
    ids = (await rows<{ id: number }>(`select id from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId])).map((r) => Number(r.id));
    // One turn: a search of every Tansy St listing with both ends of the size asked for, then the answer's note naming three.
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { showAnswered } = await import("../../server/records/queryTool");
    const { payload } = await withTurnPayload(async () => {
      await tool(bizId, "query_records", { kind: "market_listing", text: "Tansy", select: ["sfMin", "sfMax"] }, "what do we have on Tansy St?");
      showAnswered([ids[4], ids[0], 999_999, ids[2]]);
    });
    cards = (payload.cards ?? []) as unknown as Card[];
    contactsSaid = (await tool(bizId, "query_records", { kind: "market_listing", describe: true }, "who are the brokers on Tansy St?")).text;
  });

  it("J1 the card's rows and table are exactly the answer's records, in its order; an id on no card is left out", () => {
    const card = cards[0];
    expect(card.table!.rows.map((r) => r.id)).toEqual([ids[4], ids[0], ids[2]]);
    expect(card.rows.map((r) => r.id)).toEqual([ids[4], ids[0], ids[2]]);
    expect(card.total).toBe(3);
  });

  it("J2 every other match is kept one tap away, never cut", () => {
    expect(cards[0].rest!.tableRows!.map((r) => r.id).sort()).toEqual([ids[1], ids[3]].sort());
    expect(cards[0].rest!.rows.map((r) => r.id).sort()).toEqual([ids[1], ids[3]].sort());
  });

  it("J3 the title says how many in plain words, with no filter or upload number", () => {
    expect(cards[0].title).toBe("3 listings");
  });

  it("J4 a range picked by both its ends is one column", () => {
    expect(cards[0].table!.columns.map((c) => c.label)).toEqual(["size"]);
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list items 6, 8): a field of his made from a file's column (Broker 2); a fact no fixed column holds is an extra of the listing now, read by the SQL lane's retrieval (phase 5). The upload pipeline's own test: u-test1-extras.test.ts
  it.skip("J5 the kind's fields name the ones he added, by name and label, with how many records hold each, so the contacts come from his records", () => {
    const o = JSON.parse(contactsSaid.split("\n")[0]) as { catalog: Array<{ field: string; label: string; added?: boolean; records: number }> };
    expect(o.catalog.find((f) => f.field === "leasingCompanyBroker2")).toMatchObject({ label: "Leasing Company Broker 2", added: true, records: 1 });
  });
});
