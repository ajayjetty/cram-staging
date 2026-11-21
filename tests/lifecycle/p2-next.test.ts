/**
 * THE WORKSPACE'S YOU CAN DO NEXT, FROM STORED ROWS (the owner's priority, 10-21, part 3; server/workspace.ts). No model. The
 * Next card is the one nextSteps.ts builds, marked next. Expected:
 *  - chat 5, its answer carrying a Next card of two steps: those two, each with its sentence and why, in order;
 *  - chat 6's own steps never in chat 5;
 *  - chat 5 asked again, no answer yet: no step (the earlier question's steps are not offered for the state after it);
 *  - that question answered with no Next card: still no step.
 */
import { describe, expect, it } from "vitest";
import { newBusiness } from "./helpers";

describe("p2: what he can do next in this chat", () => {
  it("offers the next steps of this chat's latest answer only", async () => {
    const { bizId } = await newBusiness("p2n");
    const { withThread } = await import("../../server/_core/threadScope");
    const { insertChatMessage } = await import("../../server/db");
    const { nextCard } = await import("../../server/nextSteps");
    const { withBusinessScope } = await import("../../server/tenant");
    const { chatWorkspace } = await import("../../server/workspace");
    const say = (thread: number, role: "user" | "assistant", content: string, cards?: unknown[]) =>
      withThread(thread, () => insertChatMessage({ businessId: bizId, role, content, ...(cards ? { metadata: { cards } } : {}) } as never));
    const read = () => withBusinessScope(bizId, () => chatWorkspace(bizId, 5, [], "America/Los_Angeles"));

    await say(5, "user", "Open a deal for Peninsula Kitchen at 282 Foundry Road");
    await say(5, "assistant", "The deal is open.", [nextCard([
      { label: "Draft the LOI", say: "Draft an LOI for Peninsula Kitchen at 282 Foundry Road", why: "the deal has its terms", tool: "fill_document" },
      { label: "Email the broker", say: "Email the 282 Foundry Road broker about Suite 100C", why: "you have not reached them yet", tool: "email_person" },
    ] as never)]);
    await say(6, "user", "Find me 2,000 SF in Redwood City");
    await say(6, "assistant", "Found 4.", [nextCard([{ label: "Tour 659 Broadway", say: "Set up a tour of 659 Broadway", why: "it fits", tool: "add_task" }] as never)]);

    const a = await read();
    expect(a.next.map((n) => n.label)).toEqual(["Draft the LOI", "Email the broker"]);
    expect(a.next[0]).toEqual({ label: "Draft the LOI", say: "Draft an LOI for Peninsula Kitchen at 282 Foundry Road", why: "the deal has its terms" });

    await say(5, "user", "What is due this week?");
    expect((await read()).next).toEqual([]);
    await say(5, "assistant", "Nothing is due this week.");
    expect((await read()).next).toEqual([]);
  });
});
