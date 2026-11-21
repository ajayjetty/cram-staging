/**
 * A DOCUMENT'S KIND IN HIS WORDS (the owner 10-24: "show the document type in plain words"). The kinds are the trade's own codes; the
 * trade says them (realestate/documentKinds.ts wordFor: "letter of intent" for "loi"), registered here as the trade loads, so the shared
 * document contract says them without a second list. With no trade's words: the code with its underscores opened out. Pure once set.
 */
let words: ((kind: string) => string) | null = null;
let many: ((kind: string) => string) | null = null;
/** The trade gives its words for its document kinds, one and many, once, as it loads. */
export function setDocumentKindWords(fn: (kind: string) => string, plural: (kind: string) => string): void { words = fn; many = plural; }
/** "letter of intent" for "loi". */
// parse-only: underscores in a code of ours
export const documentKindWords = (kind: string): string => (words ? words(kind) : kind.split("_").join(" "));
/** "letters of intent" for "loi". With no trade's words: the code opened out, with an "s". */
// parse-only: underscores in a code of ours
export const documentKindPlural = (kind: string): string => (many ? many(kind) : `${kind.split("_").join(" ")}s`);
