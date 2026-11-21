/**
 * A READY DOCUMENT'S LINKS IN THE LIBRARY'S PANEL (the tester's retest, 10-12, T1: the panel said "filed and openable"
 * and had nothing to open). The same four the chat's card carries (server/verticals/realestate/filedPaper.ts).
 */
import type { PanelContent } from "./Panel";

/** The papers kept as Word files, as the server serves them (server/verticals/realestate/public.ts WORD_KINDS). */
const WORD_KINDS = new Set(["loi", "addendum", "form"]);

/** A ready document's links: Open (the PDF, which the panel shows), Download PDF, Word when it is one, View deal. Pure. */
export function readyLinks(item: Record<string, unknown>): NonNullable<PanelContent["links"]> {
  const pdf = String(item.pdfUrl ?? "");
  const dealId = Number(item.dealId);
  return [
    { label: "Open", url: pdf, primary: true },
    { label: "Download PDF", url: `${pdf}?download=1` },
    ...(WORD_KINDS.has(String(item.kind ?? "")) && item.shareUrl ? [{ label: "Word (.docx)", url: `${String(item.shareUrl)}.docx` }] : []),
    ...(Number.isInteger(dealId) && dealId > 0 ? [{ label: "View deal", link: `/deals/${dealId}` }] : []),
  ];
}

