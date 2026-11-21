import { Facebook, Instagram, Search, Globe, ImageIcon, MoreHorizontal, Heart, MessageCircle, Send } from "lucide-react";

// Renders an ad creative the way it will ACTUALLY appear on the platform, a Google
// search result, a Facebook/Instagram feed post, or an Instagram story. Seeing the ad
// beats reading a form field, and it live-updates while the owner edits.

export type Creative = {
  platform?: string; headline?: string; primaryText?: string; description?: string;
  /** The picture the ad will actually run with. Absent on every plan written before ad
   *  creatives could carry media, render the empty slot, don't break. */
  imageUrl?: string;
  /** A Brand Kit video, kept apart from `imageUrl` so it is never drawn as a still. */
  videoUrl?: string;
};

/**
 * The chosen media, rendered the way the platform will show it.
 *
 * The founder asked for this explicitly, "three options basically so the preview also
 * uses them accordingly". Before this, the preview drew a permanent grey "Your image /
 * video" placeholder no matter what, which is part of why nobody noticed the creatives had
 * no image at all until Meta refused the launch with "imageUrl or video is required".
 *
 * `object-cover` on both, and the video is muted + inline + looping: a preview tile that
 * asks for sound or opens fullscreen on a phone is a worse preview.
 */
function CreativeMedia({ creative, className = "" }: { creative: Creative; className?: string }) {
  if (creative.imageUrl) {
    return <img src={creative.imageUrl} alt="" className={`h-full w-full object-cover ${className}`} />;
  }
  if (creative.videoUrl) {
    return <video src={creative.videoUrl} className={`h-full w-full object-cover ${className}`} muted loop autoPlay playsInline />;
  }
  return null;
}

const hasMedia = (c: Creative) => Boolean(c.imageUrl || c.videoUrl);

export const PLATFORM_META: Record<string, { label: string; icon: any; tint: string; ring: string }> = {
  google_search: { label: "Google Search", icon: Search, tint: "from-blue-500/20 to-blue-500/5", ring: "text-blue-400" },
  google_display: { label: "Google Display", icon: Globe, tint: "from-emerald-500/20 to-emerald-500/5", ring: "text-emerald-400" },
  meta_feed: { label: "Facebook Feed", icon: Facebook, tint: "from-sky-500/20 to-sky-500/5", ring: "text-sky-400" },
  instagram_feed: { label: "Instagram Feed", icon: Instagram, tint: "from-pink-500/20 to-fuchsia-500/5", ring: "text-pink-400" },
  instagram_stories: { label: "Instagram Story", icon: Instagram, tint: "from-fuchsia-500/20 to-orange-500/5", ring: "text-fuchsia-400" },
};
export const platformMeta = (p?: string) => PLATFORM_META[p ?? ""] ?? PLATFORM_META.meta_feed;

const monogram = (name: string) =>
  name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "•";

const hostOf = (url?: string | null) => {
  if (!url) return "yourbusiness.com";
  // parse-only: URL scheme and www prefix
  try { return new URL(url.startsWith("http") ? url : `https://${url}`).host.replace(/^www\./, ""); } catch { return url; }
};

export function AdPreview({
  creative, bizName, website, className = "",
}: { creative: Creative; bizName: string; website?: string | null; className?: string }) {
  const p = creative.platform ?? "meta_feed";
  const headline = creative.headline?.trim() || "Your headline";
  const body = creative.primaryText?.trim() || "Your ad copy shows up here.";
  const desc = creative.description?.trim();

  // ── Google Search: a sponsored result ──────────────────────────────────────
  if (p === "google_search" || p === "google_display") {
    return (
      <div className={`rounded-xl border border-border bg-background p-4 ${className}`}>
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-[10px] font-bold text-foreground border border-border rounded px-1">Ad</span>
          <span className="text-xs text-muted-foreground">{hostOf(website)}</span>
        </div>
        <p className="text-base leading-snug text-blue-400 hover:underline cursor-pointer line-clamp-2">{headline}</p>
        <p className="text-sm text-muted-foreground mt-1 line-clamp-3">{body}</p>
        {desc && <p className="text-xs text-muted-foreground/80 mt-1 line-clamp-2">{desc}</p>}
      </div>
    );
  }

  // ── Instagram Story: tall 9:16 ─────────────────────────────────────────────
  if (p === "instagram_stories") {
    return (
      <div className={`relative overflow-hidden rounded-xl border border-border aspect-[9/16] max-h-72 bg-gradient-to-br from-fuchsia-500/25 via-purple-500/15 to-orange-500/20 ${className}`}>
        {/* A story IS the picture, it fills the frame and the copy sits on top of it. */}
        {hasMedia(creative) && (
          <>
            <div className="absolute inset-0"><CreativeMedia creative={creative} /></div>
            {/* Without this, white text on a bright photo is unreadable, which would make
                the preview a worse guide to the real ad, not a better one. */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/25 to-black/60" />
          </>
        )}
        <div className="absolute inset-x-0 top-0 p-2.5 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-background/80 grid place-items-center text-[9px] font-bold ring-2 ring-pink-400">{monogram(bizName)}</span>
          <span className="text-[11px] font-medium text-white/90 drop-shadow">{bizName}</span>
          <span className="text-[10px] text-white/60">Sponsored</span>
        </div>
        <div className="absolute inset-0 grid place-items-center px-4 text-center">
          <div>
            <p className="text-base font-bold text-white drop-shadow leading-snug line-clamp-3">{headline}</p>
            <p className="text-xs text-white/85 mt-1.5 line-clamp-3 drop-shadow">{body}</p>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="rounded-full bg-white/95 text-black text-xs font-semibold text-center py-1.5">Learn more ›</div>
        </div>
      </div>
    );
  }

  // ── Facebook / Instagram feed post ─────────────────────────────────────────
  const isIg = p === "instagram_feed";
  return (
    <div className={`overflow-hidden rounded-xl border border-border bg-background ${className}`}>
      <div className="flex items-center gap-2 p-2.5">
        <span className={`h-7 w-7 rounded-full grid place-items-center text-[10px] font-bold bg-primary/15 text-primary ${isIg ? "ring-2 ring-pink-400/60" : ""}`}>{monogram(bizName)}</span>
        <div className="min-w-0 leading-tight flex-1">
          <p className="text-xs font-semibold truncate">{bizName}</p>
          <p className="text-[10px] text-muted-foreground">Sponsored · {isIg ? "Instagram" : "Facebook"}</p>
        </div>
        <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
      </div>

      {!isIg && <p className="px-2.5 pb-2 text-xs leading-relaxed line-clamp-3">{body}</p>}

      {/* The ad's picture, the field Meta refuses a link ad without. Falls back to the
          empty slot when there isn't one yet, which is now a REAL state worth seeing:
          it's exactly what stops the plan launching. */}
      <div className="relative aspect-[4/3] bg-gradient-to-br from-primary/15 via-secondary to-primary/5 grid place-items-center border-y border-border overflow-hidden">
        {hasMedia(creative) ? <CreativeMedia creative={creative} /> : (
          <div className="text-center">
            <ImageIcon className="w-6 h-6 mx-auto text-muted-foreground/50" />
            <p className="text-[10px] text-muted-foreground/60 mt-1">No image yet</p>
          </div>
        )}
      </div>

      {isIg ? (
        <>
          <div className="flex items-center gap-3 px-2.5 py-2">
            <Heart className="w-4 h-4 text-muted-foreground" />
            <MessageCircle className="w-4 h-4 text-muted-foreground" />
            <Send className="w-4 h-4 text-muted-foreground" />
          </div>
          <p className="px-2.5 pb-2.5 text-xs leading-relaxed">
            <span className="font-semibold">{bizName}</span>{" "}
            <span className="font-medium">{headline}</span>{" "}
            <span className="text-muted-foreground line-clamp-2">{body}</span>
          </p>
        </>
      ) : (
        <div className="flex items-center gap-2 p-2.5 bg-secondary/40">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] uppercase text-muted-foreground">{hostOf(website)}</p>
            <p className="text-xs font-semibold truncate">{headline}</p>
            {desc && <p className="text-[10px] text-muted-foreground truncate">{desc}</p>}
          </div>
          <span className="shrink-0 rounded-md bg-secondary border border-border px-2.5 py-1 text-[11px] font-medium">Learn more</span>
        </div>
      )}
    </div>
  );
}
