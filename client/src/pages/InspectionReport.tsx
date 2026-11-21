import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Loader2, CheckCircle2, AlertTriangle, ShieldCheck, Check, X, Phone, Wrench } from "lucide-react";

const COND: Record<string, { label: string; cls: string; icon: any }> = {
  good: { label: "Looks good", cls: "text-emerald-400 border-emerald-500/30 bg-emerald-500/5", icon: CheckCircle2 },
  attention: { label: "Needs attention soon", cls: "text-amber-400 border-amber-500/30 bg-amber-500/5", icon: AlertTriangle },
  urgent: { label: "Needs attention now", cls: "text-rose-400 border-rose-500/30 bg-rose-500/5", icon: AlertTriangle },
};

export default function InspectionReport({ token }: { token: string }) {
  const q = trpc.auto.publicInspection.useQuery({ token }, { retry: false });
  const utils = trpc.useUtils();
  const decide = trpc.auto.decideItem.useMutation({ onSuccess: () => utils.auto.publicInspection.invalidate() });
  const [busy, setBusy] = useState<number | null>(null);

  if (q.isLoading) return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f]"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!q.data) return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] text-white/50 text-sm">This inspection link isn't available.</div>;

  const { business: biz, vehicle, mileage, summary, items } = q.data;
  const flagged = items.filter((i) => i.condition !== "good");
  const total = flagged.filter((i) => i.decision !== "declined").reduce((s, i) => s + (i.price ?? 0), 0);
  const act = (id: number, decision: "approved" | "declined") => { setBusy(id); decide.mutate({ token, itemId: id, decision }, { onSettled: () => setBusy(null) }); };

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <div className="max-w-2xl mx-auto px-5 py-8">
        <div className="flex items-center gap-3 mb-1">
          <ShieldCheck className="w-6 h-6 text-primary" />
          <div className="text-xs uppercase tracking-widest text-primary/80">Digital vehicle inspection</div>
        </div>
        <h1 className="font-display text-2xl font-bold">{vehicle?.label ?? "Your vehicle"}</h1>
        <div className="text-sm text-white/50">{biz?.name}{mileage ? ` · ${mileage.toLocaleString()} mi` : ""}{vehicle?.plate ? ` · ${vehicle.plate}` : ""}</div>

        {summary && <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm leading-relaxed">{summary}</div>}

        {/* Line items */}
        <div className="mt-5 space-y-3">
          {items.map((it) => {
            const c = COND[it.condition] ?? COND.good;
            return (
              <div key={it.id} className={`rounded-2xl border p-4 ${c.cls}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium"><c.icon className="w-4 h-4" /> {it.area}</div>
                  <span className="text-xs opacity-80">{c.label}</span>
                </div>
                {it.photoUrl && <img src={it.photoUrl} alt="" className="mt-2 rounded-lg w-full max-h-52 object-cover" />}
                {it.explanation && <p className="text-sm text-white/80 mt-2">{it.explanation}</p>}
                {it.condition !== "good" && (
                  <div className="flex items-center justify-between gap-2 mt-3">
                    {it.price ? <span className="text-sm font-semibold">${it.price}</span> : <span />}
                    {it.decision ? (
                      <span className={`text-xs inline-flex items-center gap-1 ${it.decision === "approved" ? "text-emerald-400" : "text-white/40"}`}>{it.decision === "approved" ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />} {it.decision}</span>
                    ) : (
                      <div className="flex gap-2">
                        <button disabled={busy === it.id} onClick={() => act(it.id, "declined")} className="text-xs rounded-lg border border-white/15 px-3 py-1.5 text-white/60 hover:text-white">Not now</button>
                        <button disabled={busy === it.id} onClick={() => act(it.id, "approved")} className="text-xs rounded-lg bg-primary text-primary-foreground px-3 py-1.5 font-medium inline-flex items-center gap-1">{busy === it.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Total + call */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-white/50">Approved work total</div>
            <div className="text-2xl font-bold">${total.toLocaleString()}</div>
          </div>
          {biz?.phone && <a href={`tel:${biz.phone}`} className="rounded-xl bg-primary text-primary-foreground px-4 py-2.5 font-semibold inline-flex items-center gap-2"><Phone className="w-4 h-4" /> Call the shop</a>}
        </div>
        <div className="text-center text-[11px] text-white/30 mt-8 flex items-center justify-center gap-1"><Wrench className="w-3 h-3" /> Transparent inspection powered by Cram</div>
      </div>
    </div>
  );
}
