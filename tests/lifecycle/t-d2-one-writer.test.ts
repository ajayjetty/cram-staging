/**
 * D2: ONE WRITER PER UPLOAD (the owner's yes, 10-21; aiTasks #295 to #304 held again what the chat had written from the same
 * files). No model: the held steps as a file's background import saves them, then a conversation turn that wrote from the file.
 * Expected:
 *  - a step held from an upload keeps the upload's id (fromUploadId);
 *  - once a conversation turn writes with that upload opened, its waiting steps are set aside (rejected, with why), none deleted,
 *    and the upload is marked written from in a conversation;
 *  - a step held from another upload still waits.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { conversationWroteFrom, saveHeldStep } from "../../server/heldSteps";

describe("D2: one writer per upload", () => {
  it("a conversation that wrote from a file sets aside what its import holds", async () => {
    const { bizId } = await newBusiness("d2");
    const doc = (name: string) => one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, $2, 'Name,Email\nMira Holt,mira@example.com') returning id`, [bizId, name]);
    const contacts = await doc("contacts.csv"), roll = await doc("rent-roll.xlsx");
    const hold = (uploadId: number, name: string, who: string) => inAccount(bizId, () => saveHeldStep(bizId, { tool: "change_record", args: { kind: "contact", op: "add", patch: { name: who } }, said: "the file", why: `read from ${name}`, shown: `Add ${who} (from ${name})`, fromConversation: false, fromFile: name, fromUploadId: uploadId }));
    const a = await hold(contacts.id, "contacts.csv", "Mira Holt");
    const b = await hold(roll.id, "rent-roll.xlsx", "Tenant B");
    expect((await rows<{ id: number; fromUploadId: number }>(`select id, "fromUploadId" from "aiTasks" where "businessId" = $1 order by id`, [bizId])).map((r) => [r.id, r.fromUploadId])).toEqual([[a, contacts.id], [b, roll.id]]);
    expect(await inAccount(bizId, () => conversationWroteFrom(bizId, [contacts.id]))).toEqual([a]);
    const now = await rows<{ id: number; status: string; resolvedNote: string | null }>(`select id, status, "resolvedNote" from "aiTasks" where "businessId" = $1 order by id`, [bizId]);
    expect(now.map((r) => [r.id, r.status])).toEqual([[a, "rejected"], [b, "awaiting_approval"]]);
    expect(now[0].resolvedNote).toContain("a conversation of his wrote from the same file");
    const docs = await rows<{ id: number; marked: boolean }>(`select id, "conversationWroteAt" is not null as marked from "businessDocuments" where "businessId" = $1 order by id`, [bizId]);
    expect(docs).toEqual([{ id: contacts.id, marked: true }, { id: roll.id, marked: false }]);
  });
});
