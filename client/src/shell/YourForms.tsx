/**
 * YOUR FORMS, in the app's own look: the firm's Word forms, filled from a deal.
 *
 * Three jobs, top to bottom in the order a broker meets them:
 *   1. His forms: upload the Word file once, check which blank takes which fact.
 *   2. Fill a form from a deal: from the terms on the table, or the last agreed.
 *   3. Lease from an application: read an applicant's form, confirm who and what, fill the lease.
 *
 * This lived on the earlier design's page ("Deals, Contracts": the other menu, the trial
 * banner), and the chat's "Check it and fill the lease" button left the app he was in. The
 * owner: there is one app and one look.
 *
 * Nothing new happens on the server: the same `templates.*` calls and `deals.list` as that
 * page (client/src/components/realestate/ContractsView.tsx). The file comes back as his own
 * Word document, letterhead and clauses intact, for him to read and send. Nothing here sends
 * anything.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { toBase64 } from "@/components/ChatAttachment";
import { formsAsk } from "@shared/newDocument";
import { AS_WRITTEN_SAID, FORM_LIST_TITLES, LEFT_AS_WRITTEN, NOTHING_FITS_SAID, blankShown, formLists } from "@shared/formBlanks";

type Placeholder = { token: string; label: string; field: string | null; rowLabel?: string; part?: string };
/** `checkedAt`: when its blanks were read and checked at upload; empty on a form never checked. */
/** `mapConfirmedAt`: when he confirmed its blank map (D4); every letter on it reuses the map from then. */
type Template = { id: number; name: string; kind: string; fileName: string; placeholders: Placeholder[] | null; checkedAt?: string | Date | null; mapConfirmedAt?: string | Date | null };
type Deal = { id: number; title: string; kind: string; stage: string };
type Generated = {
  fileName: string; contentBase64: string; filled: number;
  missing: Array<{ token: string; label: string }>;
  clauses: { undecided: Array<{ rule: string; missing: string[] }> };
};

const KIND_LABEL: Record<string, string> = {
  loi_lease: "Lease letter of intent", loi_purchase: "Purchase offer", loi: "Letter of intent", lease: "Lease", listing_agreement: "Listing agreement", rep_agreement: "Representation agreement",
  late_notice: "Late rent notice", renewal_offer: "Lease renewal offer", rent_increase: "Rent increase notice", entry_notice: "Notice of entry", default_notice: "Default and cure notice", option_reminder: "Option reminder", estoppel: "Estoppel certificate", move_out: "Move-out letter", other: "Other",
};

const fieldLook =
  "rounded-md border border-[var(--shell-line)] bg-[var(--shell-input)] px-2.5 py-1.5 text-[13.5px] outline-none transition placeholder:opacity-40 focus:border-[var(--shell-line-strong)]";
const inputClass = `w-full ${fieldLook}`;
const quietButton =
  "rounded-lg border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40";
const mainButton =
  "rounded-lg bg-[var(--shell-send)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--shell-send-fg)] transition hover:opacity-90 disabled:opacity-40";
const pill = (on: boolean) =>
  `rounded-full border px-3 py-1 text-[12.5px] transition ${
    on ? "border-transparent bg-[var(--shell-send)] font-medium text-[var(--shell-send-fg)]"
      : "border-[var(--shell-line)] opacity-70 hover:bg-[var(--shell-hover)] hover:opacity-100"}`;
const softNote = "text-[12.5px] leading-relaxed text-[var(--tint-orange-fg)]";

function download(g: Generated) {
  const bytes = Uint8Array.from(atob(g.contentBase64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = g.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function saved(g: Generated) {
  download(g);
  // Said out loud: a download that happens silently looks like a button that did nothing.
  toast.success(`${g.fileName} downloaded`, { description: "It is in your browser's downloads folder, not filed in Documents." });
}

export function YourForms({ search, onBack }: { search: string; onBack: () => void }) {
  const ask = useMemo(() => formsAsk(search), [search]);
  const templates = trpc.templates.list.useQuery();
  const deals = trpc.deals.list.useQuery();
  const list = (templates.data ?? []) as unknown as Template[];
  const dealRows = ((deals.data ?? []) as unknown as Deal[]).filter((d) => d.stage !== "lost");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] px-8 pb-8 pt-12">
        <button onClick={onBack} className="flex items-center gap-1.5 text-[13px] opacity-75 transition hover:opacity-100">
          <ArrowLeft className="h-3.5 w-3.5" /> Library
        </button>
        <h1 className="mt-4 text-[20px] font-medium tracking-tight">Your forms</h1>
        <p className="mt-1.5 text-[13px] leading-relaxed opacity-75">
          Your own Word forms, filled from a deal. The file comes back as your document, letterhead and clauses as they are. Nothing is sent from here.
        </p>

        <Forms templates={list} loading={templates.isLoading} />
        <FillFromDeal templates={list} deals={dealRows} />
        <LeaseFromApplication templates={list} deals={dealRows} documentId={ask.applicationFileId} />
      </div>
    </div>
  );
}

const Part = ({ title, under, children }: { title: string; under: string; children: React.ReactNode }) => (
  <section className="mt-9 border-t border-[var(--shell-line)] pt-6">
    <h2 className="text-[15px] font-medium">{title}</h2>
    <p className="mt-1 text-[12.5px] leading-relaxed opacity-75">{under}</p>
    <div className="mt-4 space-y-3">{children}</div>
  </section>
);

// ─── 1. His forms ────────────────────────────────────────────────────────────────

function Forms({ templates, loading }: { templates: Template[]; loading: boolean }) {
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("loi_lease");
  const [open, setOpen] = useState<number | null>(null);
  /** The form he pressed Remove on: it asks once, in place, before it goes. */
  const [removing, setRemoving] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = trpc.templates.upload.useMutation({
    onSuccess: (r) => {
      const n = r.placeholders.length, m = r.placeholders.filter((p) => p.field).length;
      // Where the check at upload is on, the upload says whether the form was read (`checked`).
      const read = (r as { checked?: boolean }).checked;
      const lists = formLists(r.placeholders as Placeholder[]);
      const blanks = lists.fills.length + lists.nothing.length;
      if (read === true) toast.success(`Saved. I read it: ${blanks} blank${blanks === 1 ? "" : "s"}, ${lists.fills.length} that fill${lists.fills.length === 1 ? "s" : ""} from a deal.`);
      else if (read === false) toast.success("Saved. I could not read its blanks just now.", { description: "They are placed the first time you ask me in chat to fill it." });
      else toast.success(`Saved. Found ${n} blank${n === 1 ? "" : "s"} and matched ${m}.`);
      setName(""); setOpen(r.id);
      void utils.templates.list.invalidate();
    },
    onError: (e) => { toast.error(e.message); },
  });
  const readNow = trpc.templates.readNow.useMutation({
    onSuccess: (r) => { toast(r.said); void utils.templates.list.invalidate(); },
    onError: (e) => { toast.error(e.message); },
  });
  const remove = trpc.templates.remove.useMutation({
    onSuccess: () => { setRemoving(null); void utils.templates.list.invalidate(); },
    onError: (e) => { toast.error(e.message); },
  });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    // parse-only: file extension or MIME type
    if (!/\.docx$/i.test(f.name)) { toast.error("A form has to be a Word (.docx) file, so your letterhead survives."); return; }
    // parse-only: file extension or MIME type
    upload.mutate({ name: name.trim() || f.name.replace(/\.docx$/i, ""), kind: kind as never, fileName: f.name, contentBase64: await toBase64(f) });
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <Part title="Your forms" under="Upload a Word form once. Every blank in it is matched to a fact, and you can correct any match.">
      <div className="flex flex-wrap items-center gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Its name, like: Commercial LOI, lease" aria-label="The form's name" className={`${fieldLook} min-w-0 flex-1 sm:max-w-[280px]`} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="What kind of form it is" className={fieldLook}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input ref={fileRef} type="file" accept=".docx" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        <button className={`${quietButton} flex items-center gap-1.5`} disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5" /> {upload.isPending ? "Reading it" : "Upload a Word file"}
        </button>
      </div>

      {loading && <p className="text-[13px] opacity-75">Reading</p>}
      {!loading && !templates.length && (
        <div className="rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-5">
          <p className="text-[13px]">No forms yet.</p>
          <p className="mt-1 text-[12.5px] leading-relaxed opacity-75">Your letter of intent, your lease, your purchase offer: upload each once and it is filled from the deal every time after.</p>
        </div>
      )}

      {templates.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[var(--shell-line)]">
          {templates.map((t, i) => {
            const ph = t.placeholders ?? [];
            // A form checked at upload counts its blanks by the three lists: what is left as written is no blank.
            const lists = t.checkedAt ? formLists(ph) : null;
            const total = lists ? lists.fills.length + lists.nothing.length : ph.length;
            // Never read: said so, never "0 of 0 blanks matched" (the test lane's Flow 5, 10-14).
            const unread = !t.checkedAt && ph.length === 0;
            // HOW MANY HIS RECORDS FILL, BY THE FILL RUN DRY ON ITS NEWEST DEAL (L147): never the blanks merely placed on a field.
            const fillsNow = (t as { fillsNow?: { said: string; filled: number; total: number } | null }).fillsNow;
            const count = unread ? "not read yet" : fillsNow ? fillsNow.said : `${total} blanks; none filled from a deal yet`;
            const all = !unread && !!fillsNow && fillsNow.filled === fillsNow.total;
            return (
              <div key={t.id} className={i ? "border-t border-[var(--shell-line)]" : ""}>
                <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                  <button
                    onClick={() => setOpen(open === t.id ? null : t.id)}
                    aria-expanded={open === t.id}
                    aria-label={`${t.name}: ${count}. Show its blanks`}
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-left"
                  >
                    <span className="min-w-[150px] flex-1">
                      <span className="block truncate text-[14px]">{t.name}</span>
                      <span className="mt-0.5 block truncate text-[12px] opacity-75">{KIND_LABEL[t.kind] ?? t.kind} · {t.fileName}</span>
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[11px]"
                      style={{ background: `var(--tint-${all ? "green" : "orange"})`, color: `var(--tint-${all ? "green" : "orange"}-fg)` }}
                    >
                      {count}
                    </span>
                    {open === t.id ? <ChevronUp className="h-4 w-4 shrink-0 opacity-75" /> : <ChevronDown className="h-4 w-4 shrink-0 opacity-75" />}
                  </button>
                  {unread && (
                    <button onClick={() => readNow.mutate({ id: t.id })} disabled={readNow.isPending} className="text-[12.5px] font-medium underline-offset-2 hover:underline disabled:opacity-40">
                      {readNow.isPending && readNow.variables?.id === t.id ? "Reading" : "Read it now"}
                    </button>
                  )}
                  {removing === t.id ? (
                    <span className="flex items-center gap-2 text-[12.5px]">
                      Remove it?
                      <button onClick={() => remove.mutate({ id: t.id })} disabled={remove.isPending} className="font-medium underline-offset-2 hover:underline disabled:opacity-40">Yes, remove</button>
                      <button onClick={() => setRemoving(null)} className="opacity-75 hover:opacity-100">Keep it</button>
                    </span>
                  ) : (
                    <button onClick={() => setRemoving(t.id)} className="text-[12.5px] opacity-75 transition hover:opacity-100">Remove</button>
                  )}
                </div>
                {open === t.id && <Blanks template={t} />}
              </div>
            );
          })}
        </div>
      )}
    </Part>
  );
}

function Blanks({ template }: { template: Template }) {
  const utils = trpc.useUtils();
  const choices = trpc.templates.fieldChoices.useQuery(undefined, { staleTime: Infinity });
  const setField = trpc.templates.setField.useMutation({
    onSuccess: () => { void utils.templates.list.invalidate(); },
    onError: (e) => { toast.error(e.message); },
  });
  const confirmMap = trpc.templates.confirmMap.useMutation({
    onSuccess: () => { void utils.templates.list.invalidate(); },
    onError: (e) => { toast.error(e.message); },
  });
  const groups: Array<[string, string]> = [["record", "From the deal's records"], ["lease", "Lease terms"], ["purchase", "Purchase terms"], ["tenancy", "From the tenancy (notices and renewal offers)"]];
  const blanks = template.placeholders ?? [];
  if (!blanks.length) return <p className="border-t border-[var(--shell-line)] px-3.5 py-3 text-[12.5px] opacity-75">No blanks were found in this file.</p>;
  /** One blank's row: its words, and what fills it, which he can change. `asWritten` adds that choice to the list. */
  const row = (p: Placeholder, label: string, asWritten: boolean) => (
    <tr key={p.token} className="border-t border-[var(--shell-line)]">
      <td className="py-1.5 pr-3 align-middle">{label}</td>
      <td className="py-1.5">
        <select
          value={p.field ?? ""}
          aria-label={`What fills "${label}"`}
          onChange={(e) => setField.mutate({ id: template.id, token: p.token, field: e.target.value || null })}
          className={`${inputClass} min-w-[200px] py-1 ${p.field ? "" : "border-[var(--tint-orange-fg)]"}`}
        >
          <option value="">Leave it blank, I fill this one by hand</option>
          {asWritten && <option value={LEFT_AS_WRITTEN}>{FORM_LIST_TITLES.asWritten}</option>}
          {groups.map(([g, groupLabel]) => (
            <optgroup key={g} label={groupLabel}>
              {(choices.data ?? []).filter((c) => c.group === g).map((c) => <option key={c.field} value={c.field}>{c.label}</option>)}
            </optgroup>
          ))}
        </select>
      </td>
    </tr>
  );
  // HIS YES TO THE MAP, ONCE (D4): confirmed, every letter on this form fills its blanks this way; until then the first fill asks.
  const confirmed = template.mapConfirmedAt ? new Date(template.mapConfirmedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  const confirmLine = (
    <div className="flex items-center justify-between gap-3 pb-1.5 text-[12.5px]">
      {confirmed
        ? <span className="opacity-75">You confirmed these blanks {confirmed}. Every letter on this form fills them this way.</span>
        : <span className="opacity-70">Check what each blank takes, then confirm once. Every letter on this form uses it after.</span>}
      {!confirmed && (
        <button onClick={() => confirmMap.mutate({ id: template.id })} disabled={confirmMap.isPending}
          className="shrink-0 rounded-md bg-[var(--shell-fg)] px-2.5 py-1 text-[12px] font-medium text-[var(--shell-bg)] disabled:opacity-50">
          {confirmMap.isPending ? "Confirming…" : "Confirm these blanks"}
        </button>
      )}
    </div>
  );
  // A FORM CHECKED AT UPLOAD shows the three lists he was told in chat, each blank by the words of its own line.
  if (template.checkedAt) {
    const lists = formLists(blanks);
    const when = new Date(template.checkedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const parts: Array<[keyof typeof FORM_LIST_TITLES, Placeholder[], string | null]> = [
      ["fills", lists.fills, null], ["nothing", lists.nothing, NOTHING_FITS_SAID], ["asWritten", lists.asWritten, AS_WRITTEN_SAID],
    ];
    return (
      <div className="overflow-x-auto border-t border-[var(--shell-line)] bg-[var(--shell-panel)] px-3.5 py-2.5">
        {confirmLine}
        <p className="pb-1 text-[12px] opacity-75">Read and checked {when}. Change what any blank takes.</p>
        {parts.filter(([, rows]) => rows.length > 0).map(([key, rows, said]) => (
          <div key={key} className="mt-2">
            <p className="text-[12.5px] font-medium">{FORM_LIST_TITLES[key]} <span className="font-normal opacity-75">({rows.length})</span></p>
            {said && <p className="mt-0.5 text-[12px] leading-relaxed opacity-75">{said}</p>}
            <table className="mt-1 w-full text-[12.5px]">
              <tbody>{rows.map((p) => row(p, key === "asWritten" ? (p.label || p.token) : blankShown(p), true))}</tbody>
            </table>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="overflow-x-auto border-t border-[var(--shell-line)] bg-[var(--shell-panel)] px-3.5 py-2.5">
      {confirmLine}
      <table className="w-full text-[12.5px]">
        <thead>
          <tr>
            <th className="py-1 pr-3 text-left font-medium opacity-75">Blank in your form</th>
            <th className="py-1 text-left font-medium opacity-75">Filled from</th>
          </tr>
        </thead>
        <tbody>
          // parse-only: punctuation trimmed for display
          {blanks.map((p) => row(p, (p.rowLabel || p.label || p.token).replace(/:$/, ""), false))}
        </tbody>
      </table>
    </div>
  );
}

// ─── 2. Fill a form from a deal ──────────────────────────────────────────────────

function Result({ g }: { g: Generated }) {
  return (
    <div className="space-y-1 rounded-lg border border-[var(--shell-line)] bg-[var(--shell-panel)] px-3.5 py-2.5 text-[12.5px] leading-relaxed">
      <p>Downloaded <span className="font-medium">{g.fileName}</span> to your browser's downloads folder · {g.filled} blank{g.filled === 1 ? "" : "s"} filled.</p>
      <p className="opacity-75">This copy is not filed in Documents. Keep the download, or ask in chat to "draft the LOI" and it is filed there too.</p>
      {g.missing.length > 0 && <p className={softNote}>Still blank in the document: {g.missing.map((m) => m.label || m.token).join(", ")}.</p>}
      {g.clauses.undecided.length > 0 && <p className={softNote}>Left out until you decide: {g.clauses.undecided.map((u) => u.rule).join("; ")}.</p>}
      <button onClick={() => download(g)} className="underline-offset-2 opacity-70 hover:underline hover:opacity-100">Download again</button>
    </div>
  );
}

function Pickers({ deals, templates, dealId, setDealId, templateId, setTemplateId, formLabel = "Form" }: {
  deals: Deal[]; templates: Template[];
  dealId: number | null; setDealId: (n: number | null) => void;
  templateId: number | null; setTemplateId: (n: number | null) => void;
  formLabel?: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1 block text-[12px] opacity-70">Deal</span>
        <select aria-label="Choose a deal" value={dealId ?? ""} onChange={(e) => setDealId(Number(e.target.value) || null)} className={inputClass}>
          <option value="">{deals.length ? "Choose a deal" : "No deals yet"}</option>
          {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-[12px] opacity-70">{formLabel}</span>
        <select aria-label="Choose a form" value={templateId ?? ""} onChange={(e) => setTemplateId(Number(e.target.value) || null)} className={inputClass}>
          <option value="">{templates.length ? "Choose a form" : "Upload a form first"}</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
    </div>
  );
}

function FillFromDeal({ templates, deals }: { templates: Template[]; deals: Deal[] }) {
  const [dealId, setDealId] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [useAgreed, setUseAgreed] = useState(false);
  const [result, setResult] = useState<Generated | null>(null);
  const generate = trpc.templates.generate.useMutation({
    onSuccess: (g) => { setResult(g as Generated); saved(g as Generated); },
    onError: (e) => { toast.error(e.message); },
  });
  return (
    <Part title="Fill a form from a deal" under="A letter of intent, or any of your forms, from the terms recorded on the deal.">
      <Pickers deals={deals} templates={templates} dealId={dealId} setDealId={setDealId} templateId={templateId} setTemplateId={setTemplateId} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[12px] opacity-70">Terms</span>
        <button onClick={() => setUseAgreed(false)} aria-pressed={!useAgreed} className={pill(!useAgreed)}>On the table (latest round)</button>
        <button onClick={() => setUseAgreed(true)} aria-pressed={useAgreed} className={pill(useAgreed)}>Last agreed</button>
      </div>
      <button
        className={mainButton}
        disabled={!dealId || !templateId || generate.isPending}
        onClick={() => { setResult(null); generate.mutate({ dealId: dealId!, templateId: templateId!, useAgreed }); }}
      >
        {generate.isPending ? "Filling it" : "Fill it"}
      </button>
      {result && <Result g={result} />}
    </Part>
  );
}

// ─── 3. Lease from an application ────────────────────────────────────────────────

type ReadResult = {
  fields: Array<{ key: string; label: string; value: string }>;
  missing: string[];
  setAside: Array<{ label: string; why: string }>;
  proposed: Array<{ field: string; label: string; value: string }>;
};

/** What goes into the lease from the application, and what the inputs are called. */
const LEASE_FIELDS: Array<[string, string]> = [["$clientName", "Tenant name"], ["premises", "Premises"], ["rentalCommencement", "Commencement"]];

function LeaseFromApplication({ templates, deals, documentId }: { templates: Template[]; deals: Deal[]; documentId?: number }) {
  const [paste, setPaste] = useState("");
  const [read, setRead] = useState<ReadResult | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [dealId, setDealId] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [result, setResult] = useState<Generated | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const partRef = useRef<HTMLDivElement>(null);

  const reader = trpc.templates.readApplication.useMutation({
    onSuccess: (r) => {
      const rr = r as ReadResult;
      setRead(rr);
      setValues(Object.fromEntries(rr.proposed.map((p) => [p.field, p.value])));
    },
    onError: (e) => { toast.error(e.message); },
  });
  const generate = trpc.templates.generate.useMutation({
    onSuccess: (g) => { setResult(g as Generated); saved(g as Generated); },
    onError: (e) => { toast.error(e.message); },
  });

  // Sent from chat with "fill the lease from this application": read it straight away.
  useEffect(() => {
    if (documentId) { reader.mutate({ documentId }); partRef.current?.scrollIntoView({ block: "start" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId]);

  // A lease form is the likely one; chosen for him when there is exactly one.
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
    <div ref={partRef}>
      <Part title="Lease from an application" under="Read a rental application, confirm who and what, and fill your lease form with it.">
        {!read && (
          <>
            <input ref={fileRef} type="file" accept=".pdf,.txt,.md" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            <button
              onClick={() => { if (!reader.isPending) fileRef.current?.click(); }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (!reader.isPending) void pick(e.dataTransfer.files?.[0]); }}
              aria-disabled={reader.isPending}
              className={`flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-[var(--shell-line-strong)] px-4 py-7 text-center transition hover:bg-[var(--shell-hover)] ${reader.isPending ? "opacity-75" : ""}`}
            >
              <Upload className="h-5 w-5 opacity-75" />
              <span className="text-[14px]">{reader.isPending ? "Reading the application" : "Drop the application, or press to choose"}</span>
              <span className="text-[12.5px] opacity-75">PDF or text</span>
            </button>
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Or paste the application" aria-label="Paste the application" className={`${inputClass} resize-y leading-relaxed`} />
            <div className="flex justify-end">
              <button className={mainButton} disabled={!paste.trim() || reader.isPending} onClick={() => reader.mutate({ text: paste })}>Read it</button>
            </div>
          </>
        )}

        {read && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-[var(--shell-line)] p-3.5">
                <p className="mb-2 text-[12px] font-medium opacity-75">Read from the form</p>
                {read.fields.length ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
                    {read.fields.flatMap((f) => [
                      <dt key={`${f.key}-l`} className="opacity-75">{f.label}</dt>,
                      <dd key={`${f.key}-v`} className="break-words">{f.value}</dd>,
                    ])}
                  </dl>
                ) : <p className="text-[12.5px] opacity-75">Nothing I could take off this form.</p>}
                {read.missing.length > 0 && <p className={`mt-2 ${softNote}`}>Not answered: {read.missing.join(", ")}.</p>}
              </div>
              <div className="rounded-xl border border-[var(--shell-line)] p-3.5">
                <p className="mb-2 text-[12px] font-medium opacity-75">Left out on purpose</p>
                {read.setAside.length ? (
                  <ul className="space-y-1.5 text-[12.5px] leading-relaxed">
                    {read.setAside.map((x) => <li key={x.label}>{x.label}. <span className="opacity-75">{x.why}</span></li>)}
                  </ul>
                ) : <p className="text-[12.5px] opacity-75">Nothing on this form was left out.</p>}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[12px] font-medium opacity-75">What goes into the lease. Change anything.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {LEASE_FIELDS.map(([field, label]) => (
                  <label key={field} className="block">
                    <span className="mb-1 block text-[12px] opacity-70">{label}</span>
                    <input value={values[field] ?? ""} onChange={(e) => setValues({ ...values, [field]: e.target.value })} className={inputClass} />
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[12px] opacity-75">Rent, term and deposit come from the deal's terms.</p>
            </div>

            <Pickers deals={deals} templates={templates} dealId={dealId} setDealId={setDealId} templateId={templateId} setTemplateId={setTemplateId} formLabel="Lease form" />
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={mainButton}
                disabled={!dealId || !templateId || generate.isPending}
                onClick={() => {
                  setResult(null);
                  const overrides = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
                  generate.mutate({ dealId: dealId!, templateId: templateId!, useAgreed: true, overrides });
                }}
              >
                {generate.isPending ? "Filling it" : "Fill the lease"}
              </button>
              <button className={quietButton} onClick={() => { setRead(null); setResult(null); }}>Read another</button>
            </div>
            {result && <Result g={result} />}
          </>
        )}
      </Part>
    </div>
  );
}
