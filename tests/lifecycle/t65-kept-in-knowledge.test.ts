/**
 * HIS UPLOADS ARE UNDER KNOWLEDGE (the owner's #65, 10-21: the line under the answer said "Kept in your Library", and Library
 * holds only what the app made). Expected: the line names Knowledge, each file by its stored name, pictures by count.
 */
import { describe, expect, it } from "vitest";

describe("#65: kept in Knowledge", () => {
  it("the line under the answer names Knowledge", async () => {
    const { answerFooter } = await import("../../server/answerFooter");
    const keptLine = (sent: Array<{ fileName: string }>, pictures: number) => answerFooter({ sent, pictures });
    expect(keptLine([{ fileName: "Retail_Import_Stress_12MB.pdf" }], 0)).toBe("Kept in Knowledge: Retail_Import_Stress_12MB.pdf.");
    expect(keptLine([{ fileName: "LOI Template.docx" }], 2)).toBe("Kept in Knowledge: LOI Template.docx and 2 pictures.");
  });
});
