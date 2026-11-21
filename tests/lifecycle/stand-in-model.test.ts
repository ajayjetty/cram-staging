/**
 * THE STAND-IN MODEL (server/_core/standInModel.ts): which model answers, what a plain request becomes, and that it
 * never makes anything up.
 */
import { describe, expect, it } from "vitest";
import { contactToAdd, emptyFor, modelMode, standInCalls, standInInvoke } from "../../server/_core/standInModel";

const tool = (name: string, kinds?: string[]) => ({ type: "function" as const, function: { name, description: "", parameters: kinds ? { type: "object", properties: { kind: { type: "string", enum: kinds } } } : { type: "object", properties: {} } } });
const TOOLS = [tool("query_records", ["contact", "deal", "market_listing", "client_search", "task"]), tool("change_record", ["contact"]), tool("new_client")];
const ask = (said: string, extra: unknown[] = []) => standInInvoke({ messages: [{ role: "system", content: "rules" }, { role: "user", content: said }, ...(extra as never[])], tools: TOOLS as never });

describe("the stand-in model", () => {
  it("answers only when no key is set, or when asked for by name", () => {
    const key = process.env.ANTHROPIC_API_KEY, mode = process.env.MODEL_MODE;
    try {
      delete process.env.ANTHROPIC_API_KEY; delete process.env.MODEL_MODE;
      expect(modelMode()).toBe("stand-in");
      process.env.ANTHROPIC_API_KEY = "a-key-of-the-builders-own";
      expect(modelMode()).toBe("live");
      process.env.MODEL_MODE = "stand-in";
      expect(modelMode()).toBe("stand-in");
    } finally {
      if (key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = key;
      if (mode === undefined) delete process.env.MODEL_MODE; else process.env.MODEL_MODE = mode;
    }
  });

  it("turns a plain request into the read tool's call", () => {
    const call = (said: string) => { const c = standInCalls(said, { messages: [], tools: TOOLS as never })[0]; return c ? [c.function.name, JSON.parse(c.function.arguments)] : null; };
    expect(call("show my contacts")).toEqual(["query_records", { kind: "contact" }]);
    expect(call("Show the listings")).toEqual(["query_records", { kind: "market_listing" }]);
    expect(call("show my searches")).toEqual(["query_records", { kind: "client_search" }]);
    expect(call("what deals do I have")).toEqual(["query_records", { kind: "deal" }]);
    expect(call("write me a poem")).toBeNull();
  });

  it("reads a contact to add, and adds it in two steps", () => {
    expect(contactToAdd("add a contact Priya Nair, priya@example.com")).toEqual({ name: "Priya Nair", email: "priya@example.com", stated: ["name", "email"] });
    expect(contactToAdd("show my contacts")).toBeNull();
    const first = ask("add a contact Priya Nair, priya@example.com").choices[0].message.tool_calls!;
    expect(first[0].function.name).toBe("new_client");
    expect(JSON.parse(first[0].function.arguments)).toEqual({ name: "Priya Nair", kind: "person", company: [], samePerson: [false] });
    const second = ask("add a contact Priya Nair, priya@example.com", [{ role: "tool", tool_call_id: first[0].id, content: "Done. Priya Nair is in your contacts (#41)." }]).choices[0].message.tool_calls!;
    expect(second[0].function.name).toBe("change_record");
    expect(JSON.parse(second[0].function.arguments)).toEqual({ kind: "contact", targetId: 41, op: "update", patch: { email: "priya@example.com", stated: ["email"] } });
  });

  it("says what it is when it does not understand, and adds no fact of its own after a tool has run", () => {
    const lost = ask("what should I do next week?").choices[0].message;
    expect(lost.tool_calls).toBeUndefined();
    expect(String(lost.content)).toContain("built-in stand-in");
    const after = ask("show my contacts", [{ role: "tool", tool_call_id: "x", content: "2 contacts on file.\n{\"data\":{}}" }]).choices[0].message;
    expect(String(after.content).startsWith("2 contacts on file.")).toBe(true);
    expect(String(after.content)).toContain("stand-in");
  });

  it("answers every other model call with an empty, well-formed value", () => {
    expect(emptyFor({ type: "object", properties: { title: { type: "string" }, items: { type: "array" }, n: { type: "number" }, ok: { type: "boolean" } } })).toEqual({ title: "", items: [], n: 0, ok: false });
    const side = standInInvoke({ messages: [{ role: "user", content: "summarise this" }], outputSchema: { name: "s", schema: { type: "object", properties: { summary: { type: "string" } } } } as never });
    expect(JSON.parse(String(side.choices[0].message.content))).toEqual({ summary: "" });
  });
});
