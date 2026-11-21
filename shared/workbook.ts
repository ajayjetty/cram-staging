/**
 * AN UPLOAD AS A WORKBOOK (phase 9 of the upload plan, the owner's yes 10-22: "Claude displays such a beautiful Excel on the
 * side and it lets you browse. Can we retain that exact kind of thing."). What one upload saved, read back from the stored
 * rows (server/verticals/realestate/uploadWorkbook.ts), as three sheets: Summary, Listings (one row per space) and
 * Properties (one row per building). The server writes every cell's words; the web (client/src/shell/Workbook.tsx) and the
 * phone (CramMobile src/features/chat/WorkbookSheet.tsx) only draw them, so the two never say a figure two ways.
 * The spreadsheet download is written from the same sheets (server uploadWorkbookXlsx), so it holds the same rows.
 */

/** What a column's figures are, so the spreadsheet keeps each one a number in its unit. Null: words. */
export type SheetUnit = "sf" | "usd_sf_month" | "usd_sf_year" | "usd_month" | "usd_year" | "count" | "year" | "day";

export type SheetColumn = {
  label: string;
  /** Figures sort as numbers and sit to the right. */
  figure: boolean;
  unit?: SheetUnit;
};

export type SheetCell = {
  /** The cell as the screen says it, the figure first with its unit ("7,850 SF", "$3.26/SF/mo"). "" when not stated. */
  text: string;
  /** What it sorts by: the figure, or the words; null when nothing is stated (sorted last). */
  sort: number | string | null;
  /** One figure in the column's unit, for the spreadsheet; absent for a range or words. */
  value?: number;
  /** The words as the file wrote them, when they are kept. */
  raw?: string;
};

export type SheetRow = {
  cells: SheetCell[];
  /** The page of the file the row was read from, as stored. */
  page?: string | null;
};

export type Sheet = {
  name: "Summary" | "Listings" | "Properties";
  /** Lines above the grid (the file and when it came in). */
  lines?: string[];
  columns: SheetColumn[];
  rows: SheetRow[];
};

export type Workbook = {
  documentId: number;
  fileName: string;
  /** When it was uploaded (ISO), as stored. */
  uploadedAt: string | null;
  sheets: Sheet[];
};

/** The download's address: the web sends its sign-in cookie; the phone a short-lived key (`k`). */
export const workbookHref = (documentId: number, key?: string): string =>
  `/api/upload-workbook/${documentId}${key ? `?k=${encodeURIComponent(key)}` : ""}`;

/** The spreadsheet's file name: the upload's name without its ending, then "table.xlsx". Pure. */
export function workbookFileName(fileName: string): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^\w .()-]+/g, " ").replace(/\s+/g, " ").trim() || "upload"; // parse-only: file extension
  return `${base} table.xlsx`;
}

/** The rows sorted by one column, up or down; a cell with nothing stated always last. Pure. */
export function sortedSheetRows(rows: SheetRow[], col: number, up: boolean): SheetRow[] {
  return [...rows].sort((a, b) => {
    const x = a.cells[col]?.sort ?? null, y = b.cells[col]?.sort ?? null;
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-US", { numeric: true, sensitivity: "base" });
    return up ? d : -d;
  });
}

/** What a cell shows when held or hovered: its value, then the page it came from, then the words as the file wrote them. Pure. */
export function cellSource(cell: SheetCell, page: string | null | undefined): string {
  return [cell.text || "Not stated", page ? `Page ${page} of the file` : "", cell.raw && cell.raw !== cell.text ? `As written: ${cell.raw}` : ""].filter(Boolean).join("\n");
}
