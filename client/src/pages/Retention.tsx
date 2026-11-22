import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { notImportedSaid, rowsOf } from "@shared/rowCells";
import {
  Users, UserPlus, Upload, CalendarPlus, Sparkles, Loader2, Trash2,
  Mail, MessageSquare, Megaphone, ArrowRight, Pencil, Plus, X, Search, Clock, CalendarClock, ChevronDown,
} from "lucide-react";

// "When did you last see them?" presets → a representative last-visit date. Persona
// derives from it (≤30d active, 31–90d lapsed, 90d+ lost), so owners categorize a list
// by answering a plain question instead of guessing a label.
const LAST_SEEN = [
  { label: "This week", days: 3 },
  { label: "This month", days: 20 },
  { label: "1 to 3 months ago", days: 60 },
  { label: "3 to 6 months ago", days: 135 },
  { label: "6 to 12 months ago", days: 240 },
  { label: "Over a year ago", days: 400 },
];
const daysAgoISO = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

// Membership terms an owner sells, as "ends on" dates. Calendar months, not 30-day blocks:
// a year bought today ends on today's date next year, which is what the member was told.
const MEMBERSHIP_TERMS = [
  { label: "1 month", months: 1 },
  { label: "3 months", months: 3 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
];
const monthsAheadISO = (months: number) => {
  const d = new Date();
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  // 31 Jan + 1 month would roll into March; clamp to the last day the month actually has.
  if (d.getDate() !== day) d.setDate(0);
  return d.toISOString().slice(0, 10);
};
// The renewal radar chases a membership 30 days out, so the row warns at the same point -
// the badge and the engine agree rather than each having their own idea of "soon".
const RENEWAL_WINDOW_DAYS = 30;
const membershipDaysLeft = (d: unknown): number => Math.ceil((new Date(d as string).getTime() - Date.now()) / 86_400_000);
const membershipLabel = (d: unknown): string => {
  const days = membershipDaysLeft(d);
  if (days < 0) return `expired ${Math.abs(days)}d ago`;
  if (days === 0) return "ends today";
  if (days <= RENEWAL_WINDOW_DAYS) return `renews in ${days}d`;
  return `renews ${new Date(d as string).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
};
const membershipTone = (d: unknown): string => {
  const days = membershipDaysLeft(d);
  if (days < 0) return "text-red-400/80";
  if (days <= RENEWAL_WINDOW_DAYS) return "text-amber-400/90";
  return "text-muted-foreground/70";
};

const lastSeenLabel = (d: unknown): string | null => {
  if (!d) return null;
  const days = Math.floor((Date.now() - new Date(d as string).getTime()) / 86_400_000);
  if (days <= 0) return "seen today";
  if (days < 14) return `seen ${days}d ago`;
  if (days < 60) return `seen ${Math.round(days / 7)}w ago`;
  if (days < 365) return `seen ${Math.round(days / 30)}mo ago`;
  return "seen 1yr+ ago";
};

const PERSONA_STYLE: Record<string, string> = {
  new: "bg-blue-500/15 text-blue-400",
  regular: "bg-emerald-500/15 text-emerald-400",
  occasional: "bg-slate-500/15 text-slate-400",
  lapsed: "bg-amber-500/15 text-amber-400",
  lost: "bg-red-500/15 text-red-400",
};
const PERSONAS = ["new", "regular", "occasional", "lapsed", "lost"] as const;

// What the persona WILL be once this edit saves: it mirrors personaOf on the server (segments.ts; the one rule, night
// #26): >90d = lost · past his lapse window = lapsed · else ≥3 visits = regular. Shown as a badge instead of
// the paragraph that used to explain the rule, so the dialog states the outcome, not the law.
function personaPreview(ev: { lastVisitDate: string; totalVisits: string }, lapseDays: number): string | null {
  if (!ev.lastVisitDate) return null;
  const days = Math.floor((Date.now() - new Date(ev.lastVisitDate).getTime()) / 86_400_000);
  if (isNaN(days)) return null;
  const visits = Number(ev.totalVisits) || 0;
  if (days > 90) return "lost";
  if (days > lapseDays) return "lapsed";
  return visits >= 3 ? "regular" : visits > 0 ? "occasional" : "new";
}

export default function RetentionPage() {
  const { isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  const contacts = trpc.retention.listContacts.useQuery(undefined, { enabled: isAuthenticated });
  // His lapse window (Settings), for the preview of the group an edit gives (night #26).
  const lapseDays = trpc.retention.winback.useQuery(undefined, { enabled: isAuthenticated }).data?.thresholdDays ?? 90;
  const stats = trpc.retention.stats.useQuery(undefined, { enabled: isAuthenticated });
  const events = trpc.retention.listEvents.useQuery(undefined, { enabled: isAuthenticated });
  const suggestedTags = trpc.retention.suggestedTags.useQuery(undefined, { enabled: isAuthenticated });

  const refresh = () => { utils.retention.listContacts.invalidate(); utils.retention.stats.invalidate(); };

  // add contact (visit fields optional, they set the persona instead of "new")
  const [nc, setNc] = useState({ name: "", email: "", phone: "", lastVisitDate: "", totalVisits: "" });
  const addContact = trpc.retention.addContact.useMutation({
    onSuccess: () => { setNc({ name: "", email: "", phone: "", lastVisitDate: "", totalVisits: "" }); refresh(); toast.success("Contact added"); },
    onError: (e) => toast.error(e.message),
  });

  // import
  const [showImport, setShowImport] = useState(false);
  const [csv, setCsv] = useState("");
  const importContacts = trpc.retention.importContacts.useMutation({
    onSuccess: (r) => {
      setCsv(""); setShowImport(false); refresh();
      const missed = notImportedSaid(r.notImported);
      if (missed) toast.warning(`Imported ${r.imported} contacts. ${missed}`, { duration: 20000 });
      else toast.success(`Imported ${r.imported} contacts`);
    },
    onError: (e) => toast.error(e.message),
  });
  function doImport() {
    // The one row splitter (shared/rowCells.ts): a quoted comma stays inside its cell.
    const rows = rowsOf(csv).map((cells) => {
      // name, email, phone[, last visit YYYY-MM-DD, total visits, membership ends YYYY-MM-DD]
      const [name, email, phone, lastVisitDate, totalVisits, membershipEndsAt] = cells;
      return {
        name, email: email || undefined, phone: phone || undefined,
        lastVisitDate: lastVisitDate || undefined,
        // As written: the server types it, and names a row whose count is no number.
        totalVisits: totalVisits || undefined,
        membershipEndsAt: membershipEndsAt || undefined,
      };
    }).filter((r) => r.name);
    if (!rows.length) return toast.error("Paste at least one line: name, email, phone");
    importContacts.mutate({ rows });
  }

  const updateContact = trpc.retention.updateContact.useMutation({ onSuccess: refresh });
  const deleteContact = trpc.retention.deleteContact.useMutation({ onSuccess: refresh });
  const bulkUpdate = trpc.retention.bulkUpdate.useMutation({
    onSuccess: (r) => { refresh(); setSelected(new Set()); setBulkTag(""); toast.success(r.message); },
    onError: (e) => toast.error(e.message),
  });

  // Filter + search so a long imported list stays reviewable.
  const [search, setSearch] = useState("");
  const [personaFilter, setPersonaFilter] = useState<string | null>(null);
  // Bulk selection → categorize many at once.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkTag, setBulkTag] = useState("");
  const allContacts = (contacts.data ?? []) as any[];
  const filtered = allContacts.filter((c) => {
    if (personaFilter && c.persona !== personaFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const hay = [c.name, c.email, c.phone, ...(Array.isArray(c.tags) ? c.tags : [])].filter(Boolean).join(" ").toLowerCase();
      // parse-only: the search box he types into: the list shows the contacts holding what he typed
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selected.has(c.id));
  const toggleSel = (id: number) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleSelectAll = () => setSelected((prev) => {
    const n = new Set(prev);
    if (allFilteredSelected) filtered.forEach((c) => n.delete(c.id));
    else filtered.forEach((c) => n.add(c.id));
    return n;
  });
  const selIds = () => Array.from(selected);

  // Inline tags, the quick lever that makes contacts targetable as an audience.
  const [tagFor, setTagFor] = useState<number | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const addTag = (c: any) => {
    const t = tagDraft.trim();
    if (!t) { setTagFor(null); return; }
    const cur: string[] = Array.isArray(c.tags) ? c.tags : [];
    if (cur.some((x) => x.toLowerCase() === t.toLowerCase())) { setTagDraft(""); return; }
    updateContact.mutate({ id: c.id, tags: [...cur, t] }, { onSuccess: () => { setTagDraft(""); setTagFor(null); } });
  };
  const removeTag = (c: any, t: string) => {
    const cur: string[] = Array.isArray(c.tags) ? c.tags : [];
    updateContact.mutate({ id: c.id, tags: cur.filter((x) => x !== t) });
  };
  const applyTag = (c: any, value: string) => {
    const cur: string[] = Array.isArray(c.tags) ? c.tags : [];
    if (cur.some((x) => x.toLowerCase() === value.toLowerCase())) return;
    updateContact.mutate({ id: c.id, tags: [...cur, value] });
  };
  // Persona is auto-derived from visit history; let the owner override it (null = back to auto).
  const setPersona = (c: any, persona: (typeof PERSONAS)[number] | null) => {
    updateContact.mutate({ id: c.id, persona }, { onSuccess: () => toast.success(persona ? `${c.name} set to ${persona}` : `${c.name} back to automatic`) });
  };

  // Edit a contact, identity (name/email/phone) + visit history (which recomputes persona).
  const [editing, setEditing] = useState<any | null>(null);
  const [ev, setEv] = useState({ name: "", email: "", phone: "", lastVisitDate: "", totalVisits: "", membershipEndsAt: "" });
  const openEdit = (c: any) => {
    setEditing(c);
    setEv({
      name: c.name ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      lastVisitDate: c.lastVisitDate ? new Date(c.lastVisitDate).toISOString().slice(0, 10) : "",
      totalVisits: c.totalVisits != null ? String(c.totalVisits) : "",
      membershipEndsAt: c.membershipEndsAt ? new Date(c.membershipEndsAt).toISOString().slice(0, 10) : "",
    });
  };
  const saveEdit = () => {
    if (!editing) return;
    if (!ev.name.trim()) { toast.error("Name can't be empty"); return; }
    updateContact.mutate(
      {
        id: editing.id,
        name: ev.name.trim(),
        email: ev.email.trim(),
        phone: ev.phone.trim(),
        lastVisitDate: ev.lastVisitDate || undefined,
        totalVisits: ev.totalVisits && !isNaN(Number(ev.totalVisits)) ? Number(ev.totalVisits) : undefined,
        // Explicitly nullable: clearing the box removes the membership, it does not skip the field.
        membershipEndsAt: ev.membershipEndsAt || null,
      },
      { onSuccess: () => { setEditing(null); toast.success("Contact updated"); } },
    );
  };

  // events
  const [ne, setNe] = useState({ name: "", eventDate: "", description: "" });
  const createEvent = trpc.retention.createEvent.useMutation({
    onSuccess: (r) => {
      setNe({ name: "", eventDate: "", description: "" });
      utils.retention.listEvents.invalidate();
      toast.success(`Event created, drafted ${r.campaigns.length} campaign messages`);
    },
    onError: (e) => toast.error(e.message),
  });

  const s = stats.data;

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        {/* Header */}
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Users className="w-6 h-6 text-primary" /> Contacts & Retention</h1>
          <p className="text-muted-foreground text-sm mt-1">Your customer list, tag and segment contacts so you can target them as audiences.</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="Total contacts" value={s?.total ?? 0} />
          <Stat label="Opted in · Email" value={s?.optedInEmail ?? 0} />
          <Stat label="Opted in · SMS" value={s?.optedInSms ?? 0} />
          <Stat label="Lapsed + Lost" value={(s?.personas?.lapsed ?? 0) + (s?.personas?.lost ?? 0)} accent="text-amber-400" />
        </div>

        {/* Persona breakdown, click to filter the list below */}
        {s && s.total > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setPersonaFilter(null)}
              className={`text-xs font-medium px-2.5 py-1 rounded-full border transition ${personaFilter === null ? "border-primary text-primary" : "border-transparent bg-secondary text-muted-foreground hover:text-foreground"}`}
            >All: {s.total}</button>
            {Object.entries(s.personas).map(([p, n]) => (
              <button
                key={p}
                onClick={() => setPersonaFilter(personaFilter === p ? null : p)}
                className={`text-xs font-medium px-2.5 py-1 rounded-full transition ${PERSONA_STYLE[p]} ${personaFilter === p ? "ring-2 ring-primary/60" : "opacity-80 hover:opacity-100"}`}
              >{p}: {n as number}</button>
            ))}
          </div>
        )}

        {/* Add / import */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold flex items-center gap-2"><UserPlus className="w-4 h-4 text-primary" /> Add contacts</h2>
            <Button variant="outline" size="sm" onClick={() => setShowImport((v) => !v)}><Upload className="w-3.5 h-3.5 mr-1.5" /> Import CSV</Button>
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <Input placeholder="Name" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} />
            <Input placeholder="Email" value={nc.email} onChange={(e) => setNc({ ...nc, email: e.target.value })} />
            <Input placeholder="Phone" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
          </div>
          <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 mt-2">
            <Input type="date" title="Last visit" value={nc.lastVisitDate} onChange={(e) => setNc({ ...nc, lastVisitDate: e.target.value })} />
            <Input type="number" min={0} placeholder="Visits" value={nc.totalVisits} onChange={(e) => setNc({ ...nc, totalVisits: e.target.value })} />
            <Button disabled={!nc.name.trim() || addContact.isPending} onClick={() => addContact.mutate({ name: nc.name, email: nc.email || undefined, phone: nc.phone || undefined, lastVisitDate: nc.lastVisitDate || undefined, totalVisits: nc.totalVisits && !isNaN(Number(nc.totalVisits)) ? Number(nc.totalVisits) : undefined })}>
              {addContact.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add"}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-1.5">Last visit + visits are optional, they set the persona (blank = "new"). e.g. a last visit 45 days ago → "lapsed".</p>
          {showImport && (
            <div className="mt-3">
              <textarea
                value={csv} onChange={(e) => setCsv(e.target.value)}
                placeholder={"One per line: name, email, phone, last visit (YYYY-MM-DD), visits, membership ends (YYYY-MM-DD)\nJane Doe, jane@example.com, 555-123-4567, 2026-05-20, 8, 2026-12-31\nJohn Smith, john@example.com, 555-987-6543"}
                className="w-full h-28 rounded-lg border border-border bg-background p-3 text-sm font-mono"
              />
              <div className="flex justify-end mt-2">
                <Button size="sm" disabled={importContacts.isPending} onClick={doImport}>
                  {importContacts.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Import"}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Contacts table */}
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          {/* Toolbar: title + search */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
            <span className="text-sm font-semibold">Your contacts</span>
            {personaFilter && <span className="text-[11px] text-muted-foreground">· {filtered.length} {personaFilter}</span>}
            <div className="ml-auto relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, tag…" className="h-8 w-48 sm:w-60 pl-8 text-sm" />
            </div>
          </div>

          {/* Bulk action bar, appears when contacts are selected */}
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-primary/5 border-b border-border">
              <span className="text-xs font-semibold text-foreground">{selected.size} selected</span>
              {/* Set last seen → derives persona */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-7 text-xs"><Clock className="w-3.5 h-3.5 mr-1" /> Last seen…</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-44">
                  <DropdownMenuLabel className="text-[11px] text-muted-foreground">When did you last see them?</DropdownMenuLabel>
                  {LAST_SEEN.map((o) => (
                    <DropdownMenuItem key={o.label} className="text-xs" onClick={() => bulkUpdate.mutate({ ids: selIds(), lastVisitDate: daysAgoISO(o.days), persona: null })}>{o.label}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              {/* Set persona directly */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-7 text-xs"><Users className="w-3.5 h-3.5 mr-1" /> Persona…</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40">
                  <DropdownMenuItem className="text-xs" onClick={() => bulkUpdate.mutate({ ids: selIds(), persona: null })}>Automatic</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {PERSONAS.map((p) => (
                    <DropdownMenuItem key={p} className="text-xs capitalize" onClick={() => bulkUpdate.mutate({ ids: selIds(), persona: p })}>{p}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              {/* Renewals arrive in cohorts, a whole tier renews on one date. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-7 text-xs"><CalendarClock className="w-3.5 h-3.5 mr-1" /> Membership…</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuLabel className="text-[11px] text-muted-foreground">Their plan ends in…</DropdownMenuLabel>
                  {MEMBERSHIP_TERMS.map((o) => (
                    <DropdownMenuItem key={o.label} className="text-xs" onClick={() => bulkUpdate.mutate({ ids: selIds(), membershipEndsAt: monthsAheadISO(o.months) })}>{o.label}</DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-xs" onClick={() => bulkUpdate.mutate({ ids: selIds(), membershipEndsAt: null })}>Not members</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {/* Add a tag to all, type one, or pick a suggested one */}
              <div className="flex items-center gap-1">
                <Input value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && bulkTag.trim()) bulkUpdate.mutate({ ids: selIds(), addTag: bulkTag.trim() }); }} placeholder="add tag…" className="h-7 w-24 text-xs" />
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!bulkTag.trim()} onClick={() => bulkUpdate.mutate({ ids: selIds(), addTag: bulkTag.trim() })}>Tag</Button>
              </div>
              {(suggestedTags.data ?? []).slice(0, 4).map((sug) => (
                <button key={sug} onClick={() => bulkUpdate.mutate({ ids: selIds(), addTag: sug })}
                  className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-primary/40 text-primary/90 text-[10px] px-2 py-0.5 hover:bg-primary/10">
                  <Plus className="w-2.5 h-2.5" /> {sug}
                </button>
              ))}
              <Button size="sm" variant="outline" className="h-7 text-xs text-red-400 hover:text-red-400" onClick={() => bulkUpdate.mutate({ ids: selIds(), delete: true })}><Trash2 className="w-3.5 h-3.5 mr-1" /> Delete</Button>
              {bulkUpdate.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
              <button onClick={() => setSelected(new Set())} className="ml-auto text-xs text-muted-foreground hover:text-foreground">Clear</button>
            </div>
          )}

          {contacts.isLoading ? (
            <div className="p-8 text-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
          ) : (contacts.data?.length ?? 0) === 0 ? (
            <div className="p-8 text-center text-muted-foreground text-sm">No contacts yet, add or import your customer list above.</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground text-sm">No contacts match this filter{search ? ` / “${search}”` : ""}.</div>
          ) : (
            <>
              {/* Select-all (respects the current filter) */}
              <label className="flex items-center gap-2 px-4 py-2 border-b border-border/60 text-xs text-muted-foreground cursor-pointer hover:bg-muted/30">
                <input type="checkbox" checked={allFilteredSelected} onChange={toggleSelectAll} className="accent-primary w-3.5 h-3.5" />
                Select all {filtered.length}{personaFilter ? ` ${personaFilter}` : ""}
              </label>
            <div className="divide-y divide-border">
              {filtered.map((c: any) => (
                <div key={c.id} className={`flex items-start gap-3 px-4 py-3 ${selected.has(c.id) ? "bg-primary/5" : ""}`}>
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSel(c.id)} className="accent-primary w-3.5 h-3.5 mt-1 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm truncate">{c.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{c.email || c.phone || "-"}</div>
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      {(Array.isArray(c.tags) ? c.tags : []).map((t: string) => (
                        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary text-[10px] px-2 py-0.5">
                          {t}
                          <button title="Remove tag" onClick={() => removeTag(c, t)} className="opacity-75 hover:opacity-100"><X className="w-2.5 h-2.5" /></button>
                        </span>
                      ))}
                      {tagFor === c.id ? (
                        <>
                          <input
                            autoFocus value={tagDraft}
                            onChange={(e) => setTagDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") addTag(c); if (e.key === "Escape") { setTagFor(null); setTagDraft(""); } }}
                            placeholder="type or pick…"
                            className="h-5 w-28 rounded-full border border-primary/40 bg-background px-2 text-[10px] outline-none"
                          />
                          {(suggestedTags.data ?? [])
                            .filter((sug) => !(Array.isArray(c.tags) ? c.tags : []).some((t: string) => t.toLowerCase() === sug.toLowerCase()))
                            .slice(0, 5)
                            .map((sug) => (
                              <button key={sug} onMouseDown={(e) => { e.preventDefault(); applyTag(c, sug); }}
                                className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-primary/40 text-primary/90 text-[10px] px-2 py-0.5 hover:bg-primary/10">
                                <Plus className="w-2.5 h-2.5" /> {sug}
                              </button>
                            ))}
                          <button onMouseDown={(e) => { e.preventDefault(); setTagFor(null); setTagDraft(""); }} className="text-muted-foreground/60 hover:text-foreground text-[10px] px-1">done</button>
                        </>
                      ) : (
                        <button onClick={() => { setTagFor(c.id); setTagDraft(""); }}
                          className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-border text-muted-foreground text-[10px] px-2 py-0.5 hover:text-foreground hover:border-primary/50 transition-colors">
                          <Plus className="w-2.5 h-2.5" /> Tag
                        </button>
                      )}
                    </div>
                  </div>
                  {c.lastVisitDate && <span className="hidden sm:flex items-center gap-1 text-[10px] text-muted-foreground/70 self-start mt-1.5 whitespace-nowrap"><Clock className="w-2.5 h-2.5" />{lastSeenLabel(c.lastVisitDate)}</span>}
                  {/* A set membership is visible on the row, so the owner can see at a glance
                      who the renewal radar is watching, and who has no date on file. */}
                  {c.membershipEndsAt && (
                    <span
                      title={`Membership ends ${new Date(c.membershipEndsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`}
                      className={`hidden sm:flex items-center gap-1 text-[10px] self-start mt-1.5 whitespace-nowrap ${membershipTone(c.membershipEndsAt)}`}
                    >
                      <CalendarClock className="w-2.5 h-2.5" />{membershipLabel(c.membershipEndsAt)}
                    </span>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        title={c.personaOverride ? "Persona (set manually), click to change" : "Persona (automatic), click to override"}
                        className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full self-start mt-0.5 hover:ring-1 hover:ring-primary/40 transition ${PERSONA_STYLE[c.persona] ?? PERSONA_STYLE.occasional}`}>
                        {c.persona}
                        {!c.personaOverride && <span className="opacity-75 font-normal">· auto</span>}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuLabel className="text-[11px] text-muted-foreground">When did you last see them?</DropdownMenuLabel>
                      {LAST_SEEN.map((o) => (
                        <DropdownMenuItem key={o.label} className="text-xs" onClick={() => updateContact.mutate({ id: c.id, lastVisitDate: daysAgoISO(o.days), persona: null }, { onSuccess: () => toast.success(`${c.name}: seen ${o.label.toLowerCase()}`) })}>{o.label}</DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="text-[11px] text-muted-foreground">Or set persona directly</DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => setPersona(c, null)} className="text-xs">
                        Automatic {!c.personaOverride && <span className="ml-auto text-primary">✓</span>}
                      </DropdownMenuItem>
                      {PERSONAS.map((p) => (
                        <DropdownMenuItem key={p} onClick={() => setPersona(c, p)} className="text-xs capitalize">
                          {p} {c.personaOverride === p && <span className="ml-auto text-primary">✓</span>}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button title="Edit visit history" onClick={() => openEdit(c)}
                    className="p-1.5 rounded-md text-muted-foreground/50 hover:text-foreground"><Pencil className="w-4 h-4" /></button>
                  <button title={c.optInEmail ? "Email opt-in, on (click to opt out)" : "Email opt-in, off (click to opt in)"}
                    onClick={() => { const on = !c.optInEmail; updateContact.mutate({ id: c.id, optInEmail: on }); toast.success(`${c.name} ${on ? "opted in to" : "opted out of"} emails`); }}
                    className={`p-1.5 rounded-md ${c.optInEmail ? "text-emerald-400" : "text-muted-foreground/40"}`}><Mail className="w-4 h-4" /></button>
                  <button title={c.optInSms ? "SMS opt-in, on (click to opt out)" : "SMS opt-in, off (click to opt in)"}
                    onClick={() => { const on = !c.optInSms; updateContact.mutate({ id: c.id, optInSms: on }); toast.success(`${c.name} ${on ? "opted in to" : "opted out of"} texts`); }}
                    className={`p-1.5 rounded-md ${c.optInSms ? "text-emerald-400" : "text-muted-foreground/40"}`}><MessageSquare className="w-4 h-4" /></button>
                  <button title="Delete" onClick={() => deleteContact.mutate({ id: c.id })} className="p-1.5 rounded-md text-muted-foreground/50 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            </>
          )}
        </div>

        {/* Events → auto campaign */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold flex items-center gap-2 mb-1"><CalendarPlus className="w-4 h-4 text-primary" /> Create an event</h2>
          <p className="text-xs text-muted-foreground mb-3">We'll auto-draft a 3-message campaign (announce → remind → day-of) for your review.</p>
          <div className="grid sm:grid-cols-[1.5fr_1fr] gap-2 mb-2">
            <Input placeholder="Event name (e.g. World Cup Watch Party)" value={ne.name} onChange={(e) => setNe({ ...ne, name: e.target.value })} />
            <Input type="date" value={ne.eventDate} onChange={(e) => setNe({ ...ne, eventDate: e.target.value })} />
          </div>
          <Input placeholder="Short description (optional)" value={ne.description} onChange={(e) => setNe({ ...ne, description: e.target.value })} className="mb-2" />
          <div className="flex justify-end">
            <Button disabled={!ne.name.trim() || createEvent.isPending} onClick={() => createEvent.mutate({ name: ne.name, eventDate: ne.eventDate || undefined, description: ne.description || undefined })}>
              {createEvent.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Drafting…</> : <><Sparkles className="w-4 h-4 mr-1.5" /> Create + draft campaign</>}
            </Button>
          </div>

          {(events.data?.length ?? 0) > 0 && (
            <div className="mt-4 space-y-2">
              {events.data!.map((e: any) => (
                <div key={e.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
                  <div className="flex-1">
                    <div className="font-medium text-sm">{e.name}</div>
                    <div className="text-xs text-muted-foreground">{e.eventDate ? new Date(e.eventDate).toLocaleDateString() : "no date"}</div>
                  </div>
                  {e.autoCampaignId && (
                    <Button size="sm" variant="outline" onClick={() => navigate("/marketer")}>
                      <Megaphone className="w-3.5 h-3.5 mr-1.5" /> View drafts <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Editing a contact is a FORM, not a questionnaire. It was six preset pills, five more
          pills, two date inputs and three explainer paragraphs, taller than a laptop
          viewport, so the title clipped and Save fell off the bottom. The presets are still
          here, folded into two menus, and the paragraphs are replaced by one live line that
          states the consequence: the persona this produces, and when the renewal fires. */}
      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="space-y-0">
            <DialogTitle className="flex items-center gap-2 text-base"><Pencil className="w-4 h-4 text-muted-foreground" /> {editing?.name}</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <Input value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} placeholder="Name" className="h-9" />
            <div className="grid grid-cols-2 gap-2">
              <Input type="email" value={ev.email} onChange={(e) => setEv({ ...ev, email: e.target.value })} placeholder="email@…" className="h-9" />
              <Input value={ev.phone} onChange={(e) => setEv({ ...ev, phone: e.target.value })} placeholder="Phone" className="h-9" />
            </div>

            {/* Last seen, date, visits, and the six presets behind one menu. */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">Last seen</label>
                {personaPreview(ev, lapseDays) && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full capitalize ${PERSONA_STYLE[personaPreview(ev, lapseDays)!] ?? ""}`}>{personaPreview(ev, lapseDays)}</span>
                )}
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <span className="block text-[10px] text-muted-foreground/70 mb-0.5">Date</span>
                  <Input type="date" value={ev.lastVisitDate} onChange={(e) => setEv({ ...ev, lastVisitDate: e.target.value })} className="h-9 w-full" />
                </div>
                <div className="w-16">
                  <span className="block text-[10px] text-muted-foreground/70 mb-0.5">Visits</span>
                  <Input type="number" min={0} value={ev.totalVisits} onChange={(e) => setEv({ ...ev, totalVisits: e.target.value })} className="h-9 w-full" title="Total visits" />
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1 px-2.5 text-xs font-normal" title="Set the date from a rough description, this week, a few months ago…">
                      Roughly <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">When did you last see them?</DropdownMenuLabel>
                    {LAST_SEEN.map((o) => (
                      <DropdownMenuItem key={o.label} className="text-xs" onClick={() => setEv({ ...ev, lastVisitDate: daysAgoISO(o.days) })}>{o.label}</DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Membership, the one input the renewal radar reads. */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Membership ends</label>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <span className="block text-[10px] text-muted-foreground/70 mb-0.5">Ends on</span>
                  <Input type="date" value={ev.membershipEndsAt} onChange={(e) => setEv({ ...ev, membershipEndsAt: e.target.value })} className="h-9 w-full" />
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1 px-2.5 text-xs font-normal" title="Set the end date from the length of plan they bought">
                      Plan length <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">How long is their plan?</DropdownMenuLabel>
                    {MEMBERSHIP_TERMS.map((o) => (
                      <DropdownMenuItem key={o.label} className="text-xs" onClick={() => setEv({ ...ev, membershipEndsAt: monthsAheadISO(o.months) })}>{o.label}</DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-xs" onClick={() => setEv({ ...ev, membershipEndsAt: "" })}>Not on a plan</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {ev.membershipEndsAt
                  ? `Renewal note drafted 30 days out, ${membershipLabel(ev.membershipEndsAt)}, nothing sends without your yes.`
                  : "Blank = not on a plan. The radar only chases dates you set."}
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
            <Button size="sm" onClick={saveEdit} disabled={updateContact.isPending}>{updateContact.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className={`text-2xl font-bold ${accent ?? ""}`}>{value}</div>
      <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}
