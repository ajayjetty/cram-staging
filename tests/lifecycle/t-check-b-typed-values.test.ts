/**
 * CHECK B: A FIGURE KEPT AS WORDS IS FOUND, WITH ITS RECORD'S #ID (the owner's yes, 10-21; server/typedValuesCheck.ts). Read
 * only. Expected:
 *  - his fields: a number field held as words ("18 ext") and a text field that is wholly a size ("24'") are each found;
 *  - a contract's words column wholly money ("$3,800 a month", a contact's address here) is found;
 *  - words with a figure in them (an address, "Suite 100", a ZIP) and his note are not;
 *  - the check reads every contract's table on this database without failing.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { valuesAsWords } from "../../server/typedValuesCheck";

describe("check B: values kept as words", () => {
  it("finds each figure kept as words by its record, and no words", async () => {
    const { bizId } = await newBusiness("chkb");
    const listing = await one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, zip, space, fields, "firstSeenAt", "lastSeenAt") values ($1, '2080 Republic Ave#Suite 100', '2080 Republic Ave', '94545', 'Suite 100', '{}', now(), now()) returning id`, [bizId]);
    const [docks] = await rows<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type) values ($1, 'market_listing', 'dockDoorsSaid', 'dock doors', 'number') returning id`, [bizId]);
    const [height] = await rows<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type) values ($1, 'market_listing', 'clearHeightSaid', 'clear height', 'text') returning id`, [bizId]);
    await rows(`insert into "entityAttributeValues" ("businessId", entity, "recordId", "defId", "valueText") values ($1, 'market_listing', $2, $3, '18 ext'), ($1, 'market_listing', $2, $4, '24''')`, [bizId, listing.id, docks.id, height.id]);
    const contact = await one<{ id: number }>(`insert into customers ("businessId", name, address) values ($1, 'Pat Lee', '$3,800 a month') returning id`, [bizId]);
    const found = await inAccount(bizId, () => valuesAsWords(bizId));
    const at = found.map((f) => `${f.entity}#${f.recordId}.${f.field}=${f.value}:${f.kind}`).sort();
    expect(at).toEqual([
      `contact#${contact.id}.address=$3,800 a month:money`,
      `market_listing#${listing.id}.clearHeightSaid=24':size`,
      `market_listing#${listing.id}.dockDoorsSaid=18 ext:number, kept as words`,
    ].sort());
  });
});
