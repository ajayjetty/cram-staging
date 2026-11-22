import { trpc } from "@/lib/trpc";
import { useState, useRef } from "react";
import { NO_STARS } from "@shared/reviewWords";
import {
  Star, Loader2, Sparkles, Send, Quote, Check, Mic, Video, Square,
  MessageCircleQuestion, Play, Volume2, ThumbsUp, TrendingUp,
} from "lucide-react";

function Stars({ n, size = "w-4 h-4" }: { n: number; size?: string }) {
  return <span className="inline-flex">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`${size} ${i <= n ? "fill-amber-400 text-amber-400" : "text-white/15"}`} />)}</span>;
}
function ago(d: string | Date) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
const TINT: Record<string, string> = {
  positive: "border-emerald-500/25", neutral: "border-amber-500/25", negative: "border-rose-500/25",
};

export default function ReviewWall({ businessId }: { businessId: string }) {
  const bizId = Number(businessId);
  const wall = trpc.reviewAssist.wall.useQuery({ businessId: bizId }, { retry: false, refetchInterval: 4000 });
  const insights = trpc.reviewAssist.insights.useQuery({ businessId: bizId }, { retry: false, refetchInterval: 20000 });
  const utils = trpc.useUtils();

  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [done, setDone] = useState(false);
  const [rec, setRec] = useState<{ kind: "audio" | "video" | null; secs: number; uploading: boolean }>({ kind: null, secs: 0, uploading: false });
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<any>(null);

  const post = trpc.reviewAssist.postPublic.useMutation({ onSuccess: () => { setBody(""); setRating(0); setName(""); setDone(true); setTimeout(() => setDone(false), 2500); utils.reviewAssist.wall.invalidate(); } });

  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const ask = trpc.reviewAssist.ask.useMutation({ onSuccess: (r) => setAnswer(r.answer) });
  const [filter, setFilter] = useState<"all" | "5" | "video" | "audio">("all");
  const help = trpc.reviewAssist.markHelpful.useMutation();
  const [voted, setVoted] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("oj_helpful_" + bizId) || "[]")); } catch { return new Set(); } });
  const [bump, setBump] = useState<Record<string, number>>({});
  function vote(item: any) {
    if (voted.has(item.id)) return;
    help.mutate({ kind: item.kind, id: Number(item.id.slice(1)) });
    const nv = new Set(voted); nv.add(item.id); setVoted(nv);
    try { localStorage.setItem("oj_helpful_" + bizId, JSON.stringify(Array.from(nv))); } catch { /* ignore */ }
    setBump((b) => ({ ...b, [item.id]: (item.helpful ?? 0) + 1 }));
  }

  async function startRec(kind: "audio" | "video") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === "video" ? { video: true, audio: true } : { audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer.current);
        const blob = new Blob(chunks, { type: mr.mimeType || (kind === "video" ? "video/webm" : "audio/webm") });
        setRec((r) => ({ ...r, uploading: true }));
        try {
          const up = await fetch(`/api/review-media/${bizId}`, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
          const { url } = await up.json();
          await post.mutateAsync({ businessId: bizId, mediaType: kind, mediaUrl: url, rating: rating || undefined, name: name || undefined, body: body || undefined });
        } catch { /* surfaced via mutation */ }
        setRec({ kind: null, secs: 0, uploading: false });
      };
      recorder.current = mr;
      mr.start();
      setRec({ kind, secs: 0, uploading: false });
      timer.current = setInterval(() => setRec((r) => ({ ...r, secs: r.secs + 1 })), 1000);
    } catch {
      alert("Please allow microphone/camera access to record a review.");
    }
  }
  const stopRec = () => recorder.current?.state !== "inactive" && recorder.current?.stop();

  if (wall.isLoading) return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f]"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!wall.data) return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] text-white/50 text-sm">This page isn't available.</div>;

  const { business: biz, stats } = wall.data;
  const items = [
    ...wall.data.reviews.map((r: any) => ({ kind: "review" as const, id: `r${r.id}`, name: r.name, rating: r.rating, text: r.text, sentiment: r.rating == null ? "" : r.rating >= 4 ? "positive" : r.rating === 3 ? "neutral" : "negative", tag: r.platform, mediaType: "text", mediaUrl: null, at: r.at, reply: r.reply, helpful: r.helpful ?? 0 })),
    ...wall.data.feedback.map((f: any) => ({ kind: "feedback" as const, id: `f${f.id}`, name: f.name, rating: f.rating, text: f.text, sentiment: f.sentiment, tag: f.source, mediaType: f.mediaType, mediaUrl: f.mediaUrl, at: f.at, reply: null as string | null, helpful: f.helpful ?? 0 })),
  ].sort((a, b) => new Date(b.at as any).getTime() - new Date(a.at as any).getTime());
  // Featured = the longest recent 5★ text review, pulled out as a hero quote.
  const featured = [...items].filter((i) => i.rating === 5 && i.mediaType === "text" && (i.text ?? "").length > 60).sort((a, b) => (b.text?.length ?? 0) - (a.text?.length ?? 0))[0];
  const counts = { all: items.length, 5: items.filter((i) => i.rating === 5).length, video: items.filter((i) => i.mediaType === "video").length, audio: items.filter((i) => i.mediaType === "audio").length };
  const shown = items.filter((i) => filter === "all" || (filter === "5" ? i.rating === 5 : i.mediaType === filter));

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      {/* Ambient gradient header */}
      <div className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-primary/20 via-primary/5 to-transparent" />
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-primary/20 blur-3xl" />
        <div className="relative max-w-5xl mx-auto px-6 pt-12 pb-8">
          <div className="flex items-center gap-4 mb-8">
            {biz.logoUrl || biz.photoUrl ? <img src={(biz.logoUrl || biz.photoUrl)!} alt={biz.name} className="w-16 h-16 rounded-2xl object-cover ring-2 ring-white/10" /> : <div className="w-16 h-16 rounded-2xl bg-primary/20 text-primary flex items-center justify-center font-bold text-2xl">{biz.name[0]}</div>}
            <div>
              <div className="text-xs uppercase tracking-widest text-primary/80 mb-1">Verified customer reviews</div>
              <h1 className="font-display text-4xl font-bold leading-none">{biz.name}</h1>
              {biz.city && <div className="text-sm text-white/50 mt-1">{biz.city}</div>}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-8">
            <div>
              <div className="flex items-end gap-2">
                <span className="text-6xl font-bold leading-none">{stats.avg || biz.googleRating || "-"}</span>
                <div className="pb-1"><Stars n={Math.round(stats.avg)} size="w-5 h-5" /><div className="text-xs text-white/50 mt-1">{(stats.total || biz.googleReviewCount || 0) > 0 ? `${stats.total || biz.googleReviewCount} reviews · ${stats.positivePct}% positive` : "No reviews yet"}</div></div>
              </div>
              {/* Aggregate across every source */}
              <div className="flex flex-wrap gap-1.5 mt-3">
                {(stats.sources ?? []).map((s: any) => (
                  <span key={s.platform} className="text-[11px] rounded-full bg-white/[0.06] border border-white/10 px-2 py-1 inline-flex items-center gap-1 capitalize"><Star className="w-3 h-3 fill-amber-400 text-amber-400" />{s.avg ?? NO_STARS} {s.platform} · {s.count}</span>
                ))}
                {stats.channels?.text > 0 && <span className="text-[11px] rounded-full bg-primary/15 text-primary px-2 py-1">💬 {stats.channels.text} via text</span>}
                {stats.channels?.audio > 0 && <span className="text-[11px] rounded-full bg-primary/15 text-primary px-2 py-1">🎙️ {stats.channels.audio} audio</span>}
                {stats.channels?.video > 0 && <span className="text-[11px] rounded-full bg-primary/15 text-primary px-2 py-1">🎥 {stats.channels.video} video</span>}
              </div>
            </div>
            {featured && (
              <div className="flex-1 min-w-[260px] rounded-2xl bg-white/[0.04] border border-white/10 p-4">
                <Quote className="w-5 h-5 text-primary mb-1" />
                <p className="text-lg font-medium leading-snug">"{featured.text}"</p>
                <div className="text-xs text-white/50 mt-2">, {featured.name ?? "A happy customer"}</div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 pb-16">
        {/* AI Q&A + insights */}
        <div className="grid md:grid-cols-2 gap-4 -mt-2">
          <div className="rounded-2xl border border-primary/25 bg-primary/[0.06] p-4">
            <div className="text-xs font-semibold text-primary mb-2 flex items-center gap-1.5"><MessageCircleQuestion className="w-4 h-4" /> Ask the reviews anything</div>
            <div className="flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && ask.mutate({ businessId: bizId, question: q })} placeholder="e.g. Is it good for kids?" className="flex-1 rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm placeholder:text-white/30" />
              <button onClick={() => q.trim() && ask.mutate({ businessId: bizId, question: q })} disabled={ask.isPending} className="rounded-lg bg-primary text-primary-foreground px-3 font-medium">{ask.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Ask"}</button>
            </div>
            {answer && <p className="text-sm mt-3 text-white/80 bg-black/20 rounded-lg p-3">{answer}</p>}
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="text-xs font-semibold text-primary mb-2 flex items-center gap-1.5"><Sparkles className="w-4 h-4" /> What customers love</div>
            {/* The summary, or its direct error; "Gathering" only while it loads (the owner, 10-05). */}
            <p className="text-sm text-white/80">{insights.data?.text || insights.data?.error || (insights.isLoading ? "Gathering highlights from your reviews…" : "")}</p>
            {/* Theme chips (real counts) */}
            {!!insights.data?.themes?.length && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {insights.data.themes.map((t: any) => (
                  <span key={t.label} className="text-[11px] rounded-full bg-white/[0.06] border border-white/10 px-2 py-1 capitalize">{t.label} <span className="text-primary font-semibold">×{t.count}</span></span>
                ))}
              </div>
            )}
            {/* Sentiment bar */}
            {insights.data?.sentiment && (() => {
              const s = insights.data.sentiment; const tot = s.positive + s.neutral + s.negative || 1;
              return (
                <div className="mt-3">
                  <div className="flex h-2 rounded-full overflow-hidden">
                    <div className="bg-emerald-400" style={{ width: `${(s.positive / tot) * 100}%` }} />
                    <div className="bg-amber-400" style={{ width: `${(s.neutral / tot) * 100}%` }} />
                    <div className="bg-rose-400" style={{ width: `${(s.negative / tot) * 100}%` }} />
                  </div>
                  <div className="flex gap-3 mt-1.5 text-[10px] text-white/50">
                    <span><span className="text-emerald-400">●</span> {s.positive} positive</span>
                    <span><span className="text-amber-400">●</span> {s.neutral} neutral</span>
                    <span><span className="text-rose-400">●</span> {s.negative} critical</span>
                  </div>
                </div>
              );
            })()}
            {/* Rating trend, last 6 months */}
            {!!insights.data?.trend?.some((t: any) => t.count) && (
              <div className="mt-3">
                <div className="text-[10px] text-white/50 mb-1 flex items-center gap-1"><TrendingUp className="w-3 h-3" /> Rating trend (6 mo)</div>
                <div className="flex items-end gap-1.5 h-10">
                  {insights.data.trend.map((t: any, i: number) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-0.5" title={`${t.label}: ${t.avg || "-"}★ (${t.count})`}>
                      <div className="w-full rounded-t bg-gradient-to-t from-primary/40 to-primary" style={{ height: `${t.avg ? (t.avg / 5) * 100 : 4}%`, opacity: t.count ? 1 : 0.25 }} />
                      <span className="text-[9px] text-white/40">{t.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Leave a review, text / audio / video */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          {done ? (
            <div className="text-sm text-emerald-400 flex items-center gap-2 py-2"><Check className="w-4 h-4" /> Thank you, your review is live on the wall!</div>
          ) : rec.kind ? (
            <div className="flex items-center gap-3 py-1">
              <span className="w-3 h-3 rounded-full bg-rose-500 animate-pulse" />
              <span className="text-sm">{rec.uploading ? "Uploading…" : `Recording ${rec.kind}… ${rec.secs}s`}</span>
              {!rec.uploading && <button onClick={stopRec} className="ml-auto rounded-lg bg-rose-500 text-white px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5"><Square className="w-3.5 h-3.5 fill-white" /> Stop & post</button>}
              {rec.uploading && <Loader2 className="w-4 h-4 animate-spin ml-auto" />}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-sm text-white/60">Your rating:</span>
                <span className="flex">{[1, 2, 3, 4, 5].map((i) => <button key={i} onClick={() => setRating(i)}><Star className={`w-6 h-6 ${i <= rating ? "fill-amber-400 text-amber-400" : "text-white/20"}`} /></button>)}</span>
                <div className="ml-auto flex gap-2">
                  <button onClick={() => startRec("audio")} className="rounded-lg border border-white/15 hover:border-primary/50 px-3 py-1.5 text-sm inline-flex items-center gap-1.5"><Mic className="w-4 h-4 text-primary" /> Audio</button>
                  <button onClick={() => startRec("video")} className="rounded-lg border border-white/15 hover:border-primary/50 px-3 py-1.5 text-sm inline-flex items-center gap-1.5"><Video className="w-4 h-4 text-primary" /> Video</button>
                </div>
              </div>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your review, or record a video/audio one above. It appears on the wall instantly." rows={2} className="w-full rounded-lg bg-black/30 border border-white/10 p-3 text-sm placeholder:text-white/30 resize-none" />
              <div className="flex gap-2">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name (optional)" className="flex-1 rounded-lg bg-black/30 border border-white/10 p-2.5 text-sm placeholder:text-white/30" />
                <button onClick={() => post.mutate({ businessId: bizId, rating: rating || undefined, body, name: name || undefined })} disabled={body.trim().length < 2 || post.isPending} className="rounded-lg bg-primary text-primary-foreground px-5 font-medium inline-flex items-center gap-1.5 disabled:opacity-50">{post.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Post</button>
              </div>
            </div>
          )}
        </div>

        {/* Live masonry wall */}
        <div className="mt-8 flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-semibold">The wall</h2>
          <div className="flex items-center gap-2">
            <div className="flex gap-1 text-xs">
              {([["all", "All"], ["5", "★5"], ["video", "🎥 Video"], ["audio", "🎙️ Audio"]] as const).map(([k, label]) => (
                <button key={k} onClick={() => setFilter(k)} disabled={(counts as any)[k] === 0} className={`px-2.5 py-1 rounded-full transition-colors ${filter === k ? "bg-primary text-primary-foreground" : "text-white/60 hover:text-white disabled:opacity-30"}`}>{label} <span className="opacity-75">{(counts as any)[k]}</span></button>
              ))}
            </div>
            <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> Live</span>
          </div>
        </div>
        {shown.length === 0 ? <div className="rounded-xl border border-white/10 bg-white/[0.03] p-10 text-center text-white/40 text-sm">Nothing here yet.</div> : (
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-4 [column-fill:_balance]">
            {shown.map((item) => (
              <div key={item.id} className={`mb-4 break-inside-avoid rounded-2xl border bg-white/[0.03] p-4 ${TINT[item.sentiment] ?? "border-white/10"}`}>
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold">{(item.name ?? "A")[0]}</div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{item.name ?? "Anonymous"}</div>
                    {item.rating ? <Stars n={item.rating} size="w-3 h-3" /> : item.kind === "review" ? <div className="text-[10px] text-white/50">{NO_STARS}</div> : null}
                  </div>
                  <span className="ml-auto text-[10px] text-white/40">{ago(item.at as any)}</span>
                </div>

                {/* Multimodal body */}
                {item.mediaType === "video" && item.mediaUrl ? (
                  <video src={item.mediaUrl} controls playsInline className="w-full rounded-xl bg-black aspect-video" />
                ) : item.mediaType === "audio" && item.mediaUrl ? (
                  <div className="rounded-xl bg-black/40 border border-white/10 p-3">
                    <div className="flex items-center gap-2 mb-2 text-primary text-xs font-medium"><Volume2 className="w-4 h-4" /> Audio review</div>
                    <audio src={item.mediaUrl} controls className="w-full h-9" />
                  </div>
                ) : (
                  <p className="text-sm text-white/80 leading-relaxed">{item.text}</p>
                )}

                {/* Owner reply, inline */}
                {item.reply && (
                  <div className="mt-2 rounded-lg bg-white/[0.05] border-l-2 border-primary/50 pl-2.5 py-1.5">
                    <div className="text-[10px] font-semibold text-primary">Response from {biz.name}</div>
                    <p className="text-xs text-white/70 mt-0.5">{item.reply}</p>
                  </div>
                )}

                <div className="mt-2 flex items-center gap-2">
                  {item.kind === "feedback" && <span className="text-[10px] rounded-full bg-primary/15 text-primary px-1.5 py-0.5">{item.mediaType === "video" ? "🎥 video" : item.mediaType === "audio" ? "🎙️ audio" : item.tag === "sms" ? "via text" : "on this page"}</span>}
                  {item.kind === "review" && item.tag && <span className="text-[10px] text-white/40 capitalize">from {item.tag}</span>}
                  <button onClick={() => vote(item)} disabled={voted.has(item.id)} className={`ml-auto text-[11px] inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${voted.has(item.id) ? "text-primary" : "text-white/50 hover:text-white"}`}>
                    <ThumbsUp className={`w-3 h-3 ${voted.has(item.id) ? "fill-primary/30" : ""}`} /> {(bump[item.id] ?? item.helpful) || ""} Helpful
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="text-center text-[11px] text-white/30 mt-10">Powered by Cram</div>
      </div>
    </div>
  );
}
