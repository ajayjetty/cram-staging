/**
 * WHAT HE AND HIS OWN CLIENT SAID ON A DEAL, KEPT APART FROM THE OTHER SIDE, ON ITS DESCRIPTION (rebuilt on the descriptions,
 * 10-18; Improvement 91): an exchange between him and his client is not a round. Recorded as one it would fold into the terms
 * on the table, and the next letter or counter would carry an idea the other side never heard. So it is kept where no
 * letter, counter or message reads it: one record per deal carried by one task, each exchange a row, each term it was about
 * a row (clientTalkRecord.ts), written through their stores in one change set. His negotiation history page shows them,
 * marked internal (dealPage.ts). Nothing is sent and no round changes.
 */
import { DATE_PRECISIONS, PERIOD_DAY_RULE, periodOnPatch, periodSchema } from "../../../entities/datePrecision";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow, ViewSpec } from "../../../records/types";
import { rowOfProjection, type DoorOverlay } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import type { EntityContract, Projection } from "../../../entities/defineEntity";
import { CLIENT_TALK_ENTRY } from "./clientTalkRecord";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const TASK_PREFIX = "Client talk: ";
const APART = "It is kept apart from the other side: shown in your negotiation history marked internal, and never put in a letter, a counter or any message to them.";

const stores = async () => {
  const m = await import("./index");
  return { talk: m.CLIENT_TALK_STORE, entry: m.CLIENT_TALK_ENTRY_STORE, term: m.CLIENT_TALK_TERM_STORE };
};
const rows = (r: Projection[] | { refused: string }): Projection[] => (Array.isArray(r) ? r : refuse(r.refused));
const kept = (p: Projection) => p.facts.removedAt == null;
const byPosition = (a: Projection, b: Projection) => Number(a.facts.position) - Number(b.facts.position) || a.id - b.id;

/** One exchange: what passed, the terms it was about, when it was kept. */
export type ClientTalkEntry = { said: string; terms?: Record<string, string>; at: number };

/** The deal's record with its exchanges oldest first and each one's terms; null when nothing is kept. A failed read throws. */
async function keptFor(businessId: number, dealId: number): Promise<{ id: number; entries: ClientTalkEntry[] } | null> {
  const s = await stores();
  const [rec] = rows(await s.talk.find(businessId, { dealId: [dealId] }));
  if (!rec) return null;
  const entries = rows(await s.entry.find(businessId, { clientTalkId: [rec.id] })).filter(kept).sort(byPosition);
  const terms = entries.length ? rows(await s.term.find(businessId, { entryId: entries.map((e) => e.id) })).filter(kept).sort(byPosition) : [];
  return {
    id: rec.id,
    entries: entries.map((e) => {
      const mine = terms.filter((t) => Number(t.facts.entryId) === e.id);
      const at = Date.parse(String(e.facts.keptAt ?? ""));
      return { said: String(e.facts.said ?? ""), ...(mine.length ? { terms: Object.fromEntries(mine.map((t) => [String(t.facts.term), String(t.facts.value)])) } : {}), at: Number.isNaN(at) ? 0 : at };
    }),
  };
}

/** One exchange as a line: what passed and the terms it was about. Pure. */
export function clientTalkLine(e: ClientTalkEntry): string {
  const terms = Object.entries(e.terms ?? {}).map(([k, v]) => `${k}: ${v}`).join("; ");
  return `"${e.said}"${terms ? ` (about ${terms})` : ""}`;
}

async function dealOf(businessId: number, dealId: number): Promise<{ id: number; title: string }> {
  const { dealRec } = await import("./dealWrites");
  const d = await dealRec(businessId, dealId);
  return d ? { id: d.id, title: d.title } : refuse(`There is no deal #${dealId}. Nothing was kept.`);
}

/** WHAT PASSED BETWEEN HIM AND HIS CLIENT, KEPT ON THE DEAL: the record (made with its task the first time), the exchange, its terms. */
async function recordTalk(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  periodOnPatch(patch, "clientNeedsBy"); // L148
  const deal = await dealOf(businessId, inputId(patch.dealId, "dealId"));
  const s = await stores();
  const had = await keptFor(businessId, deal.id);
  let recordId = had?.id;
  if (recordId == null) {
    const { createTask } = await import("../../../taskStore");
    const { dealValues } = await import("../../../taskTies");
    const task = await createTask(businessId, {
      title: `${TASK_PREFIX}${deal.title}`.slice(0, 512),
      description: "What you and your client said about the deal, kept apart from the other side.",
      // Kept off his lists: a holder of what was said, never a task to do.
      status: "done", recordKind: "clientTalk", ...dealValues({ id: deal.id, title: deal.title }),
    });
    const w = await s.talk.create(businessId, { taskId: task.id, dealId: deal.id }, { op: "kept", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
    recordId = (w as { id: number }).id;
  }
  // WHAT THE CLIENT NEEDS, TYPED ON THE DEAL (L91 the day, L94 the cap; Flow 11 10-23: one writer for every path that saves a
  // client's needs, dealClientNeeds.ts): written through the deal's own store and its risk said in this same reply.
  const { keepClientNeeds } = await import("./dealClientNeeds");
  const needs = (await keepClientNeeds(businessId, deal.id, {
    needsBy: typeof patch.clientNeedsBy === "string" ? patch.clientNeedsBy : null,
    needsByPrecision: typeof patch.clientNeedsByPrecision === "string" ? patch.clientNeedsByPrecision : null,
    ...(typeof patch.clientNeedsBySaid === "string" ? { needsBySaid: patch.clientNeedsBySaid } : {}),
    // The client's cap on yearly increases is save_round's now (the desk's ruling 5, 11-02).
    increaseCap: null,
  }, ctx.reason)).join(" ");
  const said = String(patch.said);
  const terms = (patch.terms ?? {}) as Record<string, string>;
  const made = await s.entry.create(businessId, { clientTalkId: recordId, position: had?.entries.length ?? 0, said, keptAt: new Date().toISOString() }, { op: "kept", said: ctx.reason });
  if (!made.ok) refuse(made.refused);
  let i = 0;
  for (const [term, value] of Object.entries(terms)) {
    const w = await s.term.create(businessId, { entryId: (made as { id: number }).id, position: i++, term, value }, { op: "kept", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
  }
  const after = rowOfProjection(CLIENT_TALK_ENTRY as unknown as EntityContract, (made as { after: Projection }).after);
  const entry: ClientTalkEntry = { said, ...(Object.keys(terms).length ? { terms } : {}), at: Date.now() };
  const { turnActedOnDeal } = await import("../lastList");
  turnActedOnDeal(businessId, deal.id, true);
  return { before: { id: 0, label: after.label, fields: {} }, after, changed: [{ field: "said", after: said }], said: `Kept on ${deal.title}, between you and your client: ${clientTalkLine(entry)}. ${APART} No round changed and nothing was sent.${needs ? ` Kept on the deal, typed: ${needs}` : ""}` };
}

/** What he and his client said on one deal, oldest first. */
async function onDeal(businessId: number, args: Record<string, unknown>): Promise<{ text: string }> {
  const deal = await dealOf(businessId, inputId(args.dealId, "dealId"));
  const kept_ = await keptFor(businessId, deal.id);
  if (!kept_?.entries.length) return { text: `Nothing is kept between you and your client on ${deal.title}.` };
  return { text: [`Between you and your client on ${deal.title} (internal, never shown to the other side):`, ...kept_.entries.map((e) => `- ${clientTalkLine(e)}`)].join("\n") };
}

export const CLIENT_TALK_OPS: Record<string, OpSpec> = {
  record: {
    effect: "internal", creates: true, fields: [],
    form: {
      dealId: z.number().int().positive().describe("The deal it is about, by #id."),
      said: z.string().trim().min(1).describe("What passed between him and his own client, in his words, VERBATIM."),
      terms: z.record(z.string().trim().min(1).max(120), z.string().trim().min(1)).optional().describe("The terms it was about, each term's key with the value said VERBATIM (\"security\": \"a letter of credit\")."),
      clientNeedsBy: periodSchema("The day his client needs the deal's space by, when what passed says one: kept typed on the deal, where its status compares it with the day the space is available.").optional(),
      clientNeedsByPrecision: z.enum(DATE_PRECISIONS).optional().describe(`How exact the day was said, when he gave no day: month, season, quarter or year (L65). ${PERIOD_DAY_RULE}`),
      clientNeedsBySaid: z.string().trim().min(1).max(200).optional().describe("His words for when the client needs it by, exactly as he said them (\"next June\"), passed with clientNeedsBy."),
    },
    describe: "keep what he and his own client said on a deal (never a round, never shown to the other side)",
    example: { say: "I asked the owner whether he'd take a letter of credit instead of the deposit", patch: { dealId: 41, said: "asked the owner whether he would take a letter of credit instead of the deposit", terms: { security: "a letter of credit instead of the deposit" } } },
    run: recordTalk,
  },
};

export const CLIENT_TALK_VIEWS: Record<string, ViewSpec> = {
  on_deal: {
    describe: "what he and his own client said on one deal, oldest first (internal)", one: false,
    form: { dealId: z.number().int().positive().describe("The deal's #id.") },
    example: { say: "what did my client and I say about Bayfront", args: { dealId: 41 } },
    run: (biz, _row, args) => onDeal(biz, args),
  },
};

/** The exchange's door: kept by op record, read by view on_deal; what passed is kept as it was said. */
export const CLIENT_TALK_DOOR: DoorOverlay = {
  entities: [CLIENT_TALK_ENTRY.name],
  synonyms: ["what my client said", "talk with my client", "internal"],
  withhold: { update: "what passed is kept as it was said" },
  ops: CLIENT_TALK_OPS,
  views: CLIENT_TALK_VIEWS,
};
