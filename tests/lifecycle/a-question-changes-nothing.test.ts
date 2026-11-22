/**
 * A QUESTION CHANGES NOTHING (the paid eval of 2026-11-22: "Which spaces fit?" wrote four rows).
 *
 * A real search with a real fitting space. Every table of the account is counted around two matches: nothing moves. The
 * shortlist is then kept by asking for it, so "nothing moved" is not simply a match that found nothing.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const everyTable = async (bizId: number) => {
  const tables = await rows<{ t: string }>(`select table_name t from information_schema.columns where table_schema = 'public' and column_name = 'businessId'
    and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')`);
  const out: Record<string, string> = {};
  for (const { t } of tables) {
    const has = await rows(`select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = 'updatedAt'`, [t]);
    const r = await one<{ n: string; at: string | null }>(`select count(*) n, ${has.length ? `max("updatedAt")::text` : "null"} at from "${t}" where "businessId" = $1`, [bizId]);
    out[t] = `${r.n}/${r.at}`;
  }
  return out;
};
const idIn = (text: string) => Number(text.match(/#(\d+)/)?.[1]);

describe("a question", () => {
  it("which spaces fit writes to no table, and the shortlist is kept only when asked", async () => {
    const { LISTING_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/saveListing");
    const { bizId } = await newBusiness("question");
    const building = idIn((await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "12 Alder Row", city: "San Carlos", stated: ["address", "city"] } }, "a building at 12 Alder Row, San Carlos")).text);
    await tool(bizId, "save_listing", {
      listingIds: [], buildingIds: [building], suite: ["A"], kinds: ["retail"], sizes: [{ measure: "size", figure: 3000 }],
      rent: [{ figure: 3, unit: "usd_per_sf_per_month", basis: ["NNN"] }], available: [], availableNow: true, source: [], relayedBy: [],
      facts: Object.fromEntries(LISTING_FACT_NAMES.map((k) => [k, []])),
    }, "3000 SF of retail at 12 Alder Row Suite A, San Carlos, $3 NNN, available now");
    const client = idIn((await tool(bizId, "new_client", { name: "Quiet Client", kind: "company", company: [], samePerson: [false] }, "add Quiet Client")).text);
    const said = "Quiet Client needs 2,500 to 3,500 square feet of retail in San Carlos";
    await tool(bizId, "save_search", {
      searchIds: [], clientId: [client], clientSaid: [], dealIds: [], newSearch: true, useWords: ["retail"], kinds: ["retail"], towns: ["San Carlos"], downtownTowns: [], between: [],
      bounds: [
        { need: "size", bound: "at_least", figure: 2500, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: "2500 square feet or more" },
        { need: "size", bound: "at_most", figure: 3500, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: "up to 3500 square feet" },
      ],
      moveIn: [], namedNeeds: [], featureNeeds: [], exclusions: [], placeRules: [], representatives: [], dropped: [],
    }, said);
    const { id } = await one<{ id: number }>(`select id from searches where "businessId" = $1`, [bizId]);

    const before = await everyTable(bizId);
    const first = await tool(bizId, "match", { searchId: id }, "which spaces fit?");
    await tool(bizId, "match", { searchId: id }, "which spaces fit?");
    expect(first.text).toContain("Nothing was saved");
    expect(await everyTable(bizId)).toEqual(before);
    expect(await rows(`select id from "searchRankings" where "businessId" = $1`, [bizId])).toHaveLength(0);

    // Asked for, it is kept.
    await tool(bizId, "change_record", { kind: "client_search", targetId: id, op: "shortlist" }, "keep these as the shortlist");
    expect(await rows(`select id from "searchRankings" where "businessId" = $1`, [bizId])).toHaveLength(1);
  });
});
