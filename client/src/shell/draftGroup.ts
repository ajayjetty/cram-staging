/**
 * WHICH CARD ON THE SHELF A DOCUMENT'S DRAFT STANDS BEHIND (Library.tsx, one card per document). A paper filled on one
 * of his forms is grouped by that form and its record, by id (the test lane's Flow 5, 10-14: another form's draft was
 * counted as this one's "1 earlier draft"); anything else by its kind and title, as before. A format. Pure.
 */
export function draftGroupKey(d: { kind?: unknown; title?: unknown; templateId?: unknown; dealId?: unknown; tenancyId?: unknown }): string {
  const kind = String(d.kind ?? "").toLowerCase();
  return d.templateId
    ? `${kind}|form ${String(d.templateId)}|deal ${String(d.dealId ?? "")}|tenancy ${String(d.tenancyId ?? "")}`
    : `${kind}|${String(d.title ?? "").toLowerCase().trim()}`;
}
