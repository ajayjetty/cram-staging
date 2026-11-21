import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { useFocusParam } from "@/hooks/useFocusParam";
import MicrositeEditor from "@/components/MicrositeEditor";
import { useEffect, useRef, useState } from "react";
import { useSearch } from "wouter";
import { toast } from "sonner";
import {
  Newspaper, Sparkles, Loader2, ExternalLink, Copy, Trash2, Eye, Globe, Rocket, RotateCcw,
  Inbox, Mail, Phone, PencilLine,
} from "lucide-react";

const TEMPLATES = [
  { key: "event", label: "Event" },
  { key: "neighborhood", label: "Neighborhood" },
  { key: "seasonal", label: "Seasonal promo" },
  { key: "persona", label: "Persona" },
  { key: "post_event", label: "Post-event recap" },
  { key: "post", label: "Blog post" },
] as const;

export default function MicrositesPage() {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const sites = trpc.microsites.list.useQuery(undefined, { enabled: isAuthenticated });
  const refresh = () => utils.microsites.list.invalidate();
  useFocusParam(!sites.isLoading); // scroll to & flash a microsite deep-linked from an Opportunity

  const [form, setForm] = useState({ templateType: "event", title: "", topic: "" });
  const create = trpc.microsites.create.useMutation({
    onSuccess: () => { setForm({ templateType: "event", title: "", topic: "" }); refresh(); toast.success("Landing page drafted, review & publish"); },
    onError: (e) => toast.error(e.message),
  });
  const publish = trpc.microsites.publish.useMutation({ onSuccess: () => { refresh(); toast.success("Published, live on Google-ready URL"); }, onError: (e) => toast.error(e.message) });
  const unpublish = trpc.microsites.unpublish.useMutation({ onSuccess: refresh });
  const remove = trpc.microsites.remove.useMutation({ onSuccess: refresh });
  // Which microsite is open in the full editor. Held as an ID (not the row) so the
  // panel keeps seeing fresh data after each list invalidation.
  const [editingId, setEditingId] = useState<number | null>(null);
  const editing = editingId == null ? null : (sites.data ?? []).find((m: any) => m.id === editingId) ?? null;

  // Deep link: ?focus=<id>&edit=1 opens that page's editor directly. This is what the
  // assistant's "Open full editor →" chip links to, so a quick chat edit can escalate
  // to the full surface without the owner hunting for the row. `useFocusParam` above
  // already scrolls/flashes the matching card; this adds the auto-open.
  const search = useSearch();
  const openedRef = useRef<string | null>(null);
  // Optional `&group=when|what|action|fineprint` opens straight to one section, so a chat
  // prompt like "set the date" lands on the date pickers rather than a collapsed panel.
  const initialGroup = (["when", "what", "action", "fineprint"] as const)
    .find((g) => g === new URLSearchParams(search).get("group")) ?? null;
  useEffect(() => {
    const params = new URLSearchParams(search);
    const focus = params.get("focus");
    const wantsEdit = params.get("edit") === "1";
    if (!focus || !wantsEdit || openedRef.current === focus) return;
    if (sites.isLoading) return; // rows aren't in yet, retry once they land
    const match = (sites.data ?? []).find((m: any) => String(m.id) === focus);
    if (!match) return;
    openedRef.current = focus;
    setEditingId(match.id);
  }, [search, sites.data, sites.isLoading]);

  // Which microsite's form responses are being viewed (null = modal closed).
  const [responsesFor, setResponsesFor] = useState<any | null>(null);
  const responses = trpc.microsites.leads.useQuery(
    { micrositeId: responsesFor?.id ?? 0 },
    { enabled: !!responsesFor },
  );

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Newspaper className="w-6 h-6 text-primary" /> Microsites</h1>
          <p className="text-muted-foreground text-sm mt-1">AI-generated, SEO/AI-search landing pages, live on a Google-ready URL in minutes.</p>
        </div>

        {/* Create */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-3"><Sparkles className="w-4 h-4 text-primary" /> New landing page</h2>
          <div className="grid sm:grid-cols-[160px_1fr] gap-2 mb-2">
            <select
              value={form.templateType}
              onChange={(e) => setForm({ ...form, templateType: e.target.value })}
              className="h-9 rounded-md border border-border bg-background px-3 text-sm"
            >
              {TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <Input placeholder="Title / focus (e.g. World Cup Watch Party, or Downtown location)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <Input placeholder="Extra details for the AI (optional)" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="mb-2" />
          <div className="flex justify-end">
            <Button disabled={!form.title.trim() || create.isPending} onClick={() => create.mutate({ templateType: form.templateType as any, title: form.title, topic: form.topic || undefined })}>
              {create.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Generating…</> : <><Sparkles className="w-4 h-4 mr-1.5" /> Generate page</>}
            </Button>
          </div>
        </div>

        {/* List */}
        <div className="space-y-3">
          {sites.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : (sites.data?.length ?? 0) === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">No landing pages yet, generate your first one above.</div>
          ) : sites.data!.map((m: any) => {
            const url = `${origin}/s/${m.slug}`;
            const published = m.status === "published";
            return (
              <div key={m.id} data-focus-id={String(m.id)} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{m.title}</span>
                      <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground capitalize">{m.templateType.replace("_", " ")}</span>
                      <span className={`text-[11px] rounded-full px-2 py-0.5 ${published ? "bg-emerald-500/15 text-emerald-400" : "bg-slate-500/15 text-slate-400"}`}>{published ? "published" : "draft"}</span>
                      {published && <span className="text-[11px] text-muted-foreground flex items-center gap-1"><Eye className="w-3 h-3" /> {m.views}</span>}
                    </div>
                    <p className="text-sm text-muted-foreground mt-1 line-clamp-1">{m.metaDescription}</p>
                    {published && (
                      <div className="flex items-center gap-2 mt-2 text-xs">
                        <Globe className="w-3.5 h-3.5 text-primary shrink-0" />
                        <a href={url} target="_blank" rel="noreferrer" className="text-primary hover:underline truncate">{url}</a>
                        <button onClick={() => { navigator.clipboard?.writeText(url); toast.success("URL copied"); }} title="Copy" className="text-muted-foreground hover:text-foreground"><Copy className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {/* Primary affordance: this is the "review the page" surface, every
                        specific the page states is set here, and nowhere else. */}
                    <Button size="sm" onClick={() => setEditingId(m.id)}>
                      <PencilLine className="w-3.5 h-3.5 mr-1" /> Edit &amp; review
                    </Button>
                    {published
                      ? <>
                          <Button size="sm" variant="outline" onClick={() => setResponsesFor(m)}>
                            <Inbox className="w-3.5 h-3.5 mr-1" /> Responses{m.leadCount ? ` (${m.leadCount})` : ""}
                          </Button>
                          <Button size="sm" variant="outline" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1" /> View</a></Button>
                          <Button size="sm" variant="ghost" onClick={() => unpublish.mutate({ id: m.id })}><RotateCcw className="w-3.5 h-3.5 mr-1" /> Unpublish</Button>
                        </>
                      : <Button size="sm" onClick={() => publish.mutate({ id: m.id })} disabled={publish.isPending}><Rocket className="w-3.5 h-3.5 mr-1" /> Publish</Button>}
                    <button onClick={() => remove.mutate({ id: m.id })} title="Delete" className="p-2 text-muted-foreground/50 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full edit + review panel, facts, copy, and a live preview of the real page */}
      <MicrositeEditor
        site={editing}
        open={!!editing}
        onOpenChange={(o) => { if (!o) setEditingId(null); }}
        onSaved={refresh}
        initialGroup={initialGroup}
      />

      {/* Form responses (leads) captured by a microsite */}
      <Dialog open={!!responsesFor} onOpenChange={(o) => { if (!o) setResponsesFor(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Inbox className="w-4 h-4" /> Responses, {responsesFor?.title}</DialogTitle>
          </DialogHeader>
          {responses.isLoading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading…</p>
          ) : (responses.data?.length ?? 0) === 0 ? (
            <div className="py-10 text-center">
              <Inbox className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm font-medium">No responses yet</p>
              <p className="text-xs text-muted-foreground mt-1">People who submit this page's form will show up here.</p>
            </div>
          ) : (
            <div className="max-h-[26rem] overflow-y-auto -mx-1 px-1 divide-y divide-border">
              {responses.data!.map((l: any) => (
                <div key={l.id} className="py-3">
                  <div className="text-sm font-medium">{l.name || "-"}</div>
                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                    {l.email && <a href={`mailto:${l.email}`} className="flex items-center gap-1 hover:text-foreground"><Mail className="w-3 h-3" />{l.email}</a>}
                    {l.phone && <a href={`tel:${l.phone}`} className="flex items-center gap-1 hover:text-foreground"><Phone className="w-3 h-3" />{l.phone}</a>}
                    <span>{new Date(l.createdAt).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
