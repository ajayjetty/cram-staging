/**
 * HIS FILES, SEARCHED BY MEANING (was search_files: its catalog line, its form in horizontalForms.ts, its pinned case in the
 * goal executor and its hand rows in bands, step labels, agents and the tool areas). Dropped from the chat in the tools
 * rewrite by mistake (10-19) and declared here once, so the chat, goal steps and the library reach it the same way.
 */
import { z } from "zod";
import { defineCapability, answered, type Capability } from "../define";

const SEARCH_FILES = defineCapability({
  name: "search_files",
  label: "Looking through your files",
  module: "horizontal", crew: "jett", agent: "system",
  catalog: "Use when the owner asks what his files say about something, across all of them or in one upload.",
  input: {
    query: z.string().min(1),
    files: z.union([z.array(z.union([z.number(), z.string()])), z.string(), z.number()]).nullish(),
    count: z.union([z.number(), z.string()]).nullish(),
    page: z.union([z.number(), z.string()]).nullish(),
  },
  tier: "record",
  reads: "his files", insideOnly: true,
  why: "Reading changes nothing",
  run: async (ctx, input) => answered(await (await import("../../searchFiles")).execSearchFiles(ctx.biz as never, input as never)),
});

export const FILE_CAPABILITIES: Capability[] = [SEARCH_FILES];
