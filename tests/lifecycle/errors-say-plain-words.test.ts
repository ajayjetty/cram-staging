/** WHAT A PERSON IS TOLD WHEN SOMETHING BREAKS: plain words, never a query, a host, a stack or a key (server/_core/trpc.ts). */
import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";

const LEAKS = /select |insert into|postgres|ECONNREFUSED|127\.0\.0\.1|sk-ant|\.ts:\d+|undefined \(reading/i;

describe("an error a person sees", () => {
  it("never carries the fault's own text", async () => {
    const { appRouter } = await import("../../server/routers");
    const format = (appRouter as unknown as { _def: { _config: { errorFormatter: (o: unknown) => { message: string; data: { stack?: string } } } } })._def._config.errorFormatter;
    const faults = [
      new TypeError("Cannot read properties of undefined (reading 'id')"),
      Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED", errno: -61, syscall: "connect" }),
      Object.assign(new Error('Failed query: select * from "users" where id = $1'), { code: "42P01" }),
    ];
    for (const type of ["query", "mutation"]) for (const cause of faults) {
      const error = new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: cause.message, cause });
      const shaped = format({ shape: { message: cause.message, code: -32603, data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500, stack: cause.stack } }, error, type, path: "a.path", ctx: undefined, input: undefined });
      expect(shaped.message, cause.message).not.toMatch(LEAKS);
      expect(shaped.data.stack).toBeUndefined();
    }
  });
});
