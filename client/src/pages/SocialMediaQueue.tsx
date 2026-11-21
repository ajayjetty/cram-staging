import { useState } from "react";
import { trpc } from "@/lib/trpc";
import DashboardLayout from "@/components/DashboardLayout";
import { useFocusParam } from "@/hooks/useFocusParam";
import { ConnectorsSection } from "@/components/ConnectorsSection";
import { postStatusLabel, postStatusColor, isPublishing } from "@/lib/socialStatus";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  Share2, Plus, Calendar, CheckCircle2, Clock, AlertTriangle,
  Search, Globe, Facebook, Twitter, Instagram, Star,
  Zap, XCircle, Loader2, Building2, ImageIcon, RefreshCw,
  Download, Copy, Maximize2, ExternalLink, Sparkles,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  google: <Globe className="w-4 h-4 text-blue-500" />,
  facebook: <Facebook className="w-4 h-4 text-blue-700" />,
  twitter: <Twitter className="w-4 h-4 text-sky-500" />,
  instagram: <Instagram className="w-4 h-4 text-pink-500" />,
  yelp: <Star className="w-4 h-4 text-red-500" />,
};

/** Each platform in its own branding, for messages the owner reads. */
const PLATFORM_NAME: Record<string, string> = {
  google: "Google Business Profile",
  facebook: "Facebook",
  twitter: "X",
  instagram: "Instagram",
  yelp: "Yelp",
};

// Reason chips per rating tier, captured as structured feedback so the image
// model can learn what owners like/dislike about generated images.
const LOVE_TAGS = ["On-brand", "Great composition", "Nice colors", "Good lighting", "Relevant to post", "Professional", "Eye-catching"];
const OK_TAGS = ["Close, needs tweaks", "Colors could improve", "Composition a bit off", "Feels generic", "Details off"];
const BAD_TAGS = ["Off-topic", "Wrong style", "Bad colors", "Blurry / low quality", "Garbled text", "Generic / boring", "Wrong subject"];
function tagsForRating(r: number) { return r >= 4 ? LOVE_TAGS : r === 3 ? OK_TAGS : BAD_TAGS; }
function promptForRating(r: number) { return r >= 4 ? "What did you love? (pick any)" : r === 3 ? "What could be better?" : "What went wrong? (pick any)"; }

/** Owner rates the AI-generated image: pick stars → pick reasons → submit.
 *  Starts empty; when a new image is generated the server clears the old rating
 *  so this re-asks for fresh feedback. */
function ImageFeedback({ post }: { post: { id: number; imageRating?: number | null; imageFeedback?: string | null } }) {
  const utils = trpc.useUtils();
  const rate = trpc.socialPosts.rateImage.useMutation({
    onSuccess: () => { utils.socialPosts.listMine.invalidate(); toast.success("Thanks, this helps train your image AI"); },
    onError: (e) => toast.error(e.message),
  });
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);

  const alreadyRated = (post.imageRating ?? 0) > 0;

  // Compact summary once rated, with a "Change" affordance to re-rate.
  if (alreadyRated && !editing) {
    return (
      <div className="mt-2 flex items-center gap-2 text-xs flex-wrap">
        <div className="flex items-center">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={`w-4 h-4 ${n <= (post.imageRating ?? 0) ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"}`} />
          ))}
        </div>
        {post.imageFeedback && <span className="text-muted-foreground">· {post.imageFeedback}</span>}
        <button className="text-primary hover:underline ml-1"
          onClick={() => { setEditing(true); setRating(post.imageRating ?? 0); setTags((post.imageFeedback ?? "").split(", ").filter(Boolean)); }}>
          Change
        </button>
      </div>
    );
  }

  const toggle = (t: string) => setTags((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t])); // parse-only: membership in a typed list, our own keys or ids
  const submit = () => rate.mutate(
    { postId: post.id, rating, feedback: tags.join(", ") || undefined },
    { onSuccess: () => setEditing(false) },
  );

  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium">{rating ? "Thanks! Tell us why 👇" : "How's this image?"}</span>
        <div className="flex items-center gap-1 ml-auto" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={`${n} star${n > 1 ? "s" : ""}`}
              onMouseEnter={() => setHover(n)} onClick={() => { setRating(n); setTags([]); }}
              className="transition-transform hover:scale-125">
              <Star className={`w-6 h-6 transition-colors ${(hover || rating) >= n ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"}`} />
            </button>
          ))}
        </div>
      </div>
      {rating > 0 && (
        <div className="mt-3 space-y-2.5">
          <p className="text-xs text-muted-foreground">{promptForRating(rating)}</p>
          <div className="flex flex-wrap gap-1.5">
            {tagsForRating(rating).map((t) => (
              <button key={t} type="button" onClick={() => toggle(t)}
                className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${tags.includes(t) ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border hover:border-primary/50 text-foreground"}`}>{/* parse-only: membership in a typed list, our own keys or ids */}
                {t}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-0.5">
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setRating(0); setTags([]); setEditing(false); }}>Cancel</Button>
            <Button size="sm" className="h-7 text-xs" disabled={rate.isPending} onClick={submit}>
              {rate.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}Submit feedback
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The image "studio": a clickable preview that opens a viewer with
 *  download / copy / open, plus in-place editing (image-to-image). */
function PostImageStudio({ post, imgBusy, canEdit, regenerate }: {
  post: { id: number; imageUrl: string };
  imgBusy: boolean;
  canEdit: boolean;
  regenerate: (instruction?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const src = post.imageUrl;

  const download = async () => {
    try {
      const b = await (await fetch(src)).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `post-${post.id}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch { toast.error("Couldn't download the image"); }
  };
  const copy = async () => {
    try {
      const b = await (await fetch(src)).blob();
      await navigator.clipboard.write([new ClipboardItem({ [b.type || "image/png"]: b })]);
      toast.success("Image copied to clipboard");
    } catch { toast.error("Copy isn't supported in this browser, try Download"); }
  };
  const applyEdit = () => { if (instruction.trim() && !imgBusy) { regenerate(instruction.trim()); setInstruction(""); } };

  const Overlay = () => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-background/50 backdrop-blur-[1px]">
      <Loader2 className="w-6 h-6 animate-spin text-primary" />
      <span className="text-xs font-medium text-foreground/80">Updating image…</span>
    </div>
  );

  return (
    <>
      <div className="relative group">
        <img
          src={src} alt="AI-generated post image"
          onClick={() => setOpen(true)}
          // Fixed h-64 (not max-h) reserves the space up-front, so when the src finishes
          // loading, or the poll swaps in a just-generated image, the card doesn't grow
          // and bounce the page (and the deep-link scroll) away. object-contain keeps aspect.
          className={`rounded-lg w-full h-64 object-contain bg-muted border border-border cursor-zoom-in transition-opacity ${imgBusy ? "opacity-40" : ""}`}
        />
        {imgBusy && <Overlay />}
        {!imgBusy && (
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={() => setOpen(true)} title="View" className="bg-black/60 hover:bg-black/80 text-white rounded-md p-1.5"><Maximize2 className="w-3.5 h-3.5" /></button>
            <button onClick={download} title="Download" className="bg-black/60 hover:bg-black/80 text-white rounded-md p-1.5"><Download className="w-3.5 h-3.5" /></button>
            {canEdit && <button onClick={() => regenerate()} title="New image" className="bg-black/60 hover:bg-black/80 text-white rounded-md p-1.5"><RefreshCw className="w-3.5 h-3.5" /></button>}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ImageIcon className="w-4 h-4" /> Post image</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <img src={src} alt="AI-generated post image" className="rounded-lg w-full max-h-[58vh] object-contain bg-muted border border-border" />
            {imgBusy && <Overlay />}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={download}><Download className="w-3.5 h-3.5 mr-1" /> Download</Button>
            <Button size="sm" variant="outline" onClick={copy}><Copy className="w-3.5 h-3.5 mr-1" /> Copy</Button>
            <Button size="sm" variant="outline" onClick={() => window.open(src, "_blank")}><ExternalLink className="w-3.5 h-3.5 mr-1" /> Open</Button>
            {canEdit && <Button size="sm" variant="outline" disabled={imgBusy} onClick={() => regenerate()}><RefreshCw className="w-3.5 h-3.5 mr-1" /> New image</Button>}
          </div>
          {canEdit && (
            <div className="space-y-1.5 pt-1">
              <Label className="text-xs flex items-center gap-1"><Sparkles className="w-3.5 h-3.5 text-primary" /> Edit this image</Label>
              <div className="flex gap-2">
                <Input
                  value={instruction} onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Describe a change, e.g. 'make it brighter, add our logo, remove the text'"
                  className="text-sm" disabled={imgBusy}
                  onKeyDown={(e) => { if (e.key === "Enter") applyEdit(); }}
                />
                <Button size="sm" className="shrink-0" disabled={imgBusy || !instruction.trim()} onClick={applyEdit}>
                  {imgBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span className="ml-1">Apply</span>
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">Builds on the current image, so your tweaks stack.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function SocialMediaQueue() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [platformFilter, setPlatformFilter] = useState("all");

  // Business owner: request post modal
  const [showRequest, setShowRequest] = useState(false);
  const [requestForm, setRequestForm] = useState({
    platform: "google" as "google" | "facebook" | "twitter" | "instagram" | "yelp",
    request: "",
  });

  // Super admin: create post modal
  const [showCreate, setShowCreate] = useState(false);
  const [newPost, setNewPost] = useState({
    platform: "google" as "google" | "facebook" | "twitter" | "instagram" | "yelp",
    content: "",
    businessId: 0,
  });

  const isSuperAdmin = (user as any)?.isSuperAdmin;

  const { data: allPosts = [] } = trpc.socialPosts.listAll.useQuery(undefined, { enabled: !!isSuperAdmin });
  const { data: myPosts = [] } = trpc.socialPosts.listMine.useQuery(undefined, {
    enabled: !isSuperAdmin,
    // Don't refetch-on-mount over a prefetched (deep-link) result, that second fetch
    // bounced the scroll back to the top. (The interval poll below is unaffected.)
    staleTime: 30_000,
    // While any post's image is still generating in the background, poll so it
    // appears automatically (no manual refresh); stop once none are pending.
    //
    // Same for a post that's on its way out: publishing happens on a 60s server tick, so
    // without this the card sits on "Publishing…" until the owner reloads to find out
    // whether it worked. Poll a little slower than the image case, nothing will change
    // for up to a minute.
    refetchInterval: (q) => {
      const posts = q.state.data as any[] | undefined;
      if (posts?.some((p) => p.imagePending)) return 3000;
      if (posts?.some((p) => isPublishing(p.status, p.scheduledAt))) return 10_000;
      return false;
    },
  });
  const { data: allBusinesses = [] } = trpc.superAdmin.listAllBusinesses.useQuery(undefined, { enabled: !!isSuperAdmin });

  const posts = isSuperAdmin ? allPosts : myPosts;
  useFocusParam(posts.length > 0); // scroll to & flash a post deep-linked from the feed

  const requestPost = trpc.socialPosts.requestPost.useMutation({
    onSuccess: (d) => {
      utils.socialPosts.listMine.invalidate();
      utils.dashboard.getFeed.invalidate();
      setShowRequest(false);
      setRequestForm({ platform: "google", request: "" });
      toast.success("AI drafted your post! Review it below.");
    },
    onError: (e) => toast.error(e.message),
  });

  const approvePost = trpc.socialPosts.approve.useMutation({
    onSuccess: (d) => {
      utils.socialPosts.listMine.invalidate();
      utils.dashboard.getFeed.invalidate();
      // Say what actually happened. This previously claimed "queued for Google Business"
      // for every platform, and told owners "your account manager will publish it" -
      // there is no account manager, so a post that would never go out reported success.
      if (d.status === "queued") {
        toast.success(`Post approved, publishing to ${PLATFORM_NAME[d.platform] ?? d.platform}.`);
      } else {
        toast.warning("Approved, but not scheduled to publish", {
          description: d.blockedReason ?? `${PLATFORM_NAME[d.platform] ?? d.platform} isn't connected yet, so this won't go out automatically.`,
        });
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const rejectPost = trpc.socialPosts.reject.useMutation({
    onSuccess: () => {
      utils.socialPosts.listMine.invalidate();
      toast.success("Post rejected");
    },
    onError: (e) => toast.error(e.message),
  });

  const updatePost = trpc.socialPosts.update.useMutation({
    onSuccess: () => {
      utils.socialPosts.listAll.invalidate();
      toast.success("Post updated");
    },
    onError: (e) => toast.error(e.message),
  });

  // Inline editing of a draft post's copy before approving.
  const [edits, setEdits] = useState<Record<number, string>>({});
  // (ConnectorsSection imported at top)
  const editPost = trpc.socialPosts.editContent.useMutation({
    onSuccess: () => { utils.socialPosts.listMine.invalidate(); toast.success("Edits saved"); },
    onError: (e) => toast.error(e.message),
  });

  const regenerateImage = trpc.socialPosts.regenerateImage.useMutation({
    onSuccess: (_d, vars) => {
      utils.socialPosts.listMine.invalidate();
      utils.socialPosts.listAll.invalidate();
      toast.success(vars.instruction ? "Image updated!" : "New image generated!");
    },
    onError: (e) => toast.error(e.message),
  });

  const regenerateContent = trpc.socialPosts.regenerateContent.useMutation({
    onSuccess: (d: any, vars) => {
      utils.socialPosts.listMine.invalidate();
      utils.socialPosts.listAll.invalidate();
      // Drop any unsaved local edit so the fresh AI copy shows.
      setEdits((e) => { const n = { ...e }; delete n[vars.postId]; return n; });
      toast.success("Content regenerated!");
    },
    onError: (e) => toast.error(e.message),
  });

  const createPost = trpc.socialPosts.create.useMutation({
    onSuccess: () => {
      utils.socialPosts.listAll.invalidate();
      setShowCreate(false);
      setNewPost({ platform: "google", content: "", businessId: 0 });
      toast.success("Post created");
    },
    onError: (e) => toast.error(e.message),
  });

  const filtered = posts.filter(p => {
    const matchSearch = !search || p.content.toLowerCase().includes(search.toLowerCase()); // parse-only: search over stored names; returns candidates with ids, never picks (his own search box)
    const matchStatus = statusFilter === "all" || p.status === statusFilter;
    const matchPlatform = platformFilter === "all" || p.platform === platformFilter;
    return matchSearch && matchStatus && matchPlatform;
  });

  const counts = {
    draft: posts.filter(p => p.status === "draft").length,
    approved: posts.filter(p => p.status === "approved").length,
    queued: posts.filter(p => p.status === "queued").length,
    posted: posts.filter(p => p.status === "posted").length,
    manual_required: posts.filter(p => p.status === "manual_required").length,
  };

  return (
    <DashboardLayout>
      <div className="p-6 max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Share2 className="w-6 h-6 text-purple-500" />
              Social Media Queue
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              {isSuperAdmin ? "All scheduled social posts across clients" : "Request AI-drafted posts and manage approvals"}
            </p>
          </div>
          <div className="flex gap-2">
            {!isSuperAdmin && (
              <Button onClick={() => setShowRequest(true)}>
                <Zap className="w-4 h-4 mr-2" />
                Request Post
              </Button>
            )}
            {isSuperAdmin && (
              <Button onClick={() => setShowCreate(true)}>
                <Plus className="w-4 h-4 mr-2" />
                New Post
              </Button>
            )}
          </div>
        </div>

        {/* Connectors, connect channels for one-click auto-posting (owners only) */}
        {!isSuperAdmin && (
          <div className="mb-6">
            <ConnectorsSection />
          </div>
        )}

        {/* Business owner: how it works banner */}
        {!isSuperAdmin && posts.length === 0 && (
          <Card className="mb-6 border-purple-200 bg-purple-50/50 dark:bg-purple-900/10">
            <CardContent className="p-5">
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <Zap className="w-4 h-4 text-purple-500" />
                How Social Media Posts Work
              </h3>
              <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
                <li>Click <strong>Request Post</strong> and describe what you want in plain English</li>
                <li>AI drafts the post for your chosen platform</li>
                <li>Review and <strong>Approve</strong> or reject the draft</li>
                {/* Stale: connected platforms auto-publish now, and there is no account manager. */}
                <li>Connected channels publish automatically, anything not connected is flagged for you to post yourself</li>
              </ol>
            </CardContent>
          </Card>
        )}

        {/* Status Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
          {[
            { key: "draft", label: "AI Drafts", color: "text-gray-600" },
            { key: "approved", label: "Approved", color: "text-blue-600" },
            { key: "queued", label: "Queued", color: "text-yellow-600" },
            { key: "posted", label: "Posted", color: "text-green-600" },
            { key: "manual_required", label: "Manual", color: "text-orange-600" },
          ].map(s => (
            <button
              key={s.key}
              onClick={() => setStatusFilter(statusFilter === s.key ? "all" : s.key)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                statusFilter === s.key ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"
              }`}
            >
              <div className={`text-xl font-bold ${s.color}`}>{counts[s.key as keyof typeof counts]}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{s.label}</div>
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="flex gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search posts..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <Select value={platformFilter} onValueChange={setPlatformFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Platform" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Platforms</SelectItem>
              <SelectItem value="google">Google</SelectItem>
              <SelectItem value="facebook">Facebook</SelectItem>
              <SelectItem value="twitter">Twitter / X</SelectItem>
              <SelectItem value="instagram">Instagram</SelectItem>
              <SelectItem value="yelp">Yelp</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Post List */}
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center text-muted-foreground">
              <Share2 className="w-10 h-10 mx-auto mb-3 opacity-20" />
              <p>No posts found</p>
              {!isSuperAdmin && (
                <Button className="mt-4" onClick={() => setShowRequest(true)}>
                  <Zap className="w-4 h-4 mr-2" />Request Your First Post
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filtered.map(post => {
              const biz = allBusinesses.find(b => b.id === post.businessId);
              // This post's image is being (re)generated right now, either the
              // owner clicked regenerate, or a background auto-gen is still running.
              const imgBusy = (regenerateImage.isPending && regenerateImage.variables?.postId === post.id)
                || (post as any).imagePending;
              return (
                <Card key={post.id} data-focus-id={String(post.id)}>
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">{PLATFORM_ICONS[post.platform]}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-2">
                          <span className="font-medium text-sm capitalize">{post.platform}</span>
                          <Badge variant="outline" className={`text-xs ${postStatusColor(post.status, (post as any).scheduledAt)}`}>
                            {isPublishing(post.status, (post as any).scheduledAt) && (
                              <Loader2 className="w-3 h-3 mr-1 inline animate-spin" />
                            )}
                            {postStatusLabel(post.status, (post as any).scheduledAt)}
                          </Badge>
                          {biz && isSuperAdmin && (
                            <span className="text-xs text-muted-foreground flex items-center gap-1">
                              <Building2 className="w-3 h-3" />{biz.name}
                            </span>
                          )}
                          {post.requestedBy && (
                            <span className="text-xs text-muted-foreground">by {post.requestedBy}</span>
                          )}
                        </div>
                        {!isSuperAdmin && post.status === "draft" ? (
                          (() => {
                            const val = edits[post.id] ?? post.content;
                            const dirty = val !== post.content;
                            const regenBusy = regenerateContent.isPending && regenerateContent.variables?.postId === post.id;
                            return (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Post text</span>
                                  <button
                                    onClick={() => {
                                      const instruction = window.prompt("How should the AI rewrite this post? (optional, leave blank for a fresh take)\ne.g. \"shorter\", \"more playful\", \"mention 20% off\"");
                                      if (instruction === null) return; // cancelled
                                      regenerateContent.mutate({ postId: post.id, instruction: instruction.trim() || undefined });
                                    }}
                                    disabled={regenBusy}
                                    title="Regenerate the post text with AI"
                                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline disabled:opacity-50"
                                  >
                                    {regenBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Regenerate text
                                  </button>
                                </div>
                                <Textarea
                                  value={val}
                                  onChange={(e) => setEdits((p) => ({ ...p, [post.id]: e.target.value }))}
                                  rows={Math.min(10, Math.max(3, val.split("\n").length + 1))}
                                  className="text-sm leading-relaxed resize-y"
                                />
                                {dirty && (
                                  <div className="flex justify-end gap-2">
                                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEdits((p) => { const n = { ...p }; delete n[post.id]; return n; })}>Reset</Button>
                                    <Button size="sm" className="h-7 text-xs" disabled={editPost.isPending || !val.trim()} onClick={() => editPost.mutate({ postId: post.id, content: val })}>
                                      {editPost.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}Save edits
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <p className="text-sm leading-relaxed">{post.content}</p>
                        )}

                        {/* AI-generated image: preview + viewer/editor, then feedback */}
                        {post.imageUrl ? (
                          <div className="mt-3 space-y-2">
                            <PostImageStudio
                              post={{ id: post.id, imageUrl: post.imageUrl }}
                              imgBusy={imgBusy}
                              canEdit={!isSuperAdmin && post.status === "draft"}
                              regenerate={(instruction) => regenerateImage.mutate({ postId: post.id, instruction })}
                            />
                            {!isSuperAdmin && !imgBusy && <ImageFeedback post={post} />}
                          </div>
                        ) : (
                          !isSuperAdmin && post.status === "draft" && (
                            imgBusy ? (
                              <div className="mt-3 rounded-lg border border-border bg-gradient-to-br from-muted/40 to-muted/10 flex flex-col items-center justify-center h-64 gap-2 animate-pulse">
                                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                                <span className="text-xs font-medium text-muted-foreground">Creating your image…</span>
                                <span className="text-[10px] text-muted-foreground/70">This takes a few seconds</span>
                              </div>
                            ) : (
                              <div className="mt-3 rounded-lg border border-dashed border-border bg-muted/30 flex items-center justify-center h-20 gap-2 text-xs text-muted-foreground">
                                <button
                                  onClick={() => regenerateImage.mutate({ postId: post.id })}
                                  className="flex items-center gap-1.5 hover:text-foreground transition-colors"
                                >
                                  <ImageIcon className="w-3.5 h-3.5" /> Generate image
                                </button>
                              </div>
                            )
                          )
                        )}
                        {/* WHY it didn't go out, in the platform's own words. This used
                            to live only in the activity log, so the card said "Pending
                            Manual Post" and the owner had no way to learn what to fix. */}
                        {(post as any).failureReason && post.status !== "posted" && (
                          <div className="mt-2 flex items-start gap-2 rounded-lg border border-orange-500/40 bg-orange-500/10 p-2.5 text-xs">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-orange-500 mt-0.5" />
                            <span className="text-orange-700 dark:text-orange-300">{(post as any).failureReason}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground flex-wrap">
                          <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                          {post.scheduledAt && (
                            <span className="flex items-center gap-1 text-blue-600">
                              <Calendar className="w-3 h-3" />
                              Scheduled: {new Date(post.scheduledAt).toLocaleDateString()}
                            </span>
                          )}
                          {post.postedAt && (
                            <span className="flex items-center gap-1 text-green-600">
                              <CheckCircle2 className="w-3 h-3" />
                              Posted: {new Date(post.postedAt).toLocaleDateString()}
                            </span>
                          )}
                          {/* "Waiting for account manager" described a person who does
                              not exist, on a post that auto-publish had actually tried
                              and failed to send. Say it needs the owner, not a phantom. */}
                          {post.status === "manual_required" && (
                            <span className="flex items-center gap-1 text-orange-600">
                              <Clock className="w-3 h-3" />
                              Needs you to post it manually
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Business owner actions */}
                      {!isSuperAdmin && post.status === "draft" && (
                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => approvePost.mutate({ postId: post.id })}
                            disabled={approvePost.isPending}
                          >
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs text-red-600 border-red-300"
                            onClick={() => rejectPost.mutate({ postId: post.id })}
                            disabled={rejectPost.isPending}
                          >
                            <XCircle className="w-3 h-3 mr-1" />
                            Reject
                          </Button>
                        </div>
                      )}

                      {/* Super admin actions */}
                      {isSuperAdmin && post.status !== "posted" && (
                        <div className="flex gap-2 shrink-0">
                          {post.status === "draft" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-blue-600 border-blue-300 h-7 text-xs"
                              onClick={() => updatePost.mutate({ postId: post.id, businessId: post.businessId ?? undefined, status: "approved" })}
                              disabled={updatePost.isPending}
                            >
                              Approve
                            </Button>
                          )}
                          {(post.status === "queued" || post.status === "manual_required" || post.status === "approved") && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-green-600 border-green-300 h-7 text-xs"
                              onClick={() => updatePost.mutate({ postId: post.id, businessId: post.businessId ?? undefined, status: "posted" })}
                              disabled={updatePost.isPending}
                            >
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                              Mark Posted
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Business owner: Request Post Modal */}
      <Dialog open={showRequest} onOpenChange={setShowRequest}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-purple-500" />
              Request a Social Media Post
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Platform</Label>
              <Select
                value={requestForm.platform}
                onValueChange={v => setRequestForm(f => ({ ...f, platform: v as typeof f.platform }))}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="google">Google Business Profile</SelectItem>
                  <SelectItem value="facebook">Facebook</SelectItem>
                  <SelectItem value="twitter">Twitter / X</SelectItem>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="yelp">Yelp</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>What do you want to post about?</Label>
              <Textarea
                className="mt-1 h-28 resize-none"
                placeholder="e.g. We're running a summer special, 20% off all cleanings in July. Mention we have same-day appointments available."
                value={requestForm.request}
                onChange={e => setRequestForm(f => ({ ...f, request: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground mt-1">Describe in plain English, AI will write the perfect post for {requestForm.platform}.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRequest(false)}>Cancel</Button>
            <Button
              onClick={() => {
                if (!requestForm.request.trim()) { toast.error("Please describe what you want to post"); return; }
                requestPost.mutate({ platform: requestForm.platform, request: requestForm.request });
              }}
              disabled={requestPost.isPending}
            >
              {requestPost.isPending ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Drafting with AI...</>
              ) : (
                <><Zap className="w-4 h-4 mr-2" />Generate Draft</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Super admin: Create Post Modal */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Social Post</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Business</Label>
              <Select value={newPost.businessId.toString()} onValueChange={v => setNewPost(p => ({ ...p, businessId: parseInt(v) }))}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select business..." />
                </SelectTrigger>
                <SelectContent>
                  {allBusinesses.map(b => (
                    <SelectItem key={b.id} value={b.id.toString()}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Platform</Label>
              <Select value={newPost.platform} onValueChange={v => setNewPost(p => ({ ...p, platform: v as typeof newPost.platform }))}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="google">Google Business</SelectItem>
                  <SelectItem value="facebook">Facebook</SelectItem>
                  <SelectItem value="twitter">Twitter / X</SelectItem>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="yelp">Yelp</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Content</Label>
              <Textarea
                className="mt-1 h-24 resize-none"
                placeholder="Write your post content..."
                value={newPost.content}
                onChange={e => setNewPost(p => ({ ...p, content: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button
              disabled={!newPost.content.trim() || !newPost.businessId || createPost.isPending}
              onClick={() => createPost.mutate({ businessId: newPost.businessId, platform: newPost.platform, content: newPost.content })}
            >
              {createPost.isPending ? "Creating..." : "Create Post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
