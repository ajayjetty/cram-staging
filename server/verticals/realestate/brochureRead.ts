/**
 * What a property brochure says about the property, read the moment it lands (Bug 331).
 *
 * He wants to see which property it is for and its headline figures, the way he would read the
 * front page himself. Claude reads the file when it names it (the upload op name) and passes them as
 * facts: the address, the size, the rent and the price, each as printed. No pattern reads the
 * file, and nothing checks Claude's words against it (the owner, 10-05). What is not passed is
 * not said, and nothing here is saved anywhere.
 */
export type BrochureFacts = {
  address: string | null;
  size: string | null;
  rent: string | null;
  price: string | null;
};

/** Claude's facts, as passed. Pure. */
export function brochureFacts(v: Record<string, unknown> | undefined, _text?: string): BrochureFacts {
  const one = (k: string): string | null => {
    const raw = typeof v?.[k] === "string" ? String(v[k]).trim() : "";
    return raw || null;
  };
  return { address: one("address"), size: one("size"), rent: one("rent"), price: one("price") };
}

/** The lines added under the upload note; nothing when Claude passed no fact printed in it. */
export function describeBrochure(f: BrochureFacts): string | null {
  const figures = [
    f.size && `size ${f.size}`,
    f.rent && `rent ${f.rent}`,
    f.price && `price ${f.price}`,
  ].filter(Boolean) as string[];
  if (!f.address && !figures.length) return null;
  const head = f.address
    ? `It is for ${f.address}${figures.length ? `: ${figures.join(", ")}` : ""}.`
    : `It does not print a street address. It gives ${figures.join(", ")}.`;
  const next = f.address
    ? `Ask me what else it says, or for everything on file about ${f.address}.`
    : "Ask me what else it says.";
  return `${head}\n${next}`;
}
