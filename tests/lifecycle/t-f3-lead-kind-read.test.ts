/**
 * F3/01 (the bridge, 10-22, as pass 1): "New lead: Dahlia Ferrante at Wexford Optics, referred by Tom Ives at Bayline Bank, needs
 * 3,000 sf of office" never opened. Claude passed kind tenant_rep without naming it in stated, then named it under inferred;
 * the gate held it each time (leadOps.ts openLead, gateSaid) and the reply asked him whether she is a tenant. F3/02, F3/03 and
 * F3/09 failed after it. The calls below are Claude's own from that run (night-1022 bridge res-74, res-77, res-75), then the
 * flow's next steps. Expected now (the owner's rule: the model decides, code never overrides it):
 *  - res-74 (kind passed, not in stated) opens the lead as a tenant rep lead, kept on its deal and lead row, said as Claude's
 *    reading with his words ("from \"3,000 sf of office\""), and no question to him;
 *  - res-77 (kind under inferred with its value) opens it the same way;
 *  - res-75 (no kind at all) opens nothing and tells Claude to pass its own reading, never to ask him;
 *  - F3/02: the first call and the Tuesday 2pm meeting are kept on the lead;
 *  - F3/03: the quiet view answers from the open lead (and lists one whose last touch is 30 days ago);
 *  - F3/09: Tom Ives is on file as the referrer.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

const SAID = "New lead: Dahlia Ferrante at Wexford Optics, referred by Tom Ives at Bayline Bank, needs 3,000 sf of office";
const BASE = { client: "Dahlia Ferrante", company: "Wexford Optics", need: "3,000 sf of office", source: "referral", referrerName: "Tom Ives", note: "Referred by Tom Ives at Bayline Bank" };

const dayIn = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

describe("F3: a lead opens with the kind Claude read", () => {
  it("res-74: kind passed, not in stated: opened as a tenant rep lead, said as Claude's reading; F3/02, F3/03, F3/09 follow", async () => {
    const { bizId } = await newBusiness("f3");
    const out = await tool(bizId, "change_record", { kind: "lead", op: "open", patch: { ...BASE, kind: "tenant_rep", stated: ["client", "company", "need", "source", "referrerName", "note"] } }, SAID);
    console.log(`F3/01 said:\n${out.text}`);
    expect(out.refused).toBeFalsy();
    expect(out.text).toContain("Lead opened: Wexford Optics (Dahlia Ferrante)");
    expect(out.text).toContain(`Opened as a tenant rep lead, from "3,000 sf of office"`);
    expect(out.text).not.toMatch(/Is Dahlia Ferrante a tenant/);
    const lead = await one<{ id: number; kind: string; dealId: number; referrerName: string | null; referrerContactId: number | null; step: string }>(
      `select id, kind, "dealId", "referrerName", "referrerContactId", step from "leadRecords" where "businessId" = $1`, [bizId]);
    const deal = await one<{ kind: string }>(`select kind from deals where id = $1`, [lead.dealId]);
    console.log(`lead row: ${JSON.stringify(lead)}; deal kind: ${deal.kind}`);
    expect([lead.kind, deal.kind, lead.step]).toEqual(["tenant_rep", "tenant_rep", "new"]);

    // F3/02: "Had the first call with Dahlia, meeting Tuesday at 2" (Tuesday after Thursday 10-22 is 10-27).
    const tuesday = (() => { for (let i = 1; i <= 7; i++) { const d = dayIn(i); if (new Date(`${d}T12:00:00Z`).getUTCDay() === 2) return d; } return dayIn(5); })();
    const rec = await tool(bizId, "change_record", { kind: "lead", op: "record", targetId: lead.id, patch: { step: "first_call", nextStep: "meeting", nextStepOn: tuesday, nextStepAt: "14:00" } }, "Had the first call with Dahlia, meeting Tuesday at 2");
    console.log(`F3/02 said:\n${rec.text}`);
    const after = await one<{ step: string; nextStep: string | null; nextStepOn: string | null; nextStepAt: string | null }>(
      `select step, "nextStep", "nextStepOn"::text as "nextStepOn", "nextStepAt"::text as "nextStepAt" from "leadRecords" where id = $1`, [lead.id]);
    console.log(`lead after F3/02: ${JSON.stringify(after)}`);
    expect(after.step).toBe("first_call");
    expect(after.nextStep).toBe("meeting");
    expect(after.nextStepOn).toBe(tuesday);
    expect(String(after.nextStepAt)).toMatch(/^14:00/);

    // F3/03: "Which leads have gone quiet?" The bridge's own call; a second lead last touched 30 days ago is listed by it.
    const quiet0 = await tool(bizId, "query_records", { kind: "lead", view: "quiet" }, "Which leads have gone quiet?");
    console.log(`F3/03 said (one lead, touched today):\n${quiet0.text}`);
    expect(quiet0.text).toContain("1 open lead, all touched more recently");
    await tool(bizId, "change_record", { kind: "lead", op: "open", patch: { client: "Arlo Penn", company: "Penn Dental", kind: "tenant_rep", need: "a dental suite", step: "first_call", on: dayIn(-30), stated: ["client", "company", "need", "step", "on"] } }, "Arlo Penn at Penn Dental needs a dental suite, first call a month ago");
    const quiet = await tool(bizId, "query_records", { kind: "lead", view: "quiet" }, "Which leads have gone quiet?");
    console.log(`F3/03 said (with a lead touched 30 days ago):\n${quiet.text}`);
    expect(quiet.text).toMatch(/1 lead has gone quiet/);
    expect(quiet.text).toContain("Arlo Penn");

    // F3/09: "Who sends me referrals?"
    const refs = await tool(bizId, "query_records", { kind: "lead", view: "referrals", includeClosed: true }, "Who sends me referrals?");
    console.log(`F3/09 said:\n${refs.text}`);
    expect(refs.text).toMatch(/Tom Ives: 1 lead/);
    expect(lead.referrerName ?? "").toBe("Tom Ives");
  });

  it("res-77: kind named under inferred with its value: opened the same way", async () => {
    const { bizId } = await newBusiness("f3i");
    const out = await tool(bizId, "change_record", { kind: "lead", op: "open", patch: { ...BASE, kind: "tenant_rep", stated: ["client", "company", "need", "source", "referrerName", "note"],
      inferred: [{ fact: "kind", value: "tenant_rep", why: "he said she needs 3,000 sf of office: a tenant looking for space" }] } }, SAID);
    console.log(`res-77 said:\n${out.text}`);
    expect(out.text).toContain("Lead opened: Wexford Optics (Dahlia Ferrante)");
    expect(out.text).toContain("Opened as a tenant rep lead");
    expect((await one<{ kind: string }>(`select kind from "leadRecords" where "businessId" = $1`, [bizId])).kind).toBe("tenant_rep");
  });

  it("kind he named himself (in stated): opened, not said as Claude's reading", async () => {
    const { bizId } = await newBusiness("f3s");
    const out = await tool(bizId, "change_record", { kind: "lead", op: "open", patch: { ...BASE, kind: "tenant_rep", stated: ["client", "company", "kind", "need", "source", "referrerName", "note"] } }, SAID);
    expect(out.text).toContain("Lead opened: Wexford Optics (Dahlia Ferrante)");
    expect(out.text).not.toContain("Opened as a");
  });

  it("res-75: no kind at all: nothing opened, Claude told to pass its reading, no question to him", async () => {
    const { bizId } = await newBusiness("f3n");
    const out = await tool(bizId, "change_record", { kind: "lead", op: "open", patch: { ...BASE, stated: ["client", "company", "need", "source", "referrerName", "note"] } }, SAID);
    console.log(`res-75 said:\n${out.text}`);
    expect(out.text).toContain("Nothing was opened");
    expect(out.text).toContain("your reading of what his words say they need");
    expect(out.text).not.toMatch(/Is Dahlia Ferrante a tenant/);
    expect(await rows(`select id from "leadRecords" where "businessId" = $1`, [bizId])).toHaveLength(0);
  });
});
