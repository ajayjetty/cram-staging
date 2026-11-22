/**
 * A MODEL THAT ANSWERS WITH NOTHING IS NOT AN OUTAGE (found by the first paid eval, 2026-11-22: three turns told the owner
 * "there's an issue on our side"). It is asked once more; if it still writes nothing, the owner is told exactly that.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { newBusiness, rawSql } from "./helpers";

afterEach(async () => { (await import("../../server/_core/standInModel")).setModelScriptForTests(null); });
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const turn = async (replies: string[]) => {
  const { appRouter } = await import("../../server/routers");
  const { getUserById } = await import("../../server/db");
  const { setModelScriptForTests, scriptedReply } = await import("../../server/_core/standInModel");
  const { userId } = await newBusiness("empty-reply");
  let asked = 0;
  setModelScriptForTests((p) => {
    if (!(p.tools ?? []).some((t) => t.function?.name === "query_records")) return scriptedReply(JSON.stringify({ checked: true, claims: [] }));
    return scriptedReply(replies[Math.min(asked++, replies.length - 1)]);
  });
  const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }) as any;
  const out = await caller.dashboard.chat({ message: "When is the owner's birthday?", timezone: "UTC", runId: `empty-${Date.now()}-${replies.length}` });
  return { reply: String(out.reply), asked };
};

describe("an empty model reply", () => {
  it("is asked once more, and the second answer is the reply", async () => {
    const { reply, asked } = await turn(["", "That is not on file."]);
    expect(asked).toBe(2);
    expect(reply).toContain("That is not on file.");
  });
  it("said twice, tells the owner no answer was written, and never claims an outage", async () => {
    const { NO_ANSWER_WRITTEN } = await import("../../server/chatRouter");
    const { reply } = await turn([""]);
    expect(reply).toContain(NO_ANSWER_WRITTEN);
    expect(reply).not.toContain("issue on our side");
  });
});
