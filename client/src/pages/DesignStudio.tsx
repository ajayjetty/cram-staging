import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { Printer, Sparkles, Loader2, ExternalLink, Trash2, FileText, Maximize2 } from "lucide-react";
import { MorphingDialog, MorphingDialogTrigger, MorphingDialogContainer, MorphingDialogContent, MorphingDialogClose } from "@/components/motion/morphing-dialog";
import { Reveal } from "@/components/motion/reveal";

const TYPES = [
  { key: "flyer", label: "Flyer" },
  { key: "poster", label: "Poster" },
  { key: "menu", label: "Menu" },
  { key: "business_card", label: "Business card" },
  { key: "table_tent", label: "Table tent" },
  { key: "brochure", label: "Brochure" },
] as const;
const LABEL: Record<string, string> = Object.fromEntries(TYPES.map((t) => [t.key, t.label]));

export default function DesignStudioPage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const assets = trpc.design.list.useQuery(undefined, { enabled: isAuthenticated });
  useFocusParam(!assets.isLoading); // ?focus=<assetId> from a feed link -> scroll to & flash it
  const [form, setForm] = useState({ assetType: "flyer", topic: "" });

  const generate = trpc.design.generate.useMutation({
    onSuccess: () => { setForm({ assetType: "flyer", topic: "" }); utils.design.list.invalidate(); toast.success("Design ready, open to print"); },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.design.remove.useMutation({ onSuccess: () => utils.design.list.invalidate() });
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Printer className="w-6 h-6 text-primary" /> Design Studio</h1>
          <p className="text-muted-foreground text-sm mt-1">AI-designed, print-ready flyers, menus, posters & cards, with your info and a QR code. Print or save as PDF.</p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-3"><Sparkles className="w-4 h-4 text-primary" /> New design</h2>
          <div className="grid sm:grid-cols-[170px_1fr] gap-2 mb-2">
            <select value={form.assetType} onChange={(e) => setForm({ ...form, assetType: e.target.value })} className="h-9 rounded-md border border-border bg-background px-3 text-sm">
              {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <Input placeholder="What's it for? (e.g. Friday happy hour, new patient special, fall menu)" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
          </div>
          <div className="flex justify-end">
            <Button disabled={!form.topic.trim() || generate.isPending} onClick={() => generate.mutate({ assetType: form.assetType as any, topic: form.topic })}>
              {generate.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Designing…</> : <><Sparkles className="w-4 h-4 mr-1.5" /> Design it</>}
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          {assets.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : (assets.data?.length ?? 0) === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No designs yet, make your first one above.</div>
          ) : assets.data!.map((a: any, i: number) => (
            <Reveal key={a.id} index={i}>
            <div data-focus-id={String(a.id)} className="scroll-mt-24 rounded-xl border border-border bg-card p-4 flex items-start gap-3">
              {a.imageUrl ? (
                <MorphingDialog>
                  <MorphingDialogTrigger className="group relative shrink-0">
                    <img src={a.imageUrl} alt="" className="w-12 h-12 rounded-lg object-cover border border-border transition group-hover:ring-2 group-hover:ring-primary/50" />
                    <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/0 group-hover:bg-black/40 transition-colors">
                      <Maximize2 className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                  </MorphingDialogTrigger>
                  <MorphingDialogContainer>
                    <MorphingDialogContent style={{ borderRadius: 16 }} className="relative flex w-full max-w-md max-h-[88vh] flex-col border border-border bg-card shadow-2xl">
                      <MorphingDialogClose className="bg-zinc-900/60 text-white hover:bg-zinc-900/80" />
                      <img src={a.imageUrl} alt="" className="w-full max-h-[64vh] object-contain bg-black/30" />
                      <div className="p-4 border-t border-border">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-lg leading-tight">{a.headline || a.title}</span>
                          <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{LABEL[a.assetType] ?? a.assetType}</span>
                        </div>
                        {a.subhead && <p className="text-sm text-muted-foreground mt-1">{a.subhead}</p>}
                        <Button size="sm" className="mt-3" asChild><a href={`${origin}/print/${a.id}`} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open / Print</a></Button>
                      </div>
                    </MorphingDialogContent>
                  </MorphingDialogContainer>
                </MorphingDialog>
              ) : (
                <div className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0" style={{ background: (a.accent || "#4f46e5") + "22", color: a.accent || "#4f46e5" }}><FileText className="w-5 h-5" /></div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold">{a.headline || a.title}</span>
                  <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{LABEL[a.assetType] ?? a.assetType}</span>
                </div>
                {a.subhead && <p className="text-sm text-muted-foreground mt-0.5 line-clamp-1">{a.subhead}</p>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="outline" asChild><a href={`${origin}/print/${a.id}`} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1" /> Open / Print</a></Button>
                <button onClick={() => remove.mutate({ id: a.id })} title="Delete" className="p-2 text-muted-foreground/50 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
            </Reveal>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
