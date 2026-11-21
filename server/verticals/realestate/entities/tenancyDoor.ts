/**
 * THE TENANCY DESCRIPTIONS' DOORS (tenancies rebuilt on the descriptions, 10-18): a tenancy, a building he manages, a move-in
 * or unit turn, and a building's triple-net figures, each the general tools' kind with its own ops and views declared on it.
 * query_records lists and filters them by their contracts' typed search forms and runs their views; query_records counts
 * them from their contracts' facts; change_record makes, changes and acts on them by their ops. Nothing here routes to a
 * hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import type { RecordRow } from "../../../records/types";
import { sayUnit } from "../units";
import { MOVE_IN } from "./moveIn";
import { PROPERTY } from "./property";
import { NNN_ENTRY, TENANCY } from "./tenancy";
import { MOVE_IN_OPS } from "./moveInOps";
import { NNN_OPS } from "./nnnOps";
import { PROPERTY_OPS } from "./propertyOps";
import { TENANCY_OPS } from "./tenancyOps";
import { MOVE_IN_VIEWS, PROPERTY_VIEWS, TENANCY_VIEWS } from "./tenancyViews";
import { PROPERTY_FILE_VIEWS } from "./propertyFileView";
import { usd } from "./tenancyShared";

export const TENANCY_DOOR: DoorOverlay = {
  entities: [TENANCY.name],
  synonyms: ["tenant", "lease", "rent roll", "rent"],
  ops: TENANCY_OPS,
  views: TENANCY_VIEWS,
};

export const MOVE_IN_DOOR: DoorOverlay = {
  entities: [MOVE_IN.name],
  label: "move-in", plural: "move-ins and unit turns",
  synonyms: ["unit turn", "move-out", "turnover", "checklist"],
  ops: MOVE_IN_OPS,
  views: MOVE_IN_VIEWS,
  // The #id of the task that carries a move-in on his list, passed for the move-in: said, with the move-in's own id.
  notFound: async (businessId, id) => {
    const { moveIns } = await import("./tenancyReads");
    const m = (await moveIns(businessId)).find((x) => x.taskId === id);
    return m ? `[For you, not the owner: #${id} is the task on his list that carries move-in #${m.recordId} (${m.turn ? `the turn of ${m.unit ? sayUnit(m.unit) : "the home"}` : m.tenant} at ${m.propertyLabel}). Pass #${m.recordId} as targetId.]` : null;
  },
};

export const PROPERTY_DOOR: DoorOverlay = {
  entities: [PROPERTY.name],
  synonyms: ["property", "building", "address"],
  ops: PROPERTY_OPS,
  // Everything on file about the building, each fact with its source (the old property_file, propertyFileView.ts).
  views: { ...PROPERTY_VIEWS, ...PROPERTY_FILE_VIEWS },
};

/**
 * A BUILDING'S NNN FIGURES' DOOR (the NNN figure contract's kind; was "nnn_charge" on the record of changes): its figures in
 * force, each said from its own fields; new ones filed by its ops (record, share, paid); one recorded wrong corrected by the
 * generated op update, through its store.
 */
export const NNN_DOOR: DoorOverlay = {
  entities: [NNN_ENTRY.name], was: ["nnn_charge"],
  synonyms: ["CAM", "taxes", "insurance", "operating expenses", "the building's bills"],
  display: ["body"],
  ops: NNN_OPS,
  read: async (biz, ids) => {
    const { NNN_ENTRY_STORE, PROPERTY_STORE } = await import("./index");
    const [entries, buildings] = await Promise.all([NNN_ENTRY_STORE.find(biz, { current: true }), PROPERTY_STORE.find(biz)]);
    if (!Array.isArray(entries)) throw new Error(entries.refused);
    if (!Array.isArray(buildings)) throw new Error(buildings.refused);
    const at = new Map(buildings.map((b) => [b.id, (b.facts.address as string | null) ?? null]));
    return entries.filter((p) => !ids || ids.indexOf(p.id) >= 0).map((p): RecordRow => {
      const f = p.facts as { kind: string; period: string | null; category: string | null; amount: number; unit: string | null; label: string | null; propertyId: number };
      const where = at.get(f.propertyId) ?? "the building";
      const who = f.label ?? (f.unit ? sayUnit(f.unit) : "a tenant");
      const amount = Number(f.amount);
      const body = f.kind === "share" ? `${who} carries ${amount}% of ${where}`
        : f.kind === "paid" ? `${who} paid ${usd(amount)} toward ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ f.period ?? "a period not on file"} at ${where}`
        : `${f.category ?? "a charge"} ${usd(amount)}${f.kind === "estimate" ? " a month (estimate)" : ` for ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ f.period ?? "a period not on file"} (actual)`} at ${where}`;
      return { id: p.id, label: body, fields: { body, kind: f.kind, period: f.period, category: f.category, amount: f.amount, unit: f.unit, label: f.label } };
    });
  },
};
