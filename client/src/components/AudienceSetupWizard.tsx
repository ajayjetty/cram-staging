import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Users, Upload, Check, Loader2, Sparkles, ArrowRight, Tag } from "lucide-react";

// Starter audiences we can create in one click from data the owner already has.
const STARTERS: { name: string; desc: string; criteria: any }[] = [
  { name: "Loyal regulars", desc: "Frequent, high-value customers", criteria: { minVisits: 5 } },
  { name: "Lapsed (3+ months)", desc: "Haven't visited in a while, win them back", criteria: { notVisitedForDays: 90 } },
  { name: "New customers", desc: "Recently joined", criteria: { personas: ["new"] } },
];

/** First-time guided setup: confirm customers → create starter audiences → done.
 *  Shown once (from a dismissible suggestion) so a new owner leaves with real,
 *  targetable audiences instead of a blank Audiences dialog. */
export function AudienceSetupWizard({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [step, setStep] = useState(0);

  const customers = trpc.retention.listContacts.useQuery(undefined, { enabled: open });
  const suggestedTags = trpc.retention.suggestedTags.useQuery(undefined, { enabled: open });
  const segments = trpc.segments.list.useQuery(undefined, { enabled: open });
  const create = trpc.segments.create.useMutation({
    onSuccess: () => { utils.segments.list.invalidate(); },
    onError: (e) => toast.error(e.message),
  });

  const custCount = customers.data?.length ?? 0;
  const emailCount = (customers.data ?? []).filter((c: any) => c.email && c.optInEmail).length;
  const createdNames = new Set((segments.data ?? []).map((s) => s.name.toLowerCase()));

  const goContacts = () => { onOpenChange(false); navigate("/contacts"); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> Set up your audiences</DialogTitle>
        </DialogHeader>

        {/* Stepper */}
        <div className="flex items-center gap-1.5">
          {["Customers", "Audiences", "Done"].map((label, i) => (
            <div key={label} className="flex items-center gap-1.5 flex-1">
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${i <= step ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{i + 1}</span>
              <span className={`text-xs ${i <= step ? "text-foreground" : "text-muted-foreground"}`}>{label}</span>
              {i < 2 && <span className="flex-1 h-px bg-border" />}
            </div>
          ))}
        </div>

        {/* Step 1, Customers */}
        {step === 0 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Audiences are groups of your customers. First, let's make sure your customers are in.</p>
            {custCount === 0 ? (
              <div className="rounded-lg border border-border p-4 text-center space-y-3">
                <p className="text-sm">You don't have any customers yet.</p>
                <Button onClick={goContacts}><Upload className="w-4 h-4 mr-1.5" /> Add or import customers</Button>
              </div>
            ) : (
              <div className="rounded-lg border border-border p-4 space-y-2">
                <p className="text-sm flex items-center gap-2"><Check className="w-4 h-4 text-emerald-400" /> <span><span className="font-semibold">{custCount}</span> customers, <span className="font-semibold">{emailCount}</span> reachable by email.</span></p>
                {(suggestedTags.data?.length ?? 0) > 0 && (
                  <div className="text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Tag className="w-3 h-3" /> Tip: tag them (e.g. </span>
                    {(suggestedTags.data ?? []).slice(0, 3).map((t, i) => (
                      <span key={t}>{i > 0 ? ", " : ""}<span className="text-primary">{t}</span></span>
                    ))}
                    <span>) in <button onClick={goContacts} className="text-primary underline">Contacts</button> so you can target them precisely.</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Step 2, Starter audiences */}
        {step === 1 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Create a few audiences to target. We'll build them from your customer data, you can tweak them anytime.</p>
            <div className="space-y-2">
              {STARTERS.map((s) => <StarterRow key={s.name} starter={s} created={createdNames.has(s.name.toLowerCase())} onCreate={() => create.mutate({ name: s.name, criteria: s.criteria })} creating={create.isPending && create.variables?.name === s.name} open={open} />)}
            </div>
          </div>
        )}

        {/* Step 3, Done */}
        {step === 2 && (
          <div className="space-y-3 text-center py-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/15"><Check className="w-6 h-6 text-primary" /></div>
            <p className="text-sm font-medium">You're all set.</p>
            <p className="text-sm text-muted-foreground">
              When you draft a campaign, pick an <span className="text-foreground">Audience</span>, or just tell your crew <span className="text-foreground">“email my lapsed patients about …”</span> and it targets them automatically.
            </p>
          </div>
        )}

        {/* Footer nav */}
        <div className="flex items-center justify-between pt-1">
          <Button variant="ghost" size="sm" onClick={() => (step === 0 ? onOpenChange(false) : setStep(step - 1))}>
            {step === 0 ? "Skip for now" : "Back"}
          </Button>
          {step < 2 ? (
            <Button size="sm" onClick={() => setStep(step + 1)} disabled={step === 0 && custCount === 0}>
              Next <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          ) : (
            <Button size="sm" onClick={() => onOpenChange(false)}>Done</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StarterRow({ starter, created, creating, onCreate, open }: { starter: { name: string; desc: string; criteria: any }; created: boolean; creating: boolean; onCreate: () => void; open: boolean }) {
  const preview = trpc.segments.preview.useQuery({ criteria: starter.criteria }, { enabled: open });
  const reach = preview.data?.emailCount;
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border p-3">
      <div className="flex-1 min-w-0">
        <p className="font-medium text-sm">{starter.name}</p>
        <p className="text-[11px] text-muted-foreground">{starter.desc}{reach != null ? ` · ${reach} reachable` : ""}</p>
      </div>
      {created ? (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-400"><Check className="w-3.5 h-3.5" /> Added</span>
      ) : (
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onCreate} disabled={creating}>
          {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Create"}
        </Button>
      )}
    </div>
  );
}
