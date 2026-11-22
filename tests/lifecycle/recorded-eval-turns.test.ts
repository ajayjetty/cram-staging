/**
 * THE TWO TURNS THE PAID EVAL FAILED ON, REPLAYED FROM ITS LOG WITH NO MODEL (2026-11-22).
 *
 * 1. "How many contacts do I have?": the read ran, the answer said 9, the reply check's reader called that a none, the sentence
 *    was cut, and the empty reply reached the owner as an outage.
 * 2. "Add a contact named Ilse Brandt": the model tried change_record, then new_client with samePerson empty, and nobody was added.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { QUERY_RECORDS_TYPED } from "../../server/records/queryRecords";
import { newBusiness, one, rawSql, rows } from "./helpers";

afterEach(async () => { (await import("../../server/_core/standInModel")).setModelScriptForTests(null); });
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

type Call = { name: string; args: Record<string, unknown> };
const play = async (say: string, script: Array<Call | string>, claims: unknown[]) => {
  const { appRouter } = await import("../../server/routers");
  const { getUserById } = await import("../../server/db");
  const { setModelScriptForTests, scriptedReply } = await import("../../server/_core/standInModel");
  const { bizId, userId } = await newBusiness("recorded");
  await one(`insert into customers ("businessId", name) values ($1, 'Larch Bakery') returning id`, [bizId]);
  let at = 0;
  const told: string[] = [];
  setModelScriptForTests((p) => {
    if ((p.outputSchema as { name?: string } | undefined)?.name === "reply_claims") return scriptedReply(JSON.stringify({ checked: true, claims }));
    if (!(p.tools ?? []).some((t) => t.function?.name === QUERY_RECORDS_TYPED)) return null;
    const last = p.messages[p.messages.length - 1];
    if (last.role === "tool") told.push(String(last.content));
    const next = script[Math.min(at++, script.length - 1)];
    return typeof next === "string" ? scriptedReply(next) : scriptedReply("", [next]);
  });
  const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }) as any;
  const out = await caller.dashboard.chat({ message: say, timezone: "UTC", runId: `recorded-${Date.now()}-${Math.random()}` });
  return { reply: String(out.reply), told, bizId };
};
const COUNT: Call = { name: QUERY_RECORDS_TYPED, args: { kind: "contact", aggregate: { measure: "count" } } };
// The test account holds one contact, so the sentence says one: a figure no read gave is cut by another guard.
const NINE = "You have 1 contact on file.";
const none = (saysZero: boolean) => [{ judgment: "none", stance: "stated", sentence: NINE, saysZero, records: [] }];

describe("the recorded turns", () => {
  it("a positive count the reader does not call zero stands", async () => {
    const { reply } = await play("How many contacts do I have?", [COUNT, NINE], none(false));
    expect(reply).toContain("1 contact");
    expect(reply).not.toContain("issue on our side");
  });
  it("a reader that still misreads it leaves the answer, said as unchecked, and never an outage", async () => {
    const { NOT_CHECKED_LINE } = await import("../../server/judgmentCheck");
    const { reply } = await play("How many contacts do I have?", [COUNT, NINE, NINE], none(true));
    expect(reply).toContain("1 contact");
    expect(reply).toContain(NOT_CHECKED_LINE);
    expect(reply).not.toContain("issue on our side");
  });
  it("a claim of sent that nothing backs is never kept, even if nothing else is left", async () => {
    const sent = "I sent it to them.";
    const { reply } = await play("Send it", [COUNT, sent, sent], [{ judgment: "sent", stance: "stated", sentence: sent, saysZero: false, records: [] }]);
    expect(reply).not.toContain(sent);
    expect(reply).not.toContain("issue on our side");
  });
  it("an answer that a figure guard empties is said as not written, never as an outage", async () => {
    const { NO_ANSWER_WRITTEN } = await import("../../server/chatRouter");
    const { reply } = await play("How many contacts do I have?", [COUNT, "You have 9 contacts on file."], []);
    expect(reply).not.toContain("issue on our side");
    expect(reply.includes(NO_ANSWER_WRITTEN) || reply.includes("1 contact")).toBe(true);
  });
  it("a reply that is only its note is asked again, and never reads as an outage", async () => {
    const { reply } = await play("Just thinking aloud: my contact list feels too long", ['<note>{"did":[],"cannot":null,"keep":[]}</note>', "Understood. Nothing was changed."], []);
    expect(reply).toContain("Nothing was changed");
    expect(reply).not.toContain("issue on our side");
  });
  it("a blank field of a record the turn read stands; a none about records it did not read does not", async () => {
    const { rejectionsFromClaims } = await import("../../server/judgmentCheck");
    const fax = "Wrenfield Coffee has no fax number on file.";
    const claim = (absent: "field" | "records") => [{ judgment: "none" as const, stance: "stated" as const, sentence: fax, saysZero: true, absent, records: ["Wrenfield Coffee"] }];
    expect(rejectionsFromClaims(fax, claim("field"), [], ["1 contact: Wrenfield Coffee"])).toEqual([]);
    expect(rejectionsFromClaims(fax, claim("field"), [], ["1 contact: Larch Bakery"])).toHaveLength(1);
    expect(rejectionsFromClaims(fax, claim("records"), [], ["1 contact: Wrenfield Coffee"])).toHaveLength(1);
  });
  it("through the real path: a read that shows a card, then an answer with no typed line, still says the answer", async () => {
    // The earlier replay called the comparison alone. The real turn went on to the record-answer step, which dropped the words.
    const fax = "Larch Bakery has no fax number on file.";
    const read: Call = { name: QUERY_RECORDS_TYPED, args: { kind: "contact", where: [{ field: "name", op: "contains", value: "Larch Bakery" }] } };
    const { reply } = await play("What is Larch Bakery's fax number?", [read, fax], [{ judgment: "none", stance: "stated", sentence: fax, saysZero: true, absent: "field", records: ["Larch Bakery"] }]);
    expect(reply).toContain(fax);
  });
  it("the add that failed is told the way through, and that way adds the contact", async () => {
    const add = (samePerson: boolean[]): Call => ({ name: "new_client", args: { name: "Ilse Brandt", kind: "person", company: [], samePerson } });
    const { told, bizId } = await play("Add a contact named Ilse Brandt, ilse@example.com", [add([]), add([false]), "Added."], []);
    expect(told[0]).toContain("samePerson [false]");
    expect(await rows(`select id from customers where "businessId" = $1 and name = 'Ilse Brandt'`, [bizId])).toHaveLength(1);
  });
});
