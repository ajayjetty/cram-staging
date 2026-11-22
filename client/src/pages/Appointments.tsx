import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFocusParam } from "@/hooks/useFocusParam";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2, Bell, Check, X, Trash2, Plus, PhoneIncoming, Search } from "lucide-react";
import { wholeLine, type RecordShown } from "@/lib/recordWhole";

const STATUS_STYLE: Record<string, string> = {
  requested: "bg-violet-500/15 text-violet-400",
  scheduled: "bg-amber-500/15 text-amber-400",
  confirmed: "bg-blue-500/15 text-blue-400",
  completed: "bg-emerald-500/15 text-emerald-400",
  cancelled: "bg-slate-500/15 text-slate-400",
  no_show: "bg-red-500/15 text-red-400",
};

const EMPTY = { customerName: "", customerPhone: "", customerEmail: "", service: "", startsAt: "", notes: "" };

// Times are shown in the business's own zone, so an owner or a teammate anywhere sees the
// shop's local time. It was Pacific for every business, with "PT" written after it; a
// business elsewhere read the wrong hour (Bug 161). With no zone on file yet, the browser's.
const BROWSER_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles"; } catch { return "America/Los_Angeles"; } })();

export default function AppointmentsPage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const appts = trpc.appointments.list.useQuery(undefined, { enabled: isAuthenticated });
  const zone = trpc.appointments.zone.useQuery(undefined, { enabled: isAuthenticated });
  // Whether confirmations and reminders wait for his yes on this account, so the page does not promise "auto-send".
  const messages = trpc.appointments.messages.useQuery(undefined, { enabled: isAuthenticated });
  const bizTz = zone.data?.tz ?? BROWSER_TZ;
  const inBizTz = (s: string, opts: Intl.DateTimeFormatOptions) => new Date(s).toLocaleString("en-US", { ...opts, timeZone: bizTz });
  useFocusParam(!appts.isLoading); // ?focus=<apptId> from a feed deep-link → scroll to & flash it
  const [form, setForm] = useState({ ...EMPTY });
  // Filters for the Upcoming list.
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed" | "no_show">("all");

  const refresh = () => utils.appointments.list.invalidate();
  const create = trpc.appointments.create.useMutation({
    // What happened to the confirmation, as the server says it: it said "confirmation sent" whatever happened.
    onSuccess: (r: any) => {
      setForm({ ...EMPTY }); refresh();
      // A confirmation that could not be held says so, never "no confirmation was sent" alone.
      if (r?.notHeld) { toast.error(`Appointment booked. ${r.notHeld}`); return; }
      toast.success(r?.confirmation === "held" ? "Appointment booked. The confirmation waits for your yes on Today." : r?.confirmation === "none" ? "Appointment booked. No confirmation was sent." : "Appointment booked, confirmation sent");
    },
    onError: (e) => toast.error(e.message),
  });
  // What waited for his yes for it and could not be taken back is said (the server's `notWithdrawn`).
  const saidNotWithdrawn = (r: any) => { if (r?.notWithdrawn) toast.error(r.notWithdrawn); };
  const setStatus = trpc.appointments.setStatus.useMutation({ onSuccess: (r: any) => { refresh(); saidNotWithdrawn(r); } });
  const remove = trpc.appointments.remove.useMutation({ onSuccess: (r: any) => { refresh(); saidNotWithdrawn(r); } });
  const approve = trpc.appointments.approve.useMutation({
    onSuccess: (r: any) => {
      refresh();
      if (r.notHeld) toast.error(`Approved. ${r.notHeld}`);
      else if (r.confirmation === "held") toast.success("Approved. The confirmation waits for your yes on Today.");
      else if (r.confirmation === "none") toast.success("Approved. No confirmation is waiting to be sent.");
      else (r.notified?.sms || r.notified?.email) ? toast.success("Approved, confirmation sent to the customer") : toast.success("Approved (no phone/email on file, so no confirmation was sent)");
    },
    onError: (e) => toast.error(e.message),
  });
  const sendReminder = trpc.appointments.sendReminder.useMutation({
    onSuccess: (r: any) => {
      refresh();
      // Said as sent only when something went now; a second tap the same day sends nothing again.
      if (r.sms || (r.email && !r.emailAlready)) toast.success("Reminder sent");
      else if (r.emailAlready) toast("This reminder already went by email today. It was not sent again.");
      else toast("The reminder did not go. Check the phone and the email on this appointment.");
      saidNotWithdrawn(r);
    },
    onError: (e) => toast.error(e.message),
  });

  function submit() {
    const d = new Date(form.startsAt);
    if (!form.customerName.trim() || isNaN(d.getTime())) { toast.error("Name and a valid date/time are required."); return; }
    create.mutate({ ...form, startsAt: d.toISOString(), tz: BROWSER_TZ });
  }

  const all = (appts.data ?? []).filter((a: any) => a.status !== "cancelled");
  const pendingCount = all.filter((a: any) => a.status === "requested").length;
  const list = all.filter((a: any) => {
    if (pendingOnly && a.status !== "requested") return false;
    if (statusFilter === "completed" && a.status !== "completed") return false;
    if (statusFilter === "no_show" && a.status !== "no_show") return false;
    if (statusFilter === "active" && (a.status === "completed" || a.status === "no_show")) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!`${a.customerName} ${a.service ?? ""}`.toLowerCase().includes(q)) return false; // parse-only: the person's own search box: shows every row holding the typed text; picks nothing
    }
    const t = new Date(a.startsAt).getTime();
    if (fromDate && t < new Date(`${fromDate}T00:00:00`).getTime()) return false;
    if (toDate && t > new Date(`${toDate}T23:59:59`).getTime()) return false;
    return true;
  });
  const filtersOn = !!(search || fromDate || toDate || pendingOnly || statusFilter !== "all");
  // The zone's own short name ("PDT", "EST") from the date itself, never a fixed "PT".

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><CalendarClock className="w-6 h-6 text-primary" /> Appointments</h1>
          {/* Neither sentence until it is known which is true of this account. */}
          <p className="text-muted-foreground text-sm mt-1">{!messages.data ? "\u00a0" : messages.data.held
            ? "Book appointments here. Each confirmation and reminder is drafted and waits for your yes before it goes."
            : "Book appointments and we auto-send confirmations + reminders, the #1 way to cut no-shows."}</p>
        </div>

        {/* Book */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-3"><Plus className="w-4 h-4 text-primary" /> Book an appointment</h2>
          <div className="grid sm:grid-cols-2 gap-2 mb-2">
            <Input placeholder="Customer name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            <Input placeholder="Service (e.g. cleaning, consult)" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} />
            <Input placeholder="Phone (for SMS reminder)" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            <Input placeholder="Email (for email reminder)" value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-2 mb-2">
            <label className="text-sm">
              <span className="text-xs text-muted-foreground block mb-1">Date & time</span>
              <Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
            </label>
            <label className="text-sm">
              <span className="text-xs text-muted-foreground block mb-1">Notes (optional)</span>
              <Input placeholder="Anything to remember" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end">
            <Button disabled={create.isPending} onClick={submit}>
              {create.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Booking…</> : messages.data?.held ? "Book" : "Book & confirm"}
            </Button>
          </div>
        </div>

        {/* Upcoming */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <h2 className="font-semibold">Upcoming <span className="text-xs font-normal text-muted-foreground">({list.length}{filtersOn ? ` of ${all.length}` : ""})</span></h2>
          </div>

          {/* Filters: search by name/service + date range + pending-only */}
          <div className="flex items-end gap-2 mb-3 flex-wrap">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search name or service" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8 h-9" />
            </div>
            <label className="text-xs text-muted-foreground">From<Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-9 mt-0.5" /></label>
            <label className="text-xs text-muted-foreground">To<Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-9 mt-0.5" /></label>
            <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="h-9 rounded-md border border-border bg-background px-2 text-sm self-end">
              <option value="all">All statuses</option>
              <option value="active">Not completed</option>
              <option value="completed">Completed</option>
              <option value="no_show">No-show</option>
            </select>
            {pendingCount > 0 && (
              <button onClick={() => setPendingOnly((v) => !v)} className={`h-9 px-3 rounded-md border text-xs inline-flex items-center gap-1 ${pendingOnly ? "border-violet-500/40 bg-violet-500/10 text-violet-400" : "border-border text-muted-foreground hover:text-foreground"}`}><PhoneIncoming className="w-3.5 h-3.5" /> Pending ({pendingCount})</button>
            )}
            {filtersOn && <button onClick={() => { setSearch(""); setFromDate(""); setToDate(""); setPendingOnly(false); setStatusFilter("all"); }} className="h-9 px-2.5 rounded-md text-xs text-muted-foreground hover:text-foreground">Clear</button>}
          </div>

          {appts.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : list.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No appointments yet, book one above.</div>
          ) : (
            <div className="space-y-2">
              {list.map((a: any) => {
                const pending = a.status === "requested";
                return (
                <div key={a.id} data-focus-id={String(a.id)} className={`scroll-mt-20 rounded-xl border p-4 flex items-center gap-3 flex-wrap ${pending ? "border-violet-500/40 bg-violet-500/[0.04]" : "border-border bg-card"}`}>
                  <div className="w-11 h-11 rounded-lg bg-primary/10 text-primary flex flex-col items-center justify-center shrink-0 leading-none">
                    <span className="text-[10px] uppercase">{inBizTz(a.startsAt, { month: "short" })}</span>
                    <span className="text-base font-bold">{inBizTz(a.startsAt, { day: "numeric" })}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{a.customerName}</span>
                      <span className={`text-[11px] rounded-full px-2 py-0.5 ${STATUS_STYLE[a.status]}`}>{pending ? "pending approval" : a.status.replace("_", " ")}</span>
                      {pending && <span className="text-[11px] text-violet-400 inline-flex items-center gap-0.5"><PhoneIncoming className="w-3 h-3" /> from a call</span>}
                      {a.reminderSentAt && <span className="text-[11px] text-emerald-400 inline-flex items-center gap-0.5"><Bell className="w-3 h-3" /> reminded</span>}
                    </div>
                    {/* The appointment whole, every fact by its label as the server's display says it (the owner's order, 10-20). */}
                    <div className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap break-words">{wholeLine(a.shown as RecordShown | null | undefined)}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {pending ? (
                      <>
                        <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate({ id: a.id })} title={messages.data?.held ? "Approve; the confirmation then waits for your yes" : "Approve and notify the customer"}><Check className="w-3.5 h-3.5 mr-1" /> {messages.data?.held ? "Approve" : <>Approve &amp; notify</>}</Button>
                        <button onClick={() => remove.mutate({ id: a.id })} className="p-1.5 text-muted-foreground/50 hover:text-red-400" title="Reject"><X className="w-4 h-4" /></button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" disabled={sendReminder.isPending} onClick={() => sendReminder.mutate({ id: a.id })} title="Send a reminder now"><Bell className="w-3.5 h-3.5 mr-1" /> Remind</Button>
                        {a.status !== "completed" && <button onClick={() => setStatus.mutate({ id: a.id, status: "completed" })} className="p-1.5 text-emerald-400" title="Mark completed"><Check className="w-4 h-4" /></button>}
                        <button onClick={() => setStatus.mutate({ id: a.id, status: "no_show" })} className="p-1.5 text-red-400/70 hover:text-red-400" title="No-show"><X className="w-4 h-4" /></button>
                        <button onClick={() => remove.mutate({ id: a.id })} className="p-1.5 text-muted-foreground/50 hover:text-foreground" title="Cancel"><Trash2 className="w-4 h-4" /></button>
                      </>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
