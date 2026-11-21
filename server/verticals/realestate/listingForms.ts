/**
 * THE LISTING CONTRACT'S TWO FORMS FOR CLAUDE (10-18), made from MARKET_LISTING and nothing else: how a file's columns are
 * named (COLUMN_MAP_FORM, the upload op name) and which listings a snapshot covers (SNAPSHOT_FORM, make_market_snapshot; IN_FILES,
 * the listing door's own filters). Their own file, light, so the trade's forms (argSchemas.ts) take them without the readers. Pure.
 */
import { z } from "zod";
import { COLUMN_NAMES, LISTING_COLUMNS, MARKET_LISTING, type ColumnName } from "./entities/marketListing";
import { READ_BASES, USE_KINDS } from "./entities/vocabularies";
import { jsonList } from "../../listArg";
import { FIELD_DEF_FORM } from "../../entities/customFields";

/** The listing ids Claude passed, as given: one id, a list, or "812, 815"; "#" and spaces forgiven. Pure. */
export function listingIdsOf(v: unknown): string[] {
  const all = (Array.isArray(v) ? v : typeof v === "string" || typeof v === "number" ? (jsonList(v) ?? String(v).split(",")) : [])
    // parse-only: an id's own marks and a cut-off list's brackets and quotes ('[1, 2', 10-05), never words.
    .map((x) => String(x ?? "").replace(/^[\s#\["']+|[\s\]"']+$/g, "")).filter(Boolean);
  return Array.from(new Set(all));
}

/** Which of his uploads a listing must be in, by their #ids: the listing door's own filters (records.ts) and the snapshot's. */
export const IN_FILES = {
  inFiles: z.array(z.number().int().positive()).min(1).optional().describe("Only listings that any of these uploads states, by their #ids."),
  inEveryFile: z.array(z.number().int().positive()).min(1).optional().describe("Only listings that every one of these uploads states, by their #ids (the ones in both files)."),
};
/** make_market_snapshot's choice of listings: the listing contract's search form, the files, and what the page covers in his words. */
export const SNAPSHOT_FORM = z.object({ ...MARKET_LISTING.searchShape, ...IN_FILES, scope: z.string().optional().describe("What it covers, in his words: flex in Hayward and Fremont.") }).strict();

/** A heading as the file writes it; given as nothing, the column is not named. */
const heading = z.string().trim();
/**
 * A COLUMN THE LISTING CONTRACT HAS NO NAME FOR, AS A FIELD OF HIS LISTINGS (10-18; the owner's Industrial-216locations.xlsx: its
 * "Space Count" sat only in each listing's raw row): its heading, the field it is kept in (the custom field form, typed), and,
 * for a yes or no or a choice, what each of its words is. The import keeps each cell as that type, never forced.
 */
export const CUSTOM_COLUMN = z.object({
  heading: heading.min(1).describe("The heading exactly as the file writes it."),
  field: FIELD_DEF_FORM.describe("The field it is kept in: key (camelCase), label (his words), type, and its unit or choices."),
  meanings: z.record(z.string(), z.union([z.boolean(), z.string(), z.number()])).optional().describe("Each cell not written as its plain value, as written, with its typed value: boolean, true or false ({\"Yes\": true, \"No\": false}); enum, its choice; integer, number or money, the figure ({\"3 Spaces\": 3, \"$200,000 TI\": 200000})."),
}).strict();
export type CustomColumn = z.infer<typeof CUSTOM_COLUMN>;
/**
 * THE FORM OF A COLUMN MAP, MADE FROM THE LISTING CONTRACT (10-18): one optional heading per declared column name, each with
 * its own line for Claude; how the file is laid out; what a column's words mean. Strict: a name the contract does not
 * declare is refused, named, before anything is read (production turn #3834's "postalCode" was dropped in silence). It is
 * the form the upload op name reads columns by and the one every map is read by, stored or passed.
 */
export const COLUMN_MAP_FORM = z.object({
  ...Object.fromEntries(COLUMN_NAMES.map((k) => [k, heading.optional().describe(`${LISTING_COLUMNS[k].say} The heading exactly as the file writes it.`)])),
  rentUnit: z.enum(["month", "year"]).optional().describe("What the file's rents are quoted per, as the file says."),
  sale: z.boolean().optional().describe("true for a sale export (no rents to score for a lease)."),
  skipRows: z.array(z.number().int().positive()).optional().describe("Rows under the heading row that are no listing (totals, notes): 1 for the first row under the headings, blank rows not counted, in a workbook counted on through each further sheet's rows."),
  headerRow: z.union([z.number().int().positive(), heading]).optional().describe("When a title or notes sit above the headings: the heading row's number as read (1 for the first, blank rows not counted), or one heading as written on it."),
  meanings: z.partialRecord(z.enum(COLUMN_NAMES as [ColumnName, ...ColumnName[]]), z.record(z.string(), z.union([z.number(), z.string(), z.array(z.string())])))
    .optional().describe("EVERY CELL NOT WRITTEN AS ITS PLAIN VALUE, by its column name, each cell exactly as the file writes it, with its typed value: in a figure column the figure in the column's unit ({\"parking\": {\"13 Spaces\": 13}}, {\"clearHeight\": {\"24' 6\\\"\": 24.5}}, {\"dockDoors\": {\"none\": 0}}), else \"yes\", \"no\" or \"not stated\". A cell you cannot type is left out: it is kept as written and said as in the file, not understood. In availability \"yes\" is free as of the file's date and a count is days after it; in leaseStructure each word is the basis it quotes (" + READ_BASES.join(", ") + "), or \"not stated\" for a word that quotes none (TBD); a word with neither is kept as written and said as not understood; in spaceUse each word is its kinds of space (" + USE_KINDS.join(", ") + ")."),
  custom: z.array(CUSTOM_COLUMN).optional().describe("EVERY OTHER COLUMN of the file, one each: a heading no column name above fits, as a field of his listings, typed. A count is integer with unit count; a figure number with its unit; dollars money with its unit; a day date; yes or no boolean with meanings for its words ({\"Yes\": true, \"No\": false}); one of a few fixed words enum with its choices; text only for words that are none of these."),
}).strict();
