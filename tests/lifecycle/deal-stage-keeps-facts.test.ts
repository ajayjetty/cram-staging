/**
 * MOVING A DEAL TO ANOTHER STAGE CHANGES ITS STAGE AND NOTHING ELSE.
 *
 * A deal is opened by the deal tool, given typed facts (a size, a suite, notes), then moved along its stages three
 * times. After every move, every other column of the deal is exactly what it was. This is the proof against
 * the report that a stage write dropped typed columns.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const idIn = (text: string, re = /#(\d+)/) => Number(text.match(re)?.[1]);
/** The columns a stage move is allowed to touch. Everything else must stay as it was. */
const MAY_CHANGE = new Set(["stage", "updatedAt", "stageTrack", "trackStage", "trackClosedFrom", "closedAt", "outcome", "version"]);

describe("a stage change keeps every other fact of the deal", () => {
  it("three moves leave the typed columns untouched", async () => {
    const { bizId } = await newBusiness("deal-stage");
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const clientId = idIn((await tool(bizId, "new_client", { name: "Halden Aero", kind: "company", company: [], samePerson: [false] }, "add Halden Aero")).text);
    const listing = await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "88 Kestrel Way", space: "A", town: "San Carlos", sfMin: 2800, sfMax: 2800 } }, "2,800 SF at 88 Kestrel Way A");
    const listingId = idIn(listing.text, /listing #(\d+)/);
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const opened = await tool(bizId, "open_deal", { clientId: [clientId], clientSaid: [], kind: "tenant_rep", listingIds: [listingId], facts }, "open a deal for Halden Aero at 88 Kestrel Way A");
    const dealId = Number(opened.text.match(/"dealId":(\d+)/)?.[1]);
    expect(Number.isInteger(dealId), opened.text).toBe(true);

    const fixed = await tool(bizId, "change_record", { kind: "deal", targetId: dealId, op: "update", patch: { spaceSf: 3600, notes: "Needs a roll-up door.", stated: ["spaceSf", "notes"] } }, "the Halden deal is 3,600 square feet and needs a roll-up door");
    const read = () => one<Record<string, unknown>>(`select * from deals where id = $1`, [dealId]);
    const before = await read();
    expect(before.spaceSf, fixed.text).toBe(3600);
    expect(before.suite).toBe("A");

    const same = (now: Record<string, unknown>, step: string) => {
      for (const k of Object.keys(before)) {
        if (MAY_CHANGE.has(k)) continue;
        expect(JSON.stringify(now[k]), `${step}: ${k}`).toBe(JSON.stringify(before[k]));
      }
    };
    for (const stage of ["touring", "offer", "negotiating"]) {
      const moved = await tool(bizId, "change_record", { kind: "deal", targetId: dealId, op: "set_stage", patch: { stage } }, `move Halden to ${stage}`);
      const now = await read();
      expect(now.stage, moved.text).toBe(stage);
      same(now, stage);
    }
  });
});
