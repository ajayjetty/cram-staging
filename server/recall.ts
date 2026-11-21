/**
 * What is left of recall.ts: reading a composed document as plain text.
 *
 * The chat's "Tier 0.5" recall lane lived here: a word list (`looksLikeRecall`) decided
 * whether a typed sentence was a question about the owner's own material, and a term
 * search answered it before the model saw the sentence. Claude reads every typed sentence
 * now (Improvement 34) and looks things up with its own tools, so the lane and everything
 * only it used are gone. The deliverables screen still reads a composed document through `flattenSections`.
 */

/** A composed document is nested JSON. Everything readable in it, as one string. */
export function flattenSections(sections: unknown, depth = 0): string {
  if (depth > 6 || sections == null) return "";
  if (typeof sections === "string") return sections;
  if (typeof sections === "number" || typeof sections === "boolean") return String(sections);
  if (Array.isArray(sections)) return sections.map((s) => flattenSections(s, depth + 1)).filter(Boolean).join(". ");
  if (typeof sections === "object") {
    return Object.entries(sections as Record<string, unknown>)
      .filter(([k]) => k !== "photoAssetIds" && k !== "compliance")
      .map(([k, v]) => {
        const inner = flattenSections(v, depth + 1);
        return inner ? `${k}: ${inner}` : "";
      })
      .filter(Boolean)
      .join(". ");
  }
  return "";
}
