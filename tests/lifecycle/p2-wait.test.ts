/**
 * THE WORKSPACE'S WHILE YOU WAIT (the owner's priority, 10-21, part 4, #87): what he can do with the work this chat started once
 * it lands, in Claude's words. No model. Expected:
 *  - the answer's note `ahead` is read as its lines, blanks dropped; a note without it has none;
 *  - kept on the answer (metadata.ahead), chat 5's workspace says chat 5's lines, never chat 6's;
 *  - chat 5 asked again: none (the earlier answer's lines are about the earlier work).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, inAccount } from "./helpers";

describe("p2: while you wait", () => {
  it("reads the note's ahead and says this chat's lines only", async () => {
    const { readNote } = await import("../../server/oneLayer");
    const said = `Reading the survey now. <note>{"did":["read_file"],"cannot":null,"keep":[],"next":[],"shown":[],"ahead":["Compare the rents of the 12 spaces side by side", " ", "Send the shortlist to your client"]}</note>`;
    expect(readNote(said).note?.ahead).toEqual(["Compare the rents of the 12 spaces side by side", "Send the shortlist to your client"]);
    expect(readNote(`Done. <note>{"did":[],"cannot":null,"keep":[]}</note>`).note?.ahead).toBeUndefined();

    const { bizId } = await newBusiness("p2w");
    const { withThread } = await import("../../server/_core/threadScope");
    const { insertChatMessage } = await import("../../server/db");
    const { withBusinessScope } = await import("../../server/tenant");
    const { chatWorkspace } = await import("../../server/workspace");
    const say = (thread: number, role: "user" | "assistant", content: string, ahead?: string[]) =>
      inAccount(bizId, () => withThread(thread, () => insertChatMessage({ businessId: bizId, role, content, ...(ahead ? { metadata: { ahead } } : {}) } as never)));
    const read = () => withBusinessScope(bizId, () => chatWorkspace(bizId, 5, [], "America/Los_Angeles"));

    await say(5, "user", "Read this survey");
    await say(5, "assistant", "Reading it now.", ["Compare the rents of the 12 spaces side by side"]);
    await say(6, "user", "Read this rent roll");
    await say(6, "assistant", "Reading it now.", ["See which leases end this year"]);
    expect((await read()).ahead).toEqual(["Compare the rents of the 12 spaces side by side"]);
    await say(5, "user", "What else is on file?");
    expect((await read()).ahead).toEqual([]);
  });
});
