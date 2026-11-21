import { z } from "zod";

/**
 * A yes or no the model may send as a word (Bug 78). Claude filled the old create_task's `remind`
 * with "true", "yes", "false" and "no"; a schema wanting a real boolean refused every task and
 * reminder, and a module tool whose flag failed ran with NO arguments at all. Read as said.
 */
export const flag = z.union([z.boolean(), z.string()])
  .transform((v) => (typeof v === "boolean" ? v : /^(true|yes|y|1|on)$/i.test(v.trim()))); // parse-only: coercing a typed boolean-ish arg
