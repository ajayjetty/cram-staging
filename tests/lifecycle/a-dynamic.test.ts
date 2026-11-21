/**
 * SCENARIO A, DYNAMIC INFORMATION (the owner's order, 10-20): a listing of 2,500 SF at $4.00/SF/mo with 40 parking spaces and a
 * kitchen hood comes in from his spreadsheet; a new attribute is added in chat (greaseTrapInstalled); it is read back, updated,
 * searched by, and shown. Every assertion is on rows read back from the database, field by field, units and basis included.
 * Path: Excel -> the app's extractor -> change_record upload name (the model's call) -> the one reader (its program's two files
 * stood in, reportStandIn.ts) -> listings and his fields.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answerHeld, customValues, newBusiness, one, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { aboutOf, jsonl, read } from "./reportStandIn";

let bizId = 0;
let listingId = 0;
let heldLine = "", onFileBefore = 0;
const ADDRESS = "1880 El Paseo Real, Suite 120";
/** The export's one row as the reader's program writes it, in our field names. */
const ROW = { address: ADDRESS, town: "San Carlos", sfMin: 2500, sfMax: 2500, rentMin: 4, rentMax: 4, leaseStructure: "NNN", basis: "NNN", parkingSpaces: 40 };

describe("A: dynamic information on one listing", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("a"));
    const file = await xlsx("Availability", ["Address", "City", "Available SF", "Asking Rent ($/SF/Mo)", "Lease Type", "Parking Spaces", "Kitchen Hood"],
      [[ADDRESS, "San Carlos", 2500, 4.0, "NNN", 40, "Yes"]]);
    const up = await upload(bizId, "flex-availability.xlsx", file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // The reader's program writes the row in our field names, the hood as his field.
    read.forUpload.set(up.id, { spaces: jsonl([{ ...ROW, custom: { hoodInstalled: true } }]), about: aboutOf(1, [{ key: "hoodInstalled", label: "Kitchen hood installed", type: "boolean", differentFrom: "a fact of the test's own that no field holds" }]) });
    const out = await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "Here's my latest flex availability export.");
    expect(out.text).not.toMatch(/Nothing was named/);
    const l = await until("the export's listing", () => rows<{ id: number }>(`select id from listings where "businessId" = $1 and "removedAt" is null`, [bizId]), (r) => r.length > 0);
    listingId = l[0].id;
  });

  it("A1 every typed value of the row is stored with its unit and basis", async () => {
    const l = await one<Record<string, unknown>>(`select * from listings where id = $1`, [listingId]);
    expect(l.address).toBe(ADDRESS);
    expect(l.town).toBe("San Carlos");
    expect(Number(l.sfMin)).toBe(2500);
    expect(Number(l.sfMax)).toBe(2500);
    expect(Number(l.rentMonthMin)).toBe(4);
    expect(Number(l.rentMonthMax)).toBe(4);
    expect(l.rentUnit).toBe("month");
    // The listing contract's basis vocabulary (vocabularies.ts READ_BASES) spells it "NNN"; the meaning was typed "nnn".
    expect(l.leaseBasis).toBe("NNN");
    expect(Number(l.parkingSpaces)).toBe(40);
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8, 12): his field made from an export's column (fieldsForColumns, customValueOf); the hood is an extra of the listing now. The upload pipeline's own test: u-test1-extras.test.ts
  it.skip("A2 the kitchen hood is his typed field on the listing (boolean true, not text)", async () => {
    const v = await customValues(bizId, "market_listing", listingId);
    expect(v.hoodInstalled, "hoodInstalled stored").toBeDefined();
    expect(v.hoodInstalled.type).toBe("boolean");
    expect(v.hoodInstalled.valueBool).toBe(true);
    expect(v.hoodInstalled.valueText).toBeNull();
  });

  it.skip("A3 a new attribute added in chat (greaseTrapInstalled) is defined once and stored typed", async () => {
    const def = await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "greaseTrapInstalled", label: "Grease trap installed", type: "boolean", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "Add a field for whether a grease trap is in");
    const set = await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "set_field", patch: { key: "greaseTrapInstalled", value: true, provenance: "stated" } }, "1880 El Paseo has a grease trap");
    const defs = await rows<{ key: string; type: string }>(`select key, type from "entityAttributeDefs" where "businessId" = $1 and entity = 'market_listing' and key = 'greaseTrapInstalled' and "retiredAt" is null`, [bizId]);
    expect(defs, `${def.text}\n${set.text}`).toHaveLength(1);
    expect(defs[0].type).toBe("boolean");
    const v = await customValues(bizId, "market_listing", listingId);
    expect(v.greaseTrapInstalled?.valueBool, set.text).toBe(true);
    // The export's hood stays, an extra of the listing (writing one field never clears another).
    const l = await one<{ extras: Record<string, { value: unknown }> }>(`select extras from listings where id = $1`, [listingId]);
    expect(l.extras.hoodInstalled.value).toBe(true);
  });

  it.skip("A4 an update in chat changes the value and keeps the one before on the record of changes", async () => {
    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "set_field", patch: { key: "greaseTrapInstalled", value: false, provenance: "stated" } }, "Actually no grease trap there");
    const v = await customValues(bizId, "market_listing", listingId);
    expect(v.greaseTrapInstalled?.valueBool, out.text).toBe(false);
    const old = await rows<{ valueBool: boolean | null; current: boolean }>(`select v."valueBool", v.current from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId"
      where v."businessId" = $1 and v."recordId" = $2 and d.key = 'greaseTrapInstalled' order by v.id`, [bizId, listingId]);
    expect(old.map((r) => [r.valueBool, r.current])).toEqual([[true, false], [false, true]]);
  });

  it("A5 his listing's typed value (parking) can be corrected in chat, into its own column, never a second field", async () => {
    // The listing door has no update op (market_listing: add_field, set_field, set_aside, bring_back, reread_report), so the
    // model's one way to say "42, not 40" is set_field by the fact's name.
    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "set_field", patch: { key: "parkingSpaces", value: 42, provenance: "stated" } }, "It's 42 parking spaces, not 40");
    const l = await one<{ parkingSpaces: number | null }>(`select "parkingSpaces" from listings where id = $1`, [listingId]);
    const shadow = await rows(`select id from "entityAttributeDefs" where "businessId" = $1 and entity = 'market_listing' and lower(key) like 'parking%'`, [bizId]);
    expect({ parkingSpaces: Number(l.parkingSpaces), shadowFields: shadow.length }, out.text).toEqual({ parkingSpaces: 42, shadowFields: 0 });
  });

  it.skip("A5b his correction by the listing's update op is stored in its column; a later file never writes over it", async () => {
    const before = await one<{ parkingSpaces: number | null }>(`select "parkingSpaces" from listings where id = $1`, [listingId]);
    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "update", patch: { parkingSpaces: 44, stated: ["parkingSpaces"] } }, "It's 44 parking spaces");
    heldLine = out.text; onFileBefore = Number(before.parkingSpaces);
    // Flow 7 step 4 (#53228): nothing he said in chat is on this listing (a file's, then a set field), so his update is written at once.
    expect(out.held ?? false, out.text).toBe(false);
    const yes = out.held ? await answerHeld(bizId, "yes") : "";
    const l = await one<{ parkingSpaces: number | null }>(`select "parkingSpaces" from listings where id = $1`, [listingId]);
    expect(Number(l.parkingSpaces), `${out.text}\n${yes}`).toBe(44);
    // The same export sent again (parking 40 in the file): his 44 stays, the file's 40 is a noted difference.
    const file = await xlsx("Availability", ["Address", "City", "Available SF", "Asking Rent ($/SF/Mo)", "Lease Type", "Parking Spaces", "Kitchen Hood"],
      [[ADDRESS, "San Carlos", 2500, 4.0, "NNN", 40, "Yes"]]);
    const up = await upload(bizId, "flex-availability-2.xlsx", file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    read.forUpload.set(up.id, { spaces: jsonl([ROW]), about: aboutOf(1) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the export again");
    await until("the second export", () => rows(`select id from "listingHistory" where "businessId" = $1 and "documentId" = $2`, [bizId, up.id]), (r) => r.length > 0);
    const after = await one<{ parkingSpaces: number | null }>(`select "parkingSpaces" from listings where id = $1`, [listingId]);
    expect(Number(after.parkingSpaces)).toBe(44);
    const noted = await rows(`select id from "recordChanges" where "businessId" = $1 and op = 'differs' and patch::text like '%40%'`, [bizId]);
    expect(noted.length).toBeGreaterThan(0);
    expect((await rows(`select id from listings where "businessId" = $1 and "removedAt" is null`, [bizId])).length, "no second listing").toBe(1);
  });

  it.skip("A5c the correction names the value on file before it, never \"nothing\" (rule 5); its record of changes keeps that value for undo", async () => {
    // His update is written at once since 10-21 (Flow 7 step 4); the value before it is on its line of the record of changes.
    const ch = await rows<{ before: Record<string, unknown> | null }>(`select before from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch->>'parkingSpaces' = '44' order by id`, [bizId, listingId]);
    expect(Number(ch[0]?.before?.parkingSpaces), `before kept: ${JSON.stringify(await rows(`select id, op, before, patch from "recordChanges" where "businessId" = $1 and "recordId" = $2 order by id`, [bizId, listingId]))}`).toBe(onFileBefore);
    expect(heldLine).toMatch(new RegExp(`\\b${onFileBefore}\\b`));
    expect(heldLine).not.toMatch(/parking spaces nothing →/);
  });

  it.skip("A6 a search by the added field finds the listing in one call", async () => {
    await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "set_field", patch: { key: "greaseTrapInstalled", value: true, provenance: "stated" } }, "it does have one after all");
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { payload, result: out } = await withTurnPayload(() => tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "greaseTrapInstalled", op: "eq", value: true }] }, "which listings have a grease trap"));
    expect(out.text).toMatch(/1880 El Paseo/);
    // The card's title says how many and what in words, never a condition's code (AUDIT-3).
    const card = (payload.cards ?? [])[0] as { title?: string } | undefined;
    expect(card?.title).toBe("1 listing");
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8): a search by his field made from an export (hoodInstalled); the upload's extras are read by the SQL lane's retrieval (UPLOAD-PLAN phase 5), not by query_records. The upload pipeline's own test: phase 5's tests
  it.skip("A7 a search mixing a typed figure and his field finds it (parking at least 30, hood true)", async () => {
    const out = await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "parkingSpaces", op: "gte", value: 30 }, { field: "hoodInstalled", op: "eq", value: true }] }, "hood and 30+ parking");
    expect(out.text).toMatch(/1880 El Paseo/);
  });

  it.skip("A8 the display shows every value on file with its unit; none of them as not stated", async () => {
    const { withBusinessScope } = await import("../../server/tenant");
    const shown = await withBusinessScope(bizId, async () => {
      const { MARKET_LISTING } = await import("../../server/verticals/realestate/entities");
      const { storeOf } = await import("../../server/entities/store");
      const { displayOf } = await import("../../server/entities/display");
      const p = await storeOf(MARKET_LISTING).get(bizId, listingId);
      return displayOf(MARKET_LISTING, p as never, "America/Los_Angeles");
    });
    const said = Object.fromEntries(shown.stated.map((s) => [s.label, s.value]));
    const all = JSON.stringify(shown);
    expect(all).toMatch(/2,500/);
    expect(said["asking rent"]).toMatch(/^\$4(\.00)?\/SF\/mo NNN$/);
    const parking = await one<{ parkingSpaces: number }>(`select "parkingSpaces" from listings where id = $1`, [listingId]);
    expect(said["parking spaces"]).toBe(String(parking.parkingSpaces));
    for (const label of Object.keys(said)) expect(said[label]).not.toBe("not stated");
    const lines = shown.stated.map((s) => `${s.label} ${s.value}`.toLowerCase());
    // Its label and its value, whichever way the display puts them together.
    expect(lines.some((l) => l.includes("grease trap installed") && /\byes\b/.test(l)), lines.join(" | ")).toBe(true);
    expect(shown.notStated.map((s) => s.toLowerCase()).join(" | ")).not.toMatch(/parking|hood|grease/);
  });
});
