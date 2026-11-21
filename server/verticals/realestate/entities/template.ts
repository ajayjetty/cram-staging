/**
 * HIS OWN FORM, ONE CONTRACT (G3.15, 10-18). Real estate: a brokerage keeps its blank forms (a lease letter of intent, a
 * lease, a notice) and the app fills them.
 *
 * Its name, what kind of form it is (TEMPLATE_KINDS below names the kinds) and his notes on it. The file itself (its
 * name and where the original bytes are kept) and when its blanks were checked are the record's bookkeeping. Its blanks as
 * read are rows of their own (TEMPLATE_BLANK, templatePlaceholders; step 6, 10-19), written with the form by writeTemplate
 * and addTemplate and read with it by templateRows.
 *
 * Every write goes through TEMPLATE_STORE (docWork.ts, templatesRouter.ts, formCheck.ts, generate.ts, tenancyLetter.ts
 * write through it). Nothing is deleted (rule 5): a form he takes off is marked removed and every read leaves it out.
 */
import { and, eq, gte, isNull, type SQL } from "drizzle-orm";
import { documentTemplates, templatePlaceholders, templateProposedBlanks } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { asOwn, fact } from "../../../entities/facts";
import { entityStore, rowsOf } from "../../../entities/store";
import { getDb } from "../../../db";
import { inOneTransaction } from "../../../tenant";
import { DATE_NEEDS, FILL_KINDS, type MappedPlaceholder } from "../../../templates/mapping";

/** THE KINDS OF FORM HE FILES, THE ONE LIST (plan 11-03, batch A; DECISIONS 1ai): the template's typed kind, each with its words. */
export const TEMPLATE_KINDS = ["loi_lease", "loi_purchase", "loi", "lease", "listing_agreement", "rep_agreement", "late_notice", "renewal_offer",
  "rent_increase", "entry_notice", "default_notice", "option_reminder", "estoppel", "move_out", "other"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const TEMPLATE_KIND: Record<string, string> = {
  loi_lease: "lease letter of intent", loi_purchase: "purchase offer",
  // A letter of intent he did not say is a lease's or a purchase's (L12): it fits the letter of either kind of deal.
  loi: "letter of intent", lease: "lease",
  listing_agreement: "listing agreement", rep_agreement: "representation agreement", late_notice: "late rent notice", renewal_offer: "lease renewal offer",
  rent_increase: "rent increase notice", entry_notice: "notice of entry", default_notice: "default and cure notice", option_reminder: "option reminder",
  estoppel: "estoppel certificate", move_out: "move-out letter", other: "other",
} satisfies Record<TemplateKind, string>;
import { nullsStated } from "../../../entities/stated";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const TEMPLATE = defineEntity({
  name: "template",
  label: "form",
  owner: "realestate",
  table: documentTemplates,
  idColumn: documentTemplates.id,
  tenantColumn: documentTemplates.businessId,
  changeKind: "template_facts",
  labelField: "name", identity: ["name"],
  // Its kind is our code (L-card 10-24: code words on cards): kept and searched, never on a card or a line.
  display: { hide: { kind: "our code for it, never on a card (the owner 10-24, rule 9)", fileKey: "where its original is kept, ours", mapConfirmedBy: "a login's number, ours" } },
  // The old JSON list of its blanks: moved to its blank rows (0060), never written or read (drizzle/schema.ts).
  unread: [documentTemplates.placeholders],
  cardLeavesOut: ["fileKey", "mapConfirmedBy"],
  facts: {
    name: fact.text({ label: "name", column: documentTemplates.name, maxLength: 200, describe: "His name for the form." }),
    kind: fact.enum({ label: "kind of form", column: documentTemplates.kind, vocabulary: TEMPLATE_KINDS, describe: "What kind of form it is." }),
    formTitle: fact.text({ label: "title the form prints", column: documentTemplates.formTitle, maxLength: 120, describe: "What the form calls itself at its top, as printed, in its own words (Proposal to Lease); a document made from it is titled by it." }),
    notes: fact.words({ label: "notes", column: documentTemplates.notes, maxLength: WHOLE, notFor: [], describe: "His notes on the form." }),
    replacedById: fact.ref({ label: "replaced by", column: documentTemplates.replacedById, to: "template", describe: "The form that replaced it, on his word; set as it is taken off (L175)." }),
    // ITS FILE, KEPT WHOLE (the original bytes, never regenerated): its name and where it is kept, set when it is filed.
    fileName: { ...fact.text({ label: "file name", column: documentTemplates.fileName, maxLength: 300, describe: "The form's file name, as it came." }), ownOf: "the name of his blank form's own file; a document's or an upload's file name is that file's own" },
    fileKey: fact.text({ label: "stored original", column: documentTemplates.fileKey, maxLength: 512, describe: "Where its original bytes are kept. Kept by the record." }),
    checkedAt: fact.datetime({ label: "blanks checked", column: documentTemplates.checkedAt, describe: "When its blanks were read and looked at on the form alone, at upload (formCheck.ts); none: never checked." }),
    mapConfirmedAt: fact.datetime({ label: "map confirmed", column: documentTemplates.mapConfirmedAt, describe: "When he confirmed its blank map; none: not confirmed (its next fill shows him the map)." }),
    mapConfirmedBy: fact.integer({ label: "map confirmed in the login of", column: documentTemplates.mapConfirmedBy, unit: "count", min: 0, describe: "The login whose yes confirmed its map. Kept by the record." }),
  },
  create: { required: ["name"] },
  update: {},
  search: { exclude: { mapConfirmedBy: "a login's number, never a fact to find a form by" } },
  removable: { column: documentTemplates.removedAt, why: "a form he takes off is no longer offered to fill; its file is kept (rule 5)" },
});

export const TEMPLATE_STORE = entityStore(TEMPLATE);

/** How a figure goes into a blank, and the unit of time a form prints around one (MappedPlaceholder.as, .unit). */
export const BLANK_FILL_AS = ["number", "asTyped"] as const;
export const BLANK_UNITS = ["months", "years"] as const;

const BLANK_FACT_WORDS = { maxLength: WHOLE, notFor: [] as string[] };

/** ONE BLANK ON HIS FORM (step 6, 10-19): one row each, in its place. Was the JSON list documentTemplates.placeholders. */
export const TEMPLATE_BLANK = defineEntity({
  name: "templateBlank",
  label: "blank on a form", plural: "blanks on a form",
  owner: "realestate",
  table: templatePlaceholders,
  idColumn: templatePlaceholders.id,
  tenantColumn: templatePlaceholders.businessId,
  changeKind: "template_blank",
  labelField: "label", identity: ["label"],
  parent: { fact: "templateId", to: () => TEMPLATE as unknown as EntityContract, read: "whole" },
  facts: {
    templateId: fact.ref({ label: "form", column: templatePlaceholders.templateId, to: "template", describe: "The form's #id." }),
    position: fact.integer({ label: "place", column: templatePlaceholders.position, unit: "count", min: 0, describe: "Its place on the form's list, from 0." }),
    token: fact.text({ label: "blank as the form writes it", column: templatePlaceholders.token, maxLength: WHOLE, describe: "The blank as the form writes it." }),
    label: fact.text({ label: "label", column: templatePlaceholders.label, maxLength: WHOLE, describe: "The blank's label." }),
    field: fact.text({ label: "fills from", column: templatePlaceholders.field, maxLength: WHOLE, describe: "The deal term or field it fills from; none when not placed (optional: left as written)." }),
    trailingWord: fact.words({ label: "word after it", column: templatePlaceholders.trailingWord, ...BLANK_FACT_WORDS, describe: "What the form prints straight after the blank." }),
    leadingWord: fact.words({ label: "word before it", column: templatePlaceholders.leadingWord, ...BLANK_FACT_WORDS, describe: "What the form prints straight before the blank." }),
    leadingMark: fact.words({ label: "sign before it", column: templatePlaceholders.leadingMark, ...BLANK_FACT_WORDS, describe: "A sign straight against the blank on its left." }),
    trailingWords: fact.words({ label: "words after it", column: templatePlaceholders.trailingWords, ...BLANK_FACT_WORDS, describe: "The words after the blank to the end of their phrase." }),
    rowLabel: fact.words({ label: "row label", column: templatePlaceholders.rowLabel, ...BLANK_FACT_WORDS, describe: "The words to the left of the blank on its own row." }),
    part: fact.words({ label: "part replaced", column: templatePlaceholders.part, ...BLANK_FACT_WORDS, describe: "Only this part of the blank's line is replaced." }),
    everyPlace: fact.boolean({ label: "every place it stands", column: templatePlaceholders.everyPlace, describe: "true when every place this text stands is the same thing." }),
    fillAs: fact.enum({ label: "goes in as", column: templatePlaceholders.fillAs, vocabulary: BLANK_FILL_AS, describe: "number (the figure's number alone) or asTyped (as the deal has it)." }),
    unit: fact.enum({ label: "unit printed", column: templatePlaceholders.unit, vocabulary: BLANK_UNITS, describe: "months or years, the unit the form prints around a number blank of time." }),
    name: fact.words({ label: "name", column: templatePlaceholders.name, ...BLANK_FACT_WORDS, describe: "What the blank is, in plain words." }),
    dateNeeds: fact.enum({ label: "date needs", column: templatePlaceholders.dateNeeds, vocabulary: DATE_NEEDS, describe: "day (a full day) or month (a month and year), what a date blank's line takes." }),
    fillKind: fact.enum({ label: "filled", column: templatePlaceholders.fillKind, vocabulary: FILL_KINDS, describe: "deal (from the deal or his records), by_hand (by him before it is sent) or signing (left empty for signing; never holds a send)." }),
    removedAt: fact.datetime({ label: "taken off", column: templatePlaceholders.removedAt, describe: "When a later read no longer had it (kept, never deleted)." }),
  },
  create: { required: ["templateId", "position", "token", "label"], forbidden: { removedAt: "a blank is taken off after it is kept" } },
  update: { forbidden: { templateId: "a blank stays on its form", position: "a blank keeps its place" } },
  search: { exclude: { removedAt: "when it was taken off; a form never shows it" } },
});

/**
 * A PLACE ON A FORM'S MAP AS CLAUDE PROPOSED IT, KEPT UNTIL HE CONFIRMS (0171, finding (c)): the same parts as a blank on the form, with
 * when it was proposed, by whom, and whether his yes promoted it or a newer proposal replaced it. Written by keepProposedMap only.
 */
export const TEMPLATE_PROPOSED_BLANK = defineEntity({
  name: "templateProposedBlank",
  label: "proposed blank on a form", plural: "proposed blanks on a form",
  owner: "realestate",
  table: templateProposedBlanks,
  idColumn: templateProposedBlanks.id,
  tenantColumn: templateProposedBlanks.businessId,
  changeKind: "template_proposed_blank",
  labelField: "label", identity: ["label"],
  parent: { fact: "templateId", to: () => TEMPLATE as unknown as EntityContract, read: "whole" },
  // A PROPOSED PLACE IS CLAUDE'S PROPOSAL, NOT THE FORM'S MAP (Rule 5): each part below is what Claude proposed and he was shown, kept until
  // his yes; the form's map is its placed blanks (TEMPLATE_BLANK), written from a proposal only on his yes (generate.ts), and from a read too.
  facts: asOwn({
    templateId: fact.ref({ label: "form", column: templateProposedBlanks.templateId, to: "template", describe: "The form's #id." }),
    position: fact.integer({ label: "place", column: templateProposedBlanks.position, unit: "count", min: 0, describe: "Its place on the proposed map, from 0." }),
    token: fact.text({ label: "blank as the form writes it", column: templateProposedBlanks.token, maxLength: WHOLE, describe: "The blank as the form writes it." }),
    label: fact.text({ label: "label", column: templateProposedBlanks.label, maxLength: WHOLE, describe: "The blank's label." }),
    field: fact.text({ label: "fills from", column: templateProposedBlanks.field, maxLength: WHOLE, describe: "The field Claude placed it on; none when not placed (optional: left as written)." }),
    trailingWord: fact.words({ label: "word after it", column: templateProposedBlanks.trailingWord, ...BLANK_FACT_WORDS, describe: "What the form prints straight after the blank." }),
    leadingWord: fact.words({ label: "word before it", column: templateProposedBlanks.leadingWord, ...BLANK_FACT_WORDS, describe: "What the form prints straight before the blank." }),
    leadingMark: fact.words({ label: "sign before it", column: templateProposedBlanks.leadingMark, ...BLANK_FACT_WORDS, describe: "A sign straight against the blank on its left." }),
    trailingWords: fact.words({ label: "words after it", column: templateProposedBlanks.trailingWords, ...BLANK_FACT_WORDS, describe: "The words after the blank to the end of their phrase." }),
    rowLabel: fact.words({ label: "row label", column: templateProposedBlanks.rowLabel, ...BLANK_FACT_WORDS, describe: "The words to the left of the blank on its own row." }),
    part: fact.words({ label: "part replaced", column: templateProposedBlanks.part, ...BLANK_FACT_WORDS, describe: "Only this part of the blank's line is replaced." }),
    everyPlace: fact.boolean({ label: "every place it stands", column: templateProposedBlanks.everyPlace, describe: "true when every place this text stands is the same thing." }),
    fillAs: fact.enum({ label: "goes in as", column: templateProposedBlanks.fillAs, vocabulary: BLANK_FILL_AS, describe: "number or asTyped." }),
    unit: fact.enum({ label: "unit printed", column: templateProposedBlanks.unit, vocabulary: BLANK_UNITS, describe: "months or years." }),
    name: fact.words({ label: "name", column: templateProposedBlanks.name, ...BLANK_FACT_WORDS, describe: "What the blank is, in plain words." }),
    fillKind: fact.enum({ label: "filled", column: templateProposedBlanks.fillKind, vocabulary: FILL_KINDS, describe: "deal, by_hand or signing." }),
    dateNeeds: fact.enum({ label: "date needs", column: templateProposedBlanks.dateNeeds, vocabulary: DATE_NEEDS, describe: "day or month." }),
    proposedAt: fact.datetime({ label: "proposed", column: templateProposedBlanks.proposedAt, describe: "When the map holding it was shown to him." }),
    proposedBy: fact.integer({ label: "proposed in the login of", column: templateProposedBlanks.proposedBy, unit: "count", min: 0, describe: "The login whose turn showed it." }),
    promotedAt: fact.datetime({ label: "confirmed", column: templateProposedBlanks.promotedAt, describe: "When his yes made it the form's map." }),
    removedAt: fact.datetime({ label: "replaced", column: templateProposedBlanks.removedAt, describe: "When a newer proposal replaced it (kept, never deleted)." }),
  }, Object.fromEntries(["token", "field", "trailingWord", "leadingWord", "leadingMark", "trailingWords", "rowLabel", "part", "everyPlace", "fillAs", "unit", "fillKind", "dateNeeds"]
    .map((k) => [k, "as Claude proposed it and he was shown, until his yes; the form's map is its placed blank's"]))),
  create: { required: ["templateId", "position", "token", "label"], forbidden: { promotedAt: "promoted by his yes only", removedAt: "replaced by a newer proposal only" } },
  update: { forbidden: { templateId: "a proposed blank stays on its form", position: "a proposed blank keeps its place" } },
  search: { exclude: { removedAt: "when a newer proposal replaced it", promotedAt: "when his yes promoted it" } },
});

/** A form as every reader takes it: its row, and its blanks as read, from their own rows. */
export type TemplateRow = Omit<typeof documentTemplates.$inferSelect, "placeholders"> & { placeholders: MappedPlaceholder[] };

/** Each form's blanks, by its id, in order, what a later read took off left out. A read that fails throws. */
async function blanksOf(businessId: number, templateIds: number[]): Promise<Map<number, MappedPlaceholder[]>> {
  const out = new Map<number, MappedPlaceholder[]>();
  if (!templateIds.length) return out;
  // Through the blank's contract by the form's typed id; one a later read took off (removedAt, no search of its) left out.
  const rows = (await rowsOf<typeof templatePlaceholders.$inferSelect>(TEMPLATE_BLANK, businessId, { templateId: templateIds }, { where: [isNull(templatePlaceholders.removedAt)] }))
    .sort((a, b) => a.templateId - b.templateId || a.position - b.position);
  for (const r of rows) {
    const p: MappedPlaceholder = {
      token: r.token, label: r.label, field: r.field,
      ...(r.trailingWord != null ? { trailingWord: r.trailingWord } : {}), ...(r.leadingWord != null ? { leadingWord: r.leadingWord } : {}),
      ...(r.leadingMark != null ? { leadingMark: r.leadingMark } : {}), ...(r.trailingWords != null ? { trailingWords: r.trailingWords } : {}),
      ...(r.rowLabel != null ? { rowLabel: r.rowLabel } : {}), ...(r.part != null ? { part: r.part } : {}),
      ...(r.everyPlace != null ? { everyPlace: r.everyPlace } : {}), ...(r.fillAs != null ? { as: r.fillAs as MappedPlaceholder["as"] } : {}),
      ...(r.unit != null ? { unit: r.unit as MappedPlaceholder["unit"] } : {}), ...(r.name != null ? { name: r.name } : {}),
      ...(r.fillKind != null ? { fillKind: r.fillKind as MappedPlaceholder["fillKind"] } : {}),
      ...(r.dateNeeds != null ? { dateNeeds: r.dateNeeds as MappedPlaceholder["dateNeeds"] } : {}),
    };
    const list = out.get(r.templateId);
    if (list) list.push(p); else out.set(r.templateId, [p]);
  }
  return out;
}

/**
 * HIS FORMS, EACH WITH ITS BLANKS (step 6): the forms of the business on file (taken off left out) matching `where`, newest
 * first, each with its blanks from their own rows. The one read of documentTemplates for a form's blanks. A read that fails throws.
 */
export async function templateRows(businessId: number, where: SQL[] = []): Promise<TemplateRow[]> {
  // Through the form's contract (none taken off), last changed first; the old JSON list of its blanks is never read.
  const rows = (await rowsOf<typeof documentTemplates.$inferSelect>(TEMPLATE, businessId, {}, { where }))
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) || b.id - a.id);
  const blanks = await blanksOf(businessId, rows.map((r) => r.id));
  return rows.map(({ placeholders: _old, ...r }) => ({ ...r, placeholders: blanks.get(r.id) ?? [] }));
}
/** One form of the business on file, with its blanks; undefined when none has that id. */
export async function templateRow(businessId: number, id: number): Promise<TemplateRow | undefined> {
  return (await templateRows(businessId, [eq(documentTemplates.id, id)]))[0];
}

/** A form's blanks written as their own rows, in the form's write: each at its place; one no longer read is marked, never deleted. */
async function writeBlanks(businessId: number, templateId: number, list: MappedPlaceholder[]): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const set = {
      token: p.token, label: p.label, field: p.field ?? null, trailingWord: p.trailingWord ?? null, leadingWord: p.leadingWord ?? null,
      leadingMark: p.leadingMark ?? null, trailingWords: p.trailingWords ?? null, rowLabel: p.rowLabel ?? null, part: p.part ?? null,
      everyPlace: p.everyPlace ?? null, fillAs: p.as ?? null, unit: p.unit ?? null, name: p.name ?? null, fillKind: p.fillKind ?? null, dateNeeds: p.dateNeeds ?? null, removedAt: null,
    };
    await db.insert(templatePlaceholders).values({ businessId, templateId, position: i, ...set })
      .onConflictDoUpdate({ target: [templatePlaceholders.templateId, templatePlaceholders.position], set });
  }
  await db.update(templatePlaceholders).set({ removedAt: new Date() })
    .where(and(eq(templatePlaceholders.businessId, businessId), eq(templatePlaceholders.templateId, templateId), gte(templatePlaceholders.position, list.length), isNull(templatePlaceholders.removedAt)));
}

/** One place as its typed row holds it. Pure. */
const asPlace = (r: typeof templateProposedBlanks.$inferSelect): MappedPlaceholder => ({
  token: r.token, label: r.label, field: r.field,
  ...(r.trailingWord != null ? { trailingWord: r.trailingWord } : {}), ...(r.leadingWord != null ? { leadingWord: r.leadingWord } : {}),
  ...(r.leadingMark != null ? { leadingMark: r.leadingMark } : {}), ...(r.trailingWords != null ? { trailingWords: r.trailingWords } : {}),
  ...(r.rowLabel != null ? { rowLabel: r.rowLabel } : {}), ...(r.part != null ? { part: r.part } : {}),
  ...(r.everyPlace != null ? { everyPlace: r.everyPlace } : {}), ...(r.fillAs != null ? { as: r.fillAs as MappedPlaceholder["as"] } : {}),
  ...(r.unit != null ? { unit: r.unit as MappedPlaceholder["unit"] } : {}), ...(r.name != null ? { name: r.name } : {}),
  ...(r.fillKind != null ? { fillKind: r.fillKind as MappedPlaceholder["fillKind"] } : {}),
  ...(r.dateNeeds != null ? { dateNeeds: r.dateNeeds as MappedPlaceholder["dateNeeds"] } : {}),
});

/**
 * THE MAP CLAUDE PROPOSED, KEPT AS SHOWN TO HIM (0171, the owner 10-24: "keep Claude's proposed map when the confirm ask is shown, so
 * my yes confirms exactly what I saw"): each place a typed row; the proposal before it marked (removedAt), never deleted. The form's own
 * map (templatePlaceholders) is not touched until his yes.
 */
export async function keepProposedMap(businessId: number, templateId: number, list: MappedPlaceholder[], by: number | null): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await inOneTransaction(businessId, async () => {
    await db.update(templateProposedBlanks).set({ removedAt: new Date() })
      .where(and(eq(templateProposedBlanks.businessId, businessId), eq(templateProposedBlanks.templateId, templateId), isNull(templateProposedBlanks.removedAt), isNull(templateProposedBlanks.promotedAt)));
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      await db.insert(templateProposedBlanks).values({ businessId, templateId, position: i, token: p.token, label: p.label, field: p.field ?? null,
        trailingWord: p.trailingWord ?? null, leadingWord: p.leadingWord ?? null, leadingMark: p.leadingMark ?? null, trailingWords: p.trailingWords ?? null,
        rowLabel: p.rowLabel ?? null, part: p.part ?? null, everyPlace: p.everyPlace ?? null, fillAs: p.as ?? null, unit: p.unit ?? null, name: p.name ?? null, fillKind: p.fillKind ?? null, dateNeeds: p.dateNeeds ?? null, proposedBy: by });
    }
  });
}
/** The map last shown to him and not yet confirmed, in order; null when none waits. */
export async function proposedMap(businessId: number, templateId: number): Promise<MappedPlaceholder[] | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(templateProposedBlanks)
    .where(and(eq(templateProposedBlanks.businessId, businessId), eq(templateProposedBlanks.templateId, templateId), isNull(templateProposedBlanks.removedAt), isNull(templateProposedBlanks.promotedAt)));
  return rows.length ? rows.sort((a, b) => a.position - b.position).map(asPlace) : null;
}
/** The proposal he confirmed, marked promoted (it is now the form's map). */
export async function markProposalPromoted(businessId: number, templateId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(templateProposedBlanks).set({ promotedAt: new Date() })
    .where(and(eq(templateProposedBlanks.businessId, businessId), eq(templateProposedBlanks.templateId, templateId), isNull(templateProposedBlanks.removedAt), isNull(templateProposedBlanks.promotedAt)));
}

/** The values a form is written with: its columns, and its blanks as read (their own rows). */
type TemplateValues = Partial<Omit<typeof documentTemplates.$inferInsert, "placeholders">> & { placeholders?: MappedPlaceholder[] };

/** The form's one door (G3.15): made, written and taken off through TEMPLATE_STORE; a refusal is thrown in his words. */
export async function addTemplate(businessId: number, values: TemplateValues): Promise<TemplateRow> {
  const { madeRow } = await import("../../../entities/store");
  const { placeholders, ...cols } = values;
  return inOneTransaction(businessId, async () => {
    const { placeholders: _old, ...row } = madeRow<typeof documentTemplates.$inferSelect>(TEMPLATE_STORE, await TEMPLATE_STORE.add(businessId, cols));
    if (placeholders) await writeBlanks(businessId, row.id, placeholders);
    return { ...row, placeholders: placeholders ?? [] };
  });
}
/** A form's own columns written (its blanks read, its kind, its name): its facts logged, the rest its bookkeeping. False: not on file. */
export async function writeTemplate(businessId: number, id: number, values: TemplateValues): Promise<boolean> {
  const { wrote } = await import("../../../entities/store");
  const { placeholders, ...cols } = values;
  return inOneTransaction(businessId, async () => {
    // Written blanks are news about the form: its time moves with them, as when they were its own column.
    const ok = wrote(await TEMPLATE_STORE.write(businessId, id, placeholders ? { ...cols, updatedAt: new Date() } : cols, { clear: nullsStated(cols) }));
    if (ok && placeholders) await writeBlanks(businessId, id, placeholders);
    return ok;
  });
}
/**
 * A FORM REPLACED BY ANOTHER ON HIS WORD (L175): the old one names the new one (replacedById) and is taken off by its store's door, marked,
 * never deleted (rule 5); one transaction, each with its line on the record of changes. False: the old one is not on file.
 */
export async function replaceTemplate(businessId: number, oldId: number, newId: number): Promise<boolean> {
  const { wrote } = await import("../../../entities/store");
  return inOneTransaction(businessId, async () => {
    if (!wrote(await TEMPLATE_STORE.write(businessId, oldId, { replacedById: newId }))) return false;
    return wrote(await TEMPLATE_STORE.remove(businessId, oldId, { said: `replaced by form #${newId}, on his word`, op: "replace" } as never));
  });
}
/** A form taken off on his word: marked, never deleted (rule 5). False: not on file. */
export async function removeTemplate(businessId: number, id: number): Promise<boolean> {
  const { wrote } = await import("../../../entities/store");
  return wrote(await TEMPLATE_STORE.remove(businessId, id));
}
