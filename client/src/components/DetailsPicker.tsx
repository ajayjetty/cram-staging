// The in-chat picker for event specifics, date(s), times, free-or-paid, venue.
//
// SHAPE: one compact row of pills, nothing else. The first version rendered the calendar
// permanently open, a 230px grid squatting inside a chat popup, with the translucent
// popup letting the feed bleed through it. The owner called it "so occupying", and they
// were right: a picker's resting state must cost no more room than the sentence it
// replaces. The calendar is now a popover that exists only while the date pill is open,
// and closes the moment a day is picked.
//
// Times are ONE labelled dropdown each ("Starts", "Ends") in half-hour steps, the
// previous hour/minute/am-pm triple read as three mystery boxes.
//
// WHY IT COMPOSES A SENTENCE
//
// Submit builds the exact message the owner would have typed, "Saturday 22 August,
// doors at 7pm till 11pm, $15 entry", and sends it as an ordinary turn, so it flows
// through the same brief collection and detail extraction as typing. The preview shows
// the sentence verbatim; the weekday comes from the picked day and can't contradict it.
//
// Only fields the server listed as MISSING are shown.

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Ticket, X } from "lucide-react";

export type DetailsAsk = {
  missing: string[];
  subject: string;
  /** Server-resolved day when the owner said a weekday ("this friday"), the calendar
   *  opens with it selected, so confirming the date is one click, not a hunt. */
  suggestedDate?: string | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** ISO "2026-08-22" → "Saturday 22 August", weekday derived, so it cannot contradict. */
function spoken(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`)
    .toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/** ISO → "Sat 22 Aug" for the pill. */
function pillDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The answer meaning "it ends when it ends", a real answer, not a blank. */
export const TILL_LATE = "late";

/** "8:30pm" → its parts, so reopening the picker shows what's already chosen. */
function parseTime(v: string): { hour: number | null; minute: number; pm: boolean } {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec((v ?? "").trim());
  if (!m) return { hour: null, minute: 0, pm: true };
  // parse-only: time format am/pm
  return { hour: Number(m[1]), minute: m[2] ? Number(m[2]) : 0, pm: /pm/i.test(m[3]!) };
}

const fmtTime = (hour: number, minute: number, pm: boolean) =>
  `${hour}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${pm ? "pm" : "am"}`;

function MonthGrid({
  value, min, onPick, busy,
}: { value: string; min?: string; onPick: (v: string) => void; busy: boolean }) {
  const today = new Date();
  const start = value ? new Date(`${value}T12:00:00`) : today;
  const [view, setView] = useState({ y: start.getFullYear(), m: start.getMonth() });
  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const todayIso = iso(today);
  const floor = min && min > todayIso ? min : todayIso;

  return (
    <div className="w-[218px]">
      <div className="flex items-center justify-between mb-1">
        <button type="button" disabled={busy} aria-label="Previous month"
          onClick={() => setView((v) => (v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 }))}
          className="p-1 rounded hover:bg-muted/50 text-muted-foreground"><ChevronLeft className="w-3.5 h-3.5" /></button>
        <span className="text-xs font-medium">{MONTHS[view.m]} {view.y}</span>
        <button type="button" disabled={busy} aria-label="Next month"
          onClick={() => setView((v) => (v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 }))}
          className="p-1 rounded hover:bg-muted/50 text-muted-foreground"><ChevronRight className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {DOW.map((d) => <span key={d} className="text-[9px] text-muted-foreground/70 py-0.5">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const v = iso(new Date(view.y, view.m, i + 1));
          const past = v < floor;
          const active = v === value;
          return (
            <button key={v} type="button" disabled={busy || past} onClick={() => onPick(v)}
              className={`text-[11px] rounded-md py-1 tabular-nums transition-colors ${
                active ? "bg-primary text-primary-foreground font-semibold"
                : past ? "text-muted-foreground/30" : "text-foreground hover:bg-primary/15"
              }`}>{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}

/** A pill that opens the calendar as a POPOVER, solid background, gone once picked. */
function DatePill({
  label, value, min, onPick, onClear, busy,
}: {
  label: string; value: string; min?: string;
  onPick: (v: string) => void; onClear?: () => void; busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    // One frame later, so the panel has been laid out and its height is real.
    requestAnimationFrame(() => revealWithin(ref.current));
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    // ⚠️ A COLUMN, so the panel below lands under its own pill rather than beside it.
    <span ref={ref} className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1">
        <button type="button" disabled={busy} onClick={() => setOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 text-xs rounded-full border px-3 py-1.5 transition-colors ${
            value ? "border-primary/50 bg-primary/10 text-foreground font-medium"
                  : "border-border bg-background text-muted-foreground hover:border-primary/50"
          }`}>
          <CalendarDays className="w-3.5 h-3.5" />
          {value ? pillDate(value) : label}
        </button>
        {value && onClear && (
          <button type="button" aria-label={`Remove ${label.toLowerCase()}`} disabled={busy}
            onClick={onClear} className="text-muted-foreground hover:text-foreground">
            <X className="w-3 h-3" />
          </button>
        )}
      </span>
      {open && (
        // ⚠️ IN FLOW, not absolutely positioned.
        // The calendar and the clock used to float above the pill, which worked while the
        // picker lived in a bar pinned above the composer. Inside a reply card it does not:
        // the card body is `overflow-y-auto` and the card shell is `overflow-hidden`, so a
        // floating panel is CLIPPED by both, opening upward cut off the AM/PM toggle and
        // the first row of hours, and flipping it downward simply cut off the last row
        // instead. Half a clock is worse than no clock: a morning time could not be picked.
        // An element in the normal flow cannot be clipped by its own ancestors, the card
        // grows to fit it, and the feed scrolls.
        <div className="w-full mt-1.5 rounded-xl border border-border bg-card shadow-xl p-2.5">
          <MonthGrid value={value} min={min} busy={busy}
            onPick={(v) => { onPick(v); setOpen(false); }} />
        </div>
      )}
    </span>
  );
}

/**
 * Time as a pill + a CLOCK GRID, no list, and nothing to scroll.
 *
 * ⚠️ Third attempt, and the first two failed the same way: they made the owner hunt.
 * A native <select> was unstylable and opened as an OS list; replacing it with our own
 * scrolling list of 32 half-hours was prettier but no faster, "so much scrolling i had to
 * do". Any design where the answer is somewhere in a column of 32 has this problem.
 *
 * A clock has 12 hours, 4 useful minute steps and two halves of the day. Laid out as a grid
 * that is the WHOLE control, 18 targets, all visible at once, no scrolling at any viewport.
 *
 * The interaction is ordered by how people say a time: the hour is the last and most
 * important part, so picking an hour COMMITS and closes. am/pm and minutes are modifiers
 * that stay open, because they're only ever pressed on the way to an hour.
 *
 *   "8pm"     → one click (pm and :00 are already the defaults)
 *   "8:30pm"  → :30, then 8
 *   "9:30am"  → am, :30, then 9
 *
 * Defaults are pm and :00 because this is a venue answering "when do doors open", not a
 * neutral clock. A default is only allowed here because the hour click is still explicit -
 * nothing is ever submitted without the owner naming an hour.
 */
const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 15, 30, 45];

/**
 * Reveal a freshly-opened panel inside the reply card.
 *
 * NOT `scrollIntoView`: that bubbles to every scrollable ancestor and shoves the pinned
 * header and composer around, the exact bug the feed's own scrolling code was written to
 * avoid. This finds the nearest ancestor that genuinely scrolls and moves only that one, by
 * only as much as it takes.
 */
function revealWithin(el: HTMLElement | null) {
  if (!el) return;
  let sc: HTMLElement | null = el.parentElement;
  while (sc && sc.scrollHeight <= sc.clientHeight) sc = sc.parentElement;
  if (!sc) return;
  const over = el.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom;
  if (over > 0) sc.scrollTop += over + 12;
}

function TimePill({
  label, value, onPick, busy, allowLate,
}: {
  label: string; value: string; onPick: (v: string) => void; busy: boolean;
  /** End times may answer "late", see the note on inventing an end time in DetailsPicker. */
  allowLate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const parsed = parseTime(value);
  const [minute, setMinute] = useState(parsed.minute);
  const [pm, setPm] = useState(parsed.pm);

  useEffect(() => {
    if (!open) return;
    // One frame later, so the panel has been laid out and its height is real.
    requestAnimationFrame(() => revealWithin(ref.current));
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const cell = "text-xs rounded-md py-1.5 tabular-nums transition-colors";
  const chosenHour = value === TILL_LATE ? null : parsed.hour;

  return (
    <span ref={ref} className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1.5">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <button type="button" disabled={busy} onClick={() => setOpen((v) => !v)}
          aria-label={`${label} time`}
          className={`text-xs rounded-full border px-3 py-1.5 transition-colors ${
            value ? "border-primary/50 bg-primary/10 text-foreground font-medium"
                  : "border-border bg-background text-muted-foreground hover:border-primary/50"
          }`}>
          {value === TILL_LATE ? "late" : value || "-"}
        </button>
      </span>
      {open && (
        // In flow, for the same reason as the calendar above, see DatePill.
        <div className="w-[212px] mt-1.5 rounded-xl border border-border bg-card shadow-xl p-2">
          {/* Morning or evening, one press, and it stays open because nobody stops here. */}
          <div className="flex rounded-full overflow-hidden border border-border mb-1.5">
            {[false, true].map((isPm) => (
              <button key={String(isPm)} type="button" disabled={busy}
                onClick={() => { setPm(isPm); if (chosenHour) onPick(fmtTime(chosenHour, minute, isPm)); }}
                className={`flex-1 py-1 text-[11px] font-medium transition-colors ${
                  pm === isPm ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground"
                }`}>{isPm ? "PM" : "AM"}</button>
            ))}
          </div>
          {/* The clock face. Pressing an hour is the answer, so it commits and closes. */}
          <div className="grid grid-cols-6 gap-1">
            {HOURS.map((h) => (
              <button key={h} type="button" disabled={busy}
                onClick={() => { onPick(fmtTime(h, minute, pm)); setOpen(false); }}
                className={`${cell} ${
                  chosenHour === h ? "bg-primary text-primary-foreground font-semibold"
                                   : "text-foreground hover:bg-primary/15"
                }`}>{h}</button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1 mt-1.5 pt-1.5 border-t border-border">
            {MINUTES.map((m) => (
              <button key={m} type="button" disabled={busy}
                onClick={() => { setMinute(m); if (chosenHour) onPick(fmtTime(chosenHour, m, pm)); }}
                className={`${cell} ${
                  minute === m ? "bg-primary/20 text-primary font-semibold" : "text-muted-foreground hover:bg-primary/10"
                }`}>:{String(m).padStart(2, "0")}</button>
            ))}
          </div>
          {allowLate && (
            <button type="button" disabled={busy}
              onClick={() => { onPick(TILL_LATE); setOpen(false); }}
              className={`w-full mt-1.5 pt-1.5 border-t border-border text-[11px] transition-colors ${
                value === TILL_LATE ? "text-primary font-medium" : "text-muted-foreground hover:text-foreground"
              }`}>
              no set finish, “till late”
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/**
 * EVERY FIELD WE ASKED FOR MUST BE ANSWERED.
 *
 * The picker used to submit whatever happened to be filled in, which produced two separate
 * ways to publish a fact nobody stated:
 *
 *   - Times could simply be skipped. We asked for the start time, the owner pressed "Use
 *     these details", and the page went out with none.
 *   - Free/paid DEFAULTED to free, so the preview read "free entry" before the owner had
 *     touched it. One press of a button they never looked at, and a public page says a
 *     paid event is free.
 *
 * So there are no defaults for anything asserted: price starts unchosen, and the submit is
 * disabled with the outstanding fields named until each has an answer.
 *
 * ⚠️ "Answered" is not the same as "filled in", and the END TIME is where that matters.
 * Requiring a clock time for the finish sounds stricter but is worse: plenty of small
 * venues genuinely don't advertise one, so a mandatory box makes them invent a number to
 * get past us, and an invented specific on a public page is the exact failure the whole
 * details allow-list exists to prevent. "Till late" is therefore a real, selectable answer.
 * You can't skip the question; you can answer that there's no set finish.
 */
export default function DetailsPicker({
  ask, busy, onSubmit,
}: { ask: DetailsAsk; busy: boolean; onSubmit: (sentence: string) => void }) {
  // parse-only: typed missing keys
  const wants = (k: string) => ask.missing.includes(k);
  const [date, setDate] = useState(ask.suggestedDate ?? "");
  const [endDate, setEndDate] = useState("");
  const [time, setTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [paid, setPaid] = useState<"free" | "paid" | null>(null);
  const [amount, setAmount] = useState("");
  const [symbol, setSymbol] = useState("$");
  const [venue, setVenue] = useState("");

  const parts: string[] = [];
  if (wants("date") && date) {
    parts.push(endDate && endDate > date ? `from ${spoken(date)} to ${spoken(endDate)}` : spoken(date));
  }
  if (wants("time") && time) {
    parts.push(
      !endTime ? `doors at ${time}`
        : endTime === TILL_LATE ? `doors at ${time} till late`
        : `doors at ${time} till ${endTime}`,
    );
  }
  if (wants("price")) {
    if (paid === "free") parts.push("free entry");
    else if (paid === "paid" && amount.trim()) parts.push(`${symbol}${amount.trim()} entry`);
  }
  if (wants("venue") && venue.trim()) parts.push(`at ${venue.trim()}`);
  const sentence = parts.join(", ");

  // What's still outstanding, named the way the question named it.
  const outstanding: string[] = [];
  if (wants("date") && !date) outstanding.push("a date");
  if (wants("time") && !time) outstanding.push("a start time");
  if (wants("time") && time && !endTime) outstanding.push("a finish time");
  if (wants("price") && paid === null) outstanding.push("free or paid");
  if (wants("price") && paid === "paid" && !amount.trim()) outstanding.push("the price");
  if (wants("venue") && !venue.trim()) outstanding.push("the venue");
  const ready = !outstanding.length && !!sentence;

  return (
    <div className="mt-2.5 space-y-2">
      {/* ONE row. Every control is a pill; the calendar exists only while its pill is open. */}
      <div className="flex flex-wrap items-start gap-2">
        {wants("date") && (
          <>
            <DatePill label="Pick a date" value={date} busy={busy}
              onPick={setDate} onClear={date ? () => { setDate(""); setEndDate(""); } : undefined} />
            {date && (
              <DatePill label="+ end date" value={endDate} min={date} busy={busy}
                onPick={setEndDate} onClear={endDate ? () => setEndDate("") : undefined} />
            )}
          </>
        )}
        {wants("time") && (
          <>
            <TimePill label="Starts" value={time} onPick={setTime} busy={busy} />
            <TimePill label="Ends" value={endTime} onPick={setEndTime} busy={busy} allowLate />
          </>
        )}
        {wants("price") && (
          <span className="inline-flex items-center gap-1.5">
            <Ticket className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="flex rounded-full overflow-hidden border border-border">
              {(["free", "paid"] as const).map((k) => (
                <button key={k} type="button" disabled={busy} onClick={() => setPaid(k)}
                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    paid === k ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground"
                  }`}>{k === "free" ? "Free" : "Paid"}</button>
              ))}
            </span>
            {paid === "paid" && (
              <>
                <span className="flex rounded-full overflow-hidden border border-border" role="group" aria-label="Currency">
                  {["$", "£", "€"].map((c) => (
                    <button key={c} type="button" disabled={busy} onClick={() => setSymbol(c)}
                      className={`px-2 py-1 text-[11px] font-medium transition-colors ${
                        symbol === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-foreground"
                      }`}>{c}</button>
                  ))}
                </span>
                <input inputMode="decimal" value={amount} disabled={busy} placeholder="10"
                  onChange={(e) => setAmount(/* parse-only: digits of an amount */ e.target.value.replace(/[^0-9.]/g, ""))}
                  className="w-14 bg-background border border-border rounded-full text-xs px-2.5 py-1.5 outline-none focus:border-primary/60"
                  aria-label="Price" />
              </>
            )}
          </span>
        )}
        {wants("venue") && (
          <label className="inline-flex items-center gap-1.5 flex-1 min-w-[170px] rounded-full border border-border bg-background px-2.5 py-1.5">
            <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <input value={venue} disabled={busy} placeholder="Where is it happening?"
              onChange={(e) => setVenue(e.target.value)}
              className="bg-transparent text-xs outline-none min-w-0 flex-1" aria-label="Venue" />
          </label>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" disabled={busy || !ready} onClick={() => onSubmit(sentence)}
          className="text-xs rounded-full bg-primary text-primary-foreground px-3.5 py-1.5 font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40">
          Use these details
        </button>
        {/* Say what's still needed rather than leaving a dead button and no reason. The
            owner always has a way past this: the escape chip below builds without specifics. */}
        {outstanding.length ? (
          <span className="text-[11px] text-muted-foreground truncate min-w-0">
            Still need {outstanding.length > 1
              ? `${outstanding.slice(0, -1).join(", ")} and ${outstanding[outstanding.length - 1]}`
              : outstanding[0]}
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground truncate min-w-0">“{sentence}”</span>
        )}
      </div>
    </div>
  );
}
