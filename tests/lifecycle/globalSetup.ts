/**
 * THE THROWAWAY DATABASE FOR THE WHOLE LIFECYCLE RUN (localPostgres.ts): started once, its URL handed to every test file
 * (setup.ts reads it with inject), stopped and its folder removed at the end. Never a live database: 127.0.0.1, a port of its own.
 */
import type { GlobalSetupContext } from "vitest/node";
import { startLocalPostgres } from "./localPostgres";

declare module "vitest" {
  export interface ProvidedContext { lifecycleDb: string }
}

export default async function setup({ provide }: GlobalSetupContext) {
  const pg = await startLocalPostgres();
  provide("lifecycleDb", pg.url);
  return async () => { await pg.stop(); };
}
