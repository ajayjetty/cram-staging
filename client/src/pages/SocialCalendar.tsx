import { useState, useMemo } from "react";
import { postStatusLabel } from "@/lib/socialStatus";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ChevronLeft, ChevronRight, CalendarDays, Globe, Facebook,
  Twitter, Instagram, Star, CheckCircle2, Clock, Zap, ImageIcon, RefreshCw, Loader2,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Link } from "wouter";

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  google: <Globe className="w-3 h-3 text-blue-500" />,
  facebook: <Facebook className="w-3 h-3 text-blue-700" />,
  twitter: <Twitter className="w-3 h-3 text-sky-500" />,
  instagram: <Instagram className="w-3 h-3 text-pink-500" />,
  yelp: <Star className="w-3 h-3 text-red-500" />,
};

const PLATFORM_COLORS: Record<string, string> = {
  google: "bg-blue-500/15 border-blue-500/30 text-blue-300",
  facebook: "bg-indigo-500/15 border-indigo-500/30 text-indigo-300",
  twitter: "bg-sky-500/15 border-sky-500/30 text-sky-300",
  instagram: "bg-pink-500/15 border-pink-500/30 text-pink-300",
  yelp: "bg-red-500/15 border-red-500/30 text-red-300",
};

const STATUS_DOT: Record<string, string> = {
  draft: "bg-gray-400",
  approved: "bg-blue-500",
  queued: "bg-yellow-500",
  posted: "bg-green-500",
  failed: "bg-red-500",
  manual_required: "bg-orange-500",
};

/** Legend only, a per-post label needs `scheduledAt` too, so cards use
 *  `postStatusLabel`. "Queued" covers both senses here since the legend is generic. */
const STATUS_LABELS: Record<string, string> = {
  draft: "AI Draft",
  approved: "Approved",
  queued: "Publishing / scheduled",
  posted: "Posted",
  failed: "Rejected",
  manual_required: "Pending Manual Post",
};

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Post = {
  id: number;
  platform: string;
  content: string;
  imageUrl: string | null;
  status: string;
  scheduledAt: Date | null;
  postedAt: Date | null;
  createdAt: Date;
  requestedBy: string | null;
};

function PostPill({ post, onClick }: { post: Post; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left rounded px-1.5 py-0.5 border text-xs flex items-center gap-1 truncate hover:opacity-80 transition-opacity ${PLATFORM_COLORS[post.platform] ?? "bg-muted border-border"}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[post.status] ?? "bg-gray-400"}`} />
      {PLATFORM_ICONS[post.platform]}
      <span className="truncate">{post.content.slice(0, 28)}</span>
    </button>
  );
}

export default function SocialCalendar() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const isSuperAdmin = (user as any)?.isSuperAdmin;

  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth()); // 0-indexed
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);

  const { data: myPosts = [], isLoading } = trpc.socialPosts.listMine.useQuery(
    undefined, { enabled: !isSuperAdmin }
  );
  const { data: allPosts = [] } = trpc.socialPosts.listAll.useQuery(
    undefined, { enabled: !!isSuperAdmin }
  );
  const posts: Post[] = (isSuperAdmin ? allPosts : myPosts) as Post[];

  const regenerateImage = trpc.socialPosts.regenerateImage.useMutation({
    onSuccess: () => {
      utils.socialPosts.listMine.invalidate();
      utils.socialPosts.listAll.invalidate();
      setSelectedPost(null);
      toast.success("New image generated!");
    },
    onError: (e) => toast.error(e.message),
  });

  // Build calendar grid
  const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Map posts to their display date (postedAt > scheduledAt > createdAt)
  const postsByDay = useMemo(() => {
    const map: Record<number, Post[]> = {};
    for (const post of posts) {
      const d = post.postedAt ?? post.scheduledAt ?? post.createdAt;
      const date = new Date(d);
      if (date.getFullYear() === year && date.getMonth() === month) {
        const day = date.getDate();
        if (!map[day]) map[day] = [];
        map[day].push(post);
      }
    }
    return map;
  }, [posts, year, month]);

  // Stats for the current month
  const monthPosts = posts.filter(p => {
    const d = new Date(p.postedAt ?? p.scheduledAt ?? p.createdAt);
    return d.getFullYear() === year && d.getMonth() === month;
  });
  const stats = {
    total: monthPosts.length,
    posted: monthPosts.filter(p => p.status === "posted").length,
    draft: monthPosts.filter(p => p.status === "draft").length,
    withImage: monthPosts.filter(p => p.imageUrl).length,
  };

  function prevMonth() {
    if (month === 0) { setMonth(11); setYear(y => y - 1); }
    else setMonth(m => m - 1);
  }
  function nextMonth() {
    if (month === 11) { setMonth(0); setYear(y => y + 1); }
    else setMonth(m => m + 1);
  }

  // Build grid cells: leading empty cells + day cells
  const cells: Array<{ day: number | null }> = [];
  for (let i = 0; i < firstDay; i++) cells.push({ day: null });
  for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d });
  // Pad to complete last row
  while (cells.length % 7 !== 0) cells.push({ day: null });

  return (
    <DashboardLayout>
      <div className="p-6 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <CalendarDays className="w-6 h-6 text-purple-500" />
              Content Calendar
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Visual overview of all your social media posts
            </p>
          </div>
          <Link href="/social-media">
            <Button variant="outline" size="sm">
              <Zap className="w-4 h-4 mr-2" />
              Social Queue
            </Button>
          </Link>
        </div>

        {/* Month stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { label: "Posts This Month", value: stats.total, color: "text-foreground" },
            { label: "Published", value: stats.posted, color: "text-green-400" },
            { label: "Drafts", value: stats.draft, color: "text-gray-400" },
            { label: "With AI Image", value: stats.withImage, color: "text-purple-400" },
          ].map(s => (
            <div key={s.label} className="rounded-lg border border-border bg-card p-3">
              <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Calendar navigation */}
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-border">
            <button onClick={prevMonth} className="p-1.5 rounded hover:bg-muted transition-colors">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="font-semibold text-base">{MONTHS[month]} {year}</h2>
            <button onClick={nextMonth} className="p-1.5 rounded hover:bg-muted transition-colors">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Day headers */}
          <div className="grid grid-cols-7 border-b border-border">
            {DAYS.map(d => (
              <div key={d} className="text-center text-xs font-medium text-muted-foreground py-2">
                {d}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          {isLoading ? (
            <div className="flex items-center justify-center py-20 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading posts...
            </div>
          ) : (
            <div className="grid grid-cols-7">
              {cells.map((cell, idx) => {
                const isToday = cell.day !== null &&
                  today.getFullYear() === year &&
                  today.getMonth() === month &&
                  today.getDate() === cell.day;
                const dayPosts = cell.day ? (postsByDay[cell.day] ?? []) : [];

                return (
                  <div
                    key={idx}
                    className={`min-h-[100px] border-b border-r border-border p-1.5 ${
                      cell.day === null ? "bg-muted/20" : "bg-card hover:bg-muted/10 transition-colors"
                    } ${idx % 7 === 0 ? "border-l-0" : ""}`}
                  >
                    {cell.day !== null && (
                      <>
                        <div className={`text-xs font-medium mb-1 w-5 h-5 flex items-center justify-center rounded-full ${
                          isToday ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                        }`}>
                          {cell.day}
                        </div>
                        <div className="space-y-0.5">
                          {dayPosts.map(post => (
                            <PostPill key={post.id} post={post} onClick={() => setSelectedPost(post)} />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-4 mt-4 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Status:</span>
          {Object.entries(STATUS_LABELS).map(([key, label]) => (
            <span key={key} className="flex items-center gap-1">
              <span className={`w-2 h-2 rounded-full ${STATUS_DOT[key]}`} />
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* Post detail dialog */}
      {selectedPost && (
        <Dialog open onOpenChange={() => setSelectedPost(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {PLATFORM_ICONS[selectedPost.platform]}
                <span className="capitalize">{selectedPost.platform}</span>
                <Badge variant="outline" className="ml-auto text-xs">
                  <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${STATUS_DOT[selectedPost.status]}`} />
                  {postStatusLabel(selectedPost.status, (selectedPost as any).scheduledAt)}
                </Badge>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4">
              {/* Image */}
              {selectedPost.imageUrl ? (
                <div className="relative group rounded-lg overflow-hidden border border-border">
                  <img
                    src={selectedPost.imageUrl}
                    alt="Post image"
                    className="w-full max-h-64 object-cover"
                  />
                  {selectedPost.status === "draft" && !isSuperAdmin && (
                    <button
                      onClick={() => regenerateImage.mutate({ postId: selectedPost.id })}
                      disabled={regenerateImage.isPending}
                      className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white rounded-md px-2 py-1 text-xs flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      {regenerateImage.isPending
                        ? <Loader2 className="w-3 h-3 animate-spin" />
                        : <RefreshCw className="w-3 h-3" />}
                      Regenerate
                    </button>
                  )}
                </div>
              ) : (
                selectedPost.status === "draft" && !isSuperAdmin && (
                  <div className="rounded-lg border border-dashed border-border bg-muted/30 flex items-center justify-center h-24 gap-2 text-sm text-muted-foreground">
                    {regenerateImage.isPending ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> Generating image...</>
                    ) : (
                      <button
                        onClick={() => regenerateImage.mutate({ postId: selectedPost.id })}
                        className="flex items-center gap-2 hover:text-foreground transition-colors"
                      >
                        <ImageIcon className="w-4 h-4" /> Generate AI image
                      </button>
                    )}
                  </div>
                )
              )}

              {/* Content */}
              <p className="text-sm leading-relaxed">{selectedPost.content}</p>

              {/* Meta */}
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground border-t border-border pt-3">
                <span>Created: {new Date(selectedPost.createdAt).toLocaleDateString()}</span>
                {selectedPost.scheduledAt && (
                  <span className="flex items-center gap-1 text-blue-400">
                    <Clock className="w-3 h-3" />
                    Scheduled: {new Date(selectedPost.scheduledAt).toLocaleDateString()}
                  </span>
                )}
                {selectedPost.postedAt && (
                  <span className="flex items-center gap-1 text-green-400">
                    <CheckCircle2 className="w-3 h-3" />
                    Posted: {new Date(selectedPost.postedAt).toLocaleDateString()}
                  </span>
                )}
                {selectedPost.requestedBy && (
                  <span>by {selectedPost.requestedBy}</span>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
}
