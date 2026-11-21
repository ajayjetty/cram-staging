import { useEffect, useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Users, Plus, Trash2, Loader2, Pencil, Check, X } from "lucide-react";

const PERSONAS = [
  { key: "new", label: "New" },
  { key: "regular", label: "Regulars" },
  { key: "occasional", label: "Occasional" },
  { key: "lapsed", label: "Lapsed" },
  { key: "lost", label: "Lost" },
];

type Criteria = {
  personas?: string[];
  tags?: string[];
  minVisits?: number;
  visitedWithinDays?: number;
  notVisitedForDays?: number;
};

/** Manage reusable audiences (segments) for targeted email, build filters over the
 *  data you already store (persona, tags, visits, recency) with a live match count. */
export function SegmentsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const utils = trpc.useUtils();
  const segments = trpc.segments.list.useQuery(undefined, { enabled: open });

  const [editingId, setEditingId] = useState<number | null>(null); // null = not building; -1 = new
  const [name, setName] = useState("");
  const [personas, setPersonas] = useState<string[]>([]);
  const [tagsInput, setTagsInput] = useState("");
  const [minVisits, setMinVisits] = useState("");
  const [visitedWithin, setVisitedWithin] = useState("");
  const [notVisitedFor, setNotVisitedFor] = useState("");

  const building = editingId !== null;
  const resetForm = () => { setEditingId(null); setName(""); setPersonas([]); setTagsInput(""); setMinVisits(""); setVisitedWithin(""); setNotVisitedFor(""); };
  useEffect(() => { if (!open) resetForm(); }, [open]);

  const criteria: Criteria = useMemo(() => {
    const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
    return {
      personas: personas.length ? personas : undefined,
      tags: tags.length ? tags : undefined,
      minVisits: minVisits.trim() ? Math.max(0, Number(minVisits)) : undefined,
      visitedWithinDays: visitedWithin.trim() ? Math.max(1, Number(visitedWithin)) : undefined,
      notVisitedForDays: notVisitedFor.trim() ? Math.max(1, Number(notVisitedFor)) : undefined,
    };
  }, [personas, tagsInput, minVisits, visitedWithin, notVisitedFor]);

  // Debounce the criteria feeding the live preview so we don't query on every keystroke.
  const [debounced, setDebounced] = useState(criteria);
  useEffect(() => { const t = setTimeout(() => setDebounced(criteria), 300); return () => clearTimeout(t); }, [criteria]);
  const preview = trpc.segments.preview.useQuery({ criteria: debounced }, { enabled: open && building, placeholderData: (p) => p });

  const create = trpc.segments.create.useMutation({ onSuccess: () => { utils.segments.list.invalidate(); toast.success("Audience saved"); resetForm(); } });
  const update = trpc.segments.update.useMutation({ onSuccess: () => { utils.segments.list.invalidate(); toast.success("Audience updated"); resetForm(); } });
  const del = trpc.segments.delete.useMutation({ onSuccess: () => utils.segments.list.invalidate() });

  const startEdit = (s: any) => {
    setEditingId(s.id);
    setName(s.name);
    setPersonas(s.criteria.personas ?? []);
    setTagsInput((s.criteria.tags ?? []).join(", "));
    setMinVisits(s.criteria.minVisits != null ? String(s.criteria.minVisits) : "");
    setVisitedWithin(s.criteria.visitedWithinDays != null ? String(s.criteria.visitedWithinDays) : "");
    setNotVisitedFor(s.criteria.notVisitedForDays != null ? String(s.criteria.notVisitedForDays) : "");
  };
  const save = () => {
    if (!name.trim()) { toast.error("Name your audience"); return; }
    if (editingId && editingId > 0) update.mutate({ id: editingId, name: name.trim(), criteria });
    else create.mutate({ name: name.trim(), criteria });
  };
  const saving = create.isPending || update.isPending;

  const togglePersona = (k: string) => setPersonas((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k])); // parse-only: membership in a typed list, our own keys or ids

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users className="w-4 h-4 text-primary" /> Audiences</DialogTitle>
        </DialogHeader>

        {/* Saved segments */}
        <div className="space-y-2 max-h-56 overflow-y-auto">
          {segments.isLoading ? (
            <div className="py-6 text-center"><Loader2 className="w-4 h-4 animate-spin mx-auto text-muted-foreground" /></div>
          ) : (segments.data?.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground py-2">No audiences yet, build one below to target your emails.</p>
          ) : (
            segments.data!.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-lg border border-border p-2.5">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">{s.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{s.description}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{s.emailCount}<span className="opacity-60">/{s.matchCount}</span></span>
                <button onClick={() => startEdit(s)} className="p-1 text-muted-foreground hover:text-foreground" title="Edit"><Pencil className="w-3.5 h-3.5" /></button>
                <button onClick={() => del.mutate({ id: s.id })} className="p-1 text-muted-foreground/60 hover:text-destructive" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))
          )}
        </div>

        {!building ? (
          <Button variant="outline" size="sm" onClick={() => setEditingId(-1)} className="w-full"><Plus className="w-4 h-4 mr-1.5" /> New audience</Button>
        ) : (
          <div className="rounded-xl border border-border p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{editingId && editingId > 0 ? "Edit audience" : "New audience"}</span>
              <button onClick={resetForm} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
            </div>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Audience name (e.g. Rock fans, last 90 days)" className="h-9" />

            <div className="space-y-1.5">
              <Label className="text-xs">Customer type</Label>
              <div className="flex flex-wrap gap-1.5">
                {PERSONAS.map((p) => (
                  <button key={p.key} onClick={() => togglePersona(p.key)} className={`text-xs rounded-full border px-2.5 py-1 transition-colors ${personas.includes(p.key) ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>{p.label}</button> // parse-only: membership in a typed list, our own keys or ids
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Tags / interests <span className="text-muted-foreground/60">(comma-separated, matches any)</span></Label>
              <Input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="e.g. rock, VIP, jazz" className="h-9" />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1"><Label className="text-[11px]">Min visits</Label><Input value={minVisits} onChange={(e) => setMinVisits(e.target.value.replace(/\D/g, ""))} placeholder="-" className="h-9" /></div>{/* parse-only: digits in a number field */}
              <div className="space-y-1"><Label className="text-[11px]">Visited ≤ days</Label><Input value={visitedWithin} onChange={(e) => setVisitedWithin(e.target.value.replace(/\D/g, ""))} placeholder="-" className="h-9" /></div>{/* parse-only: digits in a number field */}
              <div className="space-y-1"><Label className="text-[11px]">Not seen ≥ days</Label><Input value={notVisitedFor} onChange={(e) => setNotVisitedFor(e.target.value.replace(/\D/g, ""))} placeholder="-" className="h-9" /></div>{/* parse-only: digits in a number field */}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted-foreground">
                {preview.data ? <><span className="font-semibold text-foreground">{preview.data.emailCount}</span> reachable · {preview.data.matchCount} match</> : "…"}
              </span>
              <Button size="sm" onClick={save} disabled={saving || !name.trim()}>
                {saving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                {editingId && editingId > 0 ? "Update" : "Save audience"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
