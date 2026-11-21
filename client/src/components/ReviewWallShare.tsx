import { useState } from "react";
import { Copy, Check, ExternalLink, Code2, Star, QrCode } from "lucide-react";

function CopyRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } };
  return (
    <div>
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className="flex gap-2">
        <div className={`flex-1 min-w-0 rounded-md border border-border bg-background px-3 py-2 text-xs truncate ${mono ? "font-mono" : ""}`}>{value}</div>
        <button onClick={copy} className="rounded-md border border-border px-2.5 text-xs inline-flex items-center gap-1 hover:border-primary/40">{copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}</button>
      </div>
    </div>
  );
}

// Owner-facing panel: share the public review wall + grab embed code for their site.
export default function ReviewWallShare({ businessId }: { businessId: number }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const wallUrl = `${origin}/reviews/${businessId}`;
  const collectUrl = `${origin}/review/${businessId}`;
  const embed = `<iframe src="${origin}/embed/reviews/${businessId}" style="width:100%;max-width:420px;height:150px;border:0" loading="lazy" title="Reviews"></iframe>`;
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold flex items-center gap-2"><Star className="w-4 h-4 text-primary fill-primary/20" /> Your Review Wall</h2>
          <p className="text-xs text-muted-foreground mt-0.5">A public, multimodal review page with AI Q&A and live feedback. Share it, embed it, or put the collect-link on receipts.</p>
        </div>
        <a href={wallUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1 shrink-0">Open wall <ExternalLink className="w-3.5 h-3.5" /></a>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <CopyRow label="Public wall (share anywhere)" value={wallUrl} />
        <CopyRow label="Collect a review (QR on receipts / texts)" value={collectUrl} />
      </div>
      <button onClick={() => setOpen((o) => !o)} className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-3"><Code2 className="w-3.5 h-3.5" /> {open ? "Hide" : "Embed on your website"}</button>
      {open && <div className="mt-2"><CopyRow label="Paste this into your website" value={embed} mono /></div>}
    </div>
  );
}
