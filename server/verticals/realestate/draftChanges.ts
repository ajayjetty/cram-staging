/**
 * WHAT CHANGED SINCE THE LAST DRAFT (Improvement 4: "versioned, the change marked").
 *
 * A document redrafted is a new row; nothing linked it to the one before, so the owner could not
 * see what moved. The draft before is the newest earlier document of the same kind ABOUT THE
 * SAME THING (`sameSubject`): the same deal; with no deal, the same client; with neither, the
 * same title, when the title is one the owner gave it. Letters and forms compare their filled
 * fields by name (their deliverableFields rows, written by letterFields); anything else compares its plain
 * values (documentValues.ts inputsView: its typed columns and rows, in the shape it was made with). Read only.
 */
import { eq, lt } from "drizzle-orm";
import { deliverables } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { DOCUMENT_ROWS } from "../../entities/horizontal/document";
import { DOCUMENT_SUBJECTS } from "./entities/documentParts";
import { inputsView, readDocumentValues, valuesOf } from "./documentValues";
import { askRows, requirementRows } from "./requirement";
import { readingOfCopy } from "./entities/search";

export type DraftChange = { name: string; was: string | null; now: string | null };

type Inputs = Record<string, unknown> | null | undefined;

/** Our own bookkeeping among a document's values, never a field of the document. */
// The marks a document is withdrawn, replaced or superseded with, and a flyer's file, are ours too (the test lane on T4,
// 10-13: "Withdrawn at: taken out (was 2026-10-13T10:22...)" showed in a statement's panel).
const OURS = new Set(["dealId", "templateId", "fileKey", "fileName", "blanks", "fields", "slug", "searchId", "source", "sourceIds", "requirementId", "fromDocId", "addressedTo", "sections", "attachments",
  "withdrawnFrom", "withdrawnAt", "replacedBy", "supersededBy", "supersededFrom", "supersededAt", "fromFileId",
  // The packet a form was filled in, and the tenancy a letter is for, are ours (the test lane's Flow 5, 10-14: "Packet:
  // 1-mv92hgjm (was 1-mv92eqgj)" showed in a form's panel).
  "packet", "tenancyId",
  // A survey's mark of what its cover note is written from, and the hold it was made under, are ours too (the test lane's Flow 1, 10-15).
  "basis", "heldUntilShared", "sharedBy", "sharedAt",
  // A survey's needs as text: the form's own words, or (made before 10-16) the search's words with our old marks under
  // them, which are not shown and not read. A survey's needs are compared by its typed `requirement` below.
  "criteria"]);

const shown = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  // Whole: a value is never cut (the owner's rule; a blurb changed past its 160th character read as unchanged).
  // parse-only: whitespace and character cleanup for display
  if (typeof v === "string") return v.replace(/\s+/g, " ").trim() || null;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
};

/** Names said his way where the stored name would read as ours (the test lane on T4, 10-13: "Management fee pct"). */
const SAID: Record<string, string> = { managementFeePct: "Management fee (percent)", managementFeeFlat: "Management fee (flat)" };

/** "baseRate" as "Base rate". */
const named = (k: string) => {
  if (SAID[k]) return SAID[k];
  // parse-only: our own key or enum shown as words, or words back to the key
  const s = k.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * One thing of a list as a line: its own plain values, then each thing inside it (a property's spaces) as
 * its plain values. Format only: every value as stored. Pure.
 */
function itemLine(item: Record<string, unknown>): string {
  // parse-only: membership in a typed list of ids, keys or enum values
  const plain = (o: Record<string, unknown>, skip: string[]) => Object.entries(o).filter(([k, v]) => !skip.includes(k) && !OURS.has(k) && shown(v) !== null && typeof v !== "boolean").map(([, v]) => shown(v)).join(", ");
  const SKIP = ["address", "name", "title", "listingId", "sourceFile", "status", "rateMin", "rateMax", "rateUnit"];
  const inner = Object.values(item).filter((v): v is Array<Record<string, unknown>> => Array.isArray(v) && v.every((x) => x && typeof x === "object")).flat().map((x) => plain(x, SKIP)).filter(Boolean);
  return [plain(item, SKIP), ...inner].filter(Boolean).join("; ") || "listed";
}

/** The fields of one draft, by name: its filled fields when it has them, else its plain inputs. Pure. */
export function draftFields(inputs: Inputs): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const fields = (inputs as { fields?: unknown } | null)?.fields;
  if (Array.isArray(fields) && fields.length) {
    for (const f of fields as Array<{ name?: unknown; field?: unknown; label?: unknown; value?: unknown }>) {
      // A form filled from his own template keeps each by its `field` (the test lane's Flow 4, 10-14: a redrafted notice
      // whose rent and day changed said "Nothing in it changed", its fields read as having no names).
      const name = shown(f?.name) ?? (typeof f?.field === "string" && f.field ? named(f.field) : shown(f?.label));
      if (name) out.set(name, shown(f?.value));
    }
    return out;
  }
  for (const [k, v] of Object.entries(inputs ?? {})) {
    if (OURS.has(k)) continue;
    // A SURVEY'S CRITERIA ARE SAID AS WHAT THE CLIENT NEEDS, ONE NEED A LINE (the test lane's Flow 1, 10-15: the panel showed
    // the stored search whole, its marks and all). Each need as the requirement card says it (requirement.ts requirementRows),
    // so a changed size reads as the size, from what to what; a search stored before typed criteria shows his words as written.
    // The needs it was made for, as it kept them typed (10-16).
    // By the copy's own shape: the typed copy from 10-17, or the says one made before kept (G3.11).
    const read = k === "requirement" ? readingOfCopy(v) : null;
    if (read) {
      const rows = [...requirementRows(read).map((r) => ({ label: r.label, value: [r.value, r.mustHave ? "a must" : r.flexible ? "flexible" : ""].filter(Boolean).join(", ") })), ...askRows(read).map((r) => ({ label: r.label, value: [r.value, "to ask"].filter(Boolean).join(", ") }))];
      for (const r of rows) out.set(r.label, shown(r.value) ?? "wanted");
      if (!rows.length && read.asWritten) out.set("Needs, as said", shown(read.asWritten));
      continue;
    }
    // A client page's needs kept as text before 10-16, with our old marks: not shown and not read.
    if (k === "requirement") continue;
    // A LIST OF THINGS, EACH WITH ITS OWN NAME (a survey's properties): each is a field of its own, by its
    // address or name, so one taken off or added between two drafts is a change (the owner's Flow 1 on 36,
    // 10-07 night: a survey went from four properties to three and the panel said "Nothing in its fields changed.").
    if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && !Array.isArray(x))) {
      for (const item of v as Array<Record<string, unknown>>) {
        const id = shown(item.address ?? item.name ?? item.title);
        // parse-only: our own key names made singular for display
        if (id) out.set(`${named(k).replace(/ies$/, "y").replace(/s$/, "")}: ${id}`, itemLine(item));
      }
      continue;
    }
    const val = shown(v);
    if (val !== null || v === null || v === "") out.set(named(k), val);
  }
  return out;
}

/**
 * THE WORDS WE WROTE FOR IT, BESIDE WHAT IT WAS MADE FROM (the test lane's flyer, 10-14: "make the headline shorter" made a
 * new flyer whose panel said "Nothing in it changed"). A flyer's headline and blurb are its own typed columns (step 6). Pure.
 */
export function withCopy(inputs: Inputs, copy: { headline?: unknown; blurb?: unknown } | null | undefined): Inputs {
  const s = copy ?? {};
  return { ...(inputs ?? {}), ...(typeof s.headline === "string" ? { headline: s.headline } : {}), ...(typeof s.blurb === "string" ? { blurb: s.blurb } : {}) };
}

/** What moved between two drafts: changed, added (was null) and removed (now null). Pure. */
export function draftChanges(before: Inputs, after: Inputs): DraftChange[] {
  const a = draftFields(before);
  const b = draftFields(after);
  const out: DraftChange[] = [];
  for (const [name, now] of Array.from(b.entries())) {
    const was = a.has(name) ? a.get(name) ?? null : null;
    if ((was ?? "") !== (now ?? "")) out.push({ name, was, now });
  }
  for (const [name, was] of Array.from(a.entries())) {
    if (!b.has(name) && was !== null) out.push({ name, was, now: null });
  }
  return out;
}


/** What a document is about, from its own bookkeeping: its form, its deal or tenancy, its client's search, its client's name. */
type Subject = { templateId: number | null; tenancyId: number | null; dealId: number | null; searchId: number | null; client: string; forms: string };
/** A packet's forms by their typed ids, as one key ("1,4"); "" for none. Stored as a list, or as its JSON text read back. Parse-only. */
function formsKey(v: unknown): string {
  let list: unknown = v;
  if (typeof v === "string") { try { list = JSON.parse(v); } catch { list = null; } }
  return Array.isArray(list) ? Array.from(new Set(list.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))).sort((x, y) => x - y).join(",") : "";
}
export function subjectOf(inputs: Inputs): Subject {
  const i = (inputs ?? {}) as { templateId?: unknown; templateIds?: unknown; tenancyId?: unknown; dealId?: unknown; searchId?: unknown; clientName?: unknown };
  return { templateId: Number(i.templateId) || null, tenancyId: Number(i.tenancyId) || null, dealId: Number(i.dealId) || null, searchId: Number(i.searchId) || null, client: typeof i.clientName === "string" ? i.clientName : "", forms: formsKey(i.templateIds) };
}

/** The titles every document of a kind is given when nobody named it, as our own code writes them: they tell no two apart. */
const STOCK_TITLES = new Set(["Availability Survey", "Properties for Lease"]);

/**
 * IS THE EARLIER DOCUMENT A DRAFT OF THE SAME THING? (Bug 268.) Every survey is titled
 * "Availability Survey" and has no deal, so "the same title" made the last survey for ANY
 * client the draft before: the panel beside a new client's first survey read "Client name:
 * Sorrel Labs (was Silverline Diagnostics)", one client's name and needs beside another's.
 *
 *   - filled on one of his forms (either side): the same form, by its id (the test lane's Flow 5, 10-14: two
 *     different forms of one packet on one deal were taken for drafts of each other);
 *   - for a tenancy (either side): the same tenancy, by its id;
 *   - both on a deal: the same deal, and nothing else;
 *   - one on a deal and the other not: not the same thing;
 *   - both for a client's search on file: the same search;
 *   - both for a client by name: the same name (a search on one side only is not held against it);
 *   - a client NAMED on one side and none on the other: not the same thing;
 *   - no deal and no client name on either (a search on one side at most): the same title,
 *     unless it is the title every such document gets (a survey of the rows on screen is for
 *     nobody in particular: two of them are not drafts of each other). A client's page saved
 *     before its search was recorded on it is still found by its own title.
 * Pure.
 */
export function sameSubject(doc: { title: string; inputs: Inputs }, earlier: { title: string; inputs: Inputs }): boolean {
  const a = subjectOf(doc.inputs), b = subjectOf(earlier.inputs);
  if ((a.templateId || b.templateId) && a.templateId !== b.templateId) return false;
  // A PACKET IS A DRAFT OF A PACKET OF THE SAME FORMS (the test lane's Flow 5, 10-15: the Pemberly form's packet was
  // compared with the Tamsworth form's packet on the same deal): by the typed ids of the forms it holds.
  if ((a.forms || b.forms) && a.forms !== b.forms) return false;
  if (a.tenancyId || b.tenancyId) return a.tenancyId === b.tenancyId;
  if (a.dealId || b.dealId) return a.dealId === b.dealId;
  if (a.searchId && b.searchId) return a.searchId === b.searchId;
  if (a.client || b.client) return a.client === b.client;
  // Names compared whole, exactly as stored (item 2.8): no case or spacing is read.
  return doc.title === earlier.title && !STOCK_TITLES.has(doc.title);
}

/** The document, the draft before it, and what changed; null when there is no earlier draft of the same thing. */
export async function changesSinceLastDraft(businessId: number, which: { id?: number; slug?: string }) {
  if (!(await getDb()) || (!which.id && !which.slug)) return null;
  // Through the document's contract: its named views (DOCUMENT_ROWS, its whole row; DOCUMENT_SUBJECTS, whose each is).
  const doc = await DOCUMENT_ROWS.first(businessId, [which.id ? eq(deliverables.id, which.id) : eq(deliverables.slug, String(which.slug))]);
  if (!doc) return null;
  // Only what says whose it is, for many rows (a busy broker's fiftieth survey back is still
  // that client's last one), from their own columns and a packet's form links; the one found is then read whole.
  const earlier = await DOCUMENT_SUBJECTS.rows(businessId, [eq(deliverables.kind, doc.kind), lt(deliverables.id, doc.id)]);
  const docForms = (await valuesOf(businessId, doc.id, ["links"])).links?.template ?? null;
  const subjectOfRow = (d: { templateId: number | null; tenancyId: number | null; dealId: number | null; searchId: number | null; clientName: string | null }, forms: number[] | null): Inputs =>
    ({ templateId: d.templateId, templateIds: forms, tenancyId: d.tenancyId, dealId: d.dealId, searchId: d.searchId, clientName: d.clientName });
  const hit = earlier.find((d) => sameSubject({ title: doc.title, inputs: subjectOfRow(doc, docForms) }, { title: d.title, inputs: subjectOfRow(d, d.templateIds) }));
  if (!hit) return null;
  const prev = await DOCUMENT_ROWS.first(businessId, [eq(deliverables.id, hit.id)]);
  if (!prev) return null;
  // Each one's values from their typed columns and rows, in the shape they were made with (documentValues.ts inputsView).
  const values = await readDocumentValues(businessId, [prev.id, doc.id]);
  const view = (d: typeof doc) => inputsView(d, values.get(d.id) ?? {});
  return {
    id: doc.id,
    previousId: prev.id,
    previousAt: prev.createdAt,
    // Every change, whole: none is cut (the owner's rule, no caps that stop work; the desk, 10-14).
    changes: draftChanges(withCopy(view(prev), values.get(prev.id)?.flyer), withCopy(view(doc), values.get(doc.id)?.flyer)),
  };
}
