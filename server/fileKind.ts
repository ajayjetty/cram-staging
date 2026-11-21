/**
 * WHAT A FILE IS: CLAUDE'S TO SAY (the owner, 10-05: "NO HARDCODING ... never file-kind rules").
 *
 * A file's kind was decided here by eighty-six word signals in code, two agreeing to claim one. They
 * are gone. Claude reads each file and names it (the upload op name, entities/uploadOps.ts), in the turn or in
 * the background the moment it is uploaded; the name is stored on the file and everything that acts
 * on a kind reads that. A file Claude has not named has no kind. What stays here is the vocabulary
 * (the type below) and what an upload can say without reading the file: its name, and that it is a
 * scan when almost no text could be read from it (a count of characters, not a reading).
 */
import { isScan } from "./documentLimits";

export type FileKind =
  | "rent_roll"
  | "operating_statement"
  | "lease"
  | "market_export"
  | "brochure"
  | "invoice"
  | "application"
  | "purchase_agreement"
  | "listing_agreement"
  | "disclosure"
  | "inspection_report"
  | "title_report"
  | "management_agreement"
  | "signing_certificate"
  | "letter"
  | "lease_proposal"
  | "personal_financial_statement"
  | "contact_list"
  | "unknown";

export type FileReading = {
  kind: FileKind;
  /** Plain words for the owner: what it is, when that is known without reading it (a scan). */
  says: string;
  because: string[];
  offers: string[];
  /** A scan or mostly pictures: how many characters of text were read from it (Bug 323). */
  scan?: number;
};

/** How much of a file a reader that skims takes at most (Bug 284). */
export const CLASSIFY_CHARS = 100_000;

/** What is said of a scan (documentLimits.ts, isScan): next to nothing in it can be searched. */
export function scanReading(chars: number): FileReading {
  return {
    kind: "unknown",
    says: "a scan or mostly pictures, with almost no text to read",
    because: [`only ${chars.toLocaleString("en-US")} character${chars === 1 ? "" : "s"} of text could be read from it`],
    offers: [],
    scan: chars,
  };
}

/**
 * The reading of a file as it lands: a scan when almost no text was read from it, else nothing
 * claimed. What it is, Claude says once it has read it. `chars` is the text read, `bytes` the size.
 */
export function uploadReading(input: { fileName: string; mimeType?: string | null; chars: number; bytes: number }): FileReading {
  return isScan(input.fileName, input.mimeType, input.chars, input.bytes)
    ? scanReading(input.chars)
    : { kind: "unknown", says: "", because: [], offers: [] };
}

/** What the upload returns of a file: that it is saved, and a scan said as a scan. Never a guess at its kind. */
export function describeReading(fileName: string, r: FileReading): string {
  if (r.scan != null) {
    return `Saved ${fileName}. It looks like a scan or mostly pictures: ${r.because[0]}, so there is next to nothing in it to search or answer from. Scanned pages are not read yet.`;
  }
  return `Saved ${fileName}.`;
}
