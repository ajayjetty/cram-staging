import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFocusParam } from "@/hooks/useFocusParam";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { Tag, Sparkles, Loader2, Trash2, Clock, CheckCircle2, CalendarClock, Archive } from "lucide-react";

const DEAL_TYPES = [
  { key: "percent_off", label: "% off" },
  { key: "bogo", label: "BOGO" },
  { key: "freebie", label: "Freebie" },
  { key: "bundle", label: "Bundle" },
  { key: "event", label: "Event" },
  { key: "other", label: "Other" },
];
const AUDIENCES = [
  { key: "all", label: "All customers" },
  { key: "new", label: "New" },
  { key: "lapsed", label: "Lapsed" },
  { key: "vip", label: "VIP" },
  { key: "loyalty", label: "Loyalty" },
];

const LIVE_BADGE: Record<string, { label: string; cls: string; icon: any }> = {
  active: { label: "Live", cls: "bg-emerald-500/15 text-emerald-400", icon: CheckCircle2 },
  scheduled: { label: "Scheduled", cls: "bg-blue-500/15 text-blue-400", icon: CalendarClock },
  expired: { label: "Expired", cls: "bg-muted text-muted-foreground", icon: Clock },
  draft: { label: "Draft", cls: "bg-amber-500/15 text-amber-400", icon: Clock },
  archived: { label: "Archived", cls: "bg-muted text-muted-foreground", icon: Archive },
};

export default function OffersPage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const offers = trpc.offers.list.useQuery(undefined, { enabled: isAuthenticated });
  useFocusParam(!offers.isLoading); // ?focus=<offerId> from a feed deep-link → scroll to & flash it
  const refresh = () => utils.offers.list.invalidate();

  const [form, setForm] = useState({ title: "", value: "", description: "", dealType: "percent_off", audience: "all", endsAt: "" });
  const create = trpc.offers.create.useMutation({
    onSuccess: () => { setForm({ title: "", value: "", description: "", dealType: "percent_off", audience: "all", endsAt: "" }); refresh(); toast.success("Offer created, live now"); },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.offers.remove.useMutation({ onSuccess: () => { refresh(); toast.success("Offer removed"); } });
  const update = trpc.offers.update.useMutation({ onSuccess: refresh });

  function submit() {
    if (!form.title.trim()) return;
    create.mutate({
      title: form.title.trim(),
      value: form.value.trim() || undefined,
      description: form.description.trim() || undefined,
      dealType: form.dealType as any,
      audience: form.audience as any,
      endsAt: form.endsAt ? new Date(form.endsAt) : undefined,
    });
  }

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Tag className="w-6 h-6 text-primary" /> Offers</h1>
          <p className="text-muted-foreground text-sm mt-1">Your promotions in one place. Every active offer is automatically used by your marketing <strong className="text-foreground">and</strong> your AI receptionist, and stops the moment it expires.</p>
        </div>

        {/* Create */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-3"><Sparkles className="w-4 h-4 text-primary" /> New offer</h2>
          <div className="grid sm:grid-cols-2 gap-2 mb-2">
            <Input placeholder="Title (e.g. Weekend BOGO Sundae)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input placeholder="The deal (e.g. 20% off, free topping)" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </div>
          <Input placeholder="Details / fine print (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mb-2" />
          <div className="grid sm:grid-cols-3 gap-2 mb-2">
            <select value={form.dealType} onChange={(e) => setForm({ ...form, dealType: e.target.value })} className="h-9 rounded-md border border-border bg-background px-3 text-sm">
              {DEAL_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
            <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} className="h-9 rounded-md border border-border bg-background px-3 text-sm">
              {AUDIENCES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
            <input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} title="Ends on (optional)" className="h-9 rounded-md border border-border bg-background px-3 text-sm text-muted-foreground" />
          </div>
          <div className="flex justify-end">
            <Button disabled={!form.title.trim() || create.isPending} onClick={submit}>
              {create.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Creating…</> : <><Tag className="w-4 h-4 mr-1.5" /> Create offer</>}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-2">Tip: you can also just tell your assistant, "we're doing 20% off cakes this weekend", and it'll create the offer for you.</p>
        </div>

        {/* List */}
        <div className="space-y-2">
          {offers.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : (offers.data?.length ?? 0) === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No offers yet, create one above or ask your assistant.</div>
          ) : offers.data!.map((o: any) => {
            const badge = LIVE_BADGE[o.live] ?? LIVE_BADGE.active;
            return (
              <div key={o.id} data-focus-id={String(o.id)} className="scroll-mt-20 rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[11px] rounded-full px-2 py-0.5 inline-flex items-center gap-1 ${badge.cls}`}><badge.icon className="w-3 h-3" /> {badge.label}</span>
                      <span className="font-semibold">{o.title}</span>
                      {o.value && <span className="text-sm text-primary">{o.value}</span>}
                    </div>
                    {o.description && <p className="text-sm text-muted-foreground mt-1">{o.description}</p>}
                    <div className="text-[11px] text-muted-foreground mt-1.5 flex flex-wrap gap-x-3">
                      <span className="capitalize">{(o.dealType ?? "").replace("_", " ")}</span>
                      {o.audience && o.audience !== "all" && <span>{o.audience} customers</span>}
                      {o.endsAt && <span>ends {new Date(o.endsAt).toLocaleDateString()}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {o.live === "active" || o.live === "scheduled"
                      ? <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => update.mutate({ id: o.id, status: "archived" })}>End</Button>
                      : o.live === "expired" || o.live === "archived"
                      ? <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => update.mutate({ id: o.id, status: "active", endsAt: null })}>Reactivate</Button>
                      : null}
                    <button onClick={() => remove.mutate({ id: o.id })} title="Delete" className="p-2 text-muted-foreground/50 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </DashboardLayout>
  );
}
