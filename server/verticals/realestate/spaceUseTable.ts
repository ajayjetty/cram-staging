/**
 * THE KINDS OF SPACE EACH "SPACE USE" VALUE IS, A REFERENCE TABLE (the owner's ruling, build-1030 answers 2, 10-30: "Space Use is a
 * fixed column with a small set of exact values: map them to typed uses with a reference table, like ZIP to town, $0, same answer
 * every time"). Each key is one exact value as a file writes it, or as the owner's own typed use words are stored on a client search
 * (searches.useWords); each maps to the kinds of the one list (USE_KINDS). A value with "&" names the kinds of every space the row
 * holds, so it maps to all of them. A value not in the table has no kinds: its use is "unverified" and it is listed for the owner,
 * never guessed. Exact lookup only, no word read: a new value is a new line here.
 */
import type { USE_KINDS } from "./entities/vocabularies";

type UseKind = (typeof USE_KINDS)[number];

export const SPACE_USE_TABLE: Readonly<Record<string, readonly UseKind[]>> = {
  // The values of the realtor's office and retail exports on file (a test account, 10-30), each as written.
  "Office": ["office"],
  "RETAIL": ["retail"],
  "Office/Medical": ["office", "medical"],
  "Office/Retail": ["office", "retail"],
  "Flex & Office": ["flex", "office"],
  "Office & Flex": ["office", "flex"],
  "Office & Retail": ["office", "retail"],
  "Retail & Office": ["retail", "office"],
  "Office & Office/Medical": ["office", "medical"],
  "Office/Medical & Office": ["office", "medical"],
  "Office/Medical & Flex": ["office", "medical", "flex"],
  "Industrial & Office": ["industrial", "office"],
  "Office/Retail & Office": ["office", "retail"],
  "Office/Retail & Retail": ["office", "retail"],
  "Retail & Office/Retail": ["retail", "office"],
  "Retail & Office/Medical": ["retail", "office", "medical"],
  "Flex & Office/Retail": ["flex", "office", "retail"],
  // The market reports' values on file (a test account's Fremont, Hayward and Union City reports, 10-31: "Industrial" kept as a word left the
  // Oct 4 report with no fits), each as written.
  "Industrial": ["industrial"],
  "Flex": ["flex"],
  "Retail": ["retail"],
  // "Others" names no kind of the list: the row's other kinds only.
  "Office, Industrial & Others": ["office", "industrial"],
  "Office/Retail, Office/Medical & Others": ["office", "retail", "medical"],
  // The owner's typed use words on a client search (searches.useWords), as stored.
  "medical office": ["medical", "office"],
  "office": ["office"],
  "retail": ["retail"],
  "flex": ["flex"],
  "industrial": ["industrial"],
};

/** The kinds of space one exact value is, or null when the table does not hold it (its use is then unverified). Pure. */
export function kindsOfSpaceUse(value: string | null | undefined): UseKind[] | null {
  const k = value == null ? null : SPACE_USE_TABLE[value.trim()];
  return k ? [...k] : null;
}

/** The kinds of every value together (a search's use words), or null when any one is not in the table. Pure. */
export function kindsOfAll(values: readonly string[] | null | undefined): UseKind[] | null {
  if (!values?.length) return null;
  const all = new Set<UseKind>();
  for (const v of values) {
    const k = kindsOfSpaceUse(v);
    if (!k) return null;
    for (const x of k) all.add(x);
  }
  return Array.from(all);
}
