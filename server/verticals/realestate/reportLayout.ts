/**
 * WHERE A REPORT'S ROWS ARE IN THE REPORT (the PDF market report read, marketReportReader.ts and reportSpaces.ts): one space as
 * the read put it together, and each stored row's place in its report and the evidence of its values.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import type { ListingOfRow } from "./listingRows";

/** One space of a listing as put together: where it is, and its cells by column name (or custom:<key>), as printed. */
export type AssembledRow = { page: number; listing: string; place: number; cells: Record<string, string>;
  /** The ref of the listing's building among the buildings the read named (reportSpaces.ts BuildingNamed). */ building?: string;
  /** Its evidence: its page and each value's cell ids in the report's page reading ("page 20; sfMin p20.50; rentMin p20.54"). */ source?: string };

/** The headings of the columns that say where each row is in the report. */
export const PLACE_HEADINGS = { page: "Report Page", listing: "Report Listing", place: "Space In Listing", pages: "Report Pages" } as const;

/**
 * EVERY ROW IS GIVEN ITS PLACE IN THE REPORT (fields.report: its page, its listing's number, its place among the listing's
 * spaces), typed (marketListing.ts REPORT_PLACE); every other page it is on is on its row as written;
 * and its evidence (`source`: its page and each value's cells), for the save to write on the row's record of changes beside the
 * file's name. `listings` is listingsOfFile's read of the report's table: one listing per row, in order. Mutates the listings.
 */
export function settleReportRows(listings: Array<ListingOfRow & { source?: string }>, rows: AssembledRow[]): void {
  oldPathCalled("settleReportRows");
  listings.forEach((l, i) => {
    const r = rows[i];
    if (!r) return;
    l.fields.report = { page: String(r.page), listing: r.listing || null, place: String(r.place) };
    if (r.source) l.source = r.source;
  });
}

/** The place of a stored reading in its report, and its broker, from its typed fields (for the read's own lines). Pure. */
export function reportPlaceOf(f: { report?: { page?: string | null; listing?: string | null } | null; leasingCompany?: unknown; contact?: unknown; contactPhone?: unknown; contactEmail?: unknown }): { page: string; listing: string; company: string; contact: string; phone: string; email: string } {
  const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  return { page: s(f.report?.page), listing: s(f.report?.listing), company: s(f.leasingCompany), contact: s(f.contact), phone: s(f.contactPhone), email: s(f.contactEmail) };
}
