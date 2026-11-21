import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useState } from "react";
import {
  AlertCircle, CalendarDays, FileText, MousePointerClick, Tag, X, Pencil,
} from "lucide-react";
import type { MicrositeDetails } from "../../../server/micrositeDetails";
// Reused, not reimplemented: the collapsed-group summaries must read a date exactly the
// way the published page does. That module is pure (no node imports), so it bundles fine.
import { formatDateRange, formatTimeRange } from "../../../server/micrositeDetails";

/**
 * The SHARED vocabulary for editing a landing page's hard facts.
 *
 * Two surfaces edit the same `details` record, the full editor on the Microsites tab
 * and the quick inline pickers in assistant chat, so the option sets and the pickers
 * themselves live HERE and are imported by both. If [Book now] is an option in one
 * place it is the same option, with the same value, in the other.
 *
 * Design rule from the founder: **choosable, not typed.** Every field leads with taps.
 * Typing is always possible (the "Custom…" escape hatch) and never required.
 *
 * And the rule that governs the whole feature: an empty field means the page says
 * NOTHING about it. So clearing must be as easy as setting, tapping a selected chip
 * a second time clears it, and every field advertises that.
 */

// ── form state ──────────────────────────────────────────────────────────────────

/** The page's key figures and its tables (lists) are not form fields: they are said in chat, and this form never sends them. */
export type DetailKey = Exclude<keyof MicrositeDetails, "keyFacts" | "tables">;

/** Every field is a string in form state, that's what inputs and chips both speak,
 *  and "" unambiguously means "not stated". */
export type FormState = Record<DetailKey, string>;

/** The price chip that marks the page free (it sets the typed free flag). */
export const FREE_CHIP = "Free";

export const EMPTY_FORM: FormState = {
  price: "", priceUnit: "", free: "", startDate: "", endDate: "", startTime: "", endTime: "",
  location: "", capacity: "", ctaLabel: "", ctaType: "", ctaHref: "", terms: "", notes: "",
};

export const DETAIL_KEYS = Object.keys(EMPTY_FORM) as DetailKey[];

/** Server record → form strings. null/undefined both become "" ("not stated"). */
export function toForm(details: MicrositeDetails | null | undefined, /** The page's own "priceFree" column. */ priceFree?: boolean | null): FormState {
  const d = { ...(details ?? {}), free: priceFree === true ? true : null };
  const out = { ...EMPTY_FORM };
  for (const k of DETAIL_KEYS) {
    const v = (d as Record<string, unknown>)[k];
    out[k] = v == null ? "" : String(v);
  }
  return out;
}

/**
 * Form strings → the patch `microsites.updateDetails` expects.
 *
 * Only CHANGED keys are included, and a cleared field goes as `null`, the contract's
 * way of saying "remove this, stop mentioning it". Untouched keys are omitted so an
 * edit made in chat to a different field isn't clobbered by a save from the editor.
 */
/** The single coercion rule, so the editor and the chat pickers can't disagree.
 *  Blank -> `null`, which the contract reads as "clear this, stop mentioning it". */
function coerceField(key: DetailKey, value: string): unknown {
  const raw = value.trim();
  if (!raw) return null;
  // The free flag is typed: "true" on the form is the flag, anything else clears it.
  if (key === "free") return raw === "true" ? true : null;
  if (key === "capacity") {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  }
  return raw;
}

export function toPatch(next: FormState, base: FormState): Partial<MicrositeDetails> {
  const patch: Record<string, unknown> = {};
  for (const k of DETAIL_KEYS) {
    if (next[k].trim() === base[k].trim()) continue;
    patch[k] = coerceField(k, next[k]);
  }
  return patch as Partial<MicrositeDetails>;
}

export function isDirty(next: FormState, base: FormState): boolean {
  return DETAIL_KEYS.some((k) => next[k].trim() !== base[k].trim());
}

export function countStated(form: FormState): number {
  return DETAIL_KEYS.filter((k) => form[k].trim()).length;
}

/** Client mirror of the server's http(s)-only rule, so a bad link is caught before it
 *  silently drops on save and the owner believes it worked. */
export function badHref(form: FormState): boolean {
  if (form.ctaType !== "link") return false;
  const s = form.ctaHref.trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol !== "http:" && u.protocol !== "https:";
  } catch {
    return true;
  }
}

/** A backwards range gets dropped server-side, warn rather than lose it quietly. */
export function badRange(form: FormState): boolean {
  return !!form.startDate && !!form.endDate && form.endDate < form.startDate;
}

// ── option sets (the single source of truth for BOTH surfaces) ──────────────────

export type ChipOption = { value: string; label: string };

function localIso(d: Date): string {
  // Local components, NOT toISOString(), that shifts to UTC and can land "Today" on
  // yesterday's date for anyone west of Greenwich.
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Quick date chips, resolved to real ISO dates relative to `from`. */
export function dateChipOptions(from: Date = new Date()): ChipOption[] {
  const add = (n: number) => { const d = new Date(from); d.setDate(d.getDate() + n); return d; };
  const toSaturday = (6 - from.getDay() + 7) % 7;
  const opts: ChipOption[] = [
    { value: localIso(from), label: "Today" },
    { value: localIso(add(1)), label: "Tomorrow" },
    { value: localIso(add(toSaturday)), label: "This Saturday" },
    { value: localIso(add(7)), label: "Next week" },
  ];
  // On a Saturday "This Saturday" collapses onto "Today", don't show the same date twice.
  return opts.filter((o, i) => opts.findIndex((x) => x.value === o.value) === i);
}

export const ALL_DAY = "All day";

export const TIME_CHIPS: ChipOption[] = [
  { value: "9am", label: "9am" },
  { value: "10am", label: "10am" },
  { value: "12pm", label: "12pm" },
  { value: "2pm", label: "2pm" },
  { value: "6pm", label: "6pm" },
];

export const START_TIME_CHIPS: ChipOption[] = [...TIME_CHIPS, { value: ALL_DAY, label: ALL_DAY }];

/**
 * The product operates in the US only, so every price chip is in dollars.
 *
 * Multi-currency is DEFERRED, not merely unimplemented, when Cram starts serving
 * businesses outside the US this needs a real decision (inferred from the address?
 * chosen at onboarding? per-page?), not a quiet flip of a constant. Keep it a literal
 * until then. The server renders the same symbol; see server/micrositeDetails.ts.
 */
const CURRENCY = "$";

/** Round numbers only, an owner whose price is 149 types it, everyone else taps. */
export const PRICE_LADDER = [25, 50, 75, 100, 150, 200];

export function priceChipOptions(): ChipOption[] {
  return [
    { value: FREE_CHIP, label: "Free" },
    ...PRICE_LADDER.map((n) => ({ value: `${CURRENCY}${n}`, label: `${CURRENCY}${n}` })),
  ];
}

/**
 * The ladder, with the owner's already-saved price pinned to the FRONT when it isn't a
 * round number, so the current value is always visible as a chip rather than hiding in
 * the text box. Built from the SAVED price, not the live one, so the row doesn't
 * reshuffle on every keystroke while someone types.
 */
export function priceOptionsFor(savedPrice?: string | null): ChipOption[] {
  const ladder = priceChipOptions();
  const saved = (savedPrice ?? "").trim();
  if (!saved || ladder.some((o) => o.value === saved)) return ladder;
  return [{ value: saved, label: saved }, ...ladder];
}

export const PRICE_UNIT_CHIPS: ChipOption[] = [
  { value: "per session", label: "per session" },
  { value: "per person", label: "per person" },
  { value: "total", label: "total" },
  { value: "per month", label: "per month" },
];

export const CAPACITY_CHIPS: ChipOption[] = [
  { value: "10", label: "10" },
  { value: "25", label: "25" },
  { value: "50", label: "50" },
  { value: "100", label: "100" },
];

export const CTA_LABEL_CHIPS: ChipOption[] = [
  { value: "Book now", label: "Book now" },
  { value: "Reserve a spot", label: "Reserve a spot" },
  { value: "Claim offer", label: "Claim offer" },
  { value: "Get in touch", label: "Get in touch" },
  { value: "Call us", label: "Call us" },
];

export const CTA_TYPE_OPTIONS: ChipOption[] = [
  { value: "form", label: "Form" },
  { value: "call", label: "Call" },
  { value: "link", label: "Link" },
];

// ── chip primitives ─────────────────────────────────────────────────────────────

export function Chip({ selected, onClick, children, tone = "default", title }: {
  selected?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  tone?: "default" | "action";
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={tone === "action" ? undefined : !!selected}
      className={cn(
        // 40px on phones / 36px from `sm` up. Compactness is the accordion's job, it must
        // never come out of the touch target, which is what made these hard to tap.
        "h-10 sm:h-9 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors",
        // shrink-0 + nowrap: without these a chip compresses to fit the row and clips its
        // own label ("Next w…"). They force the row to WRAP instead, which is what we want.
        "shrink-0 whitespace-nowrap",
        selected
          // Filled, not tinted, selection has to be unmistakable at a glance.
          ? "bg-primary text-primary-foreground border-primary shadow-sm"
          : tone === "action"
            // The typing escape hatch reads as a control, not decoration.
            ? "border-dashed border-primary/45 bg-primary/5 text-primary hover:bg-primary/10 hover:border-primary/70"
            // A real surface + full-strength border. Dark-on-dark with a hairline border
            // read as disabled.
            : "bg-muted/70 border-border text-foreground hover:bg-muted hover:border-primary/60",
      )}
    >
      {children}
      {selected && tone !== "action" && <X className="w-3 h-3 opacity-80" />}
    </button>
  );
}

/**
 * One labelled control. The label sits in a narrow left column rather than on its own
 * line above, which is what keeps a group of five fields inside one screen instead of
 * three. Below `sm` it drops back above the control, where there isn't width for both.
 */
export function FieldRow({ label, unset, children }: {
  label: string; unset?: boolean; children: React.ReactNode;
}) {
  return (
    <div className="sm:flex sm:items-start sm:gap-3">
      <span className="text-[11px] font-medium text-muted-foreground block sm:w-[5.5rem] sm:shrink-0 sm:pt-3 mb-1 sm:mb-0">
        {label}
        {/* Matches the wording the collapsed group summaries use, "off" read like a
            feature had been switched off rather than a value simply never given. */}
        {unset && <span className="text-muted-foreground/60 font-normal"> · not set</span>}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * A row of choices with a typing escape hatch.
 *
 * Tapping a selected chip CLEARS the field, that's how an owner makes the page go
 * quiet about something again. That's stated once at the top of the panel rather than
 * repeated under all thirteen fields, which was most of the panel's height.
 */
export function ChipField({
  label, options, value, onChange,
  customLabel = "Custom…", customPlaceholder, customType = "text",
  alwaysCustom = false, clearChip, invalid, hint,
}: {
  label: string;
  options: ChipOption[];
  value: string;
  onChange: (v: string) => void;
  customLabel?: string;
  customPlaceholder?: string;
  customType?: string;
  /** Keep the text field permanently visible (prices are too business-specific to chip). */
  alwaysCustom?: boolean;
  /** An explicit "none of these / no limit" chip that clears the field. */
  clearChip?: string;
  invalid?: boolean;
  hint?: string;
}) {
  const matched = options.some((o) => o.value === value);
  const isCustomValue = !!value && !matched;
  const [customOpen, setCustomOpen] = useState(false);
  const showCustom = alwaysCustom || customOpen || isCustomValue;

  const pick = (v: string) => {
    // Second tap on the selected chip clears it → the page stops mentioning this.
    onChange(value === v ? "" : v);
    if (!alwaysCustom) setCustomOpen(false);
  };

  return (
    <FieldRow label={label} unset={!value}>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Chip key={o.value} selected={value === o.value} onClick={() => pick(o.value)}>
            {o.label}
          </Chip>
        ))}
        {clearChip && (
          <Chip tone="action" onClick={() => { onChange(""); setCustomOpen(false); }} title="Clears this field">
            {clearChip}
          </Chip>
        )}
        {!alwaysCustom && (
          <Chip
            tone={isCustomValue ? "default" : "action"}
            selected={isCustomValue}
            onClick={() => { if (isCustomValue) { onChange(""); setCustomOpen(false); } else setCustomOpen((o) => !o); }}
          >
            <Pencil className="w-3.5 h-3.5" /> {isCustomValue ? value : customLabel}
          </Chip>
        )}
      </div>
      {showCustom && (
        <Input
          type={customType}
          value={value}
          placeholder={customPlaceholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn("h-10 sm:h-9 mt-2", invalid && "border-red-500/60")}
        />
      )}
      {hint && <p className="text-[10px] text-muted-foreground/80 mt-1">{hint}</p>}
    </FieldRow>
  );
}

/** Segmented control, for a small, fixed, mutually exclusive set. */
export function SegmentedField({ label, options, value, onChange, clearLabel = "Not set" }: {
  label: string;
  options: ChipOption[];
  value: string;
  onChange: (v: string) => void;
  clearLabel?: string;
}) {
  return (
    <FieldRow label={label} unset={!value}>
      <div className="flex rounded-lg border border-border p-0.5 gap-0.5">
        <button
          type="button"
          onClick={() => onChange("")}
          className={cn(
            "flex-1 h-9 sm:h-8 rounded-md text-xs font-medium transition-colors",
            !value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {clearLabel}
        </button>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              "flex-1 h-9 sm:h-8 rounded-md text-xs font-medium transition-colors",
              value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </FieldRow>
  );
}

/** Date: quick chips + a real picker. Both write the same ISO string. */
export function DateField({ label, value, onChange, invalid }: {
  label: string; value: string; onChange: (v: string) => void; invalid?: boolean;
}) {
  const opts = dateChipOptions();
  return (
    <FieldRow label={label} unset={!value}>
      <div className="flex flex-wrap gap-1.5">
        {opts.map((o) => (
          <Chip key={o.value} selected={value === o.value} onClick={() => onChange(value === o.value ? "" : o.value)}>
            {o.label}
          </Chip>
        ))}
        {/* The picker sits inline with the chips rather than on its own row below. */}
        <Input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn("h-10 sm:h-9 w-[9.5rem]", invalid && "border-red-500/60")}
        />
      </div>
    </FieldRow>
  );
}

/** Location: blank genuinely MEANS "our usual address", so that reads as a real choice
 *  here rather than as an omission, this is the one field where empty is affirmative. */
export function LocationField({ value, onChange, businessAddress }: {
  value: string; onChange: (v: string) => void; businessAddress?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const elsewhere = !!value;
  return (
    <FieldRow label="Location">
      <div className="flex flex-wrap gap-1.5">
        <Chip selected={!elsewhere} onClick={() => { onChange(""); setOpen(false); }}>Our usual address</Chip>
        <Chip tone="action" selected={elsewhere} onClick={() => { if (elsewhere) { onChange(""); setOpen(false); } else setOpen(true); }}>
          <Pencil className="w-3 h-3" /> Somewhere else…
        </Chip>
      </div>
      {(open || elsewhere) && (
        <Input className="h-10 sm:h-9 mt-2" placeholder="Where is it?" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {!elsewhere && businessAddress && (
        <p className="text-[10px] text-muted-foreground/70 mt-1 truncate">Your page uses {businessAddress}.</p>
      )}
    </FieldRow>
  );
}

// ── palette ─────────────────────────────────────────────────────────────────────

/**
 * Accent presets for a single page.
 *
 * This exists because the founder asked whether saving should re-run the generator for a
 * fresh look, and answered himself that it wouldn't be cost-effective. He's right, and
 * there's a stronger reason: an LLM call on every save is another chance to fabricate a
 * detail. Swapping two hex values is instant, free, and cannot invent anything, so a
 * page can be made to feel different without the copy being touched at all.
 *
 * The definitions are the SERVER'S, re-exported here, never re-declared. The renderer
 * resolves `--accent`/`--accent2` from the same array, so a swatch in this picker is
 * guaranteed to be the colour the published page actually uses.
 */
export { PALETTES, BRAND_PALETTE_KEY, type Palette } from "../../../server/micrositePalettes";

import { PALETTES as PALETTE_LIST, BRAND_PALETTE_KEY as BRAND_KEY } from "../../../server/micrositePalettes";
import type { Palette as PaletteType } from "../../../server/micrositePalettes";

/** The preset for a key, or null for "brand" / anything unrecognised, both of which mean
 *  "inherit the business's own colours". */
export function paletteByKey(key?: string | null): PaletteType | null {
  return PALETTE_LIST.find((p) => p.key === key) ?? null;
}

/** Display name for a stored key, including the brand default. */
export function paletteLabel(key?: string | null): string {
  return paletteByKey(key)?.label ?? "Your brand colours";
}

/**
 * Swatch row. `BRAND_PALETTE_KEY` is the default and a REAL choice, the business's own
 * colours, so it gets its own selectable swatch rather than being the state you're left
 * in when you haven't picked.
 */
export function PaletteField({ value, onChange, brandPrimary, brandSecondary, disabled, note }: {
  value: string | null;
  onChange: (key: string) => void;
  brandPrimary?: string | null;
  brandSecondary?: string | null;
  disabled?: boolean;
  note?: string;
}) {
  const swatch = (primary: string, secondary: string) => (
    <span
      className="w-4 h-4 rounded-full border border-white/30 shrink-0"
      style={{ background: `linear-gradient(135deg, ${primary} 0 50%, ${secondary} 50% 100%)` }}
    />
  );
  // Anything unrecognised resolves to brand, mirroring the server's `normalizePaletteKey`,
  // so a stale key can never leave the row with nothing selected.
  const current = paletteByKey(value) ? value : BRAND_KEY;

  return (
    <div className={cn("space-y-2", disabled && "opacity-60")}>
      <div className="flex flex-wrap gap-1.5">
        <Chip selected={current === BRAND_KEY} onClick={() => !disabled && onChange(BRAND_KEY)}>
          {swatch(brandPrimary || "#4f46e5", brandSecondary || "#7c3aed")}
          Your brand
        </Chip>
        {PALETTE_LIST.map((p) => (
          // No second-tap-to-clear here: unlike a fact, a page always HAS a palette. The
          // way back is picking "Your brand", which is explicit rather than an absence.
          <Chip key={p.key} selected={current === p.key} onClick={() => !disabled && onChange(p.key)}>
            {swatch(p.primary, p.secondary)}
            {p.label}
          </Chip>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground/80">
        {note ?? "Changes the page's accent colours only, the words stay exactly as they are."}
      </p>
    </div>
  );
}

// ── grouped field sets, the editor renders all of them, chat renders one ────────

export type FieldGroupKey = "when" | "what" | "action" | "fineprint";

export const FIELD_GROUPS: Array<{
  key: FieldGroupKey; title: string; hint: string; icon: typeof Tag; keys: DetailKey[];
}> = [
  { key: "when", title: "When", icon: CalendarDays, hint: "Only if this runs on set dates or times.", keys: ["startDate", "endDate", "startTime", "endTime"] },
  { key: "what", title: "What", icon: Tag, hint: "Price, how many you can take, and where, only if you've decided.", keys: ["price", "priceUnit", "capacity", "location"] },
  { key: "action", title: "Action", icon: MousePointerClick, hint: "What the button does.", keys: ["ctaLabel", "ctaType", "ctaHref"] },
  { key: "fineprint", title: "Fine print", icon: FileText, hint: "Printed word for word. Nothing is added to it.", keys: ["terms", "notes"] },
];

/**
 * A one-line précis of what a collapsed group currently states.
 *
 * This is what makes collapsing safe: the owner can see everything their page asserts
 * without opening anything, so "closed" never hides a fact from them. Returns null when
 * the group states nothing, the caller renders that as "not mentioned", which is the
 * honest reading of an empty group rather than an empty string.
 */
export function summarizeGroup(group: FieldGroupKey, form: FormState): string | null {
  const v = (k: DetailKey) => form[k].trim();
  const parts: string[] = [];

  if (group === "when") {
    const dates = formatDateRange(v("startDate") || null, v("endDate") || null);
    if (dates) parts.push(dates);
    // "All day" is a start-time value, not a range, so it reads on its own.
    const times = v("startTime") === ALL_DAY ? ALL_DAY : formatTimeRange(v("startTime") || null, v("endTime") || null);
    if (times) parts.push(times);
  } else if (group === "what") {
    if (v("price")) parts.push([v("price"), v("priceUnit")].filter(Boolean).join(" "));
    if (v("capacity")) parts.push(`${v("capacity")} spots`);
    if (v("location")) parts.push(v("location"));
  } else if (group === "action") {
    const typeLabel = CTA_TYPE_OPTIONS.find((o) => o.value === v("ctaType"))?.label;
    if (v("ctaLabel")) parts.push(v("ctaLabel"));
    if (typeLabel) parts.push(parts.length ? `via ${typeLabel.toLowerCase()}` : typeLabel);
  } else {
    if (v("terms")) parts.push("Terms");
    if (v("notes")) parts.push("Notes");
  }

  if (!parts.length) return null;
  return parts.join(group === "when" ? ", " : " · ");
}

/**
 * One group of pickers. Used whole (×4) by the full editor and singly by the chat
 * surface's quick pickers, so the two can never drift apart.
 */
export function MicrositeFieldGroup({ group, form, onChange, businessAddress, savedPrice }: {
  group: FieldGroupKey;
  form: FormState;
  onChange: (key: DetailKey, value: string) => void;
  businessAddress?: string | null;
  /** The price as last saved, so an off-ladder value keeps its own chip. */
  savedPrice?: string | null;
}) {
  const hrefInvalid = badHref(form);
  const rangeInvalid = badRange(form);

  if (group === "when") {
    return (
      <div className="space-y-2.5">
        <DateField label="Start date" value={form.startDate} onChange={(v) => onChange("startDate", v)} />
        <DateField label="End date (only for a range)" value={form.endDate} onChange={(v) => onChange("endDate", v)} invalid={rangeInvalid} />
        {rangeInvalid && (
          <p className="text-[11px] text-amber-500 flex items-center gap-1">
            <AlertCircle className="w-3 h-3 shrink-0" /> The end date is before the start date, the range won't be shown until that's fixed.
          </p>
        )}
        <ChipField
          label="Start time" options={START_TIME_CHIPS} value={form.startTime}
          onChange={(v) => {
            onChange("startTime", v);
            if (v === ALL_DAY) onChange("endTime", ""); // "All day" and an end time contradict each other
          }}
          customPlaceholder="e.g. 7:30pm"
        />
        {form.startTime !== ALL_DAY && (
          <ChipField label="End time" options={TIME_CHIPS} value={form.endTime} onChange={(v) => onChange("endTime", v)} customPlaceholder="e.g. 8:30pm" />
        )}
      </div>
    );
  }

  if (group === "what") {
    return (
      <div className="space-y-2.5">
        <ChipField
          label="Price"
          options={priceOptionsFor(savedPrice ?? form.price)}
          value={form.price}
          onChange={(v) => {
            onChange("price", v);
            // The "Free" chip sets the page's typed free flag; any other price clears it.
            onChange("free", v === FREE_CHIP ? "true" : "");
            // "Free" and a per-unit price contradict each other.
            if (v === FREE_CHIP || !v) onChange("priceUnit", "");
          }}
          alwaysCustom
          customPlaceholder="e.g. $149, or from $80"
          hint="Tap a price or type your own, your page prints it word for word."
        />
        {form.price && form.free !== "true" && (
          <ChipField label="Price covers" options={PRICE_UNIT_CHIPS} value={form.priceUnit} onChange={(v) => onChange("priceUnit", v)} customPlaceholder="e.g. per treatment" />
        )}
        <ChipField
          label="Capacity" options={CAPACITY_CHIPS} value={form.capacity} onChange={(v) => onChange("capacity", v)}
          clearChip="No limit" customType="number" customPlaceholder="e.g. 30"
        />
        <LocationField value={form.location} onChange={(v) => onChange("location", v)} businessAddress={businessAddress} />
      </div>
    );
  }

  if (group === "action") {
    return (
      <div className="space-y-2.5">
        <ChipField label="Button label" options={CTA_LABEL_CHIPS} value={form.ctaLabel} onChange={(v) => onChange("ctaLabel", v)} customPlaceholder="Your own wording" />
        <SegmentedField label="What the button does" options={CTA_TYPE_OPTIONS} value={form.ctaType} onChange={(v) => onChange("ctaType", v)} />
        {form.ctaType === "link" && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Link address</span>
            <Input
              className={cn("h-9", hrefInvalid && "border-red-500/60")}
              placeholder="https://…"
              value={form.ctaHref}
              onChange={(e) => onChange("ctaHref", e.target.value)}
            />
            {hrefInvalid && (
              <p className="text-[11px] text-red-400 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" /> Needs to be a full web address starting with http:// or https://
              </p>
            )}
          </div>
        )}
        {!form.ctaType && <p className="text-[10px] text-muted-foreground/70">Not set, your page uses its normal contact button.</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">Terms</span>
          {!form.terms && <span className="text-[10px] text-muted-foreground/70">not mentioned</span>}
        </div>
        <Textarea rows={2} placeholder="Optional, e.g. New patients only" value={form.terms} onChange={(e) => onChange("terms", e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">Anything else that's true</span>
          {!form.notes && <span className="text-[10px] text-muted-foreground/70">not mentioned</span>}
        </div>
        <Textarea rows={2} placeholder="Optional, e.g. Parking is free out back" value={form.notes} onChange={(e) => onChange("notes", e.target.value)} />
      </div>
    </div>
  );
}
