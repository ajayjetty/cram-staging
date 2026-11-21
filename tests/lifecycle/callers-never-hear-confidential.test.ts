/**
 * WHAT THE PHONE LINE CAN SAY NEVER INCLUDES A CONFIDENTIAL DOCUMENT.
 *
 * Four files are on an account: an ordinary one kept in the owner's knowledge, one of a confidential kind (a personal
 * financial statement), one that has not been named a kind yet, and one that was only sent with a message and is not in
 * his knowledge. The text handed to the phone answering prompt holds the ordinary file's words and none of the other
 * three: confidential is left out, and so is anything not yet known to be safe.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("callers never hear a confidential document", () => {
  it("only an ordinary, named file kept in knowledge reaches the phone prompt", async () => {
    const { bizId } = await newBusiness("phone-docs");
    const { withBusinessScope } = await import("../../server/tenant");
    const { buildDocumentsContext } = await import("../../server/documents");
    // A file sent with a chat message is in the Library only; any other upload is kept in his knowledge.
    const file = (fileName: string, text: string, kind: string | null, onShelf: boolean) =>
      rows(`insert into "businessDocuments" ("businessId", "fileName", "extractedText", "charCount", kind, "uploadedVia") values ($1, $2, $3, $4, $5, $6)`, [bizId, fileName, text, text.length, kind, onShelf ? "web" : "chat"]);
    await file("opening-hours.txt", "We are open weekdays nine to five. PUBLIC-PHRASE-ALPHA.", "brochure", true);
    await file("statement.pdf", "Net worth and account balances. SECRET-PHRASE-BRAVO.", "personal_financial_statement", true);
    await file("unnamed.pdf", "Nobody has said what this file is. SECRET-PHRASE-CHARLIE.", null, true);
    await file("sent-with-a-message.pdf", "Sent with one message, not kept in knowledge. SECRET-PHRASE-DELTA.", "brochure", false);

    const context = await withBusinessScope(bizId, () => buildDocumentsContext(bizId));
    expect(context).toContain("PUBLIC-PHRASE-ALPHA");
    for (const secret of ["SECRET-PHRASE-BRAVO", "SECRET-PHRASE-CHARLIE", "SECRET-PHRASE-DELTA"]) expect(context, secret).not.toContain(secret);
    expect(context).not.toContain("statement.pdf");
  });
});
