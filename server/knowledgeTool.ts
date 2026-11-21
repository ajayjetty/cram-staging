/**
 * THE KNOWLEDGE TOOL'S RUN (capabilities/horizontal/knowledge.ts): each op through server/knowledge.ts, said back in his words:
 * what was kept and how it is used, one line; what he told over some days, every entry with its date and its use; what changed;
 * what was deleted and what had already gone out with it. Record numbers and how to act on them are for Claude only (rule 9).
 */
import type { CapabilityCtx, CapabilityOut } from "./capabilities/define";
import { loginColumn } from "./_core/loginScope";
import { forClaude } from "./whichOne";
import { safeZone } from "./timezone";
import type { KnowledgeUsage, SensitivityFlag } from "./entities/horizontal/note";
import { SENSITIVITY_FLAGS } from "./entities/horizontal/note";
import {
  changeEntry, dayRange, entriesBetween, entryLine, eraseEntry, keepEntry, markTurn, USAGE_WORDS,
  type KeepInput, type KnowledgeExtra, type KnowledgeLink,
} from "./knowledge";

export type KnowledgeToolInput = {
  op: "keep" | "list" | "change" | "delete";
  words?: string; summary?: string; medium?: KeepInput["medium"]; kind?: string; usage?: KnowledgeUsage;
  sensitivity?: SensitivityFlag[]; links?: KnowledgeLink[]; photo_id?: number; document_id?: number; extras?: KnowledgeExtra[];
  entry_id?: number; override?: boolean; from?: string; to?: string;
  /** keep: each change to one of his records what he told states, typed (an action of the fixed list and the record): offered as its button. */
  proposes?: Array<{ action: string; on: { type: string; id: number } }>;
};

/** How each use is said when an entry is kept. */
const KEPT_AS: Record<KnowledgeUsage, string> = {
  private: "Kept private, for you only.",
  internal: "Kept internal: used to help you, never sent or published.",
  publishable: "Approved for public use.",
};

async function zoneOf(ctx: CapabilityCtx): Promise<string> {
  if (ctx.tz) return safeZone(ctx.tz);
  const { getBusinessById } = await import("./db");
  const b = (await getBusinessById(ctx.biz.id)) as { timezone?: string | null } | null;
  return safeZone(b?.timezone ?? undefined);
}

export async function execKnowledge(ctx: CapabilityCtx, input: KnowledgeToolInput): Promise<CapabilityOut> {
  const userId = ctx.userId ?? loginColumn() ?? null;
  const tz = await zoneOf(ctx);

  if (input.op === "keep") {
    const kept = await keepEntry(ctx.biz.id, {
      words: input.words, summary: String(input.summary ?? ""), medium: input.medium ?? (input.photo_id != null ? "photo" : "text"),
      kind: String(input.kind ?? ""), usage: input.usage ?? ("" as KnowledgeUsage), sensitivity: input.sensitivity as SensitivityFlag[],
      links: input.links, photo_id: input.photo_id, document_id: input.document_id, extras: input.extras, override: input.override,
    }, { userId, said: ctx.said });
    // Each change it states, offered as its button by code (turnPayload.ts noteProposedStep); nothing is changed now.
    if (!("refused" in (kept as object))) for (const p of input.proposes ?? []) (await import("./_core/turnPayload")).noteProposedStep({ action: p.action, on: { type: String(p.on.type).toLowerCase(), id: Number(p.on.id) } });
    if ("refused" in kept) return { refused: kept.refused };
    if (kept.repeated) return `Already in your knowledge: ${kept.summary}. Nothing new was kept.`;
    const on = kept.links.length ? ` On ${kept.links.map((l) => l.name).join(", ")}.` : "";
    const photo = kept.photo
      ? kept.photo.publicCopy
        ? " Your photo is kept as you sent it, for you only; a copy with its location and camera details taken out is the one any public use gets."
        : ` Your photo is kept as you sent it, for you only; no public copy could be made (${kept.photo.why}), so it is not used publicly.`
      : "";
    const marked = kept.flags.length ? ` It is marked as ${andList(kept.flags.map((f) => SENSITIVITY_FLAGS[f].words))}, so it is never used in anything that goes out.` : "";
    const line = `Added to your knowledge: ${kept.summary}. ${KEPT_AS[kept.usage]}${marked}${on}${photo}`;
    return line;
  }

  if (input.op === "list") {
    const from = String(input.from ?? "").trim(), to = String(input.to ?? "").trim();
    if (!from || !to) return { refused: "Nothing read: from and to are needed, his first and last day as YYYY-MM-DD (worked out from the NOW you are told)." };
    const range = dayRange(from, to, tz);
    if (!range) return { refused: `Nothing read: from and to are days as YYYY-MM-DD, the first no later than the last (came as ${JSON.stringify(from)} and ${JSON.stringify(to)}).` };
    const rows = await entriesBetween(ctx.biz.id, range.start, range.end, tz);
    // This turn now carries their words: his delete of one erases this turn's too.
    await markTurn(ctx.biz.id, rows.filter((e) => !e.deletedAt).map((e) => e.id));
    if (!rows.length) return `Nothing kept in your knowledge between ${from} and ${to}.`;
    const lines = rows.map((e) => `- ${entryLine(e)}`);
    return `What you told me, ${rows.length} ${rows.length === 1 ? "entry" : "entries"}:\n${lines.join("\n")}`;
  }

  if (input.op === "change") {
    if (input.entry_id == null) return { refused: "Nothing changed: entry_id is needed (op list gives each entry's #id)." };
    const done = await changeEntry(ctx.biz.id, Number(input.entry_id), {
      words: input.words ?? null, summary: input.summary ?? null, kind: input.kind ?? null, sensitivity: input.sensitivity ?? null,
      links: input.links ?? null, extras: input.extras ?? null, usage: input.usage ?? null, override: input.override ?? null,
    }, { userId, said: ctx.said, tz });
    if ("refused" in done) return { refused: done.refused };
    const e = done.entry;
    return `${done.newVersion ? "Changed; the earlier version is kept beside it." : "Changed."} ${entryLine(e)}.`;
  }

  if (input.op === "delete") {
    if (input.entry_id == null) return { refused: "Nothing deleted: entry_id is needed (op list gives each entry's #id)." };
    // A delete is for good, so it runs only on his own sentence in the conversation (never a goal step, a play or a schedule).
    if (!String(ctx.said ?? "").trim()) return { refused: "Nothing deleted: a delete runs only on his own words in the conversation." };
    const gone = await eraseEntry(ctx.biz.id, Number(input.entry_id), { userId, tz });
    if ("refused" in gone) return { refused: gone.refused };
    const drafts = gone.drafts ? ` The ${gone.drafts === 1 ? "draft" : `${gone.drafts} drafts`} that used it ${gone.drafts === 1 ? "was" : "were"} erased too.` : "";
    const photo = gone.photos ? " Its photo is gone too." : "";
    // Only its own words went from the conversation (L124): the rest of each turn is kept.
    const said = (gone.conversation.messages ?? 0) + (gone.conversation.feed ?? 0) ? " Where the conversation held its words, they now read \"deleted by you\"; the rest of the conversation is kept." : "";
    const sent = gone.sent.length ? ` Already out before you deleted it, and not something we can take back: ${gone.sent.map((s) => `${s.what} on ${s.when}`).join("; ")}.` : "";
    // Its own words are not said again (they would be kept again in the chat): which entry, by its day and kind.
    return `Deleted for good: what you told me on ${gone.day}${gone.kind ? ` (${gone.kind})` : ""}. Its words are gone everywhere we keep them.${said}${photo}${drafts}${sent}`;
  }
  return { refused: "Nothing done: op is keep, list, change or delete." };
}

/** "a, b and c". Pure. */
const andList = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What a use is called on his screen. */
export const usageWords = (u: KnowledgeUsage): string => USAGE_WORDS[u] ?? u;
