/**
 * AN UPLOAD AS A WORKBOOK IN THE RIGHT PANEL (phase 9 of the upload plan; the owner, 10-22: "Claude displays such a beautiful
 * Excel on the side and it lets you browse. Can we retain that exact kind of thing.").
 *
 * What one upload saved, read from its stored rows (deliverables.uploadWorkbook, server uploadWorkbook.ts), as a spreadsheet
 * beside the chat: the tabs Summary, Listings (one row per space) and Properties (one row per building); the heading row and
 * the first column frozen; every column sorted by a tap on its heading; scrolled both ways; figures with their units. A cell
 * says its value; hovered, or tapped (into the line above the grid, as a spreadsheet's formula bar), it says the page of the
 * file it came from and the words as the file wrote them. Download as xlsx saves the same sheets. Only the rows in view are
 * drawn, so a report of thousands of spaces scrolls as one of ten. The phone's twin: CramMobile WorkbookSheet.tsx.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { cellSource, sortedSheetRows, workbookHref, type Sheet, type SheetRow } from "@shared/workbook";
import { NotRead } from "./NotRead";

export const WORKBOOK_PANEL = "workbook";

/** The panel that opens one upload's workbook. Pure. */
export function workbookPanel(documentId: number, fileName: string): PanelContent {
  return { key: `${WORKBOOK_PANEL}:${documentId}`, title: fileName, kind: "workbook", workbook: { documentId, fileName } };
}

/** One row's height, in pixels: every row is drawn at it, so the rows in view are known from the scroll alone. */
const ROW = 30;
/** Rows drawn above and below the view, so a quick scroll never shows a blank. */
const OVER = 12;
/** The row-number gutter's width. */
const GUTTER = 44;

/** A column's width from its heading and its longest cells (the first 400 rows), in pixels. Pure. */
function widthsOf(sheet: Sheet): number[] {
  return sheet.columns.map((c, j) => {
    const longest = Math.max(c.label.length + 2, ...sheet.rows.slice(0, 400).map((r) => (r.cells[j]?.text ?? "").length));
    return Math.min(300, Math.max(72, Math.round(longest * 7.1 + 20)));
  });
}

export function WorkbookView({ documentId }: { documentId: number }) {
  const q = trpc.deliverables.uploadWorkbook.useQuery({ documentId }, { refetchOnWindowFocus: false, staleTime: 30_000 });
  const [tab, setTab] = useState<Sheet["name"]>("Listings");
  if (q.isLoading) return <div className="py-16 text-center text-[13px] opacity-40">Getting the table…</div>;
  if (q.isError || !q.data) return <div className="p-4"><NotRead center what="This table" /></div>;
  const wb = q.data;
  const sheet = wb.sheets.find((s) => s.name === tab) ?? wb.sheets[0];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--shell-line)] px-3 py-2">
        <div className="flex min-w-0 gap-1 overflow-x-auto" role="tablist" aria-label="Sheets">
          {wb.sheets.map((s) => (
            <button
              key={s.name}
              role="tab"
              aria-selected={s.name === sheet.name}
              onClick={() => setTab(s.name)}
              className={`shrink-0 rounded-md px-2.5 py-1 text-[12.5px] transition ${s.name === sheet.name ? "bg-[var(--shell-hover)] font-medium" : "opacity-60 hover:opacity-100"}`}
            >
              {s.name}
              {s.name !== "Summary" ? <span className="ml-1.5 opacity-50">{s.rows.length.toLocaleString("en-US")}</span> : null}
            </button>
          ))}
        </div>
        <a
          href={workbookHref(documentId)}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--shell-line-strong)] px-2.5 py-1 text-[12.5px] transition hover:bg-[var(--shell-hover)]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Download as xlsx</span>
          <span className="sm:hidden">xlsx</span>
        </a>
      </div>
      <SheetGrid key={sheet.name} sheet={sheet} />
    </div>
  );
}

function SheetGrid({ sheet }: { sheet: Sheet }) {
  const [sort, setSort] = useState<{ col: number; up: boolean } | null>(null);
  const [picked, setPicked] = useState<{ row: SheetRow; col: number } | null>(null);
  const rows = useMemo(() => (sort ? sortedSheetRows(sheet.rows, sort.col, sort.up) : sheet.rows), [sheet, sort]);
  const widths = useMemo(() => widthsOf(sheet), [sheet]);
  const total = GUTTER + widths.reduce((a, b) => a + b, 0);
  const box = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(view.top / ROW) - OVER);
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + OVER);
  const shown = rows.slice(first, last);
  const by = (col: number) => setSort((s) => (s?.col === col ? { col, up: !s.up } : { col, up: true }));
  const pickedCell = picked ? picked.row.cells[picked.col] : null;
  const sticky = (j: number) => (j === 0 ? { position: "sticky" as const, left: GUTTER, zIndex: 1 } : undefined);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {sheet.lines?.length ? (
        <div className="border-b border-[var(--shell-line)] px-3 py-2">
          {sheet.lines.map((l, i) => <p key={i} className={i === 0 ? "text-[13px] font-medium" : "mt-0.5 text-[12px] opacity-60"}>{l}</p>)}
        </div>
      ) : null}
      {/* THE LINE ABOVE THE GRID, AS A SPREADSHEET'S: the cell tapped, its heading, its value, its page and its words as written. */}
      <div className="flex min-h-[34px] items-center gap-2 border-b border-[var(--shell-line)] px-3 py-1.5 text-[12.5px]" aria-live="polite">
        {picked && pickedCell ? (
          <>
            <span className="shrink-0 opacity-50">{sheet.columns[picked.col]?.label}</span>
            <span className="min-w-0 flex-1 truncate">{cellSource(pickedCell, picked.row.page).split("\n").join(" · ")}</span>
          </>
        ) : (
          <span className="opacity-45">{rows.length ? "Tap a cell to see the page it came from. Tap a heading to sort." : "Nothing on this sheet."}</span>
        )}
      </div>
      <div ref={box} onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })} className="min-h-0 flex-1 overflow-auto">
        <table className="border-separate border-spacing-0 text-[12.5px]" style={{ tableLayout: "fixed", width: total }}>
          <colgroup>
            <col style={{ width: GUTTER }} />
            {widths.map((w, j) => <col key={j} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-[3] border-b border-r border-[var(--shell-line)] bg-[var(--shell-panel)]" style={{ height: ROW }} />
              {sheet.columns.map((c, j) => (
                <th
                  key={j}
                  className={`sticky top-0 z-[2] whitespace-nowrap border-b border-r border-[var(--shell-line)] bg-[var(--shell-panel)] px-2 font-medium ${c.figure ? "text-right" : "text-left"}`}
                  style={{ height: ROW, ...(j === 0 ? { left: GUTTER, zIndex: 3 } : {}) }}
                >
                  <button onClick={() => by(j)} className="max-w-full truncate opacity-75 underline-offset-2 hover:underline hover:opacity-100" title={`Sort by ${c.label.toLowerCase()}`}>
                    {c.label}{sort?.col === j ? (sort.up ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {first > 0 ? <tr style={{ height: first * ROW }} aria-hidden="true"><td colSpan={sheet.columns.length + 1} /></tr> : null}
            {shown.map((r, k) => {
              const at = first + k;
              return (
                <tr key={at} style={{ height: ROW }}>
                  <td className="sticky left-0 z-[1] border-b border-r border-[var(--shell-line)] bg-[var(--shell-panel)] px-1.5 text-right text-[11px] opacity-45">{at + 1}</td>
                  {r.cells.map((c, j) => {
                    const on = picked?.row === r && picked.col === j;
                    return (
                      <td
                        key={j}
                        title={cellSource(c, r.page)}
                        onClick={() => setPicked({ row: r, col: j })}
                        className={`cursor-default truncate whitespace-nowrap border-b border-r border-[var(--shell-line)] px-2 ${sheet.columns[j]?.figure ? "text-right tabular-nums" : ""} ${j === 0 ? "bg-[var(--shell-panel)]" : ""} ${on ? "outline outline-2 -outline-offset-2 outline-[var(--shell-send)]" : ""}`}
                        style={sticky(j)}
                      >
                        {c.text}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {last < rows.length ? <tr style={{ height: (rows.length - last) * ROW }} aria-hidden="true"><td colSpan={sheet.columns.length + 1} /></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
