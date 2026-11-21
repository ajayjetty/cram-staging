/**
 * HIS GAME PLAN'S DOOR (was add_play and update_play; the horizontal record tools rebuilt, 10-18). The play contract's
 * kind with its own ops, run by change_record:
 *  - add: a step on the plan in force, through the play's store; the same step twice is not filed (a plan showing one step
 *    twice cost him time to tidy, so the one on file is named instead); a business with no plan yet is told so;
 *  - update: its priority, its words or its capability, at once;
 *  - done, dismiss, reopen: where it stands, at once, each with his card on Today.
 * query_records lists his plan (dismissed steps left out until asked); query_records counts it.
 *
 * Shared code: it names no trade. Nothing is deleted: a dismissed step is marked.
 */
import type { DoorOverlay } from "../../records/doors";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import { RefusedWrite, registerDomainUndo } from "../store";
import { PLAY, PLAY_STORE } from "./play";
import { formBut, givenFields } from "../saidFields";
import { getActiveStrategy, insertFeedItem } from "../../db";
import { backgroundWriteFailed } from "../../notRead";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

/** Two titles are one step when they read the same, punctuation and case aside (a double play). A format, not a reading. Pure. */
// parse-only: whole-title equality, punctuation and case aside (a double play)
const sameTitle = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** His card on Today for a change to his plan. A failed card is logged; the change stands. */
const card = (businessId: number, content: string) => insertFeedItem({
  businessId, feedType: "task_update", agentType: "system", content, metadata: { link: "oj:gameplan", cta: "Open plan" },
}).catch((e) => backgroundWriteFailed("the note to his feed", e));

const rowOf = (p: { id: number; label: string; facts: Record<string, unknown> }): RecordRow => ({ id: p.id, label: p.label, fields: { ...p.facts } });

/** A step on the plan in force: never the same step twice (the old add_play's rule). */
async function addPlay(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const strategy = await getActiveStrategy(businessId);
  if (!strategy) return refuse("You don't have a Game Plan yet; set one up from the dashboard and I'll add to it. Nothing was added.");
  const all = await PLAY_STORE.find(businessId, {});
  if (!Array.isArray(all)) return refuse(all.refused);
  const title = String(patch.title);
  const already = all.find((p) => p.facts.status !== "dismissed" && sameTitle(String(p.facts.title ?? ""), title));
  if (already) {
    return refuse(already.facts.status === "done"
      ? `"${already.label}" is already on your Game Plan (#${already.id}), and already done. Nothing was added.`
      : `"${already.label}" is already on your Game Plan (#${already.id}), so I've left it where it is. Nothing was added.`);
  }
  const sortOrder = all.reduce((m, p) => Math.max(m, Number(p.facts.sortOrder ?? 0)), 0) + 1; // rule4-ok: a position the code computes, next after the last
  // Every fact of the step he gave (the play's create form, rule 1); medium when he gave no priority.
  // rule4-ok: the starting priority written when the step is created (the column is NOT NULL, default medium)
  const w = await PLAY_STORE.create(businessId, { ...givenFields(patch, ADD_FIELDS), title, priority: patch.priority ?? "medium" },
    { said: ctx.reason, op: "add", columns: { strategyId: strategy.id, addedBy: "owner", sortOrder } });
  if (!w.ok) return refuse(w.refused);
  await card(businessId, `📋 Added to your Game Plan: "${title}".`);
  const after = rowOf(w.after);
  return {
    before: { id: after.id, label: after.label, fields: {} }, after, changed: [{ field: "step", after: title }],
    // As its store wrote it (rule 5).
    said: `Added "${after.label}" to your Game Plan (#${after.id})${after.fields.priority ? `, ${String(after.fields.priority)} priority` : ""}. It's now in your next best actions.`,
  };
}

/** Where a step stands, moved by its own op (done, dismissed, reopened), through the store's domain write. */
const statusOp = (status: "done" | "dismissed" | "active", verb: string) => async (businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> => {
  const before = row!;
  if (before.fields.status === status) return refuse(`"${before.label}" is ${verb} already. Nothing changed.`);
  const w = await PLAY_STORE.update(businessId, before.id, { status }, { domain: true, op: status === "active" ? "reopen" : status === "done" ? "done" : "dismiss", said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  await card(businessId, `📋 Game Plan: "${before.label}" ${verb}.`);
  const after = rowOf(w.after);
  return { before, after, changed: [{ field: "status", before: String(before.fields.status ?? ""), after: status }], said: `Done, "${before.label}" ${verb}.` };
};

/** Its priority, words or capability, at once (the old update_play's priority, his own correction). */
async function updatePlay(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  const w = await PLAY_STORE.update(businessId, before.id, patch, { said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  const after = rowOf(w.after);
  if (w.changed.length) await card(businessId, `📋 Game Plan: "${after.label}" ${patch.priority ? `set to ${String(patch.priority)} priority` : "updated"}.`);
  return { before, after, wrote: w.changed.length > 0, changed: w.changed.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })) };
}

/** A step's facts: the play's create form (its contract, rule 1). */
const ADD_FIELDS = formBut(PLAY.createShape);

const PLAY_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, fields: ADD_FIELDS,
    describe: "put a step on his Game Plan",
    run: addPlay,
    example: { say: "add getting 10 new Google reviews to my plan", patch: { title: "Get 10 new Google reviews", tool: "reviewRequests" } },
  },
  update: {
    effect: "internal", describe: "change any fact of a step he states (its priority, its words, the capability it uses)", correction: true,
    run: updatePlay,
    example: { say: "make the reviews step urgent", patch: { priority: "urgent" } },
  },
  done: { effect: "internal", describe: "mark a step done", run: statusOp("done", "marked done"), example: { say: "the reviews step is done" } },
  dismiss: { effect: "internal", describe: "take a step off his plan (kept, marked dismissed)", run: statusOp("dismissed", "removed from your plan"), example: { say: "drop the ads step" } },
  reopen: { effect: "internal", describe: "put a done or dismissed step back on his plan", run: statusOp("active", "reopened"), example: { say: "bring the ads step back" } },
};

/** The play contract's door entry (records/horizontal.ts registers it). */
export const playDoor: DoorOverlay = {
  entities: [PLAY.name],
  synonyms: ["game plan", "plan step", "next best action", "play"],
  display: ["title"],
  withhold: { remove: "a step is taken off by dismiss, kept and marked" },
  ops: PLAY_OPS,
  // A list of his plan leaves the steps he took off out until asked (the old update_play listed none of them).
  hiddenUnlessAsked: { hide: [{ fact: "status", in: ["dismissed"] }], unless: ["status"], said: "he took off his plan (dismissed)" },
};

/**
 * "UNDO" OF A STEP ADDED TO HIS PLAN takes it off again, marked dismissed (never deleted, rule 5), through the play's store as
 * the change's undo. A step already done or dismissed since is said, and nothing moves.
 */
registerDomainUndo(PLAY.changeKind, ["add"], async (businessId, change) => {
  const p = await PLAY_STORE.get(businessId, change.recordId);
  if (!p) return { said: "That Game Plan step is not on file any more. Nothing was changed.", undone: false };
  if (p.facts.status === "dismissed") return { said: `"${p.label}" is already off your plan. Nothing was changed.`, undone: false };
  const w = await PLAY_STORE.update(businessId, change.recordId, { status: "dismissed" }, { domain: true, op: "dismiss", said: "undo" });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Undone. "${p.label}" is off your Game Plan again (kept, marked dismissed).`, undone: true };
});
