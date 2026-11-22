import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarClock, Loader2, Trash2, CalendarPlus, ListChecks, Send, FileText, Zap } from "lucide-react";

const USER_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Local-timezone date/time strings to prefill the reschedule inputs from an ISO next-run.
function toLocalDate(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function toLocalTime(d: Date) { return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

type Freq = "once" | "weekly" | "monthly";
const FREQS: readonly Freq[] = ["once", "weekly", "monthly"];
const FREQ_LABEL: Record<Freq, string> = { once: "One-time", weekly: "Weekly", monthly: "Monthly" };
const DAYS = [
  { v: 1, l: "M" }, { v: 2, l: "T" }, { v: 3, l: "W" }, { v: 4, l: "T" },
  { v: 5, l: "F" }, { v: 6, l: "S" }, { v: 0, l: "S" },
];

type ActionKey = "email" | "sms" | "social" | "reviews" | "geo" | "reminder";
const ACTIONS: { key: ActionKey; icon: string; label: string; needsRecipients?: "email" | "phone"; needsGoal?: string; needsPlatform?: "social" | "review"; sendMode?: boolean }[] = [
  { key: "email", icon: "📧", label: "Email", needsRecipients: "email", needsGoal: "Offer / goal (e.g. 10% off cleanings)", sendMode: true },
  { key: "sms", icon: "💬", label: "SMS", needsRecipients: "phone", needsGoal: "Offer / goal", sendMode: true },
  { key: "social", icon: "📱", label: "Social", needsGoal: "What's the post about?", needsPlatform: "social" },
  { key: "reviews", icon: "⭐", label: "Reviews", needsRecipients: "email", needsPlatform: "review" },
  { key: "geo", icon: "📊", label: "GEO scan" },
  { key: "reminder", icon: "✅", label: "Reminder", needsGoal: "What should I remind you about?" },
];

const SOCIAL_PLATFORMS = ["instagram", "facebook", "twitter", "google", "yelp"];
const REVIEW_PLATFORMS = ["google", "yelp", "healthgrades", "avvo", "zillow", "facebook", "tripadvisor"];

function initials(name: string) {
  return name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

/** Section heading inside the form. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

export function SchedulerPanel() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("new");

  const [actionKey, setActionKey] = useState<ActionKey>("email");
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [platform, setPlatform] = useState("instagram");
  const [sendMode, setSendMode] = useState<"auto" | "draft">("draft");

  const [freq, setFreq] = useState<Freq>("once");
  const [onceDate, setOnceDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [days, setDays] = useState<number[]>([1]);
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [endsType, setEndsType] = useState<"never" | "after" | "on">("never");
  const [endsCount, setEndsCount] = useState(4);
  const [endsOn, setEndsOn] = useState("");

  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const action = ACTIONS.find((a) => a.key === actionKey)!;
  const customersQ = trpc.retention.listContacts.useQuery(undefined, { enabled: open });
  const customers = (customersQ.data ?? []) as Array<{ id: number; name: string; email: string | null; phone: string | null }>;
  // Only opted-in customers are eligible recipients (opted-out contacts are never sent to).
  const eligible = useMemo(
    () => customers.filter((c) => (action.needsRecipients === "phone" ? c.phone && (c as any).optInSms : c.email && (c as any).optInEmail)),
    [customers, action.needsRecipients],
  );

  const utils = trpc.useUtils();
  const upcomingQ = trpc.scheduler.listUpcoming.useQuery(undefined, { enabled: open, staleTime: 30_000 });
  const upcoming = (upcomingQ.data ?? []) as any[];
  const upcomingCount = upcoming.length;
  const createM = trpc.scheduler.create.useMutation({
    onSuccess: (d) => {
      toast.success(`Scheduled, first run ${d.firstRunLabel}`);
      utils.scheduler.listUpcoming.invalidate();
      utils.dashboard.getFeed.invalidate();
      resetForm();
      setTab("upcoming");
    },
    onError: (e) => toast.error(e.message),
  });
  function resetForm() {
    setTitle(""); setGoal(""); setSelectedIds([]); setFreq("once"); setOnceDate(""); setDays([1]); setEndsType("never");
  }
  function toggleDay(v: number) {
    setDays((p) => p.includes(v) ? p.filter((x) => x !== v) : [...p, v]); // parse-only: membership in a typed list, our own keys or ids
  }

  function submit() {
    if (!title.trim()) { toast.error("Give this schedule a title"); return; }
    if (action.needsGoal && !goal.trim()) { toast.error("Fill in the details field"); return; }
    if (action.needsRecipients && selectedIds.length === 0) { toast.error("Pick at least one recipient"); return; }
    if (freq === "once" && !onceDate) { toast.error("Pick a date"); return; }
    if (freq === "weekly" && days.length === 0) { toast.error("Pick at least one day"); return; }
    if (freq === "monthly" && !(dayOfMonth >= 1 && dayOfMonth <= 31)) { toast.error("Pick a day of the month"); return; }

    const selected = eligible.filter((c) => selectedIds.includes(c.id)); // parse-only: membership in a typed list, our own keys or ids
    const recipientEmails = action.needsRecipients === "email" ? selected.map((c) => c.email!).filter(Boolean) : undefined;
    const recipientPhones = action.needsRecipients === "phone" ? selected.map((c) => c.phone!).filter(Boolean) : undefined;
    const serverAction =
      actionKey === "email" || actionKey === "sms" ? "create_campaign"
      : actionKey === "social" ? "create_social_post"
      : actionKey === "reviews" ? "send_review_requests"
      : actionKey === "geo" ? "run_geo_analysis"
      : "reminder";

    createM.mutate({
      action: serverAction,
      title: title.trim(),
      campaignType: actionKey === "sms" ? "sms" : actionKey === "email" ? "email" : undefined,
      goal: action.needsGoal ? goal.trim() : undefined,
      platform: action.needsPlatform ? platform : undefined,
      recipientEmails,
      recipientPhones,
      sendMode: action.sendMode ? sendMode : undefined,
      tz: USER_TZ,
      recurrence: freq === "once"
        ? { freq: "once", dueAtISO: `${onceDate}T${time}` }
        : {
            freq,
            daysOfWeek: freq === "weekly" ? days : undefined,
            dayOfMonth: freq === "monthly" ? dayOfMonth : undefined,
            timeHHmm: time,
            ends: endsType === "never" ? { type: "never" }
              : endsType === "after" ? { type: "after", count: endsCount }
              : { type: "on", onISO: `${endsOn}T23:59` },
          },
    });
  }

  const allSelected = eligible.length > 0 && selectedIds.length === eligible.length;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          title="Scheduler"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <CalendarClock className="h-5 w-5" />
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col gap-0">
        <SheetHeader className="px-5 py-4 border-b border-border">
          <SheetTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-5 w-5 text-primary" /> Scheduler
          </SheetTitle>
          <p className="text-xs text-muted-foreground">Set it up once, your crew runs it automatically.</p>
        </SheetHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col min-h-0">
          <div className="px-5 pt-3">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="new"><CalendarPlus className="h-4 w-4 mr-1.5" />New</TabsTrigger>
              <TabsTrigger value="upcoming"><ListChecks className="h-4 w-4 mr-1.5" />Upcoming</TabsTrigger>
            </TabsList>
          </div>

          {/* ── NEW ─────────────────────────────────────────── */}
          <TabsContent value="new" className="flex-1 overflow-y-auto px-5 py-4 space-y-5 mt-0">
            <Field label="What to run">
              <div className="grid grid-cols-3 gap-2">
                {ACTIONS.map((a) => {
                  const on = a.key === actionKey;
                  return (
                    <button
                      key={a.key} type="button"
                      onClick={() => { setActionKey(a.key); setSelectedIds([]); }}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs transition-colors ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-muted/60"}`}
                    >
                      <span className="text-lg leading-none">{a.icon}</span>
                      <span className="font-medium">{a.label}</span>
                    </button>
                  );
                })}
              </div>
            </Field>

            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Weekly cleaning promo" />
            </Field>

            {action.needsGoal && (
              <Field label={action.needsGoal}>
                <Textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={2} placeholder="A sentence is plenty, your crew writes the rest." className="resize-none" />
              </Field>
            )}

            {action.needsPlatform && (
              <Field label="Platform">
                <Select value={platform} onValueChange={setPlatform}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(action.needsPlatform === "social" ? SOCIAL_PLATFORMS : REVIEW_PLATFORMS).map((p) =>
                      <SelectItem key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}

            {action.sendMode && (
              <Field label="At the scheduled time">
                <div className="inline-flex w-full rounded-lg bg-muted p-0.5">
                  <button type="button" onClick={() => setSendMode("auto")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition-colors ${sendMode === "auto" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
                    <Send className="h-3.5 w-3.5" /> Auto-send
                  </button>
                  <button type="button" onClick={() => setSendMode("draft")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition-colors ${sendMode === "draft" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
                    <FileText className="h-3.5 w-3.5" /> Draft first
                  </button>
                </div>
              </Field>
            )}

            {action.needsRecipients && (
              <Field label={`Recipients · ${selectedIds.length}/${eligible.length}`}>
                <div className="rounded-lg border border-border overflow-hidden">
                  <div className="flex items-center justify-between bg-muted/40 px-3 py-1.5">
                    <span className="text-xs text-muted-foreground">{action.needsRecipients === "phone" ? "With a phone" : "With an email"}</span>
                    <button type="button" className="text-xs font-medium text-primary hover:underline"
                      onClick={() => setSelectedIds(allSelected ? [] : eligible.map((c) => c.id))}>
                      {allSelected ? "Clear all" : "Select all"}
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-border/40">
                    {eligible.length === 0 && <p className="px-3 py-4 text-xs text-center text-muted-foreground">No customers with {action.needsRecipients === "phone" ? "a phone" : "an email"} yet.</p>}
                    {eligible.map((c) => {
                      const checked = selectedIds.includes(c.id); // parse-only: membership in a typed list, our own keys or ids
                      return (
                        <label key={c.id} className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer transition-colors ${checked ? "bg-primary/5" : "hover:bg-muted/40"}`}>
                          <Checkbox checked={checked} onCheckedChange={() => setSelectedIds((p) => checked ? p.filter((i) => i !== c.id) : [...p, c.id])} />
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">{initials(c.name)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-foreground">{c.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{action.needsRecipients === "phone" ? c.phone : c.email}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </Field>
            )}

            <Field label="Frequency">
              <div className="inline-flex w-full rounded-lg bg-muted p-0.5">
                {FREQS.map((f) => (
                  <button key={f} type="button" onClick={() => setFreq(f)}
                    className={`flex-1 rounded-md py-1.5 text-sm font-medium capitalize transition-colors ${freq === f ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
                    {FREQ_LABEL[f]}
                  </button>
                ))}
              </div>
            </Field>

            {freq === "once" ? (
              <div className="flex gap-3">
                <Field label="Date"><Input type="date" value={onceDate} onChange={(e) => setOnceDate(e.target.value)} /></Field>
                <div className="w-28"><Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div>
              </div>
            ) : (
              <div className="space-y-4 rounded-lg border border-border p-3">
                {freq === "weekly" && <Field label="On these days">
                  <div className="flex gap-1.5">
                    {DAYS.map((d) => (
                      <button key={d.v} type="button" onClick={() => toggleDay(d.v)}
                        className={`h-9 w-9 rounded-full text-xs font-semibold border transition-colors ${days.includes(d.v) ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>{/* parse-only: membership in a typed list, our own keys or ids */}
                        {d.l}
                      </button>
                    ))}
                  </div>
                </Field>}
                {freq === "monthly" && <Field label="On day of the month">
                  <Input type="number" min={1} max={31} value={dayOfMonth} onChange={(e) => setDayOfMonth(+e.target.value)} className="w-24" />
                  <p className="mt-1 text-[11px] text-muted-foreground">A day the month doesn't have runs on its last day.</p>
                </Field>}
                <div className="flex gap-3">
                  <div className="w-28"><Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div>
                  <Field label="Ends">
                    <Select value={endsType} onValueChange={(v) => setEndsType(v as typeof endsType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="never">Never</SelectItem>
                        <SelectItem value="after">After N runs</SelectItem>
                        <SelectItem value="on">On a date</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                {endsType === "after" && <Field label="Number of runs"><Input type="number" min={1} value={endsCount} onChange={(e) => setEndsCount(+e.target.value)} /></Field>}
                {endsType === "on" && <Field label="End date"><Input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></Field>}
              </div>
            )}
          </TabsContent>

          {/* ── UPCOMING ─────────────────────────────────────── */}
          <TabsContent value="upcoming" className="flex-1 overflow-y-auto px-5 py-4 space-y-2 mt-0">
            {upcomingQ.isLoading && <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>}
            {!upcomingQ.isLoading && upcomingCount === 0 && (
              <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
                <CalendarClock className="h-8 w-8 opacity-75" />
                <p className="text-sm">Nothing scheduled yet.</p>
                <button className="text-xs text-primary hover:underline" onClick={() => setTab("new")}>Create one →</button>
              </div>
            )}
            {upcoming.map((s) => <UpcomingRow key={s.id} s={s} onClose={() => setOpen(false)} />)}
          </TabsContent>
        </Tabs>

        {/* Sticky footer action (only on the New tab) */}
        {tab === "new" && (
          <div className="border-t border-border px-5 py-3">
            <Button className="w-full" onClick={submit} disabled={createM.isPending}>
              {createM.isPending ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />Scheduling…</> : "Schedule it"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** One upcoming schedule with Send-now / Reschedule (inline editor) / Cancel actions. */
function UpcomingRow({ s, onClose }: { s: any; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [, navigate] = useLocation();
  const [editing, setEditing] = useState(false);

  const initRun = s.nextRunISO ? new Date(s.nextRunISO) : null;
  const [freq, setFreq] = useState<Freq>(
    s.freq === "weekly" || s.freq === "monthly" ? s.freq
    // A quarterly/daily job from a goal edits as its nearest form here; the server keeps its rule until saved.
    : typeof s.summary === "string" && s.summary.startsWith("Weekly") ? "weekly" : "once",
  );
  const [date, setDate] = useState(initRun ? toLocalDate(initRun) : "");
  const [time, setTime] = useState(initRun ? toLocalTime(initRun) : "09:00");
  const [days, setDays] = useState<number[]>(initRun ? [initRun.getDay()] : [1]);
  const [dayOfMonth, setDayOfMonth] = useState<number>(s.dayOfMonth ?? (initRun ? initRun.getDate() : 1));

  const runNowM = trpc.scheduler.runNow.useMutation({
    onSuccess: () => { toast.success("Running now, it'll go out in a moment"); utils.scheduler.listUpcoming.invalidate(); utils.dashboard.getFeed.invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const rescheduleM = trpc.scheduler.reschedule.useMutation({
    onSuccess: (d: any) => { toast.success(`Rescheduled, next run ${d.nextRunLabel}`); utils.scheduler.listUpcoming.invalidate(); setEditing(false); },
    onError: (e) => toast.error(e.message),
  });
  const cancelM = trpc.scheduler.cancel.useMutation({
    onSuccess: (d: any) => {
      toast.success(d?.keptDraft ? "Schedule cancelled, the draft is saved in Marketer" : "Schedule cancelled");
      utils.scheduler.listUpcoming.invalidate();
      utils.marketer.getCampaigns.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const busy = runNowM.isPending || rescheduleM.isPending || cancelM.isPending;

  function toggleDay(v: number) { setDays((p) => p.includes(v) ? p.filter((x) => x !== v) : [...p, v]); } // parse-only: membership in a typed list, our own keys or ids
  function saveReschedule() {
    if (freq === "once" && !date) { toast.error("Pick a date"); return; }
    if (freq === "weekly" && days.length === 0) { toast.error("Pick at least one day"); return; }
    rescheduleM.mutate({
      id: s.id, tz: USER_TZ,
      recurrence: freq === "once"
        ? { freq: "once", dueAtISO: `${date}T${time}` }
        : freq === "monthly"
          ? { freq: "monthly", dayOfMonth, timeHHmm: time, ends: { type: "never" } }
          : { freq: "weekly", daysOfWeek: days, timeHHmm: time, ends: { type: "never" } },
    });
  }

  return (
    <div className="rounded-lg border border-border p-3 hover:bg-muted/30 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => { onClose(); navigate(s.link); }}
          className="min-w-0 text-left group/row"
          title="Open where it lives"
        >
          <p className="text-sm font-medium text-foreground truncate group-hover/row:text-primary transition-colors">{s.title}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{s.summary}{s.goal ? ` · from "${s.goal}"` : ""}</p>
          <p className="text-xs text-primary/80 mt-1">⏱ {s.nextRunLabel}{s.runCount > 0 ? ` · ran ${s.runCount}×` : ""}</p>
        </button>
        <button title="Cancel schedule" className="text-muted-foreground hover:text-destructive shrink-0 p-1" onClick={() => cancelM.mutate({ id: s.id })} disabled={busy}>
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => runNowM.mutate({ id: s.id })} disabled={busy}>
          {runNowM.isPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Zap className="h-3 w-3 mr-1" />}Send now
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing((e) => !e)} disabled={busy}>
          <CalendarClock className="h-3 w-3 mr-1" />{editing ? "Close" : "Reschedule"}
        </Button>
      </div>

      {editing && (
        <div className="mt-3 space-y-3 rounded-md border border-border bg-muted/20 p-3">
          <div className="inline-flex w-full rounded-lg bg-muted p-0.5">
            {FREQS.map((f) => (
              <button key={f} type="button" onClick={() => setFreq(f)}
                className={`flex-1 rounded-md py-1 text-xs font-medium transition-colors ${freq === f ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
                {FREQ_LABEL[f]}
              </button>
            ))}
          </div>
          {freq === "once" ? (
            <div className="flex gap-2">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 text-xs" />
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 w-24 text-xs" />
            </div>
          ) : freq === "monthly" ? (
            <div className="flex gap-2">
              <Input type="number" min={1} max={31} value={dayOfMonth} onChange={(e) => setDayOfMonth(+e.target.value)} className="h-8 w-20 text-xs" title="Day of the month" />
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 w-24 text-xs" />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-1">
                {DAYS.map((d) => (
                  <button key={d.v} type="button" onClick={() => toggleDay(d.v)}
                    className={`h-7 w-7 rounded-full text-[11px] font-semibold border transition-colors ${days.includes(d.v) ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>{/* parse-only: membership in a typed list, our own keys or ids */}
                    {d.l}
                  </button>
                ))}
              </div>
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 w-24 text-xs" />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(false)} disabled={rescheduleM.isPending}>Cancel</Button>
            <Button size="sm" className="h-7 text-xs" onClick={saveReschedule} disabled={rescheduleM.isPending}>
              {rescheduleM.isPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : null}Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
