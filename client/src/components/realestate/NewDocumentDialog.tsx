/**
 * Make a document from what the broker already has.
 *
 * Three steps, and the middle one is the point: pick what to make, give it a file or a
 * paste, then CHECK what was read before anything is made. "I'd rather review a document
 * than have to populate it." A blank form with thirty fields is the populate half, and it
 * is only offered as the last resort ("start blank").
 *
 * Nothing is invented on the way. A figure that was not in the file comes back empty and
 * marked, and the broker fills it or leaves it out.
 */
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { ArrowLeft, FileDown, Loader2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { toBase64 } from "@/components/ChatAttachment";
import { SpecForm, toFormValues } from "./SpecForm";
import {
  DOC_SPECS, cleanObject, compact, missingFields, type DocKind,
} from "../../../../server/verticals/realestate/docSpecs";

type Step = "kind" | "source" | "reading" | "review" | "made";
const ORDER: DocKind[] = ["flyer", "bov", "property_report", "availability_survey", "offering_memorandum"];

export function NewDocumentDialog({
  initialKind, fileId, hint, fromDocId, onClose,
}: {
  initialKind?: DocKind;
  fileId?: number;
  hint?: string;
  fromDocId?: number;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  // A kind with no spec (an LOI, an addendum, drafted elsewhere) cannot go through this
  // dialog; treat it as "pick a kind" rather than crashing on DOC_SPECS[kind].fields.
  const safeInitial = initialKind && DOC_SPECS[initialKind] ? initialKind : undefined;
  const [kind, setKind] = useState<DocKind | null>(safeInitial ?? null);
  const [step, setStep] = useState<Step>(safeInitial ? (fileId || fromDocId ? "reading" : "source") : "kind");
  // From a chat sentence with no file ("make me a flyer for 1735 Science Dr"), the
  // sentence is the first thing to read, so it starts in the box.
  const [paste, setPaste] = useState(!fileId && hint ? hint : "");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [summary, setSummary] = useState<string>("");
  const [made, setMade] = useState<{ id: number; slug: string; status: string; heldLine?: string | null } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const spec = kind ? DOC_SPECS[kind] : null;

  const intake = trpc.deliverables.intake.useMutation();
  const previous = trpc.deliverables.inputsOf.useQuery({ id: fromDocId ?? 0 }, { enabled: !!fromDocId });

  const toReview = (k: DocKind, inputs: Record<string, unknown> | null, line = "") => {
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
        hint,
      });
      const res = r as { inputs?: Record<string, unknown>; sourceSummary?: string };
      toReview(k, res.inputs ?? {}, res.sourceSummary ?? "");
    } catch (e) {
      toast.error((e as Error)?.message ?? "Could not read that.");
      setStep("source");
    }
  };

  // From chat: the file is already uploaded, so read it straight away.
  useEffect(() => {
    if (safeInitial && fileId) void read(safeInitial, { documentId: fileId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Again": start from the facts of a document already made.
  useEffect(() => {
    if (previous.data && kind) toReview(kind, previous.data.inputs, `Starting from “${previous.data.title}”. Change what's different.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previous.data]);

  const onCreated = (r: { id: number; slug: string; status: string; replacedNote?: string | null; heldLine?: string | null }) => {
    // An owner statement made again replaces the earlier one: said, with what changed (Bug 228).
    if (r.replacedNote) toast.message(r.replacedNote, { duration: 20_000 });
    setMade(r);
    setStep("made");
    void utils.deliverables.list.invalidate();
  };
  const onFailed = (e: { message: string }) => toast.error(e.message);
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

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !making) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[min(56rem,calc(100vw-2rem))]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {(step === "source" || step === "review") && !safeInitial && (
              <button onClick={() => setStep(step === "review" ? "source" : "kind")} aria-label="Back" className="rounded p-1 text-muted-foreground hover:text-foreground">
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            {step === "kind" ? "What are you making?" : step === "made" ? "Made" : spec?.label}
          </DialogTitle>
          <DialogDescription>
            {step === "kind" && "Pick one. Next you give it what you already have."}
            {step === "source" && "Give it what you already have. I'll read it and you check it before anything is made."}
            {step === "reading" && "Reading it. Long files take up to a minute."}
            {step === "review" && (summary || "Check what I read. Marked fields weren't in the source.")}
            {step === "made" && "It's in Documents."}
          </DialogDescription>
        </DialogHeader>

        {step === "kind" && (
          <div className="grid gap-2 sm:grid-cols-2">
            {ORDER.map((k) => (
              <button
                key={k}
                onClick={() => { setKind(k); setStep("source"); }}
                className="rounded-lg border border-border p-3 text-left transition-colors hover:border-primary/50 hover:bg-secondary/40"
              >
                <p className="text-sm font-medium text-foreground">{DOC_SPECS[k].label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{DOC_SPECS[k].blurb}</p>
              </button>
            ))}
          </div>
        )}

        {step === "source" && kind && (
          <div className="space-y-3">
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
              className="flex w-full flex-col items-center gap-1 rounded-lg border border-dashed border-border px-4 py-6 text-center hover:border-primary/50"
            >
              <Upload className="h-5 w-5 text-muted-foreground" />
              <span className="text-sm text-foreground">Drop a file, or click to choose</span>
              <span className="text-xs text-muted-foreground">
                {kind === "property_report" ? "Rent roll, ledger export" : kind === "bov" ? "Rent roll, operating statement, comps" : "Listing sheet, market report, PDF"} · PDF, Excel, CSV
              </span>
            </button>
            <Textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="…or paste the details, an email, your notes" className="text-sm" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button onClick={() => toReview(kind, {})} className="text-xs text-muted-foreground hover:text-foreground">Start blank instead</button>
              <Button size="sm" disabled={!paste.trim()} onClick={() => void read(kind, { text: paste })}>Read it</Button>
            </div>
          </div>
        )}

        {step === "reading" && (
          <div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
            {previous.isLoading ? "Loading the facts…" : "Reading…"}
          </div>
        )}

        {step === "review" && spec && (
          <div className="space-y-4">
            {(stillNeeded.length > 0 || notFound.length > 0) && (
              <div className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
                {stillNeeded.length > 0 && <p>Needed before I can make it: {stillNeeded.join(", ")}.</p>}
                {notFound.length > 0 && <p>Not in the source: {notFound.join(", ")}. Fill them or leave them out.</p>}
              </div>
            )}
            <SpecForm fields={spec.fields} values={values} onChange={setValues} />
            <div className="sticky bottom-0 -mx-6 flex items-center justify-end gap-2 border-t border-border bg-background px-6 pt-3">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={making}>Cancel</Button>
              <Button size="sm" onClick={make} disabled={making || stillNeeded.length > 0}>
                {making ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Making it…</> : `Make the ${spec.label.toLowerCase()}`}
              </Button>
            </div>
          </div>
        )}

        {step === "made" && made && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">
              {made.heldLine
                ? `Made. ${made.heldLine}`
                : made.status === "needs_owner"
                ? "Made, and held for you to check: either a figure in it also appears in a file that stays in your account unless you approve the send, or a legal rule flags some of its wording. Documents shows why; open it there, and release it when you are happy with it."
                : "Made. It is on the Documents shelf; read it before it goes out."}
            </p>
            <div className="flex flex-wrap gap-2">
              {/* His own survey only he can see: he can always open it (the desk, 10-14). */}
              {(made.status !== "needs_owner" || !!made.heldLine) && (
                <>
                  <Button size="sm" onClick={() => window.open(`${base}/d/${made.slug}`, "_blank", "noopener")}>Open it</Button>
                  <Button size="sm" variant="outline" onClick={() => window.open(`${base}/d/${made.slug}.pdf`, "_blank", "noopener")}>
                    <FileDown className="mr-1.5 h-4 w-4" />PDF
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={onClose}>Done</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
