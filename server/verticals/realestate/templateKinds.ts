/**
 * KINDS OF FORM THAT FIT EACH OTHER, BY OUR OWN KEYS (L12): a letter of intent he did not say is a lease's or a purchase's (loi) fits the
 * letter of either. Typed keys against typed keys; no name or word is read (rule 4). Read by op file (entities/templateOps.ts) and by the
 * repair pass (scripts/rc1/repairs.ts form_replaced). Pure.
 */
const KIND_FITS: Record<string, readonly string[]> = { loi: ["loi_lease", "loi_purchase"] };
export const kindsFit = (a: string, b: string): boolean => a === b || (KIND_FITS[a] ?? []).includes(b) || (KIND_FITS[b] ?? []).includes(a); // parse-only: our own kind keys against our own key table
