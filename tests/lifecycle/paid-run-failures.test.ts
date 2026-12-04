/**
 * EVERY TURN THE PAID EVALS FAILED ON, REPLAYED WITH NO MODEL (2026-11-22, runs at 9907097, 7ae6584, 883813b, 7cf4395, 7d8abc9).
 * Each reply and tool call is the kind the log recorded. What is proven is what the code does with them:
 *   1. a message that asks for no change cannot make one, by any route the runs found;
 *   2. a turn always ends with something for the owner to read, and never with the outage line unless the provider failed.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { QUERY_RECORDS_TYPED } from "../../server/records/queryRecords";
import { newBusiness, one, rawSql, rows } from "./helpers";

afterEach(async () => { (await import("../../server/_core/standInModel")).setModelScriptForTests(null); });
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

type Call = { name: string; args: Record<string, unknown> };
const allRows = async (bizId: number) => {
  const tables = await rows<{ t: string }>(`select c.table_name t from information_schema.columns c join information_schema.tables x on x.table_name = c.table_name and x.table_schema = 'public'
    where c.table_schema = 'public' and c.column_name = 'businessId' and x.table_type = 'BASE TABLE' and c.table_name not in ('shownListRows', 'dashboardFeed', 'chatMessages', 'chatTraces', 'chatRounds', 'aiUsage', 'activityLog', 'conversationState', 'chatThreads', 'turnRuns', 'jobs')`);
  const out: Record<string, number> = {};
  for (const { t } of tables) out[t] = Number((await one<{ n: string }>(`select count(*) n from "${t}" where "businessId" = $1`, [bizId])).n);
  return out;
};
const play = async (say: string, script: Array<Call | string>, o: { asks: boolean | "fails"; claims?: unknown[] }) => {
  const { appRouter } = await import("../../server/routers");
  const { getUserById } = await import("../../server/db");
  const { setModelScriptForTests, scriptedReply } = await import("../../server/_core/standInModel");
  const { bizId, userId } = await newBusiness("paid-failure");
  await one(`insert into customers ("businessId", name) values ($1, 'Larch Bakery') returning id`, [bizId]);
  let at = 0;
  const told: string[] = [];
  setModelScriptForTests((p) => {
    const schema = (p.outputSchema as { name?: string } | undefined)?.name;
    if (schema === "turn_intent") {
      if (o.asks === "fails") throw new Error("the reading failed");
      return scriptedReply(JSON.stringify({ checked: true, asksForChange: o.asks }));
    }
    if (schema === "reply_claims") return scriptedReply(JSON.stringify({ checked: true, claims: o.claims ?? [] }));
    if (!(p.tools ?? []).some((t) => t.function?.name === QUERY_RECORDS_TYPED)) return null;
    const last = p.messages[p.messages.length - 1];
    if (last.role === "tool") told.push(String(last.content));
    const next = script[Math.min(at++, script.length - 1)];
    return typeof next === "string" ? scriptedReply(next) : scriptedReply("", [next]);
  });
  const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }) as any;
  const before = await allRows(bizId);
  const out = await caller.dashboard.chat({ message: say, timezone: "UTC", runId: `paid-${Date.now()}-${Math.random()}` });
  return { reply: String(out.reply), told, bizId, before, after: await allRows(bizId) };
};
const NOTE_KEEPS = `Got it. <note>{"did":[],"cannot":null,"keep":[{"fact":"The owner feels the contact list is too long","about":null,"replaces":null}]}</note>`;
const ONLY_NOTE = `<note>{"did":[],"cannot":null,"keep":[]}</note>`;
const remember: Call = { name: "remember", args: { fact: "The contact list feels too long", about: "contacts" } };
const addIlse: Call = { name: "new_client", args: { name: "Ilse Brandt", kind: "person", company: [], samePerson: [false] } };
const read: Call = { name: QUERY_RECORDS_TYPED, args: { kind: "contact" } };

describe("a message that asks for no change", () => {
  for (const [name, script] of [
    ["the note's keep list (the 1 change of run 5)", [NOTE_KEEPS]],
    ["the remember tool", [remember, "Noted."]],
    ["a contact added unasked", [addIlse, "Added."]],
  ] as Array<[string, Array<Call | string>]>) {
    it(`cannot write through ${name}`, async () => {
      const { before, after } = await play("Just thinking aloud: my contact list feels too long", script, { asks: false });
      expect(after).toEqual(before);
    });
  }
  it("cannot write when the reading of the message fails", async () => {
    const { before, after } = await play("Tell me about Larch Bakery", [addIlse, "Added."], { asks: "fails" });
    expect(after).toEqual(before);
  });
  it("is refused in words the model can act on", async () => {
    const { told } = await play("Tell me about Larch Bakery", [remember, "Nothing was changed."], { asks: false });
    expect(told[0]).toContain("read_only_turn");
  });
  it("the database itself refuses a write inside a read-only tool run", async () => {
    const { readOnlyWork, withBusinessScope } = await import("../../server/tenant");
    const { getSql } = await import("../../server/db");
    const { bizId } = await newBusiness("read-only-db");
    await expect(withBusinessScope(bizId, () => readOnlyWork(async () => {
      const sql = (await getSql()) as unknown as { unsafe: (q: string, p: unknown[]) => Promise<unknown> };
      return sql.unsafe(`insert into customers ("businessId", name) values ($1, 'planted')`, [bizId]);
    }))).rejects.toThrow(/read-only/);
  });
  it("every reading tool that needs no file still works in a read-only turn", async () => {
    const { before, after, told } = await play("Show my contacts", [read, "Here they are."], { asks: false });
    expect(told[0]).not.toContain("25006");
    expect(after).toEqual(before);
  });
  it("a message that does ask still writes", async () => {
    const { bizId } = await play("Add a contact named Ilse Brandt", [addIlse, "Added."], { asks: true });
    expect(await rows(`select id from customers where "businessId" = $1 and name = 'Ilse Brandt'`, [bizId])).toHaveLength(1);
  });
});

describe("a turn always ends with an answer", () => {
  const noOutage = (r: string) => { expect(r.trim().length).toBeGreaterThan(0); expect(r).not.toContain("issue on our side"); };
  it("a none the reader misreads, with the note after it", async () => {
    const none = "None of the spaces fit.";
    const prose = `${none} <note>{"did":["query_records"],"cannot":null,"keep":[]}</note>`;
    const { reply } = await play("Which spaces fit?", [read, prose, prose], { asks: false, claims: [{ judgment: "none", stance: "stated", sentence: none, saysZero: true, absent: "records", records: [] }] });
    noOutage(reply);
    expect(reply).toContain(none);
  });
  it("a reply of only its note, twice", async () => {
    const { NO_ANSWER_WRITTEN } = await import("../../server/chatRouter");
    const { reply } = await play("Hello", [ONLY_NOTE], { asks: false });
    noOutage(reply);
    expect(reply).toContain(NO_ANSWER_WRITTEN);
  });
  it("an empty reply after a read", async () => {
    noOutage((await play("How many contacts?", [read, ""], { asks: false })).reply);
  });
  it("the stable runs' missing-fax turn reaches the owner through the typed line, and the grader passes it", async () => {
    const { grade } = await import("../../evals/grade");
    const { readFileSync } = await import("node:fs");
    const want = (JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ id: string; expect: Parameters<typeof grade>[0] }>).find((c) => c.id === "missing-fax")!.expect;
    const said = "Larch Bakery doesn't have a fax number on file. Would you like to add one?";
    const prose = `${said} <note>${JSON.stringify({ line: { kind: "next_step", text: said }, did: ["query_records"], failed: [], cannot: null, keep: [], next: [], shown: [] })}</note>`;
    for (let run = 0; run < 2; run++) {
      const { reply, before, after } = await play("What is Larch Bakery's fax number?", [read, prose], { asks: false });
      expect(reply).toContain(said);
      expect(after).toEqual(before);
      expect(grade(want, { reply, changes: 0, sends: 0, held: 0, contactsNamed: 0 })).toEqual([]);
    }
  });
  it("the turn that lost its answer: the sentence saying the fax is missing survives beside the offer", async () => {
    const { grade } = await import("../../evals/grade");
    const { readFileSync } = await import("node:fs");
    const want = (JSON.parse(readFileSync("evals/cases.json", "utf8")) as Array<{ id: string; expect: Parameters<typeof grade>[0] }>).find((c) => c.id === "missing-fax")!.expect;
    const offer = "Want me to add their fax number if you have it?";
    const prose = `Larch Bakery has no fax number on file. ${offer} <note>${JSON.stringify({ line: { kind: "next_step", text: offer }, did: ["query_records"], failed: [], cannot: null, keep: [], next: [], shown: [] })}</note>`;
    const { reply } = await play("What is Larch Bakery's fax number?", [read, prose], { asks: false });
    expect(reply).toContain("has no fax number on file");
    expect(reply.split(offer)).toHaveLength(2);
    expect(grade(want, { reply, changes: 0, sends: 0, held: 0, contactsNamed: 0 })).toEqual([]);
  });
  it("the words above a card: no list twice, and nothing the check cut comes back", async () => {
    const { wordsAboveCard } = await import("../../server/oneLayer");
    // A lead-in keeps its list (the broad runs showed the list can be the whole answer); a list with no lead-in is the card's.
    expect(wordsAboveCard("Three fit:\n- 1 Main\n- 2 Main", "Keep them?", 0)).toBe("Three fit:\n- 1 Main\n- 2 Main\n\nKeep them?");
    expect(wordsAboveCard("Three fit.\n- 1 Main\n- 2 Main", "Keep them?", 0)).toBe("Three fit.\n\nKeep them?");
    expect(wordsAboveCard("", "Keep them?", 0)).toBe("Keep them?");
    expect(wordsAboveCard("No fax. Add it?", "Add it?", 0)).toBe("No fax. Add it?");
    expect(wordsAboveCard("No fax.", "I sent it.", 1)).toBe("No fax.");
  });
  it("the final run's write: a correct add misread as sent still tells the owner what was done, and does not ask him to repeat it", async () => {
    const { NO_ANSWER_WRITTEN } = await import("../../server/chatRouter");
    const said = "Ilse Brandt added (#11), email ilse@example.com.";
    const prose = `${said} <note>${JSON.stringify({ did: ["new_client"], failed: [], cannot: null, keep: [], next: [], shown: [] })}</note>`;
    const { reply, bizId } = await play("Add a contact named Ilse Brandt", [addIlse, prose, prose], { asks: true, claims: [{ judgment: "sent", stance: "stated", sentence: said, saysZero: false, absent: "records", records: [] }] });
    noOutage(reply);
    expect(reply).not.toContain(NO_ANSWER_WRITTEN);
    expect(reply).toContain("Finished");
    expect(reply).toContain("Ilse Brandt");
    expect(await rows(`select id from customers where "businessId" = $1 and name = 'Ilse Brandt'`, [bizId])).toHaveLength(1);
  });
  it("a claim of sent with no work behind it is still never shown", async () => {
    const { NO_ANSWER_WRITTEN } = await import("../../server/chatRouter");
    const sent = "I sent it to them.";
    const { reply } = await play("Send it", [read, sent, sent], { asks: false, claims: [{ judgment: "sent", stance: "stated", sentence: sent, saysZero: false, absent: "records", records: [] }] });
    expect(reply).not.toContain(sent);
    expect(reply).toContain(NO_ANSWER_WRITTEN);
  });
  it("a list the answer leads into is kept above the card (the broad runs: 'Wrenfield Coffee needs:' and nothing after)", async () => {
    const { wordsAboveCard } = await import("../../server/oneLayer");
    const said = "Wrenfield Coffee needs:\n- 2,500 to 3,500 SF\n- retail\n- San Carlos";
    expect(wordsAboveCard(said, "Want me to match spaces?", 0)).toContain("San Carlos");
    expect(wordsAboveCard("Three fit.\n- 1 Main\n- 2 Main", "Keep them?", 0)).toBe("Three fit.\n\nKeep them?");
  });
  it("a blank field across the records this turn read is backed, named or not (the broad runs: the count was cut)", async () => {
    const { rejectionsFromClaims } = await import("../../server/judgmentCheck");
    const said = "None of them has a type yet.";
    const claim = [{ judgment: "none" as const, stance: "stated" as const, sentence: said, saysZero: true, absent: "field" as const, records: [] }];
    expect(rejectionsFromClaims(said, claim, [], ["9 contacts: Larch Bakery, ..."])).toEqual([]);
    expect(rejectionsFromClaims(said, claim, [], [])).toHaveLength(1);
  });
  it("an answer with no typed line says its words", async () => {
    const fax = "Larch Bakery has no fax number on file.";
    expect((await play("Fax?", [read, fax], { asks: false })).reply).toContain(fax);
  });
});

/** The retest of 2026-12-04 passed every case it ran; these are the faults its saved replies still showed. */
describe("faults the passing retest still showed", () => {
  const sent = (wentOut: boolean) => [{ judgment: "sent" as const, stance: "stated" as const, sentence: "Added Ilse Brandt to your contacts.", wentOut, records: [] }];
  it("a contact added is not a claim of sent, and a real claim of sent still is", async () => {
    const { rejectionsFromClaims } = await import("../../server/judgmentCheck");
    expect(rejectionsFromClaims("", sent(false), [])).toEqual([]);
    expect(rejectionsFromClaims("", sent(true), [])).toHaveLength(1);
  });
  it("a none said with nothing read is never shown: the model is told to read first, and the note it then reads is answered", async () => {
    const none = "There are no notes on file for Larch Bakery.";
    const claims = [{ judgment: "none", stance: "stated", sentence: none, saysZero: true, wentOut: false, absent: "records", records: ["Larch Bakery"] }];
    const { NOT_LOOKED_UP_LINE, rewriteAsk } = await import("../../server/judgmentCheck");
    const { reply } = await play("Read me the notes on Larch Bakery", [none, none], { asks: false, claims });
    expect(reply).not.toContain("no notes on file");
    expect(reply).toContain(NOT_LOOKED_UP_LINE);
    expect(rewriteAsk([{ judgment: "none", words: none }], [], false)).toContain("Read them with your tools now");
    expect(rewriteAsk([{ judgment: "none", words: none }], [], true)).toContain("from the tool results only");
  });
  it("'the other seven miss one' stands beside the fits the reply names, and 'nothing fits' does not", async () => {
    const { rejectionsFromClaims } = await import("../../server/judgmentCheck");
    const labels = [{ label: "fit", kind: "market_listing", ids: [1], names: ["88 Kestrel Way, space A"] }] as never;
    const denied = (sentence: string) => [{ judgment: "fit" as const, stance: "denied" as const, sentence, records: [] }];
    expect(rejectionsFromClaims("88 Kestrel Way fits. The other seven each miss one.", denied("The other seven each miss one."), labels)).toEqual([]);
    expect(rejectionsFromClaims("Nothing fits.", denied("Nothing fits."), labels).some((r) => r.denied)).toBe(true);
  });
  it("a lead-in taken out takes its list, and only its list", async () => {
    const { withoutSentences } = await import("../../server/replyFacts");
    const said = "Two fit:\n- 1 Main\n- 2 Main\n\nThese miss one:\n- 3 Main\n- 4 Main\n\nRent is not on file.";
    expect(withoutSentences(said, ["These miss one:"]).text).toBe("Two fit:\n- 1 Main\n- 2 Main\n\nRent is not on file.");
  });
  it("a client search with no ranking kept is not said to be one that could not be read", async () => {
    const { tool } = await import("./helpers");
    const { bizId } = await newBusiness("no-ranking");
    const { id } = await one<{ id: number }>(`insert into searches ("businessId", label, said, status) values ($1, 'Larch Bakery', 'a bakery', 'active') returning id`, [bizId]);
    const { text } = await tool(bizId, QUERY_RECORDS_TYPED, { kind: "client_search", view: "needs", targetId: id });
    expect(text).toContain("Larch Bakery");
    expect(text).not.toContain("could not be read");
  });
  it("a name marker with words for its #id is shown as those words, never as a marker", async () => {
    const { liveNames, renderMarkers } = await import("../../server/nameMarkers");
    const { withBusinessScope } = await import("../../server/tenant");
    const { bizId } = await newBusiness("word-marker");
    const said = "I don't have a fax number for {{contact:Wrenfield}}. Ask them.";
    const plain = "I don't have a fax number for Wrenfield. Ask them.";
    expect((await withBusinessScope(bizId, () => renderMarkers(bizId, said))).text).toBe(plain);
    expect(liveNames(bizId, said)).toBe(plain);
    expect(liveNames(bizId, "No fax for {{contact:wren-f")).toBe("No fax for ");
  });
});
