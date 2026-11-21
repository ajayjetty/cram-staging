/**
 * THE EMAIL TO A LISTING'S BROKER IS HELD FOR HIS YES, ON THE DEAL (pass 2, N9, 10-21: task #691 was kept as "Draft, no email yet"
 * with no deal, for deal #399; the broker Avery Garcia, #2269, was on file with no email while the listing held the address as
 * its own field). No model. Expected:
 *  - the broker by contactId with the listing's address as to: held for his yes, to that address, the deal's #id on the hold;
 *  - an address on none of his records and not his words: still not held;
 *  - the broker with no address passed: kept as a draft, on the deal.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

/** email_person as the chat holds it (chatRouter.ts): its arguments settled, a refusal said, else saved for his yes. */
async function hold(bizId: number, args: Record<string, unknown>, said: string): Promise<{ held: boolean; text: string }> {
  const { withBusinessScope } = await import("../../server/tenant");
  return withBusinessScope(bizId, async () => {
    await import("../../server/emailPerson");
    const { holdArgsFor, holdNoteFor, holdRefusalFor } = await import("../../server/holdNotes");
    const { saveHeldStep } = await import("../../server/heldSteps");
    const settled = await holdArgsFor("email_person", bizId, args, said);
    const cannot = await holdRefusalFor("email_person", bizId, settled, said);
    if (cannot) return { held: false, text: cannot };
    const shown = await holdNoteFor("email_person", bizId, settled, said);
    return { held: (await saveHeldStep(bizId, { tool: "email_person", args: settled, said, why: "his email", shown })) != null, text: shown };
  });
}

describe("N9: the broker email is held, on the deal", () => {
  it("held to the address the listing holds; kept on the deal", async () => {
    const { bizId } = await newBusiness("n9");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Peninsula Kitchen", stated: ["name"] } }, "new client Peninsula Kitchen");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Avery Garcia", stated: ["name"] } }, "the broker is Avery Garcia");
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Peninsula Kitchen'`, [bizId]);
    const broker = await one<{ id: number; email: string | null }>(`select id, email from customers where "businessId" = $1 and name = 'Avery Garcia'`, [bizId]);
    expect(broker.email).toBeNull();
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "282 Foundry Road, Suite 100C", zip: "94070", town: "San Carlos", sfMin: 2868, sfMax: 2868 } }, "282 Foundry Road 100C, 2,868 SF");
    const listing = await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId]);
    const sf = await tool(bizId, "change_record", { kind: "market_listing", targetId: listing.id, op: "set_field", patch: { key: "leasingCompanyBrokerEmail", label: "Leasing broker email", type: "text", textByNature: true, value: "leasing015@example.com", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "the broker's email is leasing015@example.com");
    expect((await rows(`select id from "entityAttributeValues" where "businessId" = $1 and "valueText" = 'leasing015@example.com' and current`, [bizId])).length, sf.text).toBe(1);
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Peninsula Kitchen at 282 Foundry Road 100C", clientId: client.id, marketListingId: listing.id } }, "open a deal");
    const deal = await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId]);
    const words = { subject: "282 Foundry Road, Suite 100C: availability and tour", body: "Hi Avery,\n\nIs Suite 100C still available?\n\nBest regards" };

    const out = await hold(bizId, { contactId: broker.id, to: "leasing015@example.com", dealId: deal.id, ...words }, "email the listing broker about availability and a tour");
    expect(out.held, out.text).toBe(true);
    const step = await one<{ to: string; toName: string; dealId: number }>(`select payload->'heldStep'->'args'->>'to' as to, payload->'heldStep'->'args'->>'toName' as "toName",
      (payload->'heldStep'->'args'->>'dealId')::int as "dealId" from "aiTasks" where "businessId" = $1 and payload->'heldStep'->>'tool' = 'email_person' order by id desc limit 1`, [bizId]);
    expect(step).toEqual({ to: "leasing015@example.com", toName: "Avery Garcia", dealId: deal.id });
    expect((await rows(`select id from tasks where "businessId" = $1 and "recordKind" = 'emailDraft'`, [bizId])).length, "no draft beside the hold").toBe(0);

    const guess = await hold(bizId, { contactId: broker.id, to: "avery@guess.example", dealId: deal.id, ...words }, "email the listing broker");
    expect(guess.held, guess.text).toBe(false);

    const draft = await hold(bizId, { contactId: broker.id, dealId: deal.id, ...words }, "email the listing broker");
    expect(draft.text).toContain("Kept as a draft");
    const kept = await one<{ dealId: number }>(`select "dealId" from tasks where "businessId" = $1 and "recordKind" = 'emailDraft'`, [bizId]);
    expect(kept.dealId).toBe(deal.id);
  });
});
