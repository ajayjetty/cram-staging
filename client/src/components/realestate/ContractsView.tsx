/**
 * The firm's own Word forms, filled from a deal. Inside Deals at /deals?view=contracts.
 *
 * Three jobs, top to bottom in the order a broker meets them:
 *   1. Templates, upload the .docx once, check which blank takes which fact.
 *   2. Fill from a deal, an LOI (or any form) from the terms on the table or last agreed.
 *   3. Application to lease, read an applicant's form, confirm who and what, fill the lease.
 *
 * The file comes back as their own Word document, letterhead and clauses intact, for them
 * to read and send. Nothing here sends anything.
 */
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { ChevronDown, ChevronUp, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { toBase64 } from "@/components/ChatAttachment";

type Placeholder = { token: string; label: string; field: string | null; rowLabel?: string };
type Template = { id: number; name: string; kind: string; fileName: string; placeholders: Placeholder[] | null };
type Deal = { id: number; title: string; kind: string; stage: string };
type Generated = {
  fileName: string; contentBase64: string; filled: number;
  missing: Array<{ token: string; label: string }>;
  clauses: { undecided: Array<{ rule: string; missing: string[] }> };
};

const KIND_LABEL: Record<string, string> = {
  loi_lease: "Lease letter of intent", loi_purchase: "Purchase offer", lease: "Lease", listing_agreement: "Listing agreement", rep_agreement: "Representation agreement",
  late_notice: "Late rent notice", renewal_offer: "Lease renewal offer", rent_increase: "Rent increase notice", entry_notice: "Notice of entry", default_notice: "Default and cure notice", option_reminder: "Option reminder", estoppel: "Estoppel certificate", move_out: "Move-out letter", other: "Other",
};

function saved(g: Generated) {
  download(g);
  // Said out loud: a download that happens silently looks like a button that did nothing.
  toast.success(`${g.fileName} downloaded`, { description: "It's in your browser's downloads folder, not filed in Documents." });
}

function download(g: Generated) {
  const bytes = Uint8Array.from(atob(g.contentBase64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = g.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function ContractsView({ params }: { params: URLSearchParams }) {
  const templates = trpc.templates.list.useQuery();
  const deals = trpc.deals.list.useQuery();
  const list = (templates.data ?? []) as unknown as Template[];
  const dealRows = ((deals.data ?? []) as unknown as Deal[]).filter((d) => d.stage !== "lost");
  const applicationId = Number(params.get("application") ?? 0) || undefined;

  return (
    <div className="space-y-5">
      <TemplatesCard templates={list} loading={templates.isLoading} />
      <FillCard templates={list} deals={dealRows} />
      <ApplicationCard templates={list} deals={dealRows} documentId={applicationId} />
    </div>
  );
}

// ─── 1. Templates ────────────────────────────────────────────────────────────────

function TemplatesCard({ templates, loading }: { templates: Template[]; loading: boolean }) {
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("loi_lease");
  const [open, setOpen] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = trpc.templates.upload.useMutation({
    onSuccess: (r) => {
      const n = r.placeholders.length, m = r.placeholders.filter((p) => p.field).length;
      toast.success(`Saved. Found ${n} blank${n === 1 ? "" : "s"} and matched ${m}.`);
      setName(""); setOpen(r.id);
      void utils.templates.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.templates.remove.useMutation({ onSuccess: () => utils.templates.list.invalidate() });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    // parse-only: file extension or MIME type
    if (!/\.docx$/i.test(f.name)) { toast.error("Templates have to be Word (.docx) files, so your letterhead survives."); return; }
    // parse-only: file extension or MIME type
    upload.mutate({ name: name.trim() || f.name.replace(/\.docx$/i, ""), kind: kind as never, fileName: f.name, contentBase64: await toBase64(f) });
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Your templates</h2>
          <p className="text-xs text-muted-foreground">Upload your own Word forms once. Every blank is matched to a fact, and you can correct any match.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Commercial LOI, lease" className="h-9 max-w-xs text-sm" />
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input ref={fileRef} type="file" accept=".docx" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button size="sm" variant="outline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
            {upload.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}Upload .docx
          </Button>
        </div>

        {loading && <p className="text-xs text-muted-foreground">Loading…</p>}
        {!loading && !templates.length && <p className="text-xs text-muted-foreground">No templates yet.</p>}

        {templates.length > 0 && <div className="divide-y divide-border rounded-md border border-border">
          {templates.map((t) => {
            const ph = t.placeholders ?? [];
            const matched = ph.filter((p) => p.field).length;
            return (
              <div key={t.id}>
                <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <button onClick={() => setOpen(open === t.id ? null : t.id)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm text-foreground">{t.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{KIND_LABEL[t.kind] ?? t.kind} · {t.fileName}</p>
                  </button>
                  <span className={`rounded px-1.5 py-0.5 text-[10.5px] ${matched === ph.length ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400"}`}>
                    {matched} of {ph.length} blanks matched
                  </span>
                  <button onClick={() => setOpen(open === t.id ? null : t.id)} aria-label="Show blanks" className="rounded p-1 text-muted-foreground hover:text-foreground">
                    {open === t.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  <button
                    onClick={() => { if (window.confirm(`Remove "${t.name}"?`)) remove.mutate({ id: t.id }); }}
                    aria-label="Remove template" className="rounded p-1 text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {open === t.id && <BlankMatcher template={t} />}
              </div>
            );
          })}
        </div>}
      </CardContent>
    </Card>
  );
}

function BlankMatcher({ template }: { template: Template }) {
  const utils = trpc.useUtils();
  const choices = trpc.templates.fieldChoices.useQuery(undefined, { staleTime: Infinity });
  const setField = trpc.templates.setField.useMutation({
    onSuccess: () => utils.templates.list.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  const groups: Array<[string, string]> = [["record", "From the deal's records"], ["lease", "Lease terms"], ["purchase", "Purchase terms"], ["tenancy", "From the tenancy (notices and renewal offers)"]];
  return (
    <div className="overflow-x-auto border-t border-border bg-muted/20 px-3 py-2">
      <table className="w-full text-xs">
        <thead className="text-muted-foreground">
          <tr><th className="py-1 text-left font-medium">Blank in your form</th><th className="py-1 text-left font-medium">Filled from</th></tr>
        </thead>
        <tbody>
          {(template.placeholders ?? []).map((p) => (
            <tr key={p.token} className="border-t border-border/60">
              <td className="py-1.5 pr-3 text-foreground">{/* parse-only: punctuation trimmed for display */ (p.rowLabel || p.label || p.token).replace(/:$/, "")}</td>
              <td className="py-1.5">
                <select
                  value={p.field ?? ""}
                  onChange={(e) => setField.mutate({ id: template.id, token: p.token, field: e.target.value || null })}
                  className={`h-8 w-full min-w-[180px] rounded border bg-background px-1.5 ${p.field ? "border-input" : "border-amber-500/50 text-amber-400"}`}
                >
                  <option value="">, leave blank for me to fill,</option>
                  {groups.map(([g, label]) => (
                    <optgroup key={g} label={label}>
                      {(choices.data ?? []).filter((c) => c.group === g).map((c) => <option key={c.field} value={c.field}>{c.label}</option>)}
                    </optgroup>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── 2. Fill from a deal ─────────────────────────────────────────────────────────

function Result({ g }: { g: Generated }) {
  return (
    <div className="space-y-1 rounded-md bg-muted/40 px-3 py-2 text-xs">
      <p className="text-foreground">Downloaded <span className="font-medium">{g.fileName}</span> to your browser's downloads folder · {g.filled} blank{g.filled === 1 ? "" : "s"} filled.</p>
      <p className="text-muted-foreground">This copy is not filed in Documents. Keep the download, or ask in chat to “draft the LOI” and it is filed there too.</p>
      {g.missing.length > 0 && <p className="text-amber-400">Still blank in the document: {g.missing.map((m) => m.label || m.token).join(", ")}.</p>}
      {g.clauses.undecided.length > 0 && <p className="text-amber-400">Left out until you decide: {g.clauses.undecided.map((u) => u.rule).join("; ")}.</p>}
      <button onClick={() => download(g)} className="text-primary hover:underline">Download again</button>
    </div>
  );
}

function DealTemplatePickers({ deals, templates, dealId, setDealId, templateId, setTemplateId }: {
  deals: Deal[]; templates: Template[];
  dealId: number | null; setDealId: (n: number | null) => void;
  templateId: number | null; setTemplateId: (n: number | null) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="block text-xs text-muted-foreground">Deal
        <select value={dealId ?? ""} onChange={(e) => setDealId(Number(e.target.value) || null)} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
          <option value="">Choose a deal</option>
          {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
      </label>
      <label className="block text-xs text-muted-foreground">Template
        <select value={templateId ?? ""} onChange={(e) => setTemplateId(Number(e.target.value) || null)} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
          <option value="">{templates.length ? "Choose a template" : "Upload a template first"}</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
    </div>
  );
}

function FillCard({ templates, deals }: { templates: Template[]; deals: Deal[] }) {
  const [dealId, setDealId] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [useAgreed, setUseAgreed] = useState(false);
  const [result, setResult] = useState<Generated | null>(null);
  const generate = trpc.templates.generate.useMutation({
    onSuccess: (g) => { setResult(g as Generated); saved(g as Generated); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Fill a form from a deal</h2>
          <p className="text-xs text-muted-foreground">A letter of intent, or any template, from the terms recorded on the deal.</p>
        </div>
        <DealTemplatePickers deals={deals} templates={templates} dealId={dealId} setDealId={setDealId} templateId={templateId} setTemplateId={setTemplateId} />
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Terms:</span>
          {[[false, "On the table (latest round)"], [true, "Last agreed"]].map(([v, l]) => (
            <button key={String(v)} onClick={() => setUseAgreed(v as boolean)}
              className={`rounded-full border px-2.5 py-1 ${useAgreed === v ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary"}`}>
              {l as string}
            </button>
          ))}
        </div>
        <Button size="sm" disabled={!dealId || !templateId || generate.isPending} onClick={() => { setResult(null); generate.mutate({ dealId: dealId!, templateId: templateId!, useAgreed }); }}>
          {generate.isPending ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Filling…</> : "Fill it · .docx"}
        </Button>
        {result && <Result g={result} />}
      </CardContent>
    </Card>
  );
}

// ─── 3. Application → lease ──────────────────────────────────────────────────────

type ReadResult = {
  fields: Array<{ key: string; label: string; value: string }>;
  missing: string[];
  setAside: Array<{ label: string; why: string }>;
  proposed: Array<{ field: string; label: string; value: string }>;
};

function ApplicationCard({ templates, deals, documentId }: { templates: Template[]; deals: Deal[]; documentId?: number }) {
  const [paste, setPaste] = useState("");
  const [read, setRead] = useState<ReadResult | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [dealId, setDealId] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [result, setResult] = useState<Generated | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const reader = trpc.templates.readApplication.useMutation({
    onSuccess: (r) => {
      const rr = r as ReadResult;
      setRead(rr);
      setValues(Object.fromEntries(rr.proposed.map((p) => [p.field, p.value])));
    },
    onError: (e) => toast.error(e.message),
  });
  const generate = trpc.templates.generate.useMutation({
    onSuccess: (g) => { setResult(g as Generated); saved(g as Generated); },
    onError: (e) => toast.error(e.message),
  });

  // Sent from chat with "fill the lease from this application": read it straight away.
  useEffect(() => {
    if (documentId) { reader.mutate({ documentId }); cardRef.current?.scrollIntoView({ block: "start" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId]);

  // A lease template is the likely one; preselect it when there is exactly one.
  useEffect(() => {
    const leases = templates.filter((t) => t.kind === "lease");
    if (!templateId && leases.length === 1) setTemplateId(leases[0].id);
  }, [templates, templateId]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    reader.mutate({ fileName: f.name, mimeType: f.type || undefined, contentBase64: await toBase64(f), text: paste || undefined });
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div ref={cardRef}>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Application to lease</h2>
            <p className="text-xs text-muted-foreground">Read a rental application, confirm who and what, and fill your lease template with it.</p>
          </div>

          {!read && (
            <div className="space-y-2">
              <input ref={fileRef} type="file" accept=".pdf,.txt,.md" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={reader.isPending} onClick={() => fileRef.current?.click()}>
                  {reader.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}Upload the application
                </Button>
                <Button size="sm" variant="ghost" disabled={!paste.trim() || reader.isPending} onClick={() => reader.mutate({ text: paste })}>Read pasted text</Button>
              </div>
              <Textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="…or paste the application" className="text-sm" />
            </div>
          )}

          {read && (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-md border border-border p-3">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Read from the form</p>
                  {read.fields.length ? (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                      {read.fields.flatMap((f) => [
                        <dt key={`${f.key}-l`} className="text-muted-foreground">{f.label}</dt>,
                        <dd key={`${f.key}-v`} className="break-words text-foreground">{f.value}</dd>,
                      ])}
                    </dl>
                  ) : <p className="text-xs text-muted-foreground">Nothing I could pull off this form.</p>}
                  {read.missing.length > 0 && <p className="mt-2 text-xs text-amber-400">Not answered: {read.missing.join(", ")}.</p>}
                </div>
                <div className="rounded-md border border-border p-3">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Left out on purpose</p>
                  {read.setAside.length ? (
                    <ul className="space-y-1.5 text-xs">
                      {read.setAside.map((s) => <li key={s.label}><span className="text-foreground">{s.label}.</span> <span className="text-muted-foreground">{s.why}</span></li>)}
                    </ul>
                  ) : <p className="text-xs text-muted-foreground">No protected fields on this form.</p>}
                </div>
              </div>

              <div className="rounded-md border border-border p-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">What goes into the lease, change anything</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {[["$clientName", "Tenant name"], ["premises", "Premises"], ["rentalCommencement", "Commencement"]].map(([field, label]) => (
                    <label key={field} className="block text-xs text-muted-foreground">{label}
                      <Input value={values[field] ?? ""} onChange={(e) => setValues({ ...values, [field]: e.target.value })} className="mt-1 h-9 text-sm" />
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Rent, term and deposit come from the deal's terms.</p>
              </div>

              <DealTemplatePickers deals={deals} templates={templates} dealId={dealId} setDealId={setDealId} templateId={templateId} setTemplateId={setTemplateId} />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={!dealId || !templateId || generate.isPending}
                  onClick={() => {
                    setResult(null);
                    const overrides = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
                    generate.mutate({ dealId: dealId!, templateId: templateId!, useAgreed: true, overrides });
                  }}
                >
                  {generate.isPending ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Filling…</> : "Fill the lease · .docx"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setRead(null); setResult(null); }}>Read another</Button>
              </div>
              {result && <Result g={result} />}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
