/**
 * THE CHAT LOOP'S OWN TOOLS, DECLARED IN THE REGISTRY (item 2.11, class B; VERDICT-2.11-classB-2): each its job line and its tier, as a
 * capability declares them, so its description opens with the line router/describe.ts generates. Every
 * business gets these, so they say "the owner's".
 */
import type { Declared } from "./describe";

export const LOOP_TOOLS: Readonly<Record<string, Declared>> = {
  resolve_entity: { catalog: "Use when the owner names a record and its #id is not known yet.", tier: "record", reads: "the owner's records" },
  hand_to_operator: { catalog: "Use when no tool can do what the owner asked, or one failed twice, so a person takes it.", tier: "record" },
  remember: { catalog: "Use when the owner says something to keep, in words, about a record or the business.", tier: "record" },
  recall: { catalog: "Use when the owner asks what was kept about something.", tier: "record", reads: "the owner's notes" },
  read_file: { catalog: "Use when the owner asks what one of the owner's uploaded files says.", tier: "record", reads: "the owner's files" },
  open_files: { catalog: "Use when the owner's files are to be worked on with code.", tier: "record", reads: "the owner's files" },
  answer_changes: { catalog: "Use when the owner answers a change or an action waiting for the owner's yes, or asks to undo the change just made.", tier: "record" },
  change_record: { catalog: "Use when the owner corrects, updates or acts on one of the owner's records.", tier: "record" },
  query_records: { catalog: "Use when the owner asks about the owner's records: which, how many, how much.", tier: "record", reads: "the owner's records" },
};
