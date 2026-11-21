/**
 * THE DOCUMENT BESIDE THE CHAT (owner's queue, 11-05; server/verticals/realestate/documentPanel.ts), shown in the shell's side panel. One paper's newest version: each field
 * it prints with where its value comes from, an edit for a deal term (recorded on the deal first, then a new version made from the
 * records), and every earlier version folded under it, never deleted. A field from a record or the paper's own text is shown, and says
 * where it is changed.
 */
import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Source = { kind: "term"; term: string; label: string; figure: boolean; units: string[]; bases: string[] } | { kind: "record"; field: string; on: { record: "deal" | "property"; fact: string } | null } | { kind: "own" };
type Field = { position: number; name: string; label: string; value: string; state: string; source: Source };

const SOURCE_SAID: Record<Source["kind"], string> = {
  term: "from the deal's terms",
  record: "from a record",
  own: "this paper's own text",
};

/** One field: its value, where it comes from, and (for a deal term) its edit. */
function FieldRow({ f, documentId, onDone }: { f: Field; documentId: number; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState(f.value);
  const [figure, setFigure] = useState("");
  const [unit, setUnit] = useState("");
  const [basis, setBasis] = useState("");
  const edit = trpc.deliverables.editField.useMutation({
    onSuccess: (r) => { (r.ok ? toast.success : toast.error)(r.words.split("\n")[0] || (r.ok ? "Changed." : "Nothing was changed.")); if (r.ok) { setOpen(false); onDone(); } },
    onError: (e) => toast.error(e.message),
  });
  const figureValue = figure.trim() === "" ? undefined : Number(figure);
  // Editable here: a deal term, or a record field the panel edits on its own record (the server sends `on`).
  const editable = f.source.kind === "term" || (f.source.kind === "record" && f.source.on != null);
  const figureOk = figureValue === undefined || (Number.isFinite(figureValue) && unit.trim() !== "");
  return (
    <div className="py-2 border-b border-border/60 last:border-0">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-xs text-muted-foreground">{f.label || f.name} · {SOURCE_SAID[f.source.kind]}{f.state === "missing" ? " · still blank" : ""}</div>
          <div className="text-sm break-words">{f.value || <span className="text-muted-foreground">blank</span>}</div>
        </div>
        {editable && !open && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setOpen(true)}>Edit</Button>}
      </div>
      {f.source.kind === "record" && f.source.on == null && <div className="text-xs text-muted-foreground mt-1">Change it on its record; this paper follows on its next version.</div>}
      {open && editable && (
        <div className="mt-2 space-y-2">
          <Input value={words} onChange={(e) => setWords(e.target.value)} placeholder="As the letter should say it" />
          {f.source.kind === "term" && f.source.figure && (
            <div className="flex gap-2">
              <Input value={figure} onChange={(e) => setFigure(e.target.value)} placeholder="Its figure" inputMode="decimal" className="w-1/3" />
              {/* The term's own units, typed by the server (termsRound.ts unitsOfTerm): never a unit typed free, never one assumed. */}
              <select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-1/3 h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Its unit">
                <option value="">Unit…</option>
                {f.source.units.map((u) => <option key={u} value={u}>{u.split("_").join(" ")}</option>)}
              </select>
              {f.source.bases.length > 0 && (
                <select value={basis} onChange={(e) => setBasis(e.target.value)} className="w-1/3 h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Its basis">
                  <option value="">Basis…</option>
                  {f.source.bases.map((b) => <option key={b} value={b}>{b.toUpperCase()}</option>)}
                </select>
              )}
            </div>
          )}
          <div className="text-xs text-muted-foreground">{f.source.kind === "term"
            ? "Saved on the deal as a new round of yours, then a new version of this paper is made from the deal."
            : `Saved on the ${f.source.kind === "record" && f.source.on?.record === "property" ? "building" : "deal"}, then a new version of this paper is made from it.`}</div>
          <div className="flex gap-2">
            <Button size="sm" className="h-7 text-xs" disabled={edit.isPending || !words.trim() || !figureOk}
              onClick={() => edit.mutate({ documentId, position: f.position, words, ...(figureValue !== undefined ? { figure: { value: figureValue, unit, ...(basis ? { basis } : {}) } } : {}) })}>
              {edit.isPending ? "Saving…" : "Save"}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * THE FIELDS AND VERSIONS OF ONE PAPER, in the side panel beside the chat (shell/Panel.tsx, under the paper itself). Opened on any of its
 * versions, it shows the newest: its fields, each with where it comes from and its edit, and the earlier versions folded, kept. After an
 * edit the newest is a new version, with its own page; the paper framed above is the one that was open.
 */
export function DocumentFields({ documentId }: { documentId: number }) {
  const [showEarlier, setShowEarlier] = useState(false);
  const utils = trpc.useUtils();
  const panel = trpc.deliverables.panel.useQuery({ documentId });
  const done = () => { void utils.deliverables.panel.invalidate(); };
  if (panel.isLoading) return <div className="mt-4 text-sm text-muted-foreground">Reading its fields…</div>;
  if (panel.error) return <div className="mt-4 text-sm text-destructive">{panel.error.message}</div>;
  if (!panel.data) return null;
  const d = panel.data;
  return (
    <section className="mt-4" aria-label="Its fields">
      {d.document.id !== documentId && (
        <div className="mb-2 text-xs">
          A newer version is on file: <a className="underline" href={`/d/${encodeURIComponent(d.document.slug)}`} target="_blank" rel="noreferrer">#{d.document.id}, {d.document.title}</a>. The fields below are its.
        </div>
      )}
      <div className="text-xs font-medium text-muted-foreground pb-1">Its fields · #{d.document.id}</div>
      {d.fields.length === 0 && <div className="text-sm text-muted-foreground py-2">This paper keeps no fields to edit.</div>}
      {d.fields.map((f) => <FieldRow key={`${d.document.id}-${f.position}`} f={f as Field} documentId={d.document.id} onDone={done} />)}
      {d.earlier.length > 0 && (
        <div className="pt-3">
          <button className="flex items-center gap-1 text-xs text-muted-foreground" onClick={() => setShowEarlier((v) => !v)}>
            {showEarlier ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            {d.earlier.length} earlier version{d.earlier.length === 1 ? "" : "s"}, kept
          </button>
          {showEarlier && (
            <ul className="mt-2 space-y-1">
              {d.earlier.map((e) => <li key={e.id} className="text-xs text-muted-foreground">#{e.id} · {e.status} · {new Date(e.at).toLocaleString()}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
