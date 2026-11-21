/**
 * THE ONE FILTER OF THE FIELDS HE ADDED, ON EVERY CONTRACT'S SEARCH (G3.12, 10-17). defineEntity.ts puts it on every
 * generated search shape as `custom`, so every list tool that takes a contract's search takes it, and store.ts
 * searchWhere runs it in SQL in the same query. Each entry names one field he added and how to compare it, typed:
 *  - min / max: a count, a figure, a dollar figure (numbers), a day (YYYY-MM-DD) or a month as he said it (YYYY-MM; FIX3: from its first
 *    day, through its last), inclusive;
 *  - in: one of the field's choices;
 *  - is: yes or no.
 * Closed objects only (no open map), so a tool keeps its strict schema. Pure: no database (customFields.ts checks the
 * names and types against the fields on file before a store's search runs).
 */
import { z } from "zod";
import { isIsoDay } from "./facts";
import { periodRange } from "./datePrecision";

const bound = z.union([z.number(), z.string().min(4).max(10).refine((v) => isIsoDay(v) || !!periodRange(v), { message: "a day YYYY-MM-DD, or a month YYYY-MM" })]);

export const CUSTOM_FILTER_ENTRY = z.object({
  field: z.string().min(1).max(40).describe("The field's name, as op add_field named it (rollUpDoors)."),
  min: bound.optional().describe("At least this: a figure, a day YYYY-MM-DD, or a month YYYY-MM when he said a month (from its first day); inclusive."),
  max: bound.optional().describe("At most this: a figure, a day YYYY-MM-DD, or a month YYYY-MM when he said a month (through its last day); inclusive."),
  in: z.array(z.string().min(1).max(80)).min(1).optional().describe("Any of these choices."),
  is: z.boolean().optional().describe("Yes or no."),
}).strict().superRefine((e, ctx) => {
  const ranged = e.min !== undefined || e.max !== undefined;
  const ways = [ranged, e.in !== undefined, e.is !== undefined].filter(Boolean).length;
  if (ways !== 1) ctx.addIssue({ code: "custom", path: ["field"], message: "one way to compare: min and max, in, or is" });
  if (e.min !== undefined && e.max !== undefined && typeof e.min !== typeof e.max) ctx.addIssue({ code: "custom", path: ["max"], message: "min and max of one kind: two figures or two days" });
});
export type CustomFilterEntry = z.infer<typeof CUSTOM_FILTER_ENTRY>;

export const CUSTOM_FILTER = z.array(CUSTOM_FILTER_ENTRY).min(1).optional()
  .describe("Fields he added (op add_field), each by its name: min/max for a count, figure, dollar figure or day; in for its choices; is for yes or no.");

/** The search shape's name for it. */
export const CUSTOM_FILTER_NAME = "custom";
