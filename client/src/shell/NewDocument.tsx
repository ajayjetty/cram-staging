/**
 * NEW DOCUMENT, in the app's own look (Improvement 50).
 *
 * A flyer, an opinion of value, an owner statement, an availability survey and an offering
 * memorandum are made from a form the broker checks. That form lived on the earlier design's
 * page (/deals-old: the other menu, the trial banner), so pressing "Make the flyer" in the
 * chat left the app he was in. The owner: one app, one look.
 *
 * The same three steps, and the middle one is still the point: pick what to make, give it a
 * file or a paste, then CHECK what was read before anything is made. Nothing is invented on
 * the way: a figure that was not in the source comes back empty and marked.
 *
 * Nothing new happens on the server. The read is `deliverables.intake`, the make is the same
 * five `deliverables.create...` calls, and the same checks hold the document or not. This
 * file is only where the form is drawn. The fields come from the document's own spec
 * (server/verticals/realestate/docSpecs.ts), so a field added there appears here.
 *
 * A page, not a pop-up: the check step is long (a statement's table of charges, a survey's
 * spaces), and a page scrolls where a box does not.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileDown, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { toBase64 } from "@/components/ChatAttachment";
import { toFormValues } from "@/components/realestate/SpecForm";
import {
  DOC_SPECS, cleanObject, compact, isBlank, missingFields, type DocKind, type Field,
} from "../../../server/verticals/realestate/docSpecs";
import { NEW_DOCUMENT_KINDS, newDocumentAsk } from "@shared/newDocument";

type Step = "kind" | "source" | "reading" | "review" | "made";
type Values = Record<string, unknown>;

const inputClass =
  "w-full rounded-md border border-[var(--shell-line)] bg-[var(--shell-input)] px-2.5 py-1.5 text-[13.5px] outline-none transition placeholder:opacity-40 focus:border-[var(--shell-line-strong)]";
const quietButton =
  "rounded-lg border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40";
const mainButton =
  "rounded-lg bg-[var(--shell-send)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--shell-send-fg)] transition hover:opacity-90 disabled:opacity-40";

/** What to drop on each kind, in the broker's words. */
const SOURCE_HINT: Record<DocKind, string> = {
  flyer: "Listing sheet, market report, PDF",
  bov: "Rent roll, operating statement, comps",
  property_report: "Rent roll, ledger export",
  availability_survey: "Listing sheet, market report, PDF",
  offering_memorandum: "Listing sheet, market report, PDF",
};

export function NewDocument({ search, onBack }: { search: string; onBack: () => void }) {
  const utils = trpc.useUtils();
  // What the address asked for (the chat's button, or a link): the kind, a file already
  // sent, the sentence, or a document already made to start from. Read once, as it opens.
  const ask = useMemo(() => newDocumentAsk(search), [search]);
  const [kind, setKind] = useState<DocKind | null>(ask.kind);
  const [step, setStep] = useState<Step>(ask.kind ? (ask.fileId || ask.fromDocId ? "reading" : "source") : "kind");
  // From a chat sentence with no file ("make me a flyer for 1735 Science Dr"), the
  // sentence is the first thing to read, so it starts in the box.
  const [paste, setPaste] = useState(!ask.fileId && ask.hint ? ask.hint : "");
  const [values, setValues] = useState<Values>({});
  const [summary, setSummary] = useState("");
  const [made, setMade] = useState<{ id: number; slug: string; status: string; replacedNote?: string | null; heldLine?: string | null } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const spec = kind ? DOC_SPECS[kind] : null;

  const intake = trpc.deliverables.intake.useMutation();
  const previous = trpc.deliverables.inputsOf.useQuery({ id: ask.fromDocId ?? 0 }, { enabled: !!ask.fromDocId });

  const toReview = (k: DocKind, inputs: Values | null, line = "") => {
    setValues(toFormValues(DOC_SPECS[k].fields, inputs));
    setSummary(line);
    setStep("review");
  };

  const read = async (k: DocKind, source: { documentId?: number; file?: File; text?: string }) => {
    setStep("reading");
    try {
      const r = await intake.mutateAsync({
        kind: k,
        documentId: source.documentId,
        fileName: source.file?.name,
        mimeType: source.file?.type || undefined,
        contentBase64: source.file ? await toBase64(source.file) : undefined,
        text: source.text || undefined,
        hint: ask.hint,
      });
      const res = r as { inputs?: Values; sourceSummary?: string };
      toReview(k, res.inputs ?? {}, res.sourceSummary ?? "");
    } catch (e) {
      toast.error((e as Error)?.message ?? "Could not read that.");
      setStep("source");
    }
  };

  // From chat: the file is already uploaded, so it is read straight away.
  useEffect(() => {
    if (ask.kind && ask.fileId) void read(ask.kind, { documentId: ask.fileId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Again": start from the facts of a document already made.
  useEffect(() => {
    if (previous.data && kind) toReview(kind, previous.data.inputs as Values, `Starting from "${previous.data.title}". Change what is different.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previous.data]);
  // One that cannot be read back (withdrawn, another account's) is not a dead end.
  useEffect(() => {
    if (previous.error && step === "reading") { toast.error("That document could not be read back. Give it a file or paste instead."); setStep("source"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previous.error]);

  const onCreated = (r: { id: number; slug: string; status: string; replacedNote?: string | null; heldLine?: string | null }) => {
    setMade(r);
    setStep("made");
    void utils.deliverables.list.invalidate();
  };
  const onFailed = (e: { message: string }) => { toast.error(e.message); };
  const createFlyer = trpc.deliverables.createFlyer.useMutation({ onSuccess: onCreated, onError: onFailed });
  const createBov = trpc.deliverables.createBov.useMutation({ onSuccess: onCreated, onError: onFailed });
  const createReport = trpc.deliverables.createLandlordReport.useMutation({ onSuccess: onCreated, onError: onFailed });
  const createSurvey = trpc.deliverables.createAvailabilitySurvey.useMutation({ onSuccess: onCreated, onError: onFailed });
  const createOm = trpc.deliverables.createOfferingMemorandum.useMutation({ onSuccess: onCreated, onError: onFailed });
  const making = createFlyer.isPending || createBov.isPending || createReport.isPending || createSurvey.isPending || createOm.isPending;

  const cleaned = useMemo(() => (spec ? cleanObject(spec.fields, values) : {}), [spec, values]);
  const stillNeeded = spec ? missingFields(spec, cleaned, "required") : [];
  // parse-only: a field label in our own list
  const notFound = spec ? missingFields(spec, cleaned, "important").filter((l) => !stillNeeded.includes(l)) : [];

  const make = () => {
    if (!kind) return;
    const payload = compact(cleaned) as never;
    switch (kind) {
      case "flyer": return createFlyer.mutate(payload);
      case "bov": return createBov.mutate(payload);
      case "property_report": return createReport.mutate(payload);
      case "offering_memorandum": return createOm.mutate(payload);
      case "availability_survey": {
        // Every property carries its list of spaces, even an empty one.
        const p = payload as { properties?: Array<Record<string, unknown>> };
        return createSurvey.mutate({ ...p, properties: (p.properties ?? []).map((x) => ({ ...x, spaces: x.spaces ?? [] })) } as never);
      }
    }
  };

  const base = typeof window !== "undefined" ? window.location.origin : "";
  const title = step === "kind" ? "What are you making?" : step === "made" ? "Made" : spec?.label ?? "New document";
  const under =
    step === "kind" ? "Pick one. Next you give it what you already have."
      : step === "source" ? "Give it what you already have. I read it, and you check it before anything is made."
        : step === "reading" ? "Reading it. Long files take up to a minute."
          : step === "review" ? (summary || "Check what I read. The marked ones were not in what you gave me.")
            : "It is on the Documents shelf.";
  // One step back, where there is one: to the source from the check, to the kinds from the
  // source. Arriving with the kind already chosen (from the chat), the kinds are still there.
  const stepBack = step === "review" ? () => setStep("source") : step === "source" ? () => setStep("kind") : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] px-8 pb-8 pt-12">
        <button onClick={onBack} disabled={making} className="flex items-center gap-1.5 text-[13px] opacity-55 transition hover:opacity-100 disabled:opacity-30">
          <ArrowLeft className="h-3.5 w-3.5" /> Library
        </button>
        <h1 className="mt-4 text-[20px] font-medium tracking-tight">{title}</h1>
        <p className="mt-1.5 text-[13px] leading-relaxed opacity-55">{under}</p>

        {step === "kind" && (
          <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
            {NEW_DOCUMENT_KINDS.map((k) => (
              <button
                key={k}
                onClick={() => { setKind(k); setStep("source"); }}
                className="rounded-xl border border-[var(--shell-line)] px-4 py-3.5 text-left transition hover:border-[var(--shell-line-strong)] hover:bg-[var(--shell-hover)]"
              >
                <div className="text-[14.5px] font-medium">{DOC_SPECS[k].label}</div>
                <div className="mt-0.5 text-[12.5px] leading-relaxed opacity-55">{DOC_SPECS[k].blurb}</div>
              </button>
            ))}
          </div>
        )}

        {step === "source" && kind && (
          <div className="mt-6 space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.xlsx,.xls,.csv,.txt,.md"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(kind, { file: f, text: paste }); }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void read(kind, { file: f, text: paste }); }}
              className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-[var(--shell-line-strong)] px-4 py-8 text-center transition hover:bg-[var(--shell-hover)]"
            >
              <Upload className="h-5 w-5 opacity-50" />
              <span className="text-[14px]">Drop a file, or press to choose</span>
              <span className="text-[12.5px] opacity-50">{SOURCE_HINT[kind]} · PDF, Excel, CSV</span>
            </button>
            <textarea
              rows={4}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="Or paste the details, an email, your notes"
              aria-label="Paste the details, an email, or your notes"
              className={`${inputClass} resize-y leading-relaxed`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {stepBack && <button onClick={stepBack} className="text-[13px] opacity-55 transition hover:opacity-100">Another kind</button>}
                <button onClick={() => toReview(kind, {})} className="text-[13px] opacity-55 transition hover:opacity-100">Start blank</button>
              </div>
              <button className={mainButton} disabled={!paste.trim()} onClick={() => void read(kind, { text: paste })}>Read it</button>
            </div>
          </div>
        )}

        {step === "reading" && (
          <div className="mt-10 flex items-center gap-3 text-[13.5px] opacity-60" role="status">
            <span className="flex gap-1.5" aria-hidden="true">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" style={{ animationDelay: `${d}ms` }} />
              ))}
            </span>
            {previous.isLoading ? "Loading its facts" : "Reading"}
          </div>
        )}

        {step === "review" && spec && (
          <div className="mt-6">
            {(stillNeeded.length > 0 || notFound.length > 0) && (
              <div className="mb-5 space-y-1 rounded-lg border border-[var(--shell-line)] bg-[var(--tint-orange)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--tint-orange-fg)]">
                {stillNeeded.length > 0 && <p>Needed before I can make it: {stillNeeded.join(", ")}.</p>}
                {notFound.length > 0 && <p>Not in what you gave me: {notFound.join(", ")}. Fill them or leave them out.</p>}
              </div>
            )}
            <Fields fields={spec.fields} values={values} onChange={setValues} />
            <div className="sticky bottom-0 mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--shell-line)] bg-[var(--shell-bg)] py-3">
              <button onClick={() => setStep("source")} disabled={making} className="whitespace-nowrap text-[13px] opacity-55 transition hover:opacity-100 disabled:opacity-30">Give me something else</button>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <button className={quietButton} onClick={onBack} disabled={making}>Cancel</button>
                <button className={mainButton} onClick={make} disabled={making || stillNeeded.length > 0}>
                  {making ? "Making it" : `Make the ${spec.label.toLowerCase()}`}
                </button>
              </div>
            </div>
          </div>
        )}

        {step === "made" && made && (
          <div className="mt-6 space-y-4">
            <p className="text-[14px] leading-relaxed">
              {/* The words name what this app has. The earlier page's Documents list showed why a
                  document was held and had a Release button; the shelf here shows it as a draft,
                  and the release is his own words in chat (docWork.ts), which also says why. */}
              {made.heldLine
                ? `Made. ${made.heldLine}`
                : made.status === "needs_owner"
                ? "Made, and held for you to check: either a figure in it also appears in a file that stays in your account unless you approve the send, or a legal rule flags some of its wording. It is on the Documents shelf as a draft. Say \"release it\" in chat when you are happy with it; the reply says why it was held."
                : "Made. It is on the Documents shelf; read it before it goes out."}
            </p>
            {/* An owner statement made again replaces the earlier one for that building and month:
                which one, and what changed between them, the fee first (Bug 228). */}
            {made.replacedNote && <p className="text-[14px] leading-relaxed">{made.replacedNote}</p>}
            <div className="flex flex-wrap gap-2">
              {/* His own survey only he can see: he can always open it (the desk, 10-14). */}
              {(made.status !== "needs_owner" || !!made.heldLine) && (
                <>
                  <button className={mainButton} onClick={() => window.open(`${base}/d/${made.slug}`, "_blank", "noopener")}>Open it</button>
                  <button className={`${quietButton} flex items-center gap-1.5`} onClick={() => window.open(`${base}/d/${made.slug}.pdf`, "_blank", "noopener")}>
                    <FileDown className="h-3.5 w-3.5" /> PDF
                  </button>
                </>
              )}
              <button className={quietButton} onClick={onBack}>Back to Documents</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The check-what-I-read form, drawn from the document's spec in the app's own inputs. The
 * values are held as he types them (text) and cleaned to their types only when the document
 * is made, by the same cleaner the read uses: "$1.2M" stays readable and still lands as a
 * number. A blank that matters is marked, so the eye goes to the gaps.
 */
function Fields({ fields, values, onChange }: { fields: Field[]; values: Values; onChange: (next: Values) => void }) {
  const set = (key: string, v: unknown) => onChange({ ...values, [key]: v });
  const scalars = fields.filter((f) => f.type !== "rows");
  const tables = fields.filter((f) => f.type === "rows");
  return (
    <div className="space-y-6">
      <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
        {scalars.map((f) => {
          const flag = isBlank(values[f.key]) && (f.required || f.important);
          const wide = f.type === "longtext" || f.type === "list";
          return (
            // A choice is a group, not a label: inside a label, a press on its caption (or the
            // gap between the pills) pressed the first pill and set a value nobody chose.
            <Wrap key={f.key} group={f.type === "enum"} name={f.label} className={`block min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
              <span className="mb-1 flex items-center gap-1.5 text-[12px] opacity-70">
                {f.label}{f.required ? " *" : ""}
                {flag && <span className="rounded bg-[var(--tint-orange)] px-1.5 text-[10.5px] text-[var(--tint-orange-fg)]">{f.required ? "needed" : "not found"}</span>}
              </span>
              {f.type === "enum" ? (
                <div className="flex flex-wrap gap-1.5">
                  {(f.options ?? []).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={values[f.key] === v}
                      onClick={() => set(f.key, values[f.key] === v ? "" : v)}
                      className={`rounded-full border px-3 py-1 text-[12.5px] transition ${
                        values[f.key] === v
                          ? "border-transparent bg-[var(--shell-send)] font-medium text-[var(--shell-send-fg)]"
                          : "border-[var(--shell-line)] opacity-70 hover:bg-[var(--shell-hover)] hover:opacity-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : wide ? (
                <textarea
                  rows={f.type === "list" ? 3 : 2}
                  value={String(values[f.key] ?? "")}
                  placeholder={f.type === "list" ? `One per line${f.hint ? `, like: ${f.hint}` : ""}` : f.hint}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={`${inputClass} resize-y leading-relaxed`}
                />
              ) : (
                <input
                  value={String(values[f.key] ?? "")}
                  placeholder={f.hint}
                  inputMode={f.type === "number" || f.type === "percent" ? "decimal" : undefined}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={inputClass}
                />
              )}
            </Wrap>
          );
        })}
      </div>
      {tables.map((f) => (
        <Rows key={f.key} field={f} rows={(values[f.key] as Values[]) ?? []} onChange={(rows) => set(f.key, rows)} />
      ))}
    </div>
  );
}

/** A field's frame: a label around one input, or a named group around a set of choices. */
function Wrap({ group, name, className, children }: { group: boolean; name: string; className: string; children: React.ReactNode }) {
  return group
    ? <div role="group" aria-label={name} className={className}>{children}</div>
    : <label className={className}>{children}</label>;
}

/** A table of the spec (charges, comparables, a survey's properties and their spaces). */
function Rows({ field, rows, onChange }: { field: Field; rows: Values[]; onChange: (rows: Values[]) => void }) {
  const cols = field.columns ?? [];
  const flat = cols.filter((c) => c.type !== "rows");
  const nested = cols.filter((c) => c.type === "rows");
  const flag = !rows.length && (field.required || field.important);
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[12px] opacity-70">
          {field.label} · {rows.length}
          {flag && <span className="rounded bg-[var(--tint-orange)] px-1.5 text-[10.5px] text-[var(--tint-orange-fg)]">none found</span>}
        </span>
        <button type="button" onClick={() => onChange([...rows, toFormValues(cols, {})])} className="flex items-center gap-1 text-[12.5px] opacity-70 transition hover:opacity-100">
          <Plus className="h-3 w-3" /> Add
        </button>
      </div>
      {rows.length > 0 && (
        <div className="space-y-2.5">
          <div className="overflow-x-auto rounded-lg border border-[var(--shell-line)]">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--shell-line)]">
                  {flat.map((c) => <th key={c.key} className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium opacity-60">{c.label}</th>)}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-[var(--shell-line)] align-top first:border-t-0">
                    {flat.map((c) => (
                      <td key={c.key} className="p-1">
                        <input
                          value={String(r[c.key] ?? "")}
                          placeholder={c.hint}
                          aria-label={c.label}
                          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [c.key]: e.target.value } : x)))}
                          className={`w-full min-w-[84px] rounded border bg-transparent px-1.5 py-1 outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)] ${
                            c.required && isBlank(r[c.key]) ? "border-[var(--tint-orange-fg)]" : "border-transparent hover:border-[var(--shell-line)]"
                          }`}
                        />
                      </td>
                    ))}
                    <td className="p-1">
                      <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove this line" className="rounded p-1 opacity-45 transition hover:opacity-100">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {nested.length > 0 && rows.map((r, i) => (
            <div key={i} className="ml-3 border-l border-[var(--shell-line)] pl-3">
              <p className="mb-1 truncate text-[11.5px] opacity-55">{String(r[flat[0]?.key] ?? "") || `Line ${i + 1}`}</p>
              {nested.map((n) => (
                <Rows
                  key={n.key}
                  field={n}
                  rows={(r[n.key] as Values[]) ?? []}
                  onChange={(sub) => onChange(rows.map((x, j) => (j === i ? { ...x, [n.key]: sub } : x)))}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
