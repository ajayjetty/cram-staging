/**
 * LINK HIS LETTER FORM'S BLANKS (S6, the owner's plan 11-02 step 6: "blank links a required typed input when a form is checked; every
 * linked field savable on its deal kind"). Claude reads the form and passes, typed: its kind, what it calls itself, each printed blank's
 * place with its field, and whether he said yes to the map. Code checks each link and writes them through the form's one door
 * (entities/template.ts writeTemplate, TEMPLATE_STORE: one line on the record of changes); no word of the form is read here.
 *
 * A place the form does not have, or a field the form's kind of deal cannot hold (generate.ts letterBlankFieldsFor, the fill's own rule), is named back and that
 * blank stays as it was; every other link is saved (plan 11-02 item 2). A changed map is his to confirm again: links that change with
 * confirmed false clear his earlier yes; confirmed true stamps it (D4).
 */
import type { MappedPlaceholder } from "../../templates/mapping";
import { OPTIONAL_BLANK } from "../../templates/mapping";
import type { LETTER_FORM_KINDS } from "./capabilities/fillLetter";
import { forClaude as noteForClaude } from "../../whichOne";
import { backgroundWriteFailed } from "../../notRead";

type Biz = { id: number; name: string };

type LinkInput = { templateId: number; formKind: (typeof LETTER_FORM_KINDS)[number]; formTitle: string; confirmed: boolean;
  blanks: Array<{ place: number; field: string; everyPlace: boolean; as: "as_on_file" | "number" | "asTyped"; unit: "none" | "months" | "years"; name: string[]; fill: "deal" | "by_hand" | "signing"; dateNeeds: "none" | "day" | "month" }> };

export async function linkFormBlanks(biz: Biz, input: LinkInput, _said: string): Promise<string> {
  const { templateRow, writeTemplate, markProposalPromoted } = await import("./entities/template");
  const tpl = await templateRow(biz.id, input.templateId);
  if (!tpl) return `There is no form #${input.templateId} on file, so nothing was linked.`;
  const list = (tpl.placeholders ?? []) as MappedPlaceholder[];
  const kindWords = input.formKind === "loi_purchase" ? "a purchase offer" : "a lease letter";
  const { letterBlankFieldsFor } = await import("./generate");
  const held = new Set<string>([...letterBlankFieldsFor(input.formKind), OPTIONAL_BLANK]);
  const named: string[] = [];
  const next = list.map((p) => ({ ...p }));
  const seen = new Set<number>();
  for (const b of input.blanks) {
    const at = next[b.place];
    if (!at || seen.has(b.place)) { named.push(`place ${b.place}: ${at ? "linked twice in this call" : "not a blank of this form"}`); continue; }
    seen.add(b.place);
    // rule4-ok: one blank named by its own line as the form prints it, else by its own printed text: both the same blank's, for the reply
    if (!held.has(b.field)) { named.push(`"${(at.rowLabel || at.token).trim()}": ${b.field} is not a term of ${kindWords}`); continue; }
    // The place's link and how it fills, each as typed (the old map's entry, kept whole: blankEntry's everyPlace, as, unit, name, fill,
    // dateNeeds); a place left for signing has no field and stands in every place (as mapping.ts places it).
    at.field = b.fill === "signing" ? null : b.field;
    at.everyPlace = b.fill === "signing" ? true : b.everyPlace;
    at.fillKind = b.fill;
    if (b.as !== "as_on_file") at.as = b.as; else delete at.as;
    if (b.unit !== "none") at.unit = b.unit; else delete at.unit;
    if (b.dateNeeds !== "none") at.dateNeeds = b.dateNeeds; else delete at.dateNeeds;
    if (b.name.length && b.name[0].trim()) at.name = b.name[0].trim(); else delete at.name;
  }
  const changed = next.some((p, i) => (p.field ?? null) !== (list[i].field ?? null));
  const title = input.formTitle.trim().slice(0, 120);
  const { loginColumn } = await import("../../_core/loginScope");
  await writeTemplate(biz.id, tpl.id, {
    placeholders: next, kind: input.formKind, ...(title ? { formTitle: title } : {}),
    // His yes stamps the map (D4); links that changed without it are his to confirm again.
    ...(input.confirmed ? { mapConfirmedAt: new Date(), mapConfirmedBy: loginColumn() } : changed ? { mapConfirmedAt: null, mapConfirmedBy: null } : {}),
  } as never);
  if (input.confirmed) await markProposalPromoted(biz.id, tpl.id).catch((e) => backgroundWriteFailed("marking a form proposal as confirmed", e));
  const linked = next.filter((p) => p.field).length;
  const left = next.length - linked;
  return [
    `Linked ${linked} of the ${next.length} blank${next.length === 1 ? "" : "s"} on your ${tpl.name}${left ? `; ${left} not linked yet` : ""}.${input.confirmed ? " Its map is confirmed: every letter on it uses this map." : ""}`,
    ...(named.length ? [`Not linked: ${named.join("; ")}.`] : []),
    noteForClaude(input.confirmed ? `the form is ready: fill_letter with the deal and form #${tpl.id}.` : `show him the map with fill_letter on the deal and form #${tpl.id}; on his yes, link_form_blanks again with confirmed true.`),
  ].join("\n\n");
}

/**
 * HIS FORMS ON FILE, EACH WITH EVERY BLANK PLACE NUMBERED (DECISIONS 1dn; link_form_blanks's onFile): by #id, its name, its kind and
 * title when kept, whether he said yes to its map, and each blank at its place (0 is the first, as `place` takes it) with the line it
 * stands in, the words left of it on its row, and the field linked to it now (null when none). Read from the form's rows; data only.
 */
export async function formsOnFile(businessId: number): Promise<{ forms: Array<{ id: number; name: string; kind: string | null; formTitle: string | null; mapConfirmed: boolean;
  places: Array<{ place: number; line: string; rowLabel: string | null; linked: string | null; fill: string | null; everyPlace: boolean | null }> }> }> {
  const rows = await (await import("./entities/template")).templateRows(businessId);
  return { forms: rows.map((t) => ({
    id: t.id, name: t.name, kind: t.kind ?? null, formTitle: t.formTitle ?? null, mapConfirmed: t.mapConfirmedAt != null,
    places: ((t.placeholders ?? []) as MappedPlaceholder[]).map((p, place) => ({ place, line: p.token, rowLabel: p.rowLabel ?? null, linked: p.field ?? null, fill: p.fillKind ?? null, everyPlace: p.everyPlace ?? null })),
  })) };
}
