/**
 * HIS ASKED FOR LIST'S DOOR (was request_feature; the horizontal record tools rebuilt, 10-18). The feature request contract's
 * kind: query_records lists what he asked for; op ask puts something the product does not do on his Asked for, in his words,
 * where he can vote on it. If our team already put it on the list every account sees, or built it, that is said in place of
 * a new ask; asked again, the same ask is counted, never made twice. Claude names the feature in a short phrase; nothing here
 * reads his sentence to decide.
 */
import { z } from "zod";
import type { DoorOverlay } from "../../records/doors";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import { RefusedWrite, registerDomainUndo } from "../store";
import { FEATURE_REQUEST, FEATURE_REQUEST_STORE } from "./featureRequest";
import { listShared, publishedByTopic, topicKey } from "../../capabilityGaps";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

async function ask(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const feature = String(patch.feature).trim();
  const topic = topicKey(feature);
  // Our published item for it, wherever the list is kept: built is said, never asked again.
  const item = await publishedByTopic(feature);
  if (item?.status === "built") return { before: { id: 0, label: feature, fields: {} }, after: { id: 0, label: feature, fields: {} }, wrote: false, changed: [], said: `That's built: **${item.asked}**${item.ran ? `. ${item.ran}` : ""}.` };
  const found = await FEATURE_REQUEST_STORE.find(businessId, {});
  if (!Array.isArray(found)) return refuse(found.refused);
  const mine = found.find((r) => topicKey(String(r.facts.topic ?? "")) === topic);
  let row: RecordRow;
  if (mine) {
    // Asked again: counted on his own ask, never a second row. timesAsked is NOT NULL (Rule 4: no stand-in).
    const w = await FEATURE_REQUEST_STORE.update(businessId, mine.id, { timesAsked: Number(mine.facts.timesAsked) + 1 }, { domain: true, op: "asked_again", said: ctx.reason });
    if (!w.ok) return refuse(w.refused);
    row = { id: w.after.id, label: w.after.label, fields: { ...w.after.facts } };
  } else {
    const w = await FEATURE_REQUEST_STORE.create(businessId, { topic, asked: (ctx.reason || feature).trim() }, { said: ctx.reason, op: "ask" });
    if (!w.ok) return refuse(w.refused);
    row = { id: w.after.id, label: w.after.label, fields: { ...w.after.facts } };
  }
  // As its store wrote it (rule 5): his words for it, and how many times he has asked.
  const times = Number(row.fields.timesAsked); // timesAsked is NOT NULL (Rule 4: no stand-in)
  let said = `Added to Asked for: "${String(row.fields.asked ?? row.label)}"${times > 1 ? ` (asked ${times} times)` : ""}. A vote there moves it up the list of what gets built.`;
  if (item?.status === "planned") {
    const shared = (await listShared(businessId)).find((s) => s.id === item.id);
    said = `That's already on our list: **${item.asked}**${shared?.votes ? ` (${shared.votes} ${shared.votes === 1 ? "business has" : "businesses have"} voted for it)` : ""}. Vote for it under Asked for to move it up.`;
  }
  return { before: { id: row.id, label: row.label, fields: {} }, after: row, changed: [{ field: "asked for", after: feature }], said };
}

const FEATURE_REQUEST_OPS: Record<string, OpSpec> = {
  ask: {
    effect: "internal", noTarget: true, describe: "put something the product does not do on his Asked for list (feature: what he wants it to do, in a short phrase)",
    form: { feature: z.string().trim().min(1).max(200).describe("What he wants it to do, in a short phrase.") },
    run: ask,
    example: { say: "can you add QuickBooks syncing?", patch: { feature: "sync with QuickBooks" } },
  },
};

/** The feature request contract's door entry (records/horizontal.ts registers it). */
export const featureRequestDoor: DoorOverlay = {
  entities: [FEATURE_REQUEST.name], madeBy: { by: "op", op: "ask" },
  synonyms: ["feature request", "asked for", "wish"],
  display: ["topic"],
  withhold: { update: "an ask keeps his words; asking again counts it" },
  ops: FEATURE_REQUEST_OPS,
};

/** AN ASK IS KEPT (his words on his Asked for list, matched across accounts): "undo" of it says so, and nothing moves. */
registerDomainUndo(FEATURE_REQUEST.changeKind, ["ask"], async () =>
  ({ said: "What you asked for stays on your Asked for list, where you can see it; nothing was changed.", undone: false }));
