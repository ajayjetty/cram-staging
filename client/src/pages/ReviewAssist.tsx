import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Star, Loader2, Copy, Check, ExternalLink, Heart, Send } from "lucide-react";

// Industry-flavored "what was great" chips (plus a generic base).
const ASPECTS: Record<string, string[]> = {
  restaurant: ["Delicious", "Friendly staff", "Great service", "Clean & cozy", "Great value", "Fast", "Fun atmosphere"],
  retail: ["Great selection", "Helpful staff", "Good prices", "Clean store", "Fast checkout", "Would recommend"],
  default: ["Friendly staff", "Great service", "High quality", "Fast & easy", "Great value", "Clean", "Would recommend"],
};

export default function ReviewAssist({ businessId }: { businessId: string }) {
  const bizId = Number(businessId);
  // The site the request was for (New feature 26): Google unless the link says otherwise.
  const platform = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("p") ?? undefined : undefined;
  const info = trpc.reviewAssist.info.useQuery({ businessId: bizId, platform }, { retry: false });
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const [contact, setContact] = useState("");

  const gen = trpc.reviewAssist.generate.useMutation({ onSuccess: (r) => setDraft(r.draft) });
  const feedback = trpc.reviewAssist.privateFeedback.useMutation({ onSuccess: () => setSent(true) });

  if (info.isLoading) return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!info.data) return <div className="min-h-screen flex items-center justify-center bg-background text-muted-foreground text-sm">This review link is no longer valid.</div>;

  const biz = info.data;
  const aspects = ASPECTS[biz.industry] ?? ASPECTS.default;
  const happy = rating >= 4;

  // parse-only: a chip in our own list of picked chips
  const toggle = (a: string) => setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));
  const copyAndGo = async () => {
    try { await navigator.clipboard.writeText(draft); setCopied(true); } catch { /* ignore */ }
    window.open(biz.postUrl ?? biz.googleUrl, "_blank");
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-xl mx-auto px-6 py-10">
        <div className="flex items-center gap-3 mb-6">
          {biz.logoUrl || biz.photoUrl ? (
            <img src={(biz.logoUrl || biz.photoUrl)!} alt={biz.name} className="w-12 h-12 rounded-xl object-cover border border-border" />
          ) : <div className="w-12 h-12 rounded-xl bg-primary/15 text-primary flex items-center justify-center font-bold text-lg">{biz.name[0]}</div>}
          <div>
            <div className="font-semibold">{biz.name}</div>
            {biz.city && <div className="text-xs text-muted-foreground">{biz.city}</div>}
          </div>
        </div>

        {sent ? (
          <div className="text-center py-16">
            <Heart className="w-10 h-10 text-primary mx-auto mb-3" />
            <h1 className="font-display text-2xl font-bold mb-2">Thank you</h1>
            <p className="text-muted-foreground text-sm">We really appreciate you letting {biz.name} know, the team will make it right.</p>
          </div>
        ) : (
          <>
            <h1 className="font-display text-2xl font-bold">How was your visit?</h1>
            <p className="text-muted-foreground text-sm mt-1 mb-5">Tap the stars, it takes 10 seconds.</p>

            {/* Stars */}
            <div className="flex gap-1.5 mb-6" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} onMouseEnter={() => setHover(n)} onClick={() => { setRating(n); setDraft(""); }} className="p-1">
                  <Star className={`w-9 h-9 transition-colors ${(hover || rating) >= n ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`} />
                </button>
              ))}
            </div>

            {rating > 0 && happy && (
              <div className="space-y-4">
                <div>
                  <div className="text-sm font-medium mb-2">What was great? (tap any)</div>
                  <div className="flex flex-wrap gap-2">
                    {aspects.map((a) => (
                      // parse-only: a chip in our own list of picked chips
                      <button key={a} onClick={() => toggle(a)} className={`text-sm rounded-full border px-3 py-1.5 transition-colors ${picked.includes(a) ? "bg-primary text-primary-foreground border-primary" : "border-border hover:border-primary/40"}`}>{a}</button>
                    ))}
                  </div>
                </div>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else you'd like to add? (optional)" rows={2} className="w-full rounded-lg border border-border bg-card p-3 text-sm resize-none" />

                {!draft ? (
                  <button onClick={() => gen.mutate({ businessId: bizId, rating, aspects: picked, note: note || undefined })} disabled={gen.isPending} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                    {gen.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />} Write my review for me
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <div className="text-sm font-medium mb-1">Your review, edit anything, it's yours:</div>
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} className="w-full rounded-lg border border-border bg-card p-3 text-sm resize-y" />
                    </div>
                    <button onClick={copyAndGo} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-semibold inline-flex items-center justify-center gap-2">
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} Copy & post on {biz.postLabel ?? "Google"} <ExternalLink className="w-4 h-4" />
                    </button>
                    <p className="text-[11px] text-muted-foreground text-center">We'll copy your review and open {biz.postLabel ?? "Google"}. Just paste and post. 🙏</p>
                  </div>
                )}
              </div>
            )}

            {rating > 0 && !happy && (
              <div className="space-y-3">
                <div className="text-sm">We're sorry it wasn't great. Tell {biz.name} what went wrong, it goes straight to the owner, privately.</div>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened?" rows={4} className="w-full rounded-lg border border-border bg-card p-3 text-sm resize-none" />
                <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Your name or phone/email (optional, so they can make it right)" className="w-full rounded-lg border border-border bg-card p-3 text-sm" />
                <button onClick={() => feedback.mutate({ businessId: bizId, rating, note: note || undefined, contact: contact || undefined })} disabled={feedback.isPending} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                  {feedback.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send private feedback
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
