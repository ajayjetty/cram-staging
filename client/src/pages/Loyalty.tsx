import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Award, Loader2, Gift, Plus, Check, Star } from "lucide-react";

export default function LoyaltyPage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const cfg = trpc.loyalty.get.useQuery(undefined, { enabled: isAuthenticated });
  const members = trpc.loyalty.members.useQuery(undefined, { enabled: isAuthenticated && !!cfg.data?.supported });
  useFocusParam(!members.isLoading); // ?focus=<customerId> from a loyalty receipt -> scroll to & flash
  const customers = trpc.loyalty.eligibleCustomers.useQuery(undefined, { enabled: isAuthenticated && !!cfg.data?.supported });

  const [form, setForm] = useState({ name: "Loyalty Rewards", threshold: 10, reward: "", earnLabel: "visit", active: true });
  useEffect(() => {
    if (cfg.data?.program) {
      const p = cfg.data.program;
      setForm({ name: p.name, threshold: p.threshold, reward: p.reward, earnLabel: p.earnLabel, active: p.active });
    }
  }, [cfg.data?.program]);

  const save = trpc.loyalty.save.useMutation({
    onSuccess: () => { utils.loyalty.get.invalidate(); toast.success("Loyalty program saved"); },
    onError: (e) => toast.error(e.message),
  });
  const [visitCustomer, setVisitCustomer] = useState("");
  const recordVisit = trpc.loyalty.recordVisit.useMutation({
    onSuccess: (r: any) => {
      utils.loyalty.members.invalidate();
      setVisitCustomer("");
      r.earned ? toast.success(`🎉 Reward earned, "${r.reward}"!`) : toast.success(`Visit logged, ${r.punches}/${r.threshold}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const redeem = trpc.loyalty.redeem.useMutation({
    onSuccess: () => { utils.loyalty.members.invalidate(); toast.success("Reward redeemed"); },
    onError: (e) => toast.error(e.message),
  });

  if (cfg.isLoading) return <DashboardLayout><div className="p-10 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" /></div></DashboardLayout>;

  // Vertical gate: loyalty isn't shown for business types where it doesn't fit.
  if (!cfg.data?.supported) {
    return (
      <DashboardLayout>
        <div className="max-w-2xl mx-auto px-6 py-16 text-center">
          <Award className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold mb-2">Loyalty isn't a fit for your business type</h1>
          <p className="text-muted-foreground text-sm">Punch-card loyalty works best for businesses people visit often, cafés, restaurants, salons, gyms, retail. For your industry we focus on the tools that move the needle (reviews, referrals, and outreach) instead.</p>
        </div>
      </DashboardLayout>
    );
  }

  const program = cfg.data.program;
  const threshold = form.threshold || 10;

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Award className="w-6 h-6 text-primary" /> Loyalty</h1>
          <p className="text-muted-foreground text-sm mt-1">A simple punch card that turns first-timers into regulars. Log a visit and we track everything, you (or your assistant) can even do it by voice from the command bar.</p>
        </div>

        {/* Program config */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold mb-3">{program ? "Your program" : "Set up your program"}</h2>
          <div className="grid sm:grid-cols-[1fr_auto_1fr] gap-2 items-end">
            <div>
              <label className="text-xs text-muted-foreground">Buy this many</label>
              <Input type="number" min={2} max={100} value={form.threshold} onChange={(e) => setForm({ ...form, threshold: +e.target.value })} />
            </div>
            <div className="text-center text-muted-foreground pb-2">→ get</div>
            <div>
              <label className="text-xs text-muted-foreground">This reward</label>
              <Input placeholder="e.g. a free Like It Creation" value={form.reward} onChange={(e) => setForm({ ...form, reward: e.target.value })} />
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <label className="text-xs text-muted-foreground">Each punch = </label>
            <select value={form.earnLabel} onChange={(e) => setForm({ ...form, earnLabel: e.target.value })} className="h-8 rounded-md border border-border bg-background px-2 text-sm">
              <option value="visit">a visit</option>
              <option value="purchase">a purchase</option>
            </select>
            <label className="ml-auto flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active
            </label>
          </div>
          <div className="flex justify-end mt-3">
            <Button disabled={!form.reward.trim() || save.isPending} onClick={() => save.mutate(form as any)}>
              {save.isPending ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Check className="w-4 h-4 mr-1.5" />}{program ? "Save changes" : "Create program"}
            </Button>
          </div>
          {program && <p className="text-sm mt-3 rounded-lg bg-primary/5 border border-primary/20 p-2.5 text-center"><Gift className="w-4 h-4 inline mr-1 text-primary" /> <strong>Buy {threshold}, get {form.reward || program.reward}</strong></p>}
        </div>

        {program && (
          <>
            {/* Record a visit */}
            <div className="rounded-xl border border-border bg-card p-4">
              <h2 className="font-semibold mb-2 flex items-center gap-2"><Plus className="w-4 h-4 text-primary" /> Log a visit</h2>
              <div className="flex gap-2">
                <select value={visitCustomer} onChange={(e) => setVisitCustomer(e.target.value)} className="flex-1 h-9 rounded-md border border-border bg-background px-3 text-sm">
                  <option value="">Choose a customer…</option>
                  {(customers.data ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <Button disabled={!visitCustomer || recordVisit.isPending} onClick={() => recordVisit.mutate({ customerId: +visitCustomer })}>
                  {recordVisit.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add punch"}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">Tip: your assistant can do this too, "log a visit for Maria."</p>
            </div>

            {/* Members */}
            <div>
              <h2 className="font-semibold mb-3">Members {members.data?.length ? `(${members.data.length})` : ""}</h2>
              {(members.data?.length ?? 0) === 0 ? (
                <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No members yet, log a visit above to start someone's punch card.</div>
              ) : (
                <div className="space-y-2">
                  {members.data!.map((m: any) => {
                    const unredeemed = (m.rewardsEarned ?? 0) - (m.rewardsRedeemed ?? 0);
                    const closeToReward = m.punches >= threshold - 1;
                    return (
                      <div key={m.id} data-focus-id={String(m.customerId ?? m.id)} className="scroll-mt-24 rounded-xl border border-border bg-card p-4 flex items-center gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm truncate">{m.name ?? "Customer"}</span>
                            {closeToReward && <span className="text-[10px] rounded-full bg-amber-500/15 text-amber-400 px-1.5 py-0.5">1 away!</span>}
                            {unredeemed > 0 && <span className="text-[10px] rounded-full bg-emerald-500/15 text-emerald-400 px-1.5 py-0.5">reward ready</span>}
                          </div>
                          {/* punch progress */}
                          <div className="flex gap-1 mt-2 flex-wrap">
                            {Array.from({ length: threshold }).map((_, i) => (
                              <div key={i} className={`w-4 h-4 rounded-full border ${i < m.punches ? "bg-primary border-primary" : "border-border"}`} />
                            ))}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-1">{m.punches}/{threshold} · {m.rewardsEarned ?? 0} earned · {m.rewardsRedeemed ?? 0} redeemed</div>
                        </div>
                        {unredeemed > 0 && (
                          <Button size="sm" variant="outline" disabled={redeem.isPending} onClick={() => redeem.mutate({ memberId: m.id })}>
                            <Star className="w-3.5 h-3.5 mr-1" /> Redeem
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
