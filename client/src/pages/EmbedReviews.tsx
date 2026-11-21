import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { Star } from "lucide-react";

// Compact, embeddable review badge (rendered inside an <iframe> on the business's
// own website). Transparent, self-sizing, links out to the full wall.
export default function EmbedReviews({ businessId }: { businessId: string }) {
  const bizId = Number(businessId);
  const wall = trpc.reviewAssist.wall.useQuery({ businessId: bizId }, { retry: false, refetchInterval: 30000 });
  const [idx, setIdx] = useState(0);

  const snippets = (wall.data?.reviews ?? []).filter((r) => r.rating === 5 && (r.text ?? "").length > 40).slice(0, 8);
  useEffect(() => {
    if (snippets.length < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % snippets.length), 4000);
    return () => clearInterval(t);
  }, [snippets.length]);

  if (!wall.data) return null;
  const { business: biz, stats } = wall.data;
  const wallUrl = `/reviews/${bizId}`;
  const cur = snippets[idx % Math.max(1, snippets.length)];

  return (
    <a href={wallUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}
      className="block rounded-2xl border border-black/10 bg-white text-neutral-900 p-4 shadow-sm hover:shadow-md transition-shadow max-w-md mx-auto font-sans">
      <div className="flex items-center gap-3">
        {biz.logoUrl || biz.photoUrl ? <img src={(biz.logoUrl || biz.photoUrl)!} alt="" className="w-10 h-10 rounded-lg object-cover" /> : <div className="w-10 h-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center font-bold">{biz.name[0]}</div>}
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm truncate">{biz.name}</div>
          <div className="flex items-center gap-1.5">
            <span className="inline-flex">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(stats.avg) ? "fill-amber-400 text-amber-400" : "text-neutral-300"}`} />)}</span>
            <span className="text-xs text-neutral-500">{stats.avg || biz.googleRating} · {stats.total || biz.googleReviewCount || 0} reviews</span>
          </div>
        </div>
      </div>
      {cur && <p className="text-xs text-neutral-600 mt-2 line-clamp-2 italic">"{cur.text}" <span className="not-italic text-neutral-400">, {cur.name ?? "Verified customer"}</span></p>}
      <div className="text-[11px] text-primary font-medium mt-2">Read all reviews →</div>
    </a>
  );
}
