/**
 * THE TIME ON A CHAT MESSAGE (Improvement 32, the owner 09-29): so he can scroll up and see when
 * something was said or done. Today, the time; yesterday, "Yesterday" and the time; this week,
 * the weekday and the time; earlier, the date and the time (and the year when it is not this
 * one). In the viewer's own time zone unless one is given. Pure; the phone app keeps a copy.
 */
const parts = (d: Date, timeZone?: string) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return { ...p, time: `${p.hour}:${p.minute} ${p.dayPeriod}`, dayKey } as Record<string, string>;
};

export function messageTime(at: Date | number | string, now: Date = new Date(), timeZone?: string): string {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const m = parts(d, timeZone);
  const today = parts(now, timeZone).dayKey;
  if (m.dayKey === today) return m.time;
  const yesterday = parts(new Date(now.getTime() - 86_400_000), timeZone).dayKey;
  if (m.dayKey === yesterday) return `Yesterday ${m.time}`;
  const days = (new Date(`${today}T00:00:00Z`).getTime() - new Date(`${m.dayKey}T00:00:00Z`).getTime()) / 86_400_000;
  if (days > 0 && days < 7) return `${m.weekday} ${m.time}`;
  const thisYear = parts(now, timeZone).year;
  return `${m.month} ${m.day}${m.year !== thisYear ? `, ${m.year}` : ""}, ${m.time}`;
}

/** The full date and time, for a hover title. Pure. */
export function messageTimeFull(at: Date | number | string, timeZone?: string): string {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}
