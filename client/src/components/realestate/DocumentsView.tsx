/**
 * Every document the brokerage has made, inside Deals.
 *
 * Not a sidebar tab of its own (that is a product decision still to be made), so it lives
 * as a view of the Deals page at /deals?view=documents. The links the crew writes into the
 * feed land here too, and used to point at a /deliverables page that never existed.
 *
 * Each row answers the three questions a broker has about a document: can I open it, is
 * there anything wrong with it, and has the owner seen it.
 */
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import {
  BarChart3, Check, Copy, FileDown, FileSignature, FileText, GitCompareArrows, Image as ImageIcon, LayoutList, Plus, Repeat, ScanSearch, Send,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { NewDocumentDialog } from "./NewDocumentDialog";
import { DOC_SPECS, type DocKind } from "../../../../server/verticals/realestate/docSpecs";

const KIND_ICON: Record<string, typeof FileText> = {
  flyer: ImageIcon, bov: BarChart3, property_report: FileText, availability_survey: LayoutList, offering_memorandum: FileText,
  loi: FileSignature, addendum: FileSignature, form: FileSignature, packet: FileSignature, om_critique: ScanSearch, om_comparison: GitCompareArrows, client_page: LayoutList, market_snapshot: BarChart3, listing_report: BarChart3, negotiation_history: LayoutList, listing_package: LayoutList, nnn_statement: LayoutList,
};

/**
 * Kinds made outside the New-document dialog (drafted from a deal or from chat) have no
 * DOC_SPECS entry. They still land in this list, so they need a human label here, and
 * no "Again" button, because the remake flow below only knows how to re-run spec kinds.
 */
const NON_SPEC_LABEL: Record<string, string> = {
  loi: "Letter of intent", addendum: "Addendum", om_critique: "Memorandum review", om_comparison: "Memorandum comparison",
  client_page: "Client page",
  market_snapshot: "Market snapshot",
  listing_report: "Activity report",
  // One deal's negotiation written up (New feature 81).
  negotiation_history: "Negotiation history",
  listing_package: "Marketing package",
  // A year's triple-net statement for a tenant, or the owner's summary (nnnStatement.ts).
  nnn_statement: "NNN statement",
  // His own forms filled from a deal, and the packet of them (fill_document packet).
  form: "Form",
  packet: "Packet",
};

const FILTERS: Array<{ key: string; label: string; kinds: string[] }> = [
  { key: "all", label: "All", kinds: [] },
  { key: "flyer", label: "Flyers", kinds: ["flyer"] },
  { key: "bov", label: "Valuations", kinds: ["bov"] },
  { key: "report", label: "Reports", kinds: ["property_report", "market_snapshot", "listing_report", "negotiation_history", "nnn_statement", "listing_package"] },
  { key: "survey", label: "Surveys", kinds: ["availability_survey", "client_page"] },
  { key: "om", label: "Memoranda", kinds: ["offering_memorandum"] },
];

type Doc = {
  id: number; kind: string; title: string; status: string; createdAt: string;
  address: string | null; shareUrl: string; pdfUrl: string; ownerReviewUrl: string | null;
  ownerAnswer: { decision: string; line: string; at: string } | null; flags: number;
  /** Why it is held, in the check's own words; null when it is not held. */
  heldWhy?: string | null;
  /** A letter only he can open until he sends it or shares its link; absent from an older server. */
  onlyYou?: string | null;
  /** A letter's own name by its deal's kind ("Purchase offer" on a sale), from the server; null for any other document. */
  paper?: string | null;
};

const fmtDate = (at: string) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default function DocumentsView({ params }: { params: URLSearchParams }) {
  const list = trpc.deliverables.list.useQuery(undefined, { refetchInterval: 30_000 });
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState<{ kind?: DocKind; fileId?: number; hint?: string; fromDocId?: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const focus = Number(params.get("focus") ?? 0) || null;

  // Arriving from chat ("make the report from this" + a file) opens the form already reading it.
  useEffect(() => {
    const kind = params.get("new") as DocKind | null;
    if (kind && DOC_SPECS[kind]) {
      setCreating({ kind, fileId: Number(params.get("file") ?? 0) || undefined, hint: params.get("hint") ?? undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = (list.data ?? []) as unknown as Doc[];
  const shown = useMemo(() => {
    const kinds = FILTERS.find((f) => f.key === filter)?.kinds ?? [];
    return rows.filter((d) => d.status !== "failed" && (!kinds.length || kinds.includes(d.kind))); // parse-only: a typed kind enum
  }, [rows, filter]);
  const visible = showAll || focus ? shown : shown.slice(0, 25);

  useEffect(() => {
    if (focus && rows.length) document.getElementById(`doc-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, rows.length]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3 py-1 text-xs ${filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <Button size="sm" onClick={() => setCreating({})}>
          <Plus className="mr-1.5 h-4 w-4" /> New document
        </Button>
      </div>

      {list.isLoading && (
        <Card>
          <CardContent className="divide-y divide-border p-0">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-3">
                <Skeleton className="h-4 w-4 shrink-0 rounded" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="h-7 w-40" />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!list.isLoading && !shown.length && (
        <Card>
          <CardContent className="p-6 text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">Nothing here yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Make one from a file you already have: a rent roll, a listing sheet, a market report.</p>
          </CardContent>
        </Card>
      )}

      {visible.length > 0 && (
        <Card>
          <CardContent className="divide-y divide-border p-0">
            {visible.map((d) => (
              <DocRow key={d.id} doc={d} focused={d.id === focus} onRemake={() => setCreating({ kind: d.kind as DocKind, fromDocId: d.id })} />
            ))}
          </CardContent>
        </Card>
      )}
      {!showAll && !focus && shown.length > 25 && (
        <button onClick={() => setShowAll(true)} className="text-xs text-muted-foreground hover:text-foreground">Show all {shown.length}</button>
      )}

      {creating && (
        <NewDocumentDialog
          initialKind={creating.kind}
          fileId={creating.fileId}
          hint={creating.hint}
          fromDocId={creating.fromDocId}
          onClose={() => setCreating(null)}
        />
      )}
    </div>
  );
}

function DocRow({ doc, focused, onRemake }: { doc: Doc; focused: boolean; onRemake: () => void }) {
  const Icon = KIND_ICON[doc.kind] ?? FileText;
  const label = doc.paper ?? DOC_SPECS[doc.kind as DocKind]?.label ?? NON_SPEC_LABEL[doc.kind] ?? doc.kind;
  const remakeable = !!DOC_SPECS[doc.kind as DocKind];
  const ready = doc.status === "ready";
  const held = doc.status === "needs_owner";
  const [copied, setCopied] = useState(false);
  const utils = trpc.useUtils();
  const release = trpc.deliverables.release.useMutation({
    onSuccess: () => { toast.success("Released. It is ready to send, and its link opens for anyone you give it to."); void utils.deliverables.list.invalidate(); },
    onError: (e) => toast.error(e.message),
  });

  const copyOwnerLink = async () => {
    if (!doc.ownerReviewUrl) return;
    try {
      await navigator.clipboard.writeText(doc.ownerReviewUrl);
      setCopied(true);
      toast.success("Owner review link copied. Send it to them yourself, they can read it and approve without an account.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy the owner review link:", doc.ownerReviewUrl);
    }
  };

  return (
    <div id={`doc-${doc.id}`} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 ${focused ? "bg-primary/5" : ""}`}>
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm font-medium text-foreground">{doc.title}</p>
        <p className="truncate text-[11px] text-muted-foreground">{label}{doc.address && doc.address !== doc.title ? ` · ${doc.address}` : ""} · {fmtDate(doc.createdAt)}</p>
        {doc.ownerAnswer && (
          <p className={`mt-0.5 line-clamp-2 text-xs ${doc.ownerAnswer.decision === "approve" ? "text-emerald-400" : "text-amber-400"}`}>{doc.ownerAnswer.line}</p>
        )}
        {held && doc.heldWhy && doc.heldWhy !== doc.onlyYou && <p className="mt-0.5 line-clamp-2 text-xs text-amber-400">Held: {doc.heldWhy}</p>}
        {doc.onlyYou && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{doc.onlyYou}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {!ready && <span className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground" title={held ? doc.heldWhy || undefined : undefined}>{held ? "Held for you to check" : "Draft"}</span>}
        {doc.flags > 0 && <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] text-amber-400">{doc.flags} to check</span>}
        {doc.ownerAnswer && (
          <span className={`rounded px-1.5 py-0.5 text-[10.5px] ${doc.ownerAnswer.decision === "approve" ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400"}`}>
            {doc.ownerAnswer.decision === "approve" ? "Owner approved" : doc.ownerAnswer.decision === "changes" ? "Changes asked" : "Owner answered"}
          </span>
        )}
        {ready && (
          <>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => window.open(doc.shareUrl, "_blank", "noopener")}>Open</Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => window.open(doc.pdfUrl, "_blank", "noopener")}>
              <FileDown className="mr-1 h-3.5 w-3.5" />PDF
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={copyOwnerLink} title="A link the property owner opens to read and approve, no account needed">
              {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Send className="mr-1 h-3.5 w-3.5" />}Owner review
            </Button>
          </>
        )}
        {held && (
          <>
            {/* Held is not locked away from its owner: he opens his own copy (it says why at the top) and releases it himself. */}
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => window.open(doc.shareUrl, "_blank", "noopener")} title="Only you can open it while it is held">Open</Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={release.isPending} onClick={() => release.mutate({ id: doc.id })} title={doc.heldWhy || "You have looked at it and it can go out"}>Release</Button>
          </>
        )}
        {remakeable && (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onRemake} title="Start a new one from these facts">
            <Repeat className="mr-1 h-3.5 w-3.5" />Again
          </Button>
        )}
        {ready && (
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Copy the client share link" onClick={() => { void navigator.clipboard.writeText(doc.shareUrl).then(() => toast.success("Share link copied.")); }}>
            <Copy className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

