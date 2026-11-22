/**
 * WHAT COMES FROM OUTSIDE IS CHECKED AT THE DOOR.
 *
 * Every app procedure with an input schema, and every tool, is given malformed values. Only the schema runs: no handler is
 * called, so nothing can be changed by this test. A real request then shows what the person is told: a plain sentence, with
 * no schema dump, stack, query or path.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

type Parser = { safeParse?: (v: unknown) => { success: boolean }; parse?: (v: unknown) => unknown };
const refuses = (p: Parser, v: unknown): boolean => {
  if (p.safeParse) return !p.safeParse(v).success;
  try { p.parse?.(v); return false; } catch { return true; }
};
const BAD: unknown[] = [12345, "not an object", true, [1, 2, 3]];

describe("malformed input", () => {
  it("is refused by the schema of every procedure that takes input", async () => {
    const { appRouter } = await import("../../server/routers");
    const procedures = Object.entries((appRouter as unknown as { _def: { procedures: Record<string, { _def: { inputs?: Parser[] } }> } })._def.procedures);
    const withInput = procedures.filter(([, p]) => (p._def.inputs ?? []).length > 0);
    expect(withInput.length).toBeGreaterThan(100);
    const open = withInput.filter(([, p]) => BAD.some((v) => !(p._def.inputs ?? []).some((schema) => refuses(schema, v)))).map(([n]) => n);
    expect(open).toEqual([]);
  });

  it("is refused by every tool's schema", async () => {
    const { allModules } = await import("../../server/verticals/registry");
    const { capabilitiesFor } = await import("../../server/capabilities/registry");
    const { z } = await import("zod");
    const caps = capabilitiesFor(allModules()[0] as never) as unknown as Array<{ name: string; input: z.ZodRawShape }>;
    expect(caps.length).toBeGreaterThan(50);
    const open = caps.filter((c) => BAD.some((v) => z.object(c.input).safeParse(v).success)).map((c) => c.name);
    expect(open).toEqual([]);
  });

  it("is answered in a plain sentence", async () => {
    const { appRouter } = await import("../../server/routers");
    const { getUserById } = await import("../../server/db");
    const { userId } = await newBusiness("bad-input");
    const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }) as any;
    const err = await caller.tasks.approve({ taskId: "drop table users" }).catch((e: unknown) => e) as { code: string; message: string; cause: unknown };
    expect(err.code).toBe("BAD_REQUEST");
    const { plainRefusal } = await import("../../server/_core/trpc");
    const said = plainRefusal(err.code, err.message, err.cause, "mutation");
    expect(said).toBeTruthy();
    expect(said).not.toMatch(/invalid_type|taskId|\[\{|at .*\.ts/);
  });
});
