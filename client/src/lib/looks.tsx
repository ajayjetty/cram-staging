/**
 * THE COLOUR MAP ON THE WEB (shared/looks.ts, L110): a document's chip and an action's button, by the typed look the server puts on
 * the card or the row. Each tint is a pair of shell.css tokens (light and dark), every pair at least WCAG AA (4.5:1) as text on
 * its surface and as a filled button with the shell's background as its text. Never from a label's words. Pure.
 */
import type { CSSProperties } from "react";
import { BarChart3, ClipboardList, FileText, Image, Mail, Table, type LucideIcon } from "lucide-react";
import { ACTION_LOOK, DOC_LOOK, type ActionLook, type DocLook, type Tint } from "@shared/looks";

/** A tint's surface and its ink (shell.css --tint-*), or the shell's own for neutral. */
function tintVars(t: Tint): { surface: string; ink: string } {
  return t === "neutral" ? { surface: "var(--shell-hover)", ink: "var(--shell-fg)" } : { surface: `var(--tint-${t})`, ink: `var(--tint-${t}-fg)` };
}

/** A card's or a panel row's button, by what it does: the first filled in its colour, the others outlined in it. */
/**
 * ONE BUTTON SCALE (screen-rules M12, the owner 11-04: "huge buttons", every one sized by hand): one size, small; four kinds.
 * primary: the one main action of a screen. secondary: an action beside it. chip: a question or a choice. quiet: a text link.
 */
export type BtnKind = "primary" | "secondary" | "chip" | "quiet";
const BTN_SIZE = "px-3 py-1 text-[12.5px] leading-5 transition disabled:opacity-40";
export function btn(kind: BtnKind): { className: string; style: CSSProperties } {
  if (kind === "primary") return { className: `rounded-lg font-medium ${BTN_SIZE}`, style: { background: "var(--shell-send)", color: "var(--shell-send-fg)" } };
  if (kind === "secondary") return { className: `rounded-lg border border-[var(--shell-line-strong)] hover:bg-[var(--shell-hover)] ${BTN_SIZE}`, style: {} };
  if (kind === "chip") return { className: `rounded-full border border-[var(--shell-line-strong)] hover:bg-[var(--shell-hover)] ${BTN_SIZE}`, style: {} };
  return { className: `opacity-75 hover:opacity-100 ${BTN_SIZE}`, style: {} };
}

/**
 * A QUESTION'S KIND BY ITS COLOUR (v6, the owner's yes to the mockup, 11-04), on the one button scale: instant solid green, fill-in dashed
 * green (he picks its values first), in-context tinted green (about what is open), search blue, reason violet.
 */
export type QuestionKind = "instant" | "fill" | "context" | "date" | "search" | "reason";
export function kindChip(kind: QuestionKind): { className: string; style: CSSProperties } {
  const base = `rounded-full border ${BTN_SIZE} hover:bg-[var(--shell-hover)]`;
  const green = "var(--tint-green-fg)";
  if (kind === "fill") return { className: `${base} border-dashed`, style: { borderColor: green } };
  if (kind === "context") return { className: base, style: { borderColor: green, background: "var(--tint-green)" } };
  if (kind === "search") return { className: base, style: { borderColor: "var(--tint-blue-fg)", color: "var(--tint-blue-fg)" } };
  if (kind === "reason") return { className: base, style: { borderColor: "var(--tint-violet-fg)", color: "var(--tint-violet-fg)" } };
  return { className: base, style: { borderColor: green } };
}

export function actionButton(look: ActionLook | null | undefined, primary: boolean): { className: string; style: CSSProperties } {
  const t = look ? ACTION_LOOK[look] : "neutral";
  const base = `rounded-lg font-medium ${BTN_SIZE}`;
  if (primary) {
    return t === "neutral"
      ? { className: base, style: { background: "var(--shell-send)", color: "var(--shell-send-fg)" } }
      : { className: `${base} hover:opacity-90`, style: { background: tintVars(t).ink, color: "var(--shell-bg)" } };
  }
  return t === "neutral"
    ? { className: `${base} border border-[var(--shell-line-strong)] font-normal opacity-80 hover:opacity-100`, style: {} }
    : { className: `${base} border font-normal hover:bg-[var(--shell-hover)]`, style: { borderColor: tintVars(t).ink, color: tintVars(t).ink } };
}

/** The shell's own icon for each of the map's icons (shared/looks.ts DOC_LOOK). */
const ICONS: Record<(typeof DOC_LOOK)[DocLook]["icon"], LucideIcon> = {
  "file-text": FileText, forms: ClipboardList, table: Table, photo: Image, "chart-bar": BarChart3, mail: Mail,
};

/** A document's chip: its icon on its colour (DOC_LOOK). */
export function DocChip({ look, size = 36 }: { look: DocLook; size?: number }) {
  const { tint, icon } = DOC_LOOK[look];
  const v = tintVars(tint);
  const Glyph = ICONS[icon];
  return (
    <span className="flex shrink-0 items-center justify-center rounded-lg" style={{ width: size, height: size, background: v.surface }} aria-hidden="true">
      <Glyph style={{ color: v.ink, width: Math.round(size * 0.5), height: Math.round(size * 0.5) }} strokeWidth={1.8} />
    </span>
  );
}

/** A typed look read off a card that crossed the network: one of ours, or none. */
export const docLookOf = (v: unknown): DocLook | null => (typeof v === "string" && Object.hasOwn(DOC_LOOK, v) ? (v as DocLook) : null);
export const actionLookOf = (v: unknown): ActionLook | null => (typeof v === "string" && Object.hasOwn(ACTION_LOOK, v) ? (v as ActionLook) : null);
