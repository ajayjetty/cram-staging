/**
 * NO LINE OF OURS BESIDE CLAUDE'S ANSWER (the owner's #61, 10-21: a reply, then a second "Drafted ..." message, then the card).
 * A line about work done goes to his conversation only where no answer of Claude's carries it: inside a turn none is written;
 * outside one (a button on a screen) it is written as before. No model.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, rows } from "./helpers";

describe("#61: our lines only where Claude says nothing", () => {
  it("none inside a turn; the row outside one", async () => {
    const { bizId } = await newBusiness("t61");
    const { feedOutsideTurn } = await import("../../server/routers");
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { withBusinessScope } = await import("../../server/tenant");
    const line = (content: string) => ({ businessId: bizId, feedType: "task_update", agentType: "social", content } as never);
    await withBusinessScope(bizId, () => withTurnPayload(() => feedOutsideTurn(line("✍️ Drafted an Instagram post, in a turn."))));
    await withBusinessScope(bizId, () => feedOutsideTurn(line("✍️ Drafted an Instagram post, from a button.")));
    const kept = await rows<{ content: string }>(`select content from "dashboardFeed" where "businessId" = $1 and content like '✍️ Drafted%' order by id`, [bizId]);
    expect(kept.map((k) => k.content)).toEqual(["✍️ Drafted an Instagram post, from a button."]);
  });
});
