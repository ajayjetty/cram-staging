import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { AlertTriangle, Check, ChevronRight, Copy, ExternalLink, Info, ListChecks } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { AdHandoffPlan, HandoffField, HandoffSection } from "../../../server/adHandoffTypes";

/**
 * The launch checklist, as something you can actually WORK from.
 *
 * It used to be `<pre>{handoff.text}</pre>`, the right facts, fixed-width, dot leaders,
 * and completely useless in practice. The founder's verdict was blunt and correct. The
 * job this screen is doing is *data entry into someone else's console*: the owner has
 * Ads Manager in one window and this in the other, and they are transcribing one field
 * at a time. A wall of text fails that job three ways, you can't copy one value out of
 * it, you can't see where Meta ends and Google begins, and the moment you tab away you
 * have lost your place.
 *
 * So: one card per console, one copy button per field, and a checkbox per field whose
 * state survives the tab-away (that last one matters more than it sounds, losing your
 * place in a 40-field transcription is what makes people abandon it half-done).
 *
 * ── Why it's collapsed by default ──────────────────────────────────────────────
 * The structured version was right and still failed a second way: 48 fields, each with
 * a permanent hint paragraph, is four screens of scrolling before you reach the first
 * thing you actually have to type. Nothing here got deleted to fix that, it got put
 * behind a disclosure. Each console is one summary row until you open it, hints live
 * behind a (i), and a field whose value is short (`Auction`, `$12.50 / day`) renders on
 * ONE line instead of four. The exception is `field.warn`: a warning you have to open
 * something to see is a warning that doesn't work, so those stay expanded, always.
 *
 * The structure comes from `server/adHandoffTypes.ts`; the same builder serialises it to
 * the clipboard text, so what's on screen and what "Copy checklist" produces cannot
 * disagree. Until that builder ships, `plan` is undefined and we fall back to the old
 * `<pre>` rather than showing the owner nothing.
 */

/** Progress is per plan AND per section, so regenerating one console doesn't wipe the other. */
const storeKey = (strategyId: string | number, sectionKey: string) =>
  `cram:adHandoff:${strategyId}:${sectionKey}`;

/** Field identity for tick-off. Index included so two identically-labelled fields differ. */
const fieldId = (i: number, label: string) => `${i}·${label}`;

const PREREQ_KEY = "prerequisites";

/**
 * Above this, a value gets its own line under the label; below it, label and value share
 * a row. Tuned against a real plan, `Min 25, Max 64` and `Auction` go inline, an ad's
 * primary text does not.
 */
const INLINE_VALUE_MAX = 44;

function readTicks(strategyId: string | number, sectionKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storeKey(strategyId, sectionKey));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((x: unknown): x is string => typeof x === "string") : [];
  } catch {
    return []; // private mode / quota / corrupt entry, progress is a nicety, never a blocker
  }
}

/**
 * Copy one value. Tiny, but it's the single biggest win on this screen: the alternative
 * is selecting text out of a paragraph with a thumb.
 */
function CopyButton({ text, what, className }: { text: string; what: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title={`Copy ${what}`}
      aria-label={`Copy ${what}`}
      onClick={() => {
        navigator.clipboard.writeText(text);
        setDone(true);
        window.setTimeout(() => setDone(false), 1400);
      }}
      className={cn(
        // ≥28px hit area, this gets tapped on a phone next to a laptop.
        "shrink-0 inline-flex items-center justify-center h-7 w-7 rounded-md border border-border",
        "text-muted-foreground transition hover:text-foreground hover:border-primary/40",
        className,
      )}
    >
      {done ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

function ProgressPips({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done >= total;
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {/* The bar is decoration for the number; at 375px that decoration is what forces
          "Meta Ads Manager" onto two lines, so the number goes it alone. */}
      <div className="hidden sm:block h-1.5 w-10 rounded-full bg-border overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all", complete ? "bg-emerald-500" : "bg-primary")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={cn("text-[11px] tabular-nums", complete ? "text-emerald-500" : "text-muted-foreground")}>
        {done}/{total}
      </span>
    </div>
  );
}

function FieldRow({
  field, id, ticked, onToggle,
}: { field: HandoffField; id: string; ticked: boolean; onToggle: () => void }) {
  const [hintOpen, setHintOpen] = useState(false);
  const copyText = field.copy ?? field.value;
  const hasItems = !!field.items?.length;
  // Short values ride alongside their label. Long ones, and anything with a list under
  // it, still get the stacked treatment, cramming those onto one line just makes a
  // worse wrap.
  const inline = !hasItems && !!field.value && field.value.length <= INLINE_VALUE_MAX;
  const hintId = `${id}-hint`;

  const labelEl = (
    <label
      htmlFor={id}
      className="text-[11px] uppercase tracking-wide text-muted-foreground cursor-pointer shrink-0"
    >
      {field.label}
    </label>
  );

  return (
    <div className={cn("px-3 py-1.5 transition", ticked && "opacity-50")}>
      <div className="flex items-start gap-2">
        <Checkbox id={id} checked={ticked} onCheckedChange={onToggle} className="mt-1 shrink-0" />

        {/* `flex-wrap` rather than truncation: the label is the console's OWN string and
            the owner is hunting for it verbatim on the other screen, so it never gets
            cut short, it just wraps to its own line when the width isn't there. */}
        <div className={cn("min-w-0 flex-1", inline ? "flex flex-wrap items-baseline gap-x-2" : "")}>
          {labelEl}
          {field.value ? (
            <span className={cn("min-w-0 text-sm break-words", inline ? "" : "block mt-0.5", ticked && "line-through")}>
              {field.value}
            </span>
          ) : null}
        </div>

        {field.hint ? (
          <button
            type="button"
            onClick={() => setHintOpen((v) => !v)}
            aria-expanded={hintOpen}
            aria-controls={hintId}
            aria-label={`Why: ${field.label}`}
            title={`Why: ${field.label}`}
            className={cn(
              "shrink-0 inline-flex items-center justify-center h-7 w-7 rounded-md border transition",
              hintOpen
                ? "border-primary/40 text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
            )}
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        ) : null}

        {!hasItems && copyText ? <CopyButton text={copyText} what={field.label} /> : null}
      </div>

      {hasItems ? (
        <div className="mt-1.5 ml-6 rounded-lg border border-border bg-background/50 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-2 py-1 bg-secondary/40">
            <span className="text-[10px] tabular-nums text-muted-foreground">{field.items!.length} to paste</span>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(field.items!.join("\n"))}
              className="text-[11px] text-primary hover:underline shrink-0"
            >
              Copy all
            </button>
          </div>
          <ul>
            {field.items!.map((item, i) => (
              <li key={`${i}-${item}`} className="flex items-center gap-2 px-2 py-1 border-t border-border/50">
                <span className="w-4 shrink-0 text-[10px] tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="flex-1 min-w-0 text-xs break-words">{item}</span>
                <CopyButton text={item} what={`${field.label} ${i + 1}`} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* On demand, this was a permanent paragraph per field, and 48 of those is what
          turned a checklist into a scroll. */}
      {field.hint && hintOpen ? (
        <p id={hintId} className="mt-1 ml-6 text-[11px] leading-relaxed text-muted-foreground">
          {field.hint}
        </p>
      ) : null}

      {/* Never hidden. A warning you have to click to find is a warning that failed. */}
      {field.warn ? (
        <p className="mt-1 ml-6 flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-relaxed">
          <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0 text-amber-500" />
          <span>{field.warn}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * A section as a real disclosure, `<button aria-expanded>` controlling a panel, not a
 * div with an onClick. Opening one never closes another: transcribing Meta while
 * checking a Google value against it is a thing people actually do.
 */
function Disclosure({
  id, title, subtitle, url, done, total, open, onToggle, children,
}: {
  id: string; title: string; subtitle?: string; url?: string;
  done: number; total: number; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  const panelId = `${id}-panel`;
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-1 bg-secondary/30">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="min-w-0 flex-1 flex items-center gap-2 px-3 py-2 text-left transition hover:bg-secondary/50"
        >
          <ChevronRight className={cn("w-4 h-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold leading-snug">{title}</span>
            {/* Desktop-only: at 375px this wraps to three lines and pushes the title onto
                two, which is a lot of vertical rent for information the section's own
                field labels already carry ("Ad 1 (Facebook Feed) > Headline"). */}
            {subtitle ? <span className="hidden sm:inline text-[11px] text-muted-foreground">{subtitle}</span> : null}
          </span>
          <ProgressPips done={done} total={total} />
        </button>
        {/* Sibling, not a child of the button, one click to the exact console screen,
            and it stays reachable without expanding first. */}
        {url ? (
          <a
            href={url} target="_blank" rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-1 pr-3 pl-1 py-2 text-[11px] text-primary hover:underline"
          >
            Open <ExternalLink className="w-3 h-3" />
          </a>
        ) : null}
      </div>
      <div id={panelId} hidden={!open} className="border-t border-border">
        {children}
      </div>
    </div>
  );
}

function SectionCard({
  section, ticks, open, onToggleOpen, onToggle,
}: {
  section: HandoffSection; ticks: string[]; open: boolean;
  onToggleOpen: () => void; onToggle: (id: string) => void;
}) {
  const ids = section.fields.map((f, i) => fieldId(i, f.label));
  // parse-only: ids ticked
  const done = ids.filter((id) => ticks.includes(id)).length;

  return (
    <Disclosure
      id={section.key} title={section.title} subtitle={section.subtitle} url={section.url}
      done={done} total={ids.length} open={open} onToggle={onToggleOpen}
    >
      {section.intro ? (
        <p className="px-3 pt-2 text-[11px] leading-relaxed text-muted-foreground">{section.intro}</p>
      ) : null}
      <div className="divide-y divide-border/60 py-1">
        {section.fields.map((f, i) => {
          const id = fieldId(i, f.label);
          return (
            <FieldRow
              key={id} field={f} id={`${section.key}-${i}`}
              // parse-only: ids ticked
              ticked={ticks.includes(id)} onToggle={() => onToggle(id)}
            />
          );
        })}
      </div>
    </Disclosure>
  );
}

export function HandoffView({
  strategyId, plan, text,
}: { strategyId: string | number; plan?: AdHandoffPlan | null; text: string }) {
  const [ticks, setTicks] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Keys, not the object: tRPC hands back a fresh `plan` reference on every refetch, and
  // reloading progress on each of those would flicker the checkboxes.
  const sectionKeys = plan ? plan.sections.map((s) => s.key).concat(PREREQ_KEY).join("|") : "";
  useEffect(() => {
    if (!sectionKeys) return;
    const keys = sectionKeys.split("|");
    const nextTicks: Record<string, string[]> = {};
    const nextOpen: Record<string, boolean> = {};
    for (const key of keys) {
      nextTicks[key] = readTicks(strategyId, key);
      nextOpen[key] = false;
    }
    // Budget opens on arrival, "what is this going to cost me" is the question every
    // owner asks first, and the consoles below are a commitment you make after that.
    const first = keys.indexOf("budget") >= 0 ? "budget" : keys[0];
    if (first) nextOpen[first] = true;
    setTicks(nextTicks);
    setOpen(nextOpen);
  }, [strategyId, sectionKeys]);

  const toggle = (sectionKey: string, id: string) => {
    setTicks((prev) => {
      const cur = prev[sectionKey] ?? [];
      // parse-only: ids ticked
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try { window.localStorage.setItem(storeKey(strategyId, sectionKey), JSON.stringify(next)); } catch { /* see readTicks */ }
      return { ...prev, [sectionKey]: next };
    });
  };

  const toggleOpen = (key: string) => setOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  const totals = useMemo(() => {
    if (!plan) return { done: 0, total: 0 };
    const fieldTotal = plan.sections.reduce((n, s) => n + s.fields.length, 0) + plan.prerequisites.length;
    const doneTotal = Object.keys(ticks).reduce((n, k) => n + (ticks[k]?.length ?? 0), 0);
    // Ticks can outlive their fields if a plan is regenerated smaller, never show 9/6.
    return { done: Math.min(doneTotal, fieldTotal), total: fieldTotal };
  }, [plan, ticks]);

  const clear = () => {
    if (!plan) return;
    for (const key of sectionKeys.split("|")) {
      try { window.localStorage.removeItem(storeKey(strategyId, key)); } catch { /* see readTicks */ }
    }
    setTicks({});
  };

  // The other half of this feature lands on the server. Until it does, the wall of text
  // is still the whole checklist, degraded, but never a blank dialog.
  if (!plan) {
    return (
      <pre className="max-h-[50vh] overflow-auto rounded-xl border border-border bg-secondary/30 p-3 text-xs leading-relaxed whitespace-pre-wrap font-mono">
        {text}
      </pre>
    );
  }

  const prereqTicks = ticks[PREREQ_KEY] ?? [];
  const allKeys = sectionKeys.split("|");
  // "Collapse all" only once there's actually a lot open, with just Budget showing, the
  // useful offer is still "Expand all", not "put away the one thing you can see".
  const allOpen = allKeys.every((k) => open[k]);
  const setAll = (v: boolean) => {
    const next: Record<string, boolean> = {};
    for (const k of allKeys) next[k] = v;
    setOpen(next);
  };

  return (
    <div className="space-y-2.5">
      {/* The money, once, before anything else, it's the first thing every owner asks. */}
      <div className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
        <ListChecks className="w-4 h-4 mt-px shrink-0 text-primary" />
        <p className="text-xs leading-relaxed">{plan.budgetLine}</p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {totals.done} of {totals.total} done, saved on this device
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button" onClick={() => setAll(!allOpen)}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
          {totals.done > 0 ? (
            <button type="button" onClick={clear} className="text-[11px] text-muted-foreground hover:text-foreground">
              Reset
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        {plan.sections.map((s) => (
          <SectionCard
            key={s.key} section={s} ticks={ticks[s.key] ?? []}
            open={!!open[s.key]} onToggleOpen={() => toggleOpen(s.key)}
            onToggle={(id) => toggle(s.key, id)}
          />
        ))}

        {plan.prerequisites.length > 0 ? (
          <Disclosure
            id={PREREQ_KEY} title="Only you can do these" subtitle="They need your own logins"
            done={prereqTicks.length} total={plan.prerequisites.length}
            open={!!open[PREREQ_KEY]} onToggle={() => toggleOpen(PREREQ_KEY)}
          >
            <ul className="divide-y divide-border/60">
              {plan.prerequisites.map((p, i) => {
                const id = fieldId(i, p);
                // parse-only: ids ticked
                const on = prereqTicks.includes(id);
                return (
                  <li key={id} className={cn("flex items-start gap-2 px-3 py-1.5 transition", on && "opacity-50")}>
                    <Checkbox
                      id={`${PREREQ_KEY}-${i}`} checked={on}
                      onCheckedChange={() => toggle(PREREQ_KEY, id)} className="mt-0.5 shrink-0"
                    />
                    <label htmlFor={`${PREREQ_KEY}-${i}`} className={cn("text-xs leading-relaxed cursor-pointer", on && "line-through")}>
                      {p}
                    </label>
                  </li>
                );
              })}
            </ul>
          </Disclosure>
        ) : null}
      </div>
    </div>
  );
}
