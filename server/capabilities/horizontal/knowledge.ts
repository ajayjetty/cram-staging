/**
 * HIS KNOWLEDGE, THE ONE TOOL (the owner's spec and go, 10-22; server/knowledge.ts does the work). He talks, types or sends a
 * photo; Claude keeps it as a dated, typed entry with its use and its sensitivity read at once, lists what he told over any days,
 * changes one, or deletes one for good. A job of its area (server/router/jobs.ts TOOL_AREA): "add this to my knowledge" is the most
 * ordinary thing he says. Claude reads his words and passes typed facts; code reads none of his words to decide anything.
 */
import { z } from "zod";
import { factSlot } from "../../entities/factSlot";
import { NOTE } from "../../entities/horizontal/note";
import { STEP_ACTION_NAMES } from "../../stepActions";
import { defineCapability, type Capability } from "../define";
import { KNOWLEDGE_KINDS, KNOWLEDGE_MEDIA, KNOWLEDGE_USAGES, SENSITIVITY_KEYS } from "../../entities/horizontal/note";
import { KNOWLEDGE_LINK_KINDS, PRIVACY_PROMISE } from "../../../shared/knowledge";

export const KNOWLEDGE_TOOL = "knowledge";

const FLAGS = SENSITIVITY_KEYS as unknown as [string, ...string[]];

const KNOWLEDGE_CAPABILITY = defineCapability({
  name: KNOWLEDGE_TOOL,
  label: "Keeping what you told me",
  module: "horizontal", crew: "jett", agent: "account_manager",
  catalog: "Use when the owner tells news, a story, a market take or says to keep a photo he sends (\"add this to my knowledge\"), asks what he told you over some days, or changes or deletes something he told.",
  input: {
    op: z.enum(["keep", "list", "change", "delete"]),
    words: z.string().optional(),
    summary: factSlot(NOTE, "summary", "optional", undefined, { untold: true }),
    medium: factSlot(NOTE, "medium", "optional", undefined, { untold: true }),
    kind: factSlot(NOTE, "kind", "optional", undefined, { untold: true }),
    usage: factSlot(NOTE, "usage", "optional", undefined, { untold: true }),
    sensitivity: z.array(z.enum(FLAGS)).optional(),
    links: z.array(z.object({
      kind: z.enum(KNOWLEDGE_LINK_KINDS),
      id: z.number().int().positive(),
    })).optional(),
    photo_id: z.number().int().positive().optional(),
    document_id: z.number().int().positive().optional(),
    extras: z.array(z.object({
      key: z.string().min(1),
      value: z.union([z.string(), z.number(), z.boolean()]),
      unit: z.string().optional(),
      raw: z.string().optional(),
    })).optional(),
    entry_id: z.number().int().positive().optional(),
    override: z.boolean().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    // WHAT HE TOLD THAT CHANGES A RECORD IS OFFERED AS ITS BUTTON, BY CODE (the owner 10-25: "Halcyon's lease on 210B is signed" kept as
    // knowledge offered no "Mark leased"): Claude names each change it states, typed; code puts the button under the reply.
    proposes: z.array(z.object({
      action: z.enum(STEP_ACTION_NAMES as [string, ...string[]]),
      on: z.object({ type: z.string().min(1), id: z.number().int().positive() }),
    })).optional(),
  },
  tier: "record",
  why: "It keeps what he told, for him; nothing leaves",
  run: async (ctx, input) => (await import("../../knowledgeTool")).execKnowledge(ctx, input as never),
});

export const KNOWLEDGE_CAPABILITIES: Capability[] = [KNOWLEDGE_CAPABILITY];
