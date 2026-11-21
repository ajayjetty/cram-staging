/**
 * D6 AND M14: FIGURES KEPT AS TEXT BY THE READS OF 10-20, MOVED TO THEIR TYPED COLUMNS (the owner's yes, 10-21; textExtrasTyped.ts).
 * Expected:
 *  - heights as printed in feet: 24' is 24, 11'8" is 11.67, "11 ft 4 in" is 11.33; an email is no height;
 *  - a count: "18 ext" is 18; "19 ext 1 int" and "None" are not one count;
 *  - a total a month: "$5,250 - 6,048/month" is 5,250 to 6,048; a name is not;
 *  - on file: clearHeightFt, dockDoors and his two total rent fields take the values; each text value moved is no longer current
 *    (its row kept); a value not one figure stays current as it was.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { applyExtras, countOf, extrasPlan, feetOf, monthlyTotalOf, type ExtraTarget } from "../../server/verticals/realestate/textExtrasTyped";

describe("D6/M14: text figures to typed columns", () => {
  it("reads each figure whole, as printed", () => {
    expect(["24'", "11'8\"", "11 ft 4 in", "mark@harborrealty.example"].map(feetOf)).toEqual([24, 11.67, 11.33, null]);
    expect(["18 ext", "19 ext 1 int", "None", "4"].map(countOf)).toEqual([18, null, null, 4]);
    expect(["$5,250 - 6,048/month", "$1,500/month", "Matt Sorley"].map(monthlyTotalOf)).toEqual([{ low: 5250, high: 6048 }, { low: 1500, high: 1500 }, null]);
  });

  it("moves them on file through the store", async () => {
    const { bizId } = await newBusiness("d6");
    const def = (key: string, type: string, unit: string | null = null) => one<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type, unit) values ($1, 'market_listing', $2, $3, $4, $5) returning id`, [bizId, key, key, type, unit]);
    const height = await def("ceilingHeight", "text"), docks = await def("docks", "text"), total = await def("totalAskingRent", "text");
    await def("totalRentMonthly", "money", "usd_per_month"); await def("totalRentMonthlyMax", "money", "usd_per_month");
    const l = await one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, fields, "firstSeenAt", "lastSeenAt") values ($1, '2080 Republic Ave#94545', '2080 Republic Ave', '{}', now(), now()) returning id`, [bizId]);
    const m = await one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, fields, "firstSeenAt", "lastSeenAt") values ($1, '2064 Republic Ave#94545', '2064 Republic Ave', '{}', now(), now()) returning id`, [bizId]);
    const val = (rec: number, d: number, text: string) => rows(`insert into "entityAttributeValues" ("businessId", entity, "recordId", "defId", "valueText") values ($1, 'market_listing', $2, $3, $4)`, [bizId, rec, d, text]);
    await val(l.id, height.id, "11'8\""); await val(l.id, docks.id, "18 ext"); await val(l.id, total.id, "$5,250 - 6,048/month");
    await val(m.id, docks.id, "19 ext 1 int");
    const MAP: Record<string, ExtraTarget> = { ceilingHeight: { kind: "feet", fact: "clearHeightFt" }, docks: { kind: "count", fact: "dockDoors" }, totalAskingRent: { kind: "monthly_total", low: "totalRentMonthly", high: "totalRentMonthlyMax" } };
    const plan = await inAccount(bizId, () => extrasPlan(bizId, MAP));
    expect([plan.moves.length, plan.left.map((x) => [x.listingId, x.field])]).toEqual([3, [[m.id, "docks"]]]);
    expect(await inAccount(bizId, () => applyExtras(bizId, plan, MAP))).toBe(3);
    const typed = await one<{ h: number; d: number }>(`select "clearHeightFt" as h, "dockDoors" as d from listings where id = $1`, [l.id]);
    expect(typed).toEqual({ h: 11.67, d: 18 });
    const vals = await rows<{ key: string; text: string | null; number: string | null; current: boolean; rec: number }>(`select d.key, v."valueText" as text, v."valueNumber"::text as number, v.current, v."recordId" as rec from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."businessId" = $1 order by v.id`, [bizId]);
    const now = (rec: number, key: string) => vals.filter((v) => v.rec === rec && v.key === key && v.current).map((v) => v.text ?? Number(v.number));
    expect([now(l.id, "ceilingHeight"), now(l.id, "docks"), now(l.id, "totalAskingRent"), now(l.id, "totalRentMonthly"), now(l.id, "totalRentMonthlyMax"), now(m.id, "docks")])
      .toEqual([[], [], [], [5250], [6048], ["19 ext 1 int"]]);
    expect(vals.filter((v) => !v.current).map((v) => v.text).sort()).toEqual(["$5,250 - 6,048/month", "11'8\"", "18 ext"].sort());
    expect((await inAccount(bizId, () => extrasPlan(bizId, MAP))).moves).toEqual([]);
  });
});
