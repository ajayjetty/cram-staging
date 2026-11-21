/**
 * THE DOCUMENT BESIDE THE CHAT (owner's queue, 11-05; desk ruling (a)). What the panel shows of one of his papers: its newest version,
 * each field it prints with where its value comes from, and every earlier version folded under it (superseded, never deleted).
 *
 * Where a field's value comes from is read from the field row's typed `field` (the term or record field the paper fills it from), by the
 * typed lists alone, never its words:
 *   - a deal term (termsRound.ts TERM_KEYS): an edit records a new round on the deal, through the change door;
 *   - a record's field (letterFields.ts RECORD_BLANK_FIELDS): an edit changes that record;
 *   - neither: the paper's own text, edited on the document's own field row.
 * Each edit then makes a new version from the records, and the one before is marked superseded by it (documentOps.ts supersede).
 */
import { getDeliverablesByBusinessId } from "../../db";
import { readDocumentValues } from "./documentValues";
import { BASIS_TERMS, FIGURE_TERMS, TERM_KEYS, TERM_LABELS, unitsOfTerm, type TermKey } from "./entities/termsRound";
import { LEASE_BASES } from "./entities/vocabularies";
import { RECORD_BLANK_FIELDS, RECORD_BLANK_SOURCES } from "./letterFields";

/** Where a field's value comes from. */
/** A deal term carries, typed, what its edit takes: whether it has a figure, the units its figure is kept in, the bases a rent takes. */
export type FieldSource = { kind: "term"; term: TermKey; label: string; figure: boolean; units: string[]; bases: string[] } | { kind: "record"; field: string; on: { record: "deal" | "property"; fact: string } | null } | { kind: "own" };

/** A field's source, from its row's typed `field`, by the typed lists alone. Pure. */
export function sourceOf(field: string | null | undefined): FieldSource {
  if (field && (TERM_KEYS as readonly string[]).indexOf(field) >= 0) {
    const term = field as TermKey;
    const figure = (FIGURE_TERMS as readonly string[]).indexOf(term) >= 0;
    return { kind: "term", term, label: TERM_LABELS[term], figure, units: figure ? [...unitsOfTerm(term)] : [], bases: (BASIS_TERMS as readonly string[]).indexOf(term) >= 0 ? [...LEASE_BASES] : [] };
  }
  if (field && (RECORD_BLANK_FIELDS as readonly string[]).indexOf(field) >= 0) return { kind: "record", field, on: RECORD_BLANK_SOURCES[field as keyof typeof RECORD_BLANK_SOURCES] ?? null };
  return { kind: "own" };
}

/** One version of a paper, as the panel lists it. */
export type PanelVersion = { id: number; title: string; status: string; at: string };

type DocRow = { id: number; slug?: string | null; title?: string | null; status?: string | null; supersededById?: number | null; createdAt?: Date | string | null; kind?: string | null; dealId?: number | null };

/**
 * A paper's line of versions, from any one of them: the newest (following supersededById forward) first, then each earlier one (the
 * ones it superseded, and theirs) newest first. Only this business's rows are read. Pure over the rows given.
 */
export function versionLine(rows: DocRow[], id: number): DocRow[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  let newest = byId.get(id);
  if (!newest) return [];
  const seen = new Set<number>([newest.id]);
  while (newest.supersededById != null && byId.has(newest.supersededById) && !seen.has(newest.supersededById)) { newest = byId.get(newest.supersededById)!; seen.add(newest.id); }
  const out: DocRow[] = [newest];
  const olderOf = (n: number) => rows.filter((r) => r.supersededById === n && !out.some((o) => o.id === r.id));
  for (let i = 0; i < out.length; i++) out.push(...olderOf(out[i].id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
  return out;
}

const iso = (d: Date | string | null | undefined) => (d instanceof Date ? d.toISOString() : String(d ?? ""));

/** What the panel shows of the paper #id: null when it is not his. */
export async function panelOf(businessId: number, documentId: number): Promise<{
  document: { id: number; slug: string; title: string; kind: string; status: string; dealId: number | null; at: string };
  fields: Array<{ position: number; name: string; label: string; value: string; state: string; source: FieldSource }>;
  earlier: PanelVersion[];
} | null> {
  const rows = (await getDeliverablesByBusinessId(businessId)) as unknown as DocRow[];
  const line = versionLine(rows, documentId);
  if (!line.length) return null;
  const [newest, ...older] = line;
  const values = (await readDocumentValues(businessId, [newest.id], ["fields"])).get(newest.id) ?? {};
  const fields = (values.fields ?? []).map((f, i) => {
    const r = f as { name?: string | null; label?: string | null; field?: string | null; value?: string | null; state?: string | null };
    return { position: i, name: String(r.name ?? ""), label: String(r.label ?? r.name ?? ""), value: String(r.value ?? ""), state: String(r.state ?? ""), source: sourceOf(r.field) };
  });
  return {
    document: { id: newest.id, slug: String(newest.slug ?? ""), title: String(newest.title ?? ""), kind: String(newest.kind ?? ""), status: String(newest.status ?? ""), dealId: newest.dealId ?? null, at: iso(newest.createdAt) },
    fields,
    earlier: older.map((o) => ({ id: o.id, title: String(o.title ?? ""), status: String(o.status ?? ""), at: iso(o.createdAt) })),
  };
}

/** A field edit as the panel sends it: the field by its place, his words, and for a figure term its typed figure (rule 14: never read from the words). */
export type FieldEdit = { documentId: number; position: number; words: string; figure?: { value: number; unit: string; basis?: string } };

/**
 * AN EDIT OF ONE FIELD (desk ruling (a)): a deal term is recorded as a new round of ours on the deal, through the change door (dealOps.ts
 * roundAtDoor); a record's field the letter takes from one fact of one record (letterFields.ts RECORD_BLANK_SOURCES) is changed by that
 * record's own update op, through the change door; then the letter is drafted again from the records (loiWork.ts execDraftLoi) and the
 * one edited is marked superseded by it through the change door (documentOps.ts supersede), kept and folded, never deleted. Any other
 * record field and the paper's own text are named back. Only the newest version is edited. Returns what happened, in words.
 */
export async function editField(businessId: number, e: FieldEdit, said: string): Promise<{ ok: boolean; words: string; newestId?: number }> {
  const panel = await panelOf(businessId, e.documentId);
  if (!panel) return { ok: false, words: "That document is not among your documents." };
  if (panel.document.id !== e.documentId) return { ok: false, words: `That is an earlier version; the newest is #${panel.document.id}. Edit the newest.` };
  const field = panel.fields[e.position];
  if (!field) return { ok: false, words: "That field is not on this document." };
  const words = e.words.trim();
  if (!words) return { ok: false, words: `Nothing was changed: no value was given for ${field.label || field.name}.` };
  if (field.source.kind === "record" && !field.source.on) return { ok: false, words: `${field.label || field.name} comes from a record (${field.source.field}) the panel does not edit; change it on that record.` };
  if (field.source.kind === "own") return { ok: false, words: `${field.label || field.name} is this paper's own text; editing it here is not built yet.` };
  const dealId = panel.document.dealId;
  if (dealId == null) return { ok: false, words: "This paper is on no deal, so what it is filled from cannot be changed from it." };
  const { execChangeRecord } = await import("../../records/change");
  const { recordsFor } = await import("../../verticalModule");
  let round: { ok: boolean; words: string };
  if (field.source.kind === "term") {
    // 1. A term, on the deal: a new round of ours, through the change door.
    const term = field.source.term;
    const { roundAtDoor } = await import("./entities/dealOps");
    round = await roundAtDoor(businessId, dealId, { [term]: words }, e.figure ? { [term]: e.figure } : undefined, "us", undefined, said);
  } else {
    // 1. A record's field, on that record: its own update op, through the change door (held where the door holds).
    const on = (field.source as { on: { record: "deal" | "property"; fact: string } }).on;
    let target: number | null = dealId;
    if (on.record === "property") {
      const { DEAL_STORE } = await import("./entities");
      const deal = await DEAL_STORE.get(businessId, dealId);
      // The deal's building by its #id, or none: never a made-up id.
      const pid = (deal as { facts?: { propertyId?: unknown } } | null)?.facts?.propertyId;
      target = typeof pid === "number" && pid > 0 ? pid : null;
      if (target == null) return { ok: false, words: "This deal names no building on file, so its address cannot be changed from the letter." };
    }
    const out = await execChangeRecord(businessId, { kind: on.record, op: "update", targetId: target, patch: { [on.fact]: words, stated: [on.fact] } } as never, said, await recordsFor(businessId), {}) as { text?: string; refused?: unknown };
    round = { ok: !out.refused, words: String(out.text ?? "") };
  }
  if (!round.ok) return { ok: false, words: round.words };
  // 2. The letter again, from the records.
  const { getDeliverablesByBusinessId: all } = await import("../../db");
  const before = new Set(((await all(businessId)) as unknown as Array<{ id: number }>).map((d) => d.id));
  const rows = (await all(businessId)) as unknown as Array<{ id: number; templateId?: number | null }>;
  const templateId = rows.find((d) => d.id === e.documentId)?.templateId ?? null;
  if (templateId == null) return { ok: true, words: `${round.words}\n\nThe letter was not drafted again: it names no form on file.` };
  const { execDraftLoi } = await import("./loiWork");
  const { getBusinessById } = await import("../../db");
  const biz = await getBusinessById(businessId);
  if (!biz) return { ok: true, words: `${round.words}\n\nThe letter was not drafted again: the business could not be read just now.` };
  const drafted = await execDraftLoi(biz as never, { dealId, templateId }, said);
  const made = ((await all(businessId)) as unknown as Array<{ id: number; dealId?: number | null }>).filter((d) => !before.has(d.id) && d.dealId === dealId).map((d) => d.id).sort((a, b) => b - a)[0];
  if (made == null) return { ok: true, words: `${round.words}\n\n${drafted}` };
  // 3. The one edited, folded under the new one.
  const marked = await execChangeRecord(businessId, { kind: "document", op: "supersede", targetId: e.documentId, patch: { by: made } } as never, said, await recordsFor(businessId), {});
  const markedWords = "text" in marked ? String(marked.text) : "";
  return { ok: true, words: [round.words, drafted, markedWords].filter(Boolean).join("\n\n"), newestId: made };
}
