/**
 * EVERY FIGURE IN ITS FIELD'S UNIT, BY A TYPED UNIT TABLE (gap 3, the owner's yes 10-21: only rent converted; a height in metres
 * would have been kept as feet, and "11 ft 4 in" was no figure). Claude names each value's printed unit, our code converts.
 * Expected:
 *  - the table: 7.3 m is 23.950131 ft; 300 sq_m is 3229.173 sq_ft; 150 kVA at 208 V three phase is 416.358 amps; kVA to amps
 *    with no volts is not converted; feet and square feet do not convert;
 *  - the read: a height in m, a size in sq_m, "11 ft 4 in" in parts and kVA at 208 V three phase land in ft, sq ft, ft and amps;
 *    a unit that does not convert is kept as written and named, never stored in the field's unit;
 *  - stored: the read's listing holds 23.950131 ft clear and 3,229 sq ft (stand-in files).
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";
import { convertParts, convertUnit } from "../../server/entities/units";
import { spacesOfRead } from "../../server/verticals/realestate/reportSpaces";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const LABELS = [{ label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" },
  { label: "Clear", field: "clearHeightFt", unit: "m" }, { label: "Area", field: "sfMin", unit: "sq_m" },
  { label: "Door height", field: "doorHeightFt", type: "number", unit: "ft", parts: ["ft", "inches"], fieldLabel: "Door height", differentFrom: "the height of the loading doors, not of the building" },
  { label: "Service", field: "powerAmps", type: "integer", unit: "amps", printedUnit: "kva", volts: 208, phase: "three", fieldLabel: "Power, amps", differentFrom: "the electrical service in amps; no field holds it" },
  { label: "Stories", field: "floorsCount", type: "integer", unit: "count", printedUnit: "storeys", fieldLabel: "Floors", differentFrom: "how many floors the building has" }];
const LINES = [
  { page: 1, listing: "1", level: "building", printed: { Address: "1942 Tansy St", ZIP: "94545" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "A", Clear: "7.3 m", Area: "300 sq m", "Door height": "11 ft 4 in", Service: "150 kVA", Stories: "3 storeys" } },
];

describe("gap 3: units", () => {
  it("the table converts within a measure, and amps with kVA only at given volts and phase", () => {
    expect(convertUnit(7.3, "m", "ft")).toEqual({ value: 23.950131 });
    expect(convertUnit(300, "sq_m", "sq_ft")).toEqual({ value: 3229.173125 });
    expect(convertUnit(150, "kva", "amps", { volts: 208, phase: "three" })).toEqual({ value: 416.358367 });
    expect(convertUnit(150, "kva", "amps")).toEqual({ why: "kva to amps needs the volts and the phase it was given at" });
    expect(convertUnit(24, "ft", "sq_ft")).toEqual({ why: "ft and sq_ft measure different things" });
    expect(convertParts([11, 4], ["ft", "inches"], "ft")).toEqual({ value: 11.333333 });
  });

  it("the read converts each figure to its field's unit; one that does not convert is named", () => {
    const r = spacesOfRead(LINES, { labels: LABELS }, []);
    if (!("rows" in r)) throw new Error(JSON.stringify(r));
    const c = r.rows[0].cells;
    // powerAmps is a listing column of its own (the building's power is read from the suite, else the building): its own cell.
    expect([c.clearHeightFt, c.sfMin, c.sfMax, c["custom:doorHeightFt"], c.powerAmps]).toEqual(["23.950131", "3229.173125", "3229.173125", "11.333333", "416.358367"]);
    expect(c["custom:floorsCount"]).toBeUndefined();
    expect(r.notTaken.join("\n")).toContain(`Stories "3 storeys": "storeys" is no unit our table converts; kept as written, not stored in count`);
    // kVA with no volts: named, not stored as amps.
    const noVolts = spacesOfRead(LINES, { labels: LABELS.map((l) => (l.field === "powerAmps" ? { ...l, volts: undefined } : l)) }, []);
    if (!("rows" in noVolts)) throw new Error("no rows");
    expect(noVolts.rows[0].cells.powerAmps).toBeUndefined();
    expect(noVolts.notTaken.join("\n")).toContain(`Service "150 kVA": kva to amps needs the volts and the phase it was given at; kept as written, not stored in amps`);
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 11): a printed figure converted to its field's unit by our code (inFieldUnit, sizeEndsOf); the hand-back gives each value in its field's unit. The upload pipeline's own test: u-upload-v2.test.ts
  it.skip("the save stores them in the field's unit", async () => {
    const { bizId } = await newBusiness("g3");
    const up = await upload(bizId, "Hayward_metric.pdf", await pdf([["1. 1942 Tansy St 94545", "A 7.3 m clear 300 sq m"]]), "application/pdf");
    read.forUpload.set(up.id, { rows: LINES.map((l) => JSON.stringify(l)).join("\n"), labels: JSON.stringify({ report: "listings", listings: 1, spaces: 1, sale: false, unsure: [{ listing: "1", why: "Stories is printed in storeys" }], labels: LABELS }), program: "# metric\n" });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the metric report");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
    const l = await one<{ clearHeightFt: number; sfMin: number }>(`select "clearHeightFt", "sfMin" from listings where "businessId" = $1`, [bizId]);
    expect([Number(l.clearHeightFt), Number(l.sfMin)]).toEqual([23.950131, 3229]);
  });
});
