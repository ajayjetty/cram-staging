/**
 * N4: A NEW MINIMUM SAID ALONE REPLACES THE SIZE RANGE; A NEW TOP SAID ALONE KEEPS THE FLOOR (the owner's yes, 10-21, and his rule of
 * 10-08). Search #1734 kept its 3,200 top after "at least 2,800". No model: the calls as Claude makes them. Expected:
 *  - 2,200 to 3,200, then "at least 2,800": 2,800 and no top; the old range is on the search's record of changes;
 *  - 8,000 to 12,000, then "go up to 15,000": 8,000 to 15,000.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("N4: the size range as said", () => {
  it("a new minimum replaces it; a new top keeps the floor", async () => {
    const { bizId } = await newBusiness("n4");
    const open = async (name: string, min: number, max: number) => {
      await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name }, sizeMinSf: min, sizeMaxSf: max, areas: ["San Carlos"], said: `${name}: ${min} to ${max} SF in San Carlos`, stated: ["sizeMinSf", "sizeMaxSf", "areas"] } }, `${name} needs ${min} to ${max} SF in San Carlos`);
      return (await one<{ id: number }>(`select id from searches where "businessId" = $1 and label = $2`, [bizId, name])).id;
    };
    const kitchen = await open("Peninsula Kitchen", 2200, 3200);
    await tool(bizId, "change_record", { kind: "client_search", targetId: kitchen, op: "add", patch: { sizeMinSf: 2800, said: "they need at least 2,800 square feet", stated: ["sizeMinSf"] } }, "they need at least 2,800 square feet");
    const k = await one<{ min: number | null; max: number | null }>(`select "sizeMinSf" as min, "sizeMaxSf" as max from searches where id = $1`, [kitchen]);
    expect([Number(k.min), k.max]).toEqual([2800, null]);
    const history = await rows<{ before: Record<string, unknown> | null }>(`select before from "recordChanges" where "businessId" = $1 and "recordId" = $2 and op = 'add' order by id`, [bizId, kitchen]);
    expect(history.some((h) => Number(h.before?.sizeMaxSf) === 3200), JSON.stringify(history)).toBe(true);
    const shop = await open("Harbor Studio", 8000, 12000);
    await tool(bizId, "change_record", { kind: "client_search", targetId: shop, op: "add", patch: { sizeMaxSf: 15000, said: "go up to 15,000", stated: ["sizeMaxSf"] } }, "go up to 15,000");
    const h = await one<{ min: number | null; max: number | null }>(`select "sizeMinSf" as min, "sizeMaxSf" as max from searches where id = $1`, [shop]);
    expect([Number(h.min), Number(h.max)]).toEqual([8000, 15000]);
  });
});
