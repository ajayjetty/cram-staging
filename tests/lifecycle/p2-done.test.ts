/**
 * THE WORKSPACE'S DONE IN THIS CHAT, FROM STORED ROWS (the owner's priority, 10-21, part 2; server/workspace.ts). No model. In
 * chat 5: a client contact added, a listing saved, a deal opened, a change held over his own word, a send held for his yes; in
 * chat 6: another listing. Expected for chat 5, newest first, each in plain words with its figures:
 *  - the send held: its title, "waiting for your yes", with its yes and no (a held step);
 *  - the listing: a change waiting for his yes (a held change), with its yes and no;
 *  - "Deal opened: ...", "Listing on the market saved: ..." with its size, "Contact saved: ...";
 *  - nothing of chat 6.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("p2: what this chat did", () => {
  it("lists this chat's records, newest first, a held one with its yes and no", async () => {
    const { bizId } = await newBusiness("p2d");
    const { withThread } = await import("../../server/_core/threadScope");
    const in5 = <T,>(fn: () => Promise<T>) => withThread(5, fn);
    await in5(() => tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Peninsula Kitchen", stated: ["name"] } }, "new client Peninsula Kitchen"));
    await in5(() => tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "282 Foundry Road", space: "100C", zip: "94070", town: "San Carlos", sfMin: 2868, sfMax: 2868 } }, "282 Foundry Road 100C, 2,868 SF"));
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1`, [bizId]);
    const listing = await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId]);
    await in5(() => tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Peninsula Kitchen at 282 Foundry Road", clientId: client.id, marketListingId: listing.id } }, "open a deal"));
    const held = await in5(() => tool(bizId, "change_record", { kind: "market_listing", targetId: listing.id, op: "update", patch: { sfMin: 3000, sfMax: 3000 } }, "it is 3,000 SF now"));
    expect(held.held, held.text).toBe(true);
    const { withBusinessScope } = await import("../../server/tenant");
    const { saveHeldStep } = await import("../../server/heldSteps");
    await withBusinessScope(bizId, () => in5(() => saveHeldStep(bizId, { tool: "email_person", args: { to: "leasing015@example.com", subject: "Suite 100C", body: "Is it available?" }, said: "email the broker", why: "an email", shown: "To leasing015@example.com" })));
    await withThread(6, () => tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "659 Broadway", zip: "94063", town: "Redwood City", sfMin: 1941, sfMax: 1941 } }, "659 Broadway"));

    const { chatWorkspace } = await import("../../server/workspace");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const w = await withBusinessScope(bizId, () => chatWorkspace(bizId, 5, kinds, "America/Los_Angeles"));
    const lines = w.done.map((d) => d.line);
    expect(lines[0], lines.join("\n")).toMatch(/waiting for your yes$/);
    expect(w.done[0].held?.kind).toBe("step");
    const listingLine = w.done.find((d) => d.held?.kind === "change");
    expect(listingLine?.line, lines.join("\n")).toMatch(/282 Foundry Road.*a change waiting for your yes/);
    expect(lines.join("\n")).toMatch(/Deal opened: Peninsula Kitchen at 282 Foundry Road/);
    expect(w.done.find((d) => /Deal opened/.test(d.line))?.deal).toBeGreaterThan(0);
    expect(lines.join("\n")).toMatch(/saved: Peninsula Kitchen/);
    expect(lines.join("\n")).not.toContain("659 Broadway");
    expect(lines.join("\n")).not.toMatch(/—|#\d|_/);
  });
});
