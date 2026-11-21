import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdPreview, platformMeta, type Creative } from "@/components/AdPreview";
import { SlidingNumber } from "@/components/motion/sliding-number";
import { Reveal } from "@/components/motion/reveal";
import { GlowEffect } from "@/components/motion/glow-effect";
import { trpc } from "@/lib/trpc";
import { useFocusParam } from "@/hooks/useFocusParam";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLocation, useSearch } from "wouter";
import {
  Target, Sparkles, Loader2, Trash2, Newspaper, DollarSign, Users, Megaphone,
  CheckCircle2, Copy, ClipboardList, Pencil, RefreshCw, Wand2, MapPin, CalendarDays, X, Plus, Rocket,
  Link2, Facebook, Chrome, AlertTriangle, CreditCard, Info, Sparkle, ChevronDown,
  ImageIcon, ImagePlus, Video,
} from "lucide-react";
import {
  CharCount, Chip, PLATFORM_LABEL, billingPlatforms, buildBudgetSummary,
  buildTargetingSummary, creativesForConnected, describePlatformAge, fieldLabel, fieldLimit, fixPlanIssues,
  money, moneyPrefix, overBy, planIssues, summarizeFixes,
  type ConnectedPlatforms,
} from "@/components/adFields";
import { formatMoney, formatRateDate } from "../../../server/currency";
import { HandoffView } from "@/components/HandoffView";
import { GoogleLinesGoing, ShortenedNote } from "@/components/adLinesSaid";
import type { AdHandoffPlan } from "../../../server/adHandoffTypes";
// The platform's own numbers, never a copy of them.
import { GOOGLE_AGE_BRACKETS, RADIUS_MILES, type AdPlatformKey } from "../../../server/adPlatformSpecs";
// The SAME media rules the launch enforces, imported, never re-stated. A button that
// greys itself out for a different reason than the server refuses for is worse than no
// button at all. See `server/adCreativeMedia.ts` for the launch failure behind all of it.
import {
  hasCreativeMedia, metaLaunchMediaBlocker, surfaceRequiresMedia, surfaceSupportsVideo,
} from "../../../server/adCreativeMedia";
import {
  canLaunch as canLaunchPlan, hasLaunched, isLaunching, launchStatusColor, launchStatusLabel,
  refetchWhileLaunching,
} from "@/lib/adLaunchStatus";
import { namePossessive } from "../../../shared/possessive";

const GOALS = [
  { key: "leads", label: "Generate leads", hint: "Capture enquiries", icon: Users },
  { key: "foot_traffic", label: "Drive foot traffic", hint: "Get them in the door", icon: MapPin },
  { key: "event", label: "Promote an event", hint: "Fill the room", icon: CalendarDays },
  { key: "awareness", label: "Build awareness", hint: "Get known locally", icon: Megaphone },
];
const PROMPTS = ["New customer special", "Weekend promotion", "Grand opening", "Seasonal sale", "Event promotion", "Win back past customers"];
/** The editor's three steps, in carousel order, Back/Next walk this. */
const EDIT_TABS = ["budget", "audience", "ads"] as const;
const GOAL_TINT: Record<string, string> = {
  leads: "from-violet-500/20 via-violet-500/5",
  foot_traffic: "from-emerald-500/20 via-emerald-500/5",
  event: "from-amber-500/20 via-amber-500/5",
  awareness: "from-sky-500/20 via-sky-500/5",
};

type EditForm = {
  name: string; budgetDaily: number; durationDays: number; radiusMiles: number;
  ageBrackets: string[]; gender: string; interests: string[]; keywords: string[];
  customNote: string; creatives: Creative[];
  /** Read-only here, it's what the split and the summary are computed against. */
  platforms: string[];
  /**
   * Read-only too: the currency the budget is IN. Changed only by `convertBudget`, at a
   * real ECB rate, an editor that let you relabel ₹ as $ without touching the number
   * would recreate the exact bug this tracks.
   */
  currency: string;
};

// Common choices, so the usual answer is a tap and the slider is for the unusual one.
// (Budget presets come from `buildBudgetSummary`, they depend on the plan's currency and
// on the connected account's own floor, so a ₹ plan can't be offered a "10/day" chip.)
const DURATION_PRESETS = [7, 14, 30, 60];
const RADIUS_PRESETS = [1, 3, 5, 10, 25, 50].filter((r) => r >= RADIUS_MILES.min && r <= RADIUS_MILES.max);
const GENDERS = [
  { key: "all", label: "Everyone" },
  { key: "male", label: "Men" },
  { key: "female", label: "Women" },
];

// Same file→base64 the Settings Brand Kit uploader uses (it's not exported there). The
// server strips nothing, so we drop the "data:...;base64," prefix here, see
// `business.uploadImage`, which expects the bare base64 body.
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result);
      resolve(s.slice(s.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

/**
 * "Connect Google to run these", the discoverable half of the connected-platform filter.
 *
 * The editor and preview only surface creatives for a CONNECTED ad platform (see
 * `creativesForConnected`), because the founder didn't want Google mockups he couldn't
 * launch. But silently dropping them is mysterious, so wherever ads are hidden we say which
 * platform to connect to see them, and point at the checklist, which needs no connection.
 */
function ConnectToRunNote({ platforms }: { platforms: AdPlatformKey[] }) {
  if (!platforms.length) return null;
  const names = platforms.map((p) => PLATFORM_LABEL[p]).join(" and ");
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-md border border-dashed border-border bg-secondary/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
      <Link2 className="w-3.5 h-3.5 mt-px shrink-0" />
      <span>
        {platforms.length === 1 ? `A ${names} ad on this plan is` : `${names} ads on this plan are`} hidden here,{" "}
        connect your {names} ad account above to build and launch {platforms.length === 1 ? "it" : "them"} automatically.
        {" "}The launch checklist still includes {platforms.length === 1 ? "it" : "them"}, no connection needed.
      </span>
    </p>
  );
}

/**
 * Radius is TARGETING, so it appears on the Audience tab as well as Budget & reach -
 * the old editor hid it one tab away from the note that described it, which is half of
 * why nobody noticed the note never changed.
 *
 * Module scope, not inline: a component redefined each render remounts the slider and
 * drops the drag mid-gesture.
 */
function RadiusField({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div>
      <div className="flex justify-between text-xs mb-2">
        <Label className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> Radius around you</Label>
        <span className="font-semibold tabular-nums">{value} mi</span>
      </div>
      <Slider min={RADIUS_MILES.min} max={RADIUS_MILES.max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} />
      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {RADIUS_PRESETS.map((r) => <Chip key={r} on={value === r} onClick={() => onChange(r)}>{r} mi</Chip>)}
      </div>
    </div>
  );
}

function SummaryPill({ icon: Icon, children }: { icon: any; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-background/70 border border-border px-2 py-1 text-[11px] tabular-nums">
      <Icon className="w-3 h-3 text-muted-foreground" /> {children}
    </span>
  );
}

/** Type-and-enter chip editor, beats a comma-separated text field. */
function TagInput({ tags, onChange, placeholder }: { tags: string[]; onChange: (t: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v || tags.some((t) => t.toLowerCase() === v.toLowerCase())) { setDraft(""); return; }
    onChange([...tags, v]); setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background p-1.5 min-h-9">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary text-xs px-2 py-0.5">
          {t}
          <button onClick={() => onChange(tags.filter((x) => x !== t))} className="opacity-60 hover:opacity-100"><X className="w-3 h-3" /></button>
        </span>
      ))}
      <input
        value={draft} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } if (e.key === "Backspace" && !draft && tags.length) onChange(tags.slice(0, -1)); }}
        onBlur={add}
        placeholder={tags.length ? "" : placeholder}
        className="flex-1 min-w-[8rem] bg-transparent outline-none text-sm px-1"
      />
    </div>
  );
}

// ── Creative media ────────────────────────────────────────────────────────────
// The founder, on what was missing: "maybe we can use the already generated images in
// social media no? or maybe we given an option to generate as well or ask whether they
// want to import the brand photos or videos? three options basically so the preview also
// uses them accordingly."
//
// What prompted it: a live Meta launch failed with the provider's own words, "imageUrl or
// video is required. Nothing was spent." Ad creatives held copy only, so no paid plan
// could ever go live.

type MediaOptions = {
  socialImages: Array<{ postId: number; url: string; platform: string; caption: string }>;
  brandImages: string[];
  brandVideos: string[];
  canGenerate: boolean;
};

/** One selectable tile. Square, because every source here is a mixed bag of shapes. */
function MediaTile({ url, video, on, onClick, label }: {
  url: string; video?: boolean; on: boolean; onClick: () => void; label?: string;
}) {
  return (
    <button type="button" onClick={onClick} title={label}
      className={`relative aspect-square overflow-hidden rounded-lg border transition ${on ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/50"}`}>
      {video
        ? <video src={url} className="h-full w-full object-cover" muted loop playsInline />
        : <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />}
      {video && (
        <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-black/70 px-1 py-0.5 text-[9px] text-white">
          <Video className="w-2.5 h-2.5" /> Video
        </span>
      )}
      {on && <span className="absolute top-1 right-1 rounded-full bg-primary text-primary-foreground p-0.5"><CheckCircle2 className="w-3 h-3" /></span>}
    </button>
  );
}

/**
 * Pick the picture for ONE creative, per creative, not per plan, because a Google RSA
 * and a Meta feed ad genuinely want different images.
 *
 * Module scope so the tab state and the <video> elements survive a parent re-render.
 */
function MediaPickerDialog({
  index, onOpenChange, options, loading, surface, current, onPick, onClear, onGenerate, generating, totalAds, onUpload,
}: {
  index: number | null;
  onOpenChange: (open: boolean) => void;
  options?: MediaOptions;
  loading: boolean;
  surface?: string;
  current: Creative | null;
  onPick: (patch: Partial<Creative>, applyAll: boolean) => void;
  totalAds: number;
  onClear: () => void;
  onGenerate: (instruction: string) => void;
  generating: boolean;
  /** Upload a file from the owner's computer → stored public URL. Persists to the Brand
   *  Kit too (see parent). Returns the URL so we can set it as this ad's picture. */
  onUpload: (file: File) => Promise<string>;
}) {
  const [instruction, setInstruction] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // Default ON when there's more than one ad, picking once and covering them all is the
  // common case (the founder had to set every ad by hand). Off leaves it per-ad.
  const [applyAll, setApplyAll] = useState(totalAds > 1);

  // Upload straight from the picker's Brand Kit tab, the founder: "add an upload button
  // in the brand kit (while choosing an ad picture)." Reuses the SAME upload path Settings
  // uses (`business.uploadImage`); the parent also files it into `brandPhotos` so it's a
  // real brand asset next time. Images only, a video must never land in `imageUrl` (that's
  // how a .mp4 renders as a broken still), and videos are the brand-video tiles' concern.
  const onUploadPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (uploadRef.current) uploadRef.current.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Please choose an image file, videos go in the tiles above."); return; }
    if (file.size > 8 * 1024 * 1024) { toast.error("That image is over 8 MB, try a smaller export."); return; }
    setUploading(true);
    try {
      const url = await onUpload(file);
      // Same path a tile takes: honour the "use for all" checkbox, drop into `imageUrl`,
      // clear any video, and close.
      onPick({ imageUrl: url, videoUrl: undefined }, applyAll);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  // ⚠️ Videos are offered ONLY where the platform can run one. A Google responsive search
  // ad is text; and nothing may ever put a video into `imageUrl`, that is how a .mp4 ends
  // up rendered as a broken still (the bug `brandImagePool` exists for).
  const videosAllowed = surfaceSupportsVideo(surface);
  const brandVideos = videosAllowed ? (options?.brandVideos ?? []) : [];
  const social = options?.socialImages ?? [];
  const brandImages = options?.brandImages ?? [];
  const nothingAnywhere = !loading && !social.length && !brandImages.length && !brandVideos.length;

  return (
    <Dialog open={index !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ImagePlus className="w-4 h-4 text-primary" /> Choose a picture
          </DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Meta won't run an ad without an image or video, this is the field it rejects a launch over.
        </p>

        {/* No count. It read "for all 6 ads" while only 4 showed, `totalAds` is the full
            stored array, which includes creatives hidden because their platform isn't
            connected. Rather than reconcile two numbers, just ask the question: the exact
            count doesn't change what the box does. ON by default so one pick covers them. */}
        {totalAds > 1 && (
          <label className="flex items-center gap-2 text-xs cursor-pointer select-none rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 font-medium">
            <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} className="accent-primary w-4 h-4" />
            Use this picture for every ad
          </label>
        )}

        {current && hasCreativeMedia(current as any) && (
          <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-2.5">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border">
              {current.videoUrl && !current.imageUrl
                ? <video src={current.videoUrl} className="h-full w-full object-cover" muted loop playsInline />
                : <img src={current.imageUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <p className="flex-1 text-xs text-muted-foreground">Currently using this {current.videoUrl && !current.imageUrl ? "video" : "image"}.</p>
            <Button size="sm" variant="ghost" onClick={onClear}><X className="w-4 h-4 mr-1.5" /> Remove</Button>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <Tabs defaultValue={social.length ? "social" : brandImages.length || brandVideos.length ? "brand" : "generate"}>
            <TabsList className="w-full">
              <TabsTrigger value="social" className="flex-1 min-h-9">Social posts ({social.length})</TabsTrigger>
              <TabsTrigger value="brand" className="flex-1 min-h-9">Brand Kit ({brandImages.length + brandVideos.length})</TabsTrigger>
              <TabsTrigger value="generate" className="flex-1 min-h-9">Generate</TabsTrigger>
            </TabsList>

            {/* 1, reuse what the crew already made for this business */}
            <TabsContent value="social" className="pt-3">
              {social.length ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {social.map((p) => (
                    <MediaTile key={p.postId} url={p.url} label={p.caption} on={current?.imageUrl === p.url}
                      onClick={() => onPick({ imageUrl: p.url, videoUrl: undefined }, applyAll)} />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  No social post images yet. Ask your crew for a post on the Social Media page and its image shows up here.
                </p>
              )}
            </TabsContent>

            {/* 2, the owner's own photos (and videos, where the platform takes them) */}
            <TabsContent value="brand" className="pt-3 space-y-3">
              {/* Upload from the computer, right here, no round trip to Settings. Goes
                  through the same `business.uploadImage` path and is filed into the Brand
                  Kit, so it's a tile next time too. Images only (see `onUploadPick`). */}
              <div className="flex items-center gap-2">
                <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={onUploadPick} />
                <Button size="sm" variant="outline" className="flex-1" disabled={uploading}
                  onClick={() => uploadRef.current?.click()}>
                  {uploading
                    ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Uploading…</>
                    : <><ImagePlus className="w-3.5 h-3.5 mr-1.5" /> Upload a photo</>}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Upload a picture from your computer to use on this ad{applyAll && totalAds > 1 ? " (and the rest, per the box above)" : ""}. It's saved to your Brand Kit too.
              </p>
              {brandImages.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {brandImages.map((u) => (
                    <MediaTile key={u} url={u} on={current?.imageUrl === u}
                      onClick={() => onPick({ imageUrl: u, videoUrl: undefined }, applyAll)} />
                  ))}
                </div>
              )}
              {brandVideos.length > 0 && (
                <div>
                  <p className="text-[11px] text-muted-foreground mb-1.5">Videos, Facebook and Instagram run these as-is.</p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {brandVideos.map((u) => (
                      <MediaTile key={u} url={u} video on={current?.videoUrl === u}
                        onClick={() => onPick({ videoUrl: u, imageUrl: undefined }, applyAll)} />
                    ))}
                  </div>
                </div>
              )}
              {!brandImages.length && !brandVideos.length && (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  Your Brand Kit is empty, use <strong className="text-foreground">Upload a photo</strong> above, or add photos and video in Settings → Brand Kit.
                  {!videosAllowed && " Videos aren't offered for a Google search ad, those are text only."}
                </p>
              )}
            </TabsContent>

            {/* 3, make one, on-brand. Same generator the social posts use. */}
            <TabsContent value="generate" className="pt-3 space-y-3">
              {options?.canGenerate === false ? (
                <p className="text-xs text-muted-foreground py-6 text-center">Image generation isn't set up on this environment yet.</p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    Your crew writes the picture from this ad's own copy, in your brand colours and style.
                    Add a steer if you want one.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {["Photo of the team", "Bright and clinical", "Warm and welcoming", "Close-up of the treatment", "Outside the building"].map((p) => (
                      <button key={p} onClick={() => setInstruction(p)}
                        className={`text-[11px] rounded-full border px-2.5 py-1 transition ${instruction === p ? "border-primary bg-primary/10 text-primary" : "border-dashed border-border text-muted-foreground hover:text-foreground hover:border-primary/50"}`}>{p}</button>
                    ))}
                  </div>
                  <Textarea value={instruction} onChange={(e) => setInstruction(e.target.value)}
                    placeholder="Optional, e.g. show the reception desk, no people" className="min-h-[70px]" />
                  <div className="relative">
                    {generating && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
                    <Button className="relative w-full" disabled={generating} onClick={() => onGenerate(instruction.trim())}>
                      {generating
                        ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Generating…</>
                        : <><Sparkles className="w-4 h-4 mr-1.5" /> Generate an image</>}
                    </Button>
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        )}

        {nothingAnywhere && options?.canGenerate === false && (
          <p className="text-[11px] text-muted-foreground">
            Nothing to pick from and no generator configured, upload a photo in Settings → Brand Kit to unblock the launch.
          </p>
        )}
        <p className="text-[11px] text-muted-foreground border-t border-border pt-2">
          Nothing is saved until you hit <strong className="text-foreground">Save changes</strong>.
        </p>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ icon: Icon, label, value, accent }: { icon: any; label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-border bg-background/60 p-3">
      <div className="text-[11px] text-muted-foreground flex items-center gap-1 mb-1"><Icon className="w-3.5 h-3.5" /> {label}</div>
      <div className={`text-lg font-semibold tabular-nums ${accent ?? ""}`}>{value}</div>
    </div>
  );
}

export default function PaidAdsPage() {
  const { isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const strategies = trpc.paidStrategy.list.useQuery(undefined, {
    enabled: isAuthenticated,
    // A launch walks campaign → ad set → creative → ad at the provider, so the card has to
    // flip to its real state on its own. Without this the owner stares at "Launching…" and
    // reloads to find out whether their money moved.
    // Read off the query itself rather than the outer `strategies` binding, referencing a
    // const inside its own initializer is a TS error, not just bad taste.
    refetchInterval: (q) => refetchWhileLaunching(q.state.data as any),
  });
  const refresh = () => utils.paidStrategy.list.invalidate();
  useFocusParam(!strategies.isLoading); // ?focus=<id> from a feed card → scroll to & flash it
  const bizName = business.data?.name ?? "Your business";
  const website = business.data?.website;

  // Ad-account connections (Track B). Until Meta/Google finish their one-time app
  // review, `available` is false everywhere → we show the honest status, not a dead button.
  const adAccounts = trpc.paidStrategy.adAccounts.useQuery(undefined, { enabled: isAuthenticated });
  const disconnect = trpc.paidStrategy.disconnectAdAccount.useMutation({
    onSuccess: (r) => {
      utils.paidStrategy.adAccounts.invalidate();
      // "Connected" is read live from the provider, so a disconnect that only cleared
      // our own row changed nothing on screen. Never claim success for that.
      if ((r as any)?.warning) toast.warning("Still connected", { description: (r as any).warning });
      else toast.success("Disconnected");
    },
    onError: (e) => toast.error(e.message),
  });
  const anyConnectable = (adAccounts.data ?? []).some((a) => a.available);
  /** An ad account is linked AND launchable, so approving really does lead to a Launch
   *  button. Drives the page intro, which used to promise a checklist and nothing else -
   *  part of why the manual path read as the only way out of Approve. */
  const anyLaunchable = (adAccounts.data ?? []).some((a) => (a as any).connected && (a as any).canLaunch);
  /**
   * Which billing platforms have a connected ad account, for the connected-only creative
   * filter. `connected` here is the SAME "the owner deliberately linked this" fact the
   * card uses, merely reachable is not enough (see `adAccounts.connected`). Drives which
   * creatives the editor + preview surface for the AUTO-LAUNCH flow; the launch checklist
   * ignores it and keeps showing every targeted platform.
   */
  const connectedPlatforms: ConnectedPlatforms = {
    meta: (adAccounts.data ?? []).some((a) => a.platform === "meta" && (a as any).connected),
    google: (adAccounts.data ?? []).some((a) => a.platform === "google" && (a as any).connected),
  };

  // ── Currency ────────────────────────────────────────────────────────────
  /**
   * The ad account a plan would actually bill against.
   *
   * Meta and Google interpret the budget we send in the AD ACCOUNT's currency, and the
   * founder's own linked account is INR with a ₹95.81/day floor, so "which account"
   * decides both the symbol we print and the minimum we measure against.
   */
  const accountFor = (platforms: string[]) => {
    const accounts = (adAccounts.data ?? []) as any[];
    const plats = billingPlatforms(platforms);
    // parse-only: membership in a typed list of ids, keys or enum values
    const order = [...plats, ...(["meta", "google"] as const).filter((p) => !plats.includes(p))];
    for (const p of order) {
      const a = accounts.find((x) => x.platform === p && x.connected && x.currency);
      if (a) return a;
    }
    return null;
  };
  /**
   * Everything the budget maths needs for one plan.
   *
   * The account's minimum is only handed over when its currency MATCHES the plan's -
   * comparing a ₹95.81 floor against a $25 budget would call a healthy plan broken (or,
   * worse, an under-funded one fine).
   */
  const budgetCtx = (s: { budgetCurrency?: string | null; platforms?: unknown }) => {
    const currency = (s?.budgetCurrency as string | null) ?? "USD";
    const acct = accountFor(Array.isArray(s?.platforms) ? (s.platforms as string[]) : []);
    return { currency, accountMinimum: acct?.currency === currency ? acct?.minimumDailyBudget ?? null : null };
  };

  // ── Ad-account connect, via the managed connector ───────────────────────────
  // Same shape as the social connector flow, for the same reason: the provider's hosted
  // OAuth ends on THEIR dashboard (no returnUrl parameter exists), so a same-tab redirect
  // is a dead end, the owner never comes back and nothing reconciles. Open a new tab,
  // keep this one alive, and re-read on refocus.
  // (The reach summary used to collapse, to buy back height for the sliders. It lives
  // in the editor's left rail now, which has the room, so there's nothing to toggle.)
  const [connectingAd, setConnectingAd] = useState<string | null>(null);
  const [awaitingAdReturn, setAwaitingAdReturn] = useState(false);
  const startAdConnect = trpc.paidStrategy.startAdConnect.useMutation();
  const syncAdAccounts = trpc.paidStrategy.syncAdAccounts.useMutation({
    onSuccess: (r) => {
      utils.paidStrategy.adAccounts.invalidate();
      if (r.linked > 0) toast.success("Ad account connected");
      // Zero is the interesting case, they went through a login and came back with
      // nothing linked. Silence there reads as the product being broken.
      else toast.warning("No ad account linked yet", { description: "If you just approved access, give it a moment and hit Connect again." });
    },
    onError: (e) => toast.error(e.message),
    // Only NOW is the flow actually over, clearing the busy state earlier (when the tab
    // opened) made the button snap back to "Connect" while OAuth and the reconcile were
    // still in flight, which read as nothing having happened.
    onSettled: () => setConnectingAd(null),
  });

  const connectAdAccount = async (platform: string) => {
    setConnectingAd(platform);
    try {
      const { authUrl } = await startAdConnect.mutateAsync({ platform: platform as "meta" | "google" });

      // No "noopener" in the feature string, window.open returns null BY SPEC when it's
      // set, which a naive check reads as "popup blocked". Sever the link afterwards.
      const tab = window.open(authUrl, "_blank");
      if (!tab) {
        toast.error("Your browser blocked the connect window, allow popups and try again.");
        setConnectingAd(null);
        return;
      }
      try { tab.opener = null; } catch { /* cross-origin once it navigates */ }
      // Hold the busy state: connectingAd stays set through the OAuth round-trip and the
      // reconcile that follows, cleared only in syncAdAccounts' onSettled.
      setAwaitingAdReturn(true);
      toast.info("Finish connecting in the new tab", { description: "Come back here when you're done, we'll pick it up automatically." });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the connection.");
      setConnectingAd(null);
    }
  };

  useEffect(() => {
    if (!awaitingAdReturn) return;
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      setAwaitingAdReturn(false);
      // Record what the owner just connected, THEN re-read. Only invalidating meant the
      // card re-rendered from the same "reachable but not chosen" state and still said
      // "connect to use it", after they'd just connected it. The button stays "Connecting…"
      // until this settles (syncAdAccounts.onSettled).
      syncAdAccounts.mutate();
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingAdReturn]);

  const [form, setForm] = useState({ goal: "leads", focus: "" });
  // Creating a plan drops you straight into the controls, the crew drafted it, but the
  // budget/audience/ads are the owner's call, so don't make them go hunting for Edit.
  const [justCreated, setJustCreated] = useState(false);
  const generate = trpc.paidStrategy.generate.useMutation({
    onSuccess: (s: any) => {
      setForm({ goal: "leads", focus: "" });
      refresh();
      toast.success("Campaign plan ready, tune it below");
      if (s?.id) { setJustCreated(true); openEdit(s); }
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.paidStrategy.remove.useMutation({ onSuccess: refresh });
  const createMagnet = trpc.paidStrategy.createMagnet.useMutation({
    onSuccess: () => { toast.success("Landing page created, publish it in Microsites"); navigate("/microsites"); },
    onError: (e) => toast.error(e.message),
  });

  // ── HITL gate → launch checklist ────────────────────────────────────────
  // `plan` is the STRUCTURED checklist; `text` the clipboard/legacy form of the same
  // thing. Read defensively, the builder that emits `plan` ships separately, and a
  // half-deployed pair must degrade to the old text, not to an empty dialog.
  type Handoff = { id: number; name: string; text: string; plan?: AdHandoffPlan };
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const planOf = (d: any): AdHandoffPlan | undefined => (d?.plan as AdHandoffPlan | undefined) ?? undefined;
  /**
   * Approve = "yes, run this". It is NOT "give me a checklist".
   *
   * This used to slam the paste-ready checklist dialog open the instant a plan was
   * approved, which is why the founder read the manual path as a prerequisite: he clicked
   * "Approve & get checklist", got a checklist, and only after closing it did a "Launch to
   * Meta" button appear underneath. Same gate, better signposting, the checklist now only
   * opens on its own when auto-launch genuinely isn't available for this plan, in which
   * case pasting it into Ads Manager IS the way to run the campaign.
   */
  const approve = trpc.paidStrategy.approve.useMutation({
    onSuccess: (d, vars) => {
      refresh();
      const s = (strategies.data ?? []).find((x: any) => x.id === vars.id) as any;
      const t = launchTargetFor(s?.platforms);
      const canAutoLaunch = !!t && !t.blocked;
      if (!canAutoLaunch) {
        setHandoff({ id: vars.id, name: s?.name ?? "Ad plan", text: d.handoff, plan: planOf(d) });
        toast.success(d.alreadyApproved ? "Already approved, here's your checklist" : "Approved, launch checklist ready");
        return;
      }
      const blockedForMedia = t!.platform === "meta" ? metaLaunchMediaBlocker(s?.creatives) : null;
      toast.success("Approved", {
        description: blockedForMedia
          ? blockedForMedia
          : `Hit "Launch to ${t!.platform === "google" ? "Google" : "Meta"}" and we'll create it in your ad account, paused, so nothing spends until you switch it on.`,
      });
    },
    onError: (e) => toast.error(e.message),
  });
  /**
   * Put an approved plan into the owner's real ad account, PAUSED.
   *
   * The error path matters as much as the success one. `launchError` is persisted with the
   * provider's own words and rendered on the card below, so this toast is a nudge toward
   * it rather than the only place the reason ever appears, a failure you have to catch
   * within four seconds of a toast is a failure nobody can act on.
   */
  const launch = trpc.paidStrategy.launch.useMutation({
    onSuccess: (r: any) => {
      refresh();
      if (r?.dryRun) {
        toast.info("Dry run, nothing was sent", {
          description: "No ad account is connected for this platform yet, so we built the requests without sending them.",
        });
      } else {
        toast.success("Launched, and PAUSED", {
          description: "It's in your ad account now. Nothing spends until you switch it on there.",
        });
      }
    },
    onError: (e) => { refresh(); toast.error("Launch failed", { description: e.message }); },
  });
  // Ask Meta to validate the ad without creating it, proves the whole pipeline works
  // (and that only an account step like billing is left) without any spend.
  const [preflightId, setPreflightId] = useState<number | null>(null);
  const preflight = trpc.paidStrategy.preflightLaunch.useMutation({
    onSuccess: () => toast.success("Meta accepted this ad", {
      description: "It validated the whole campaign against your account and created nothing. Add a payment method in Meta, then Launch to make it real (paused).",
    }),
    onError: (e) => toast.error("Not ready to launch yet", { description: e.message }),
    onSettled: () => setPreflightId(null),
  });
  /** Which billing platform a plan should launch into, and whether that's possible today. */
  const launchTargetFor = (platforms: unknown) => {
    const accounts = (adAccounts.data ?? []) as any[];
    const plats = billingPlatforms(Array.isArray(platforms) ? (platforms as string[]) : []);
    // parse-only: membership in a typed list of ids, keys or enum values
    const order = [...plats, ...(["meta", "google"] as const).filter((p) => !plats.includes(p))];
    for (const p of order) {
      const a = accounts.find((x) => x.platform === p && x.connected);
      if (a?.canLaunch) return { platform: p as "meta" | "google", account: a, blocked: null as string | null };
    }
    // Connected but not launchable, say why (Google has no radius targeting upstream)
    // rather than hiding the button and leaving the owner to guess.
    for (const p of order) {
      const a = accounts.find((x) => x.platform === p && x.connected);
      if (a) return { platform: p as "meta" | "google", account: a, blocked: a.launchBlockedReason as string | null };
    }
    return null;
  };

  const viewHandoff = async (s: any) => {
    try {
      const d = await utils.paidStrategy.handoff.fetch({ id: s.id });
      setHandoff({ id: s.id, name: s.name, text: d.handoff, plan: planOf(d) });
    } catch (e: any) { toast.error(e.message); }
  };

  // ── Edit ────────────────────────────────────────────────────────────────
  const [editId, setEditId] = useState<number | null>(null);
  const [ef, setEf] = useState<EditForm | null>(null);
  /** Controlled, so "Add an image" on the card can land the owner ON the Ads tab rather
   *  than on Budget with a note telling them where to go. */
  const [editTab, setEditTab] = useState("budget");
  // Position in the carousel; -1 guards against an unknown tab value.
  const editStep = Math.max(0, (EDIT_TABS as readonly string[]).indexOf(editTab));
  const openEdit = (s: any, tab: string = "budget") => {
    const a = (s.audience ?? {}) as any;
    setEditTab(tab);
    // Age is the brackets on the plan; none chosen reads "All adults". No age is read out of free text.
    const stored = Array.isArray(a.ageBrackets) ? a.ageBrackets.filter((b: any) => typeof b === "string") : [];
    setEditId(s.id);
    setEf({
      name: s.name ?? "",
      budgetDaily: Number(s.budgetDaily) || 25,
      durationDays: Number(s.durationDays) || 14,
      radiusMiles: Number(a.radiusMiles) || 5,
      ageBrackets: stored,
      gender: a.gender ?? "all",
      interests: Array.isArray(a.interests) ? a.interests : [],
      keywords: Array.isArray(a.keywords) ? a.keywords : [],
      customNote: a.customNote ?? "",
      creatives: (Array.isArray(s.creatives) ? s.creatives : []) as Creative[],
      platforms: Array.isArray(s.platforms) ? s.platforms : [],
      currency: (s.budgetCurrency as string | null) ?? "USD",
    });
  };
  /**
   * "Add one" on the can't-launch banner: open the editor AND jump straight to the image
   * picker for the first ad that actually needs a picture. The founder: clicking it should
   * "just choose directly instead of" landing on the Ads tab and hunting for the button.
   * `openEdit` sets `ef` synchronously, so the creative index is valid immediately.
   */
  const openEditAndPickImage = (s: any) => {
    openEdit(s, "ads");
    const creatives = (Array.isArray(s.creatives) ? s.creatives : []) as Creative[];
    // First ad that both NEEDS media (its surface requires it) and hasn't got any.
    const i = creatives.findIndex((c) => surfaceRequiresMedia(c.platform) && !hasCreativeMedia(c as any));
    setMediaFor(i >= 0 ? i : 0);
  };
  const update = trpc.paidStrategy.update.useMutation({
    onSuccess: (r) => {
      refresh(); setEditId(null); setEf(null);
      toast.success(justCreated ? "Saved, approve it when you're ready to run it" : r.unapproved ? "Saved, re-approve for an updated checklist" : "Saved");
      setJustCreated(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const saveEdit = () => {
    if (!editId || !ef) return;
    if (!ef.name.trim()) { toast.error("Give the campaign a name"); return; }
    update.mutate({
      id: editId, name: ef.name.trim(), budgetDaily: ef.budgetDaily, durationDays: ef.durationDays,
      audience: {
        radiusMiles: ef.radiusMiles,
        // Google takes fixed buckets, Meta a min/max; both are read from these brackets.
        ageBrackets: ef.ageBrackets,
        gender: ef.gender, interests: ef.interests, keywords: ef.keywords,
        customNote: ef.customNote.trim(),
      },
      // ⚠️ The media keys are written EXPLICITLY. This map used to list the four copy
      // fields and nothing else, so an image the owner had just picked was silently
      // dropped on Save, which looks exactly like the picker not working. Undefined
      // rather than "" when there's none: a creative with no picture has no key, the way
      // every plan written before this feature does.
      creatives: ef.creatives.map((c) => ({
        platform: c.platform ?? "meta_feed",
        headline: c.headline ?? "", primaryText: c.primaryText ?? "", description: c.description ?? "",
        ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
        ...(c.videoUrl ? { videoUrl: c.videoUrl } : {}),
      })),
    });
  };

  // ── Creative media (the three sources) ──────────────────────────────────
  // Which creative's picture is being chosen. Index into `ef.creatives`, so it is only
  // ever meaningful while the editor is open.
  const [mediaFor, setMediaFor] = useState<number | null>(null);
  // Only while the editor is open, this reads every social post and the whole Brand Kit,
  // and the plan list has no use for either. Opening Edit pre-warms it, so the picker is
  // populated by the time anyone clicks "Add a picture".
  const mediaOptions = trpc.paidStrategy.creativeMediaOptions.useQuery(undefined, {
    enabled: isAuthenticated && editId !== null,
  });
  const genCreativeImage = trpc.paidStrategy.generateCreativeImage.useMutation();
  const setCreative = (i: number, patch: Partial<Creative>) =>
    setEf((f) => (f ? { ...f, creatives: f.creatives.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : f));

  // ── Upload a Brand Kit photo from the picker ────────────────────────────
  // Reuses the EXACT path Settings' Brand Kit uses, `business.uploadImage` → public URL,
  // then `business.update({ brandPhotos })` to persist. No new endpoint. Absolute http(s)
  // URL, which is what Meta needs (`isUsableMediaUrl`), never a data URI.
  const uploadImage = trpc.business.uploadImage.useMutation();
  const updateBusinessMedia = trpc.business.update.useMutation();
  const uploadBrandImage = async (file: File): Promise<string> => {
    const contentBase64 = await fileToBase64(file);
    const { url } = await uploadImage.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64 });
    // Also file it into the Brand Kit (capped at 12, the same cap Settings enforces) so it
    // shows up as a tile next time. NON-FATAL: the bytes are already stored and the URL is
    // usable for THIS ad regardless, so a failed persist must not block the pick, it just
    // means the photo won't be remembered as a brand asset.
    try {
      const current = Array.isArray((business.data as any)?.brandPhotos) ? ((business.data as any).brandPhotos as string[]) : [];
      // parse-only: URL syntax
      if (!current.includes(url) && current.length < 12) {
        await updateBusinessMedia.mutateAsync({ brandPhotos: [...current, url] } as any);
        utils.business.getMine.invalidate();
        utils.paidStrategy.creativeMediaOptions.invalidate(); // so it appears as a Brand Kit tile
      }
    } catch { /* keep going, usable for this ad even if it wasn't remembered */ }
    return url;
  };

  /**
   * Put one picked image onto EVERY ad at once, the founder's complaint was "I had to
   * add a picture and choose for every post". A video, though, only belongs on ads whose
   * surface can run one (a Google search ad can't), so a video patch skips the rest
   * rather than landing a `.mp4` somewhere it would be rejected.
   */
  const setAllCreatives = (patch: Partial<Creative>) =>
    setEf((f) => f ? {
      ...f,
      creatives: f.creatives.map((x) =>
        patch.videoUrl && !surfaceSupportsVideo(x.platform) ? x : { ...x, ...patch }),
    } : f);
  /**
   * Generate against the SAVED creative (the server reads the row for the ad's copy), then
   * drop the URL into form state. Nothing is persisted until Save, same rule "Fix it all"
   * follows: the owner sees it in the preview before it's committed, and can still refuse.
   */
  const generateForCreative = async (instruction: string) => {
    if (editId == null || mediaFor == null || !ef) return;
    const c = ef.creatives[mediaFor];
    try {
      const { imageUrl } = await genCreativeImage.mutateAsync({
        id: editId,
        platform: c?.platform, headline: c?.headline, primaryText: c?.primaryText,
        instruction: instruction || undefined,
      });
      setCreative(mediaFor, { imageUrl, videoUrl: undefined });
      toast.success("Image ready, it's in the preview", { description: "Hit Save changes to keep it." });
    } catch (e: any) {
      toast.error("Couldn't generate that image", { description: e?.message });
    }
  };

  // ── Everything the editor SAYS about the plan, derived from live form state ──
  // Nothing here is stored: drag a slider and every number, sentence and warning below
  // recomputes on the same render.
  const efSummary = ef ? buildTargetingSummary(ef) : "";
  const efCtx = ef ? budgetCtx({ budgetCurrency: ef.currency, platforms: ef.platforms }) : null;
  const efBudget = ef && efCtx ? buildBudgetSummary(ef.budgetDaily, ef.durationDays, ef.platforms, efCtx) : null;
  /** "$" / "₹", the plan's own currency, everywhere the editor prints a figure. */
  const efCur = ef ? ef.currency : "USD";
  const efAge = ef ? describePlatformAge(ef.ageBrackets) : null;
  // Copy limits, in one list, because they're one button.
  const efIssues = ef ? planIssues({ creatives: ef.creatives, customNote: ef.customNote, radiusMiles: ef.radiusMiles }) : [];
  /**
   * The creatives the Ads tab actually EDITS, only those on a connected platform, so the
   * editor doesn't show (or invite tweaking of) a Google ad that can't auto-launch. Each
   * kept creative carries its ORIGINAL index `i`, because `setEf` edits `ef.creatives` by
   * position, filtering the array without it would rewrite the wrong ad. Nothing is
   * removed from the stored plan; this is purely what's surfaced. Falls back to all when
   * nothing is connected (see `creativesForConnected`).
   */
  const efShownCreatives = ef
    ? creativesForConnected(ef.creatives.map((c, i) => ({ platform: c.platform, c, i })), connectedPlatforms)
    : null;
  /**
   * Resolve every listed issue at once, into FORM state only.
   *
   * Deliberately not a save: the owner is mid-edit, these are their words being
   * rewritten, and a fix they can't see before it's committed is one they can't refuse.
   * So it lands in the editor, the toast names what moved, and Save is still theirs.
   */
  const fixAll = () => {
    if (!ef) return;
    const r = fixPlanIssues({
      creatives: ef.creatives, customNote: ef.customNote, radiusMiles: ef.radiusMiles, businessName: bizName,
    });
    if (!r.changes.length) return;
    setEf({ ...ef, creatives: r.creatives as Creative[], customNote: r.customNote });
    // Grouped, not enumerated. Listing all seven changes individually ran to ~280
    // characters, which on a phone is a wall of text sitting on top of the page.
    toast.success(`Fixed ${r.changes.length} thing${r.changes.length === 1 ? "" : "s"}, nothing saved yet`, {
      description: `${summarizeFixes(r.changes)} Edit anything you don't like, then hit Save changes.`,
    });
  };
  const toggleBracket = (b: string) => {
    if (!ef) return;
    // Rebuild in canonical order so the chips and the stored array always agree.
    // parse-only: membership in a typed list of ids, keys or enum values
    const on = ef.ageBrackets.includes(b);
    // parse-only: membership in a typed list of ids, keys or enum values
    setEf({ ...ef, ageBrackets: GOOGLE_AGE_BRACKETS.filter((x) => (x === b ? !on : ef.ageBrackets.includes(x))) });
  };

  // ── Regenerate / refine ─────────────────────────────────────────────────
  const [refineId, setRefineId] = useState<number | null>(null);
  const [instruction, setInstruction] = useState("");
  const regenerate = trpc.paidStrategy.regenerate.useMutation({
    onSuccess: (r) => { refresh(); setRefineId(null); setInstruction(""); toast.success(r.unapproved ? "Regenerated, re-approve for an updated checklist" : "Regenerated"); },
    onError: (e) => toast.error(e.message),
  });
  /**
   * "Regenerate copy" from INSIDE the editor, a fresh take on the ad COPY only, same
   * goal/focus. Distinct from the card's Regenerate (which pops the instruction dialog):
   * this rewrites headlines/body in place and reloads the editor with the result, so the
   * owner stays on the Ads tab and sees the new copy immediately.
   *
   * The server's `regenerate` already runs the rewritten creatives through
   * `carryCreativeMedia`, so pictures the owner picked survive, no extra threading needed
   * here. We re-open the editor from the freshly-saved row rather than patching `ef` by
   * hand, so the copy on screen is exactly what was persisted.
   */
  const regenerateCopy = trpc.paidStrategy.regenerate.useMutation({
    onSuccess: async (r) => {
      const id = editId;
      if (id != null) {
        try {
          const fresh = await utils.paidStrategy.get.fetch({ id });
          openEdit(fresh, "ads");
        } catch { /* editor keeps the old copy; the list still refreshes below */ }
      }
      refresh();
      toast.success(r.unapproved
        ? "Copy regenerated, your pictures were kept. Re-approve for an updated checklist."
        : "Copy regenerated, your chosen pictures were kept.");
    },
    onError: (e) => toast.error("Couldn't regenerate the copy", { description: e.message }),
  });

  const list = (strategies.data ?? []) as any[];

  /**
   * ONE tap: convert every plan that's budgeted in the wrong currency.
   *
   * Sequential on purpose, the first failure stops the loop, and the toast reports how
   * many plans were actually written. A rate we couldn't fetch means NOTHING was changed
   * for that plan; the server writes only after it has a real, dated ECB rate.
   */
  const convertBudget = trpc.paidStrategy.convertBudget.useMutation();
  const [convertingCur, setConvertingCur] = useState<string | null>(null);
  const convertAllTo = async (acct: any) => {
    const targets = list.filter((s) => ((s.budgetCurrency as string | null) ?? "USD") !== acct.currency);
    if (!targets.length) { toast.info(`Every plan is already budgeted in ${acct.currency}.`); return; }
    setConvertingCur(acct.currency);
    const done: any[] = [];
    try {
      for (const s of targets) done.push(await convertBudget.mutateAsync({ id: s.id }));
      const first = done.find((d) => d.changed) ?? done[0];
      // State the rate AND its date. The owner is entitled to see where a number that
      // moves their money came from, and to check it against the ECB themselves.
      const provenance = first?.rateDate ? ` (rate ${first.rate.toFixed(2)}, ${first.source} ${formatRateDate(first.rateDate)})` : "";
      const raised = done.filter((d) => d.raisedToMinimum).length;
      toast.success(
        done.length === 1 && first?.changed
          ? `${formatMoney(first.from, first.fromCurrency)}/day → ${formatMoney(first.to, first.currency)}/day${provenance}`
          : `Converted ${done.filter((d) => d.changed).length} plan${done.length === 1 ? "" : "s"} to ${acct.currency}${provenance}`,
        {
          description: raised
            ? `${raised === 1 ? "One plan was" : `${raised} plans were`} below ${namePossessive(acct.platform === "meta" ? "Meta" : "Google")} ${formatMoney(acct.minimumDailyBudget ?? 0, acct.currency)}/day floor after converting, so we raised ${raised === 1 ? "it" : "them"} to it, under the floor the ads don't deliver at all.`
            : "Approve the plan again to get a checklist with the new figures.",
        },
      );
    } catch (e: any) {
      toast.error("Nothing was changed", {
        description: `${e?.message ?? "Couldn't get an exchange rate."}${done.length ? ` (${done.length} earlier plan${done.length === 1 ? "" : "s"} did convert.)` : ""}`,
      });
    } finally {
      setConvertingCur(null);
      refresh();
    }
  };

  // Deep-link `?focus=<id>&tune=1`, the crew drafted this plan (from chat / a Game Plan
  // step), so hand control straight back: open the editor with the same "take control"
  // framing you get when you build one on this page. Fires once.
  const search = useSearch();
  const tunedRef = useRef<string | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(search);
    const id = p.get("focus");
    if (!id || p.get("tune") !== "1" || tunedRef.current === id || strategies.isLoading) return;
    const s = list.find((x) => String(x.id) === id);
    if (!s) return;
    tunedRef.current = id;
    setJustCreated(true);
    openEdit(s);
  }, [search, strategies.isLoading, list]);

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2"><Target className="w-6 h-6 text-primary" /> Paid Ads</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Your crew plans the campaign, targeting, budget and <strong className="text-foreground">real ad creatives</strong>.{" "}
            {anyLaunchable
              ? <>Give each ad a picture, approve it, and <strong className="text-foreground">launch it straight into your own ad account</strong>, paused, so nothing spends until you switch it on. A paste-ready checklist is there too if you'd rather do it by hand.</>
              : <>Approve it and you get a paste-ready checklist for your own Google/Meta account.</>}
          </p>
        </div>

        {/* ── Ad accounts (Track B) ────────────────────────────────────── */}
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between mb-1">
            <h2 className="font-semibold flex items-center gap-2"><Link2 className="w-4 h-4 text-primary" /> Your ad accounts</h2>
            {!anyConnectable && <span className="text-[11px] rounded-full bg-secondary px-2 py-0.5 text-muted-foreground">Coming soon</span>}
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            {anyConnectable
              ? "Connect your own Meta/Google ad account and your crew can launch approved campaigns straight into it, paused, so nothing spends until you say so. Meta and Google bill your card directly; Cram never touches ad spend."
              : "Approve a plan and paste its launch checklist into your Ads Manager, takes a minute."}
          </p>
          <div className="grid sm:grid-cols-2 gap-2">
            {(adAccounts.data ?? []).map((a) => {
              const Icon = a.platform === "meta" ? Facebook : Chrome;
              return (
                <div key={a.platform} className="flex items-center gap-3 rounded-xl border border-border p-3">
                  <Icon className={`w-5 h-5 shrink-0 ${a.platform === "meta" ? "text-sky-400" : "text-emerald-400"}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{a.platform === "meta" ? "Meta (Facebook & Instagram)" : "Google Ads"}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {a.connected
                        ? `Connected · ${a.accountName ?? a.externalAccountId}`
                        : a.available ? "Not connected" : "Not available yet"}
                    </p>
                    {/* WHOSE account this is. "Connected" alone doesn't say which card
                        gets charged, and a business with several Pages can't tell which
                        one an ad would publish from. */}
                    {a.connected && (
                      <p className="text-[11px] text-muted-foreground/80 truncate">
                        {a.externalAccountId}
                        {(a as any).viaAccountName ? ` · via ${(a as any).viaAccountName}` : ""}
                      </p>
                    )}
                    {/* The account's OWN currency and floor. Our budget maths defaulted to
                        dollars with a $5/day minimum; a real linked account came back INR
                        with a ₹95.81 minimum, so a "$25/day" plan launches as ₹25/day and
                        silently never delivers. One tap converts every plan at a live,
                        dated ECB rate, or refuses and changes nothing. */}
                    {a.connected && (a as any).currency && (() => {
                      const cur = (a as any).currency as string;
                      const stale = list.filter((s) => ((s.budgetCurrency as string | null) ?? "USD") !== cur);
                      if (!stale.length) return null;
                      return (
                        <p className="text-[11px] text-amber-500 mt-0.5">
                          Bills in {cur}
                          {(a as any).minimumDailyBudget ? ` · min ${formatMoney((a as any).minimumDailyBudget, cur)}/day` : ""}.{" "}
                          {stale.length === 1 ? "1 plan is" : `${stale.length} plans are`} budgeted in{" "}
                          {Array.from(new Set(stale.map((s) => (s.budgetCurrency as string | null) ?? "USD"))).join("/")}.{" "}
                          <button
                            onClick={() => convertAllTo(a)}
                            disabled={convertingCur === cur}
                            className="underline font-medium hover:text-foreground disabled:opacity-60"
                          >
                            {convertingCur === cur ? "Converting…" : `Convert to ${cur}`}
                          </button>
                        </p>
                      );
                    })()}
                    {(a as any).unusableReason && (
                      <p className="text-[11px] text-orange-500 mt-0.5">{(a as any).unusableReason}</p>
                    )}
                  </div>
                  {a.connected ? (
                    <Button size="sm" variant="outline" onClick={() => disconnect.mutate({ platform: a.platform as any })}>Disconnect</Button>
                  ) : (a as any).connectVia === "connector" ? (
                    <Button size="sm" variant="outline" disabled={!a.available || connectingAd === a.platform}
                      onClick={() => connectAdAccount(a.platform)}>
                      {/* Busy the WHOLE time, OAuth round-trip AND the reconcile after -
                          with the word, not just a spinner, so it doesn't read as idle. */}
                      {connectingAd === a.platform
                        ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Connecting…</>
                        : "Connect"}
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled={!a.available} asChild={a.available}>
                      {a.available ? <a href={a.connectUrl}>Connect</a> : <span>Connect</span>}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Build a campaign ─────────────────────────────────────────── */}
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold mb-3 flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> Build a campaign</h2>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
            {GOALS.map((g) => {
              const on = form.goal === g.key;
              return (
                <button key={g.key} onClick={() => setForm({ ...form, goal: g.key })}
                  className={`text-left rounded-xl border p-3 transition ${on ? "border-primary bg-primary/5 ring-1 ring-primary/40" : "border-border hover:border-primary/40"}`}>
                  <g.icon className={`w-4 h-4 mb-1.5 ${on ? "text-primary" : "text-muted-foreground"}`} />
                  <div className="text-xs font-medium leading-tight">{g.label}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">{g.hint}</div>
                </button>
              );
            })}
          </div>

          <Label className="text-xs">What's the campaign about?</Label>
          <div className="flex gap-2 mt-1.5">
            <Input placeholder="e.g. new patient special, $29 first visit" value={form.focus}
              onChange={(e) => setForm({ ...form, focus: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && form.focus.trim()) generate.mutate({ goal: form.goal as any, focus: form.focus }); }} />
            <div className="relative shrink-0">
              {generate.isPending && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
              <Button className="relative" disabled={!form.focus.trim() || generate.isPending} onClick={() => generate.mutate({ goal: form.goal as any, focus: form.focus })}>
                {generate.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Building…</> : <><Rocket className="w-4 h-4 mr-1.5" /> Build campaign</>}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {PROMPTS.map((p) => (
              <button key={p} onClick={() => setForm({ ...form, focus: p })}
                className="text-[11px] rounded-full border border-dashed border-border px-2.5 py-1 text-muted-foreground hover:text-foreground hover:border-primary/50 transition">{p}</button>
            ))}
          </div>
        </div>

        {/* ── Campaigns ────────────────────────────────────────────────── */}
        {strategies.isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-12 text-center">
            <Target className="w-8 h-8 mx-auto text-muted-foreground/40 mb-3" />
            <p className="font-medium">No campaigns yet</p>
            <p className="text-sm text-muted-foreground mt-1">Pick a goal above and your crew will build the whole plan, targeting, budget and the ads themselves.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {list.map((s, idx) => {
              const a = (s.audience ?? {}) as any;
              const creatives = (Array.isArray(s.creatives) ? s.creatives : []) as Creative[];
              const platforms = (Array.isArray(s.platforms) ? s.platforms : []) as string[];
              const approved = s.launchStatus === "approved";
              // Same maths the editor shows: the daily figure is the COMBINED total and
              // gets split, and Google's 2× pacing means "daily × days" is a floor.
              // In whatever currency the plan is actually budgeted in, `budgetCurrency`
              // null means the legacy implicit-dollars assumption.
              const ctxB = budgetCtx(s);
              const budget = buildBudgetSummary(s.budgetDaily ?? 0, s.durationDays ?? 0, platforms, ctxB);
              const cur = moneyPrefix(ctxB.currency);
              const busy = (m: any) => m.isPending && m.variables?.id === s.id;
              // ── Launch state (Track B) ──────────────────────────────────
              // `launchStatus` is the REAL campaign in the owner's ad account, distinct
              // from `status`, which is only this plan's own lifecycle.
              const ls = (s as any).launchStatus as string | undefined;
              const launchError = (s as any).launchError as string | null | undefined;
              const launching = isLaunching(ls) || busy(launch);
              const launched = hasLaunched(ls);
              // Computed unconditionally, the "created PAUSED" note below names the ad
              // manager to open, and that has to be right AFTER a launch too, not only
              // while the button is still on screen.
              const target = launchTargetFor(s.platforms);
              // ⚠️ Why this plan can't launch even with everything else in place: no
              // picture on the ad. Read from the SAME function the launch refuses with
              // (`metaLaunchMediaBlocker`), so the button and the server agree. Surfacing
              // it here is the point, the founder found out by clicking Launch and
              // getting Meta's "imageUrl or video is required" back.
              const mediaBlocked = target?.platform === "meta" && !target.blocked
                ? metaLaunchMediaBlocker(s.creatives)
                : null;
              /** Auto-launch is genuinely on the table for this plan → the checklist is a
               *  spare route, not a step on the way. Drives the Approve button's wording. */
              const autoLaunchable = !!target && !target.blocked;

              return (
                <Reveal key={s.id} index={idx}>
                  <div data-focus-id={String(s.id)} className="scroll-mt-24 rounded-2xl border border-border bg-card overflow-hidden">
                    {/* cover */}
                    <div className={`relative px-5 pt-4 pb-4 bg-gradient-to-br ${GOAL_TINT[s.goal] ?? GOAL_TINT.leads} to-transparent border-b border-border`}>
                      <div className="flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{/* parse-only: our own key or enum shown as words, or words back to the key */ (s.goal ?? "").replace(/_/g, " ")}</span>
                            {/* Once a plan has actually reached an ad account, THAT is the
                                fact worth showing, "Approved" stops being the headline
                                the moment a real campaign exists behind it. */}
                            {launching || launched || ls === "failed" ? (
                              <span className={`inline-flex items-center gap-1 rounded-full border text-[10px] font-medium px-2 py-0.5 ${launchStatusColor(launching ? "launching" : ls)}`}>
                                {launching ? <Loader2 className="w-3 h-3 animate-spin" /> : ls === "failed" ? <AlertTriangle className="w-3 h-3" /> : <Rocket className="w-3 h-3" />}
                                {launchStatusLabel(launching ? "launching" : ls)}
                              </span>
                            ) : approved ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-medium px-2 py-0.5">
                                <CheckCircle2 className="w-3 h-3" /> Approved
                              </span>
                            ) : (
                              <span className="rounded-full bg-yellow-500/15 text-yellow-400 text-[10px] font-medium px-2 py-0.5">Draft</span>
                            )}
                          </div>
                          <h3 className="text-lg font-semibold leading-snug">{s.name}</h3>
                          <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{s.objective}</p>
                        </div>
                        <button onClick={() => remove.mutate({ id: s.id })} title="Delete"
                          className="shrink-0 p-1.5 rounded-md text-muted-foreground/50 hover:text-destructive transition"><Trash2 className="w-4 h-4" /></button>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-3">
                        {platforms.map((p) => {
                          const m = platformMeta(p);
                          return (
                            <span key={p} className="inline-flex items-center gap-1 rounded-full bg-background/70 border border-border px-2 py-0.5 text-[11px]">
                              <m.icon className={`w-3 h-3 ${m.ring}`} /> {m.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* stats */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-5 pb-2">
                      <Stat icon={DollarSign} label="Daily, combined" value={<>{cur}<SlidingNumber value={s.budgetDaily ?? 0} /></>} />
                      <Stat icon={CalendarDays} label="Runs for" value={<><SlidingNumber value={s.durationDays ?? 0} /> days</>} />
                      <Stat icon={Target} label="Expected total" value={<>{cur}<SlidingNumber value={budget.spend.expected} /></>} accent="text-primary" />
                      <Stat icon={MapPin} label="Radius" value={<><SlidingNumber value={a.radiusMiles ?? 5} /> mi</>} />
                    </div>
                    <p className="px-5 pb-4 text-[11px] text-muted-foreground">
                      {/* Name the currency outright once a plan isn't in dollars, the
                          symbol alone is easy to skim past, and this number is what the
                          ad account will be told to spend. */}
                      {ctxB.currency !== "USD" && (
                        <span className="mr-1.5 rounded-full bg-secondary border border-border px-1.5 py-0.5 font-medium">{ctxB.currency}</span>
                      )}
                      {budget.splitLabel}
                      {budget.spend.max > budget.spend.expected && <> · up to {money(budget.spend.max, ctxB.currency)} if Google front-loads a busy day</>}
                    </p>

                    {/* the ads themselves, only the ones on a CONNECTED platform, because
                        the founder didn't want Google mockups he can't launch shown next to
                        Meta ones. Falls back to ALL when nothing's connected (see
                        `creativesForConnected`); the hidden ones are named, not vanished. */}
                    {creatives.length > 0 && (() => {
                      const shownCreatives = creativesForConnected(creatives, connectedPlatforms);
                      return (
                        <div className="px-5 pb-4">
                          <div className="text-xs font-semibold mb-2.5 flex items-center gap-1.5">
                            <Megaphone className="w-3.5 h-3.5 text-primary" /> The ads, how they'll look
                          </div>
                          {shownCreatives.shown.length > 0 && (
                            <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
                              {shownCreatives.shown.map((c, i) => (
                                <div key={i} className="w-64 shrink-0 snap-start">
                                  <AdPreview creative={c} bizName={bizName} website={website} />
                                  <ShortenedNote creative={c} />
                                </div>
                              ))}
                            </div>
                          )}
                          <ConnectToRunNote platforms={shownCreatives.hiddenPlatforms} />
                          {platforms.some((p) => p.startsWith("google")) && <GoogleLinesGoing creatives={creatives} />}
                        </div>
                      );
                    })()}

                    {/* ── Why a launch didn't go out ─────────────────────────────
                        The provider's OWN words, on the card. This is the same lesson
                        `socialPosts.failureReason` came from: an owner must be able to see
                        why something didn't go out without anyone reading a log. */}
                    {ls === "failed" && launchError && (
                      <div className="mx-5 mb-4 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-red-500">This didn't reach your ad account</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5 break-words">{launchError}</p>
                            <p className="text-[11px] text-muted-foreground mt-1">Nothing was spent. Fix it and try again.</p>
                          </div>
                        </div>
                      </div>
                    )}
                    {/* ── Can't launch yet: no picture ───────────────────────────
                        Said BEFORE the click, not after a round trip to Meta. The
                        provider's refusal ("imageUrl or video is required") was correct
                        and cost nothing, but the owner had to spend a launch to learn it,
                        and the message didn't say where to fix it. This does. */}
                    {mediaBlocked && !launched && (
                      <div className="mx-5 mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          <ImageIcon className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium">Can't launch yet, your ads have no picture</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5">{mediaBlocked}</p>
                          </div>
                          <Button size="sm" variant="outline" className="shrink-0 h-8 bg-background"
                            onClick={() => openEditAndPickImage(s)}>
                            <ImagePlus className="w-3.5 h-3.5 mr-1.5" /> Add one
                          </Button>
                        </div>
                      </div>
                    )}
                    {launched && (
                      <p className="mx-5 mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11px] text-muted-foreground">
                        <span className="font-medium text-emerald-500">Created PAUSED.</span>{" "}
                        Open your {target?.platform === "google" ? "Google Ads" : "Meta Ads Manager"} account and switch it on when you're ready, that's the moment it starts spending.
                        {(s as any).externalCampaignId && <span className="block mt-0.5 font-mono opacity-60">Campaign {(s as any).externalCampaignId}</span>}
                      </p>
                    )}

                    {/* actions */}
                    <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-border bg-secondary/20">
                      {/* Launch is the money button, so it only appears on an APPROVED plan
                          (or a failed one, to retry) and never on a campaign that already
                          exists, relaunching would create a SECOND paid campaign. */}
                      {target && canLaunchPlan(ls) && !launched && (
                        target.blocked ? (
                          <span title={target.blocked} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground border border-dashed border-border rounded-md px-2.5 py-1.5">
                            <Info className="w-3.5 h-3.5" /> Auto-launch unavailable
                          </span>
                        ) : (
                          <div className="relative">
                            {launching && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
                            {/* Disabled, not hidden, when the ads have no picture. A button
                                that vanishes teaches nothing; one that is greyed out with
                                the reason on it, next to "Add one" above, does. */}
                            <Button size="sm" className="relative" disabled={launching || !!mediaBlocked}
                              title={mediaBlocked ?? undefined}
                              onClick={() => launch.mutate({ id: s.id, platform: target.platform })}>
                              {launching
                                ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Launching…</>
                                : <><Rocket className="w-4 h-4 mr-1.5" /> {ls === "failed" ? "Retry launch" : `Launch to ${target.platform === "google" ? "Google" : "Meta"}`}</>}
                            </Button>
                          </div>
                        )
                      )}
                      {/* Prove it works with zero spend: Meta validates the whole ad and
                          creates nothing. The answer to "how do I confirm this before I
                          have a funded account?". Meta only, and only while it can launch. */}
                      {target && !target.blocked && target.platform === "meta" && !mediaBlocked && canLaunchPlan(ls) && !launched && (
                        <Button size="sm" variant="ghost" disabled={preflightId === s.id}
                          onClick={() => { setPreflightId(s.id); preflight.mutate({ id: s.id, platform: "meta" }); }}>
                          {preflightId === s.id
                            ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Checking…</>
                            : <><CheckCircle2 className="w-4 h-4 mr-1.5" /> Test with Meta</>}
                        </Button>
                      )}
                      {/* ── Approve, then launch ────────────────────────────────
                          The old wording was "Approve & get checklist", and approving
                          opened the checklist dialog on the spot, so the paste-into-Ads-
                          Manager path read as the mandatory next step and the automated one
                          looked like an afterthought hiding behind it. The gate itself
                          stays exactly as it was (only an APPROVED plan can launch, see
                          the comment above the Launch button); only the signposting moved.
                          The checklist is still one click away, and is still what opens
                          automatically when auto-launch ISN'T available, because then it
                          genuinely IS the way to run this campaign. */}
                      {approved || launched || ls === "failed" ? (
                        <Button size="sm" variant={autoLaunchable ? "ghost" : "outline"} onClick={() => viewHandoff(s)}>
                          <ClipboardList className="w-4 h-4 mr-1.5" /> {autoLaunchable ? "Or launch it by hand" : "Launch checklist"}
                        </Button>
                      ) : (
                        <div className="relative">
                          {busy(approve) && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
                          <Button size="sm" className="relative" disabled={busy(approve)} onClick={() => approve.mutate({ id: s.id })}>
                            {busy(approve)
                              ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Preparing…</>
                              : <><CheckCircle2 className="w-4 h-4 mr-1.5" /> {autoLaunchable ? "Approve to launch" : "Approve & get checklist"}</>}
                          </Button>
                        </div>
                      )}
                      <Button size="sm" variant="outline" onClick={() => openEdit(s)}><Pencil className="w-4 h-4 mr-1.5" /> Edit</Button>
                      <Button size="sm" variant="outline" disabled={busy(regenerate)} onClick={() => { setRefineId(s.id); setInstruction(""); }}>
                        {busy(regenerate) ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Regenerating…</> : <><RefreshCw className="w-4 h-4 mr-1.5" /> Regenerate</>}
                      </Button>
                      <div className="ml-auto flex items-center gap-3">
                        {s.micrositeId
                          ? <button onClick={() => navigate("/microsites")} className="text-xs text-primary hover:underline inline-flex items-center gap-1"><Newspaper className="w-3.5 h-3.5" /> Landing page</button>
                          : <button disabled={createMagnet.isPending} onClick={() => createMagnet.mutate({ id: s.id })} className="text-xs text-muted-foreground hover:text-primary inline-flex items-center gap-1 disabled:opacity-50"><Newspaper className="w-3.5 h-3.5" /> {createMagnet.isPending ? "Creating…" : "Add landing page"}</button>}
                      </div>
                    </div>
                    <p className="px-5 pb-3 text-[11px] text-muted-foreground">Runs on your own ad account, Google/Meta bill you directly. Cram never touches your card.</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Edit ──────────────────────────────────────────────────────── */}
      <Dialog open={!!editId} onOpenChange={(o) => { if (!o) { setEditId(null); setEf(null); setJustCreated(false); } }}>
        {/* ── Two-pane editor ────────────────────────────────────────────────
            This used to be one narrow column: the cost summary sat on top of the
            controls, so the two competed for the same vertical space. In a 650px-tall
            browser that left a ~316px scroll window holding ~644px of Budget content -
            more than half the panel below the fold, which is what made it feel cramped
            and hard to follow.

            Now the money is a PERMANENT left rail and the right pane holds nothing but
            the controls. The rail is context, not a control: it's the number you're
            deciding about, so it must not scroll away behind the very slider that
            changes it. Every figure in it is derived from form state, so it moves live
            as you drag. Below `md` the two stack, rail first.

            The `sm:` prefix on the width is REQUIRED. DialogContent's own base class
            ends in `sm:max-w-lg`, and tailwind-merge keeps a bare `max-w-*` alongside
            it (different variant = different merge group), so the responsive rule wins
            at every width ≥640px, a bare `max-w-5xl` silently renders at 512px.

            The width is `min(64rem, calc(100vw-2rem))` rather than a plain `sm:max-w-5xl`
            because that `sm:` rule also OVERRIDES the base `max-w-[calc(100%-2rem)]`, so
            at a viewport of exactly 1024px the dialog filled the screen edge to edge with
            no gutter. The min() keeps the gutter at every width.

            Height is `h-[90vh]`, not `max-h`: a fixed box keeps the rail, the tab bar
            and the footer from reflowing as you switch tabs or drag a slider. */}
        <DialogContent className="sm:max-w-[min(64rem,calc(100vw-2rem))] h-[90vh] flex flex-col overflow-hidden gap-0">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              {justCreated
                ? <><Sparkles className="w-4 h-4 text-primary" /> Your campaign is ready, now take control</>
                : <><Pencil className="w-4 h-4 text-primary" /> Edit campaign</>}
            </DialogTitle>
          </DialogHeader>
          {justCreated && (
            <div className="shrink-0 mt-3 flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              <CheckCircle2 className="w-3.5 h-3.5 mt-px shrink-0 text-primary" />
              <span>
                Your crew drafted the whole plan. <span className="text-foreground font-medium">Set the budget, duration and radius</span>, tweak the audience and the ads, then save and approve it. Nothing spends until you say so.
              </span>
            </div>
          )}
          {ef && efBudget && efAge && (
              <Tabs value={editTab} onValueChange={setEditTab} className="flex flex-col flex-1 min-h-0 mt-3">
                {/* The two panes. Side by side from `md`; stacked below it, rail first. */}
                <div className="flex-1 min-h-0 flex flex-col md:flex-row md:gap-5">

                  {/* ── Left rail, what it costs, and who it reaches ─────────────
                      Permanent, and scrolls on its own. Every figure is derived from
                      form state on each render, so dragging a slider in the right pane
                      moves these numbers live. (That's also what fixed the older bug
                      where the recap was a frozen string the LLM wrote once at
                      generation time, so budget/radius edits looked like they did
                      nothing.) */}
                  {/* The stacked case needs its OWN height cap. `shrink-0` alone let the
                      rail take its full natural height below `md`, which starved the
                      control pane next to it: `flex-1 min-h-0` resolved to 0, so the
                      entire Budget/Audience/Ads column (2654px of it) became unreachable
                      on a phone. Capped to 38% here, released at `md` where the panes
                      sit side by side and height is no longer shared. */}
                  <aside className="shrink-0 max-h-[38%] overflow-y-auto md:max-h-none md:w-64 lg:w-72 md:h-full md:overflow-y-auto md:border-r md:border-border md:pr-5 mb-3 md:mb-0 space-y-3">

                    {/* What this actually costs, the combined figure, its split, and
                        the ceiling. "Daily × days" alone understates a Google day by 2×. */}
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
                      <div className="text-center">
                        <div className="text-[11px] text-muted-foreground uppercase tracking-wide">Expected total spend</div>
                        <div className="text-3xl font-bold text-primary tabular-nums mt-0.5">{moneyPrefix(efCur)}<SlidingNumber value={efBudget.spend.expected} /></div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {money(ef.budgetDaily, efCur)}/day <strong className="text-foreground">combined</strong> × {ef.durationDays} days
                        </div>
                      </div>

                      <div className="rounded-lg border border-border bg-background/60 p-2.5">
                        <div className="text-[11px] text-muted-foreground mb-1.5">
                          Your {money(ef.budgetDaily, efCur)}/day is <strong className="text-foreground">split</strong> across the platforms, not spent on each
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {efBudget.platforms.length ? efBudget.platforms.map((p) => (
                            <span key={p} className="inline-flex items-center gap-1.5 rounded-full bg-secondary border border-border px-2.5 py-1 text-[11px] tabular-nums">
                              {p === "meta" ? <Facebook className="w-3 h-3 text-sky-400" /> : <Chrome className="w-3 h-3 text-emerald-400" />}
                              {PLATFORM_LABEL[p]} {money(efBudget.split[p], efCur)}/day
                            </span>
                          )) : <span className="text-[11px] text-muted-foreground">This plan has no platform set, regenerate it to pick one.</span>}
                        </div>
                      </div>

                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Could reach <strong className="text-foreground tabular-nums">{money(efBudget.spend.max, efCur)}</strong>
                        {efBudget.spend.monthlyCap != null ? (
                          <>, Google can spend up to <strong className="text-foreground">2×</strong> your daily budget on a busy day, balancing out over the month (never more than <span className="tabular-nums">{money(efBudget.spend.monthlyCap, efCur)}</span>/month). Meta paces to the daily figure.</>
                        ) : <>, Meta paces to the daily figure, so this is the ceiling.</>}
                      </p>
                      <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 mt-px shrink-0" />
                        <span>
                          {efBudget.platforms.map((p) => PLATFORM_LABEL[p]).join(" and ") || "The ad platform"}{" "}
                          {efBudget.platforms.length > 1 ? "charge" : "charges"} your card directly. Cram never bills you for ad spend.
                        </span>
                      </p>
                    </div>

                    {/* Who you'll reach, no longer collapsible. It only had to collapse
                        because it was stealing height from the sliders; in a rail there's
                        room for the whole sentence. */}
                    <div className="rounded-xl border border-primary/25 bg-primary/[0.04] px-3 py-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                        <Users className="w-3.5 h-3.5 text-primary" /> Who you'll reach
                      </div>
                      <p className="text-sm leading-relaxed mt-1.5">{efSummary}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        <SummaryPill icon={MapPin}>{ef.radiusMiles} mi</SummaryPill>
                        <SummaryPill icon={CalendarDays}>{ef.durationDays} days</SummaryPill>
                      </div>
                    </div>
                  </aside>

                  {/* ── Right pane, the controls, and nothing else ──────────────── */}
                  <div className="flex-1 min-h-0 flex flex-col">
                {/* Tab bar, fixed (the flex layout pins it now, no sticky needed). */}
                <TabsList className="shrink-0 w-full">
                  <TabsTrigger value="budget" className="flex-1 min-h-9">Budget</TabsTrigger>
                  <TabsTrigger value="audience" className="flex-1 min-h-9">Audience</TabsTrigger>
                  <TabsTrigger value="ads" className="flex-1 min-h-9">Ads ({efShownCreatives?.shown.length ?? ef.creatives.length})</TabsTrigger>
                </TabsList>

                {/* THE ONLY SCROLL REGION. Header, rail, tabs and footer stay put; this
                    bounded area is what moves, so you scroll a panel, not the dialog. */}
                <div className="flex-1 min-h-0 overflow-y-auto pr-1">

                {/* ── Budget ───────────────────────────────────────────────── */}
                <TabsContent value="budget" className="space-y-5 pt-4">
                  <div>
                    <Label className="text-xs">Campaign name</Label>
                    <Input value={ef.name} onChange={(e) => setEf({ ...ef, name: e.target.value })} className="mt-1" />
                  </div>

                  {/* The cost breakdown that used to sit here now lives in the left
                      rail, it's the figure you're deciding about, and it shouldn't
                      scroll away behind the slider that changes it. */}

                  {efBudget.belowMin && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-500" />
                      <span>
                        {money(ef.budgetDaily, efCur)}/day is under the {money(efBudget.minTotal, efCur)}/day these platforms need once it's split, the ads won't deliver.
                        {efCtx?.accountMinimum != null && <> That floor is your own ad account's published minimum, not our estimate.</>}{" "}
                        <button onClick={() => setEf({ ...ef, budgetDaily: efBudget.sliderMin })} className="underline font-medium hover:text-foreground">Raise to {money(efBudget.sliderMin, efCur)}</button>
                      </span>
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-xs mb-2">
                      <Label>Daily budget <span className="text-muted-foreground font-normal">, across all platforms</span></Label>
                      <span className="font-semibold tabular-nums">{money(ef.budgetDaily, efCur)}</span>
                    </div>
                    {/* Bounds are DERIVED, not fixed at 500: once a plan is converted to
                        ₹2,406/day a 500-max slider clamps silently, and the first drag
                        would cut the budget by 80% while the label still read ₹2,406. */}
                    <Slider min={efBudget.sliderMin} max={efBudget.sliderMax} step={efBudget.sliderStep}
                      value={[Math.min(Math.max(ef.budgetDaily, efBudget.sliderMin), efBudget.sliderMax)]}
                      onValueChange={([v]) => setEf({ ...ef, budgetDaily: v })} />
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {efBudget.presets.map((v) => (
                        <Chip key={v} on={ef.budgetDaily === v} onClick={() => setEf({ ...ef, budgetDaily: v })}>{money(v, efCur)}/day</Chip>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-2"><Label>Duration</Label><span className="font-semibold tabular-nums">{ef.durationDays} days</span></div>
                    <Slider min={1} max={90} step={1} value={[ef.durationDays]} onValueChange={([v]) => setEf({ ...ef, durationDays: v })} />
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {DURATION_PRESETS.map((d) => (
                        <Chip key={d} on={ef.durationDays === d} onClick={() => setEf({ ...ef, durationDays: d })}>{d} days</Chip>
                      ))}
                    </div>
                  </div>

                  <RadiusField value={ef.radiusMiles} onChange={(radiusMiles) => setEf({ ...ef, radiusMiles })} />
                </TabsContent>

                {/* ── Audience ─────────────────────────────────────────────── */}
                <TabsContent value="audience" className="space-y-5 pt-4">
                  {/* Brackets, not free text. Google accepts ONLY these buckets, and the
                      old text box silently widened anything it couldn't parse to 18–65. */}
                  <div>
                    <Label className="text-xs mb-1.5 block">Age <span className="text-muted-foreground font-normal">, tap the groups you want</span></Label>
                    <div className="flex flex-wrap gap-1.5">
                      {GOOGLE_AGE_BRACKETS.map((b) => (
                        <Chip key={b} on={/* parse-only: membership in a typed list of ids, keys or enum values */ ef.ageBrackets.includes(b)} onClick={() => toggleBracket(b)}>{b}</Chip>
                      ))}
                      <Chip on={ef.ageBrackets.length === 0} onClick={() => setEf({ ...ef, ageBrackets: [] })}>All adults</Chip>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-2">
                      Google only accepts these fixed groups; Meta takes a range. Your crew will send{" "}
                      <strong className="text-foreground">Meta {efAge.meta}</strong> · <strong className="text-foreground">Google {efAge.google}</strong>.
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs mb-1.5 block">Gender</Label>
                    <div className="flex gap-1.5">
                      {GENDERS.map((g) => (
                        <Chip key={g.key} on={ef.gender === g.key} onClick={() => setEf({ ...ef, gender: g.key })} className="flex-1">{g.label}</Chip>
                      ))}
                    </div>
                  </div>

                  {/* Radius is targeting, it belongs here too, not only on Budget. */}
                  <RadiusField value={ef.radiusMiles} onChange={(radiusMiles) => setEf({ ...ef, radiusMiles })} />

                  <div>
                    <Label className="text-xs mb-1 block">Interests <span className="text-muted-foreground font-normal">, Meta targeting</span></Label>
                    <TagInput tags={ef.interests} onChange={(interests) => setEf({ ...ef, interests })} placeholder="Type an interest, press Enter" />
                  </div>
                  <div>
                    <Label className="text-xs mb-1 block">Keywords <span className="text-muted-foreground font-normal">, Google Search</span></Label>
                    <TagInput tags={ef.keywords} onChange={(keywords) => setEf({ ...ef, keywords })} placeholder="Type a keyword, press Enter" />
                  </div>

                  {/* The owner's own words. Kept, but no longer pretending to be a
                      summary of settings it can't see. */}
                  <div>
                    <Label className="text-xs">Anything else? <span className="text-muted-foreground font-normal">, optional</span></Label>
                    <Textarea value={ef.customNote} onChange={(e) => setEf({ ...ef, customNote: e.target.value })}
                      placeholder="e.g. we're next to the hospital car park, worth mentioning" className="min-h-[60px] mt-1" />
                    <p className="text-[11px] text-muted-foreground mt-1">Goes into your launch checklist as a note. The targeting itself comes from the settings above.</p>
                  </div>
                </TabsContent>

                {/* ── Ads, edit on the left, live preview on the right ─────── */}
                <TabsContent value="ads" className="space-y-4 pt-4">
                  {/* Regenerate the COPY, in place. Explicitly about headlines/body, not
                      budget or targeting, which are their own tabs, so the owner doesn't
                      reach for this expecting a cheaper plan. The server keeps any pictures
                      they've already chosen (`carryCreativeMedia`). */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/20 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      Your crew wrote this copy. Edit any field below, or have it rewrite every headline and body, same goal, your pictures kept.
                    </p>
                    <div className="relative shrink-0">
                      {regenerateCopy.isPending && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
                      <Button size="sm" variant="outline" className="relative h-8 bg-background"
                        disabled={regenerateCopy.isPending}
                        title="Rewrites the headlines and body text for every ad, same goal and focus. Budget, targeting and any pictures you've chosen are left as they are."
                        onClick={() => editId != null && regenerateCopy.mutate({ id: editId })}>
                        {regenerateCopy.isPending
                          ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Rewriting…</>
                          : <><RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Regenerate copy</>}
                      </Button>
                    </div>
                  </div>
                  {/* Blockers and advisories share a panel but not a voice. Google's
                      limits stop a launch; Meta's are where the feed cuts copy off, and
                      the ad runs regardless. Painting both the same red made a working
                      plan look broken, it fired on 3 of 4 real creatives, all Meta. */}
                  {efIssues.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1.5 min-w-0">
                          {efIssues.map((w) => (
                            <div key={w.id} className="flex items-start gap-2">
                              {w.severity === "blocker"
                                ? <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-500" />
                                : <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-muted-foreground" />}
                              <span className={w.severity === "blocker" ? "" : "text-muted-foreground"}>{w.message}</span>
                            </div>
                          ))}
                        </div>
                        <Button size="sm" variant="outline" onClick={fixAll} className="shrink-0 h-8 bg-background">
                          <Sparkle className="w-3.5 h-3.5 mr-1.5" /> Fix it all
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Only the connected-platform creatives are editable here, but each keeps
                      its ORIGINAL index, so `set`/remove still target the right ad in the
                      full stored array. */}
                  {(efShownCreatives?.shown ?? []).map(({ c, i }) => {
                    const set = (patch: Partial<Creative>) => setEf({ ...ef, creatives: ef.creatives.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                    const lim = (f: "headline" | "primaryText" | "description") => fieldLimit(c.platform, f);
                    const bad = (f: "headline" | "primaryText" | "description") => (overBy(c[f], lim(f)) > 0 ? "border-destructive focus-visible:ring-destructive" : "");
                    return (
                      <div key={i} className="rounded-xl border border-border p-3">
                        <div className="flex items-center justify-between mb-2.5">
                          <select value={c.platform ?? "meta_feed"} onChange={(e) => set({ platform: e.target.value })}
                            className="h-9 rounded-md border border-border bg-background px-2 text-xs">
                            {Object.entries({ google_search: "Google Search", meta_feed: "Facebook Feed", instagram_feed: "Instagram Feed", instagram_stories: "Instagram Story" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                          <button onClick={() => setEf({ ...ef, creatives: ef.creatives.filter((_, j) => j !== i) })}
                            title="Remove this ad" className="p-2 -m-1 text-muted-foreground/60 hover:text-destructive"><Trash2 className="w-4 h-4" /></button>
                        </div>
                        <div className="grid md:grid-cols-2 gap-3">
                          {/* Counters run against THIS creative's platform, Google cuts a
                              headline at 30, Meta at 40, and the console rejects the rest. */}
                          <div className="space-y-2.5">
                            {(["headline", "primaryText", "description"] as const).map((f) => (
                              <div key={f}>
                                <div className="flex items-center justify-between mb-1">
                                  <Label className="text-[11px]">{fieldLabel(c.platform, f)}</Label>
                                  <CharCount value={c[f]} limit={lim(f)} />
                                </div>
                                {f === "primaryText" ? (
                                  <Textarea value={c.primaryText ?? ""} className={`min-h-[70px] ${bad(f)}`} onChange={(e) => set({ primaryText: e.target.value })} />
                                ) : (
                                  <Input value={c[f] ?? ""} className={bad(f)} onChange={(e) => set({ [f]: e.target.value } as Partial<Creative>)} />
                                )}
                              </div>
                            ))}
                          </div>
                          <div>
                            <div className="text-[10px] text-muted-foreground mb-1">Live preview</div>
                            <AdPreview creative={c} bizName={bizName} website={website} />
                            <ShortenedNote creative={c} />
                            {/* The picture. Sits under the preview it changes, because the
                                whole point of the three sources is that you SEE which one
                                you picked, and because an ad without one can't launch:
                                Meta answers "imageUrl or video is required". */}
                            <div className="mt-2 flex items-center gap-2">
                              <Button size="sm" variant={hasCreativeMedia(c as any) ? "outline" : "default"}
                                className="flex-1" onClick={() => setMediaFor(i)}>
                                {hasCreativeMedia(c as any)
                                  ? <><ImageIcon className="w-3.5 h-3.5 mr-1.5" /> Change picture</>
                                  : <><ImagePlus className="w-3.5 h-3.5 mr-1.5" /> Add a picture</>}
                              </Button>
                            </div>
                            {!hasCreativeMedia(c as any) && surfaceRequiresMedia(c.platform) && (
                              <p className="mt-1.5 text-[11px] text-amber-500 flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />
                                <span>Facebook and Instagram won't run this ad without an image.</span>
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {efShownCreatives && <ConnectToRunNote platforms={efShownCreatives.hiddenPlatforms} />}
                  <Button size="sm" variant="outline" className="w-full"
                    onClick={() => setEf({ ...ef, creatives: [...ef.creatives, { platform: "meta_feed", headline: "", primaryText: "", description: "" }] })}>
                    <Plus className="w-4 h-4 mr-1.5" /> Add another ad
                  </Button>
                </TabsContent>
                    </div>{/* /scroll region */}
                  </div>{/* /right pane */}
                </div>{/* /two panes */}
              </Tabs>
          )}
          {/* Footer, fixed. Back/Next step through Budget → Audience → Ads like a
              carousel, so you page instead of scrolling; Save is always available. */}
          {/* Wraps, rather than overflowing. All five controls in one rigid row came to
              more than 375px, which pushed Save clean outside the dialog on a phone -
              `flex-wrap` drops Cancel/Save to a second line instead, and `ml-auto` keeps
              them right-aligned on whichever line they land. */}
          <div className="shrink-0 flex flex-wrap items-center gap-2 pt-3 mt-1 border-t border-border">
            <Button variant="outline" size="sm" disabled={editStep <= 0}
              onClick={() => setEditTab(EDIT_TABS[Math.max(0, editStep - 1)])}>
              <ChevronDown className="w-4 h-4 mr-1 rotate-90" /> Back
            </Button>
            <span className="text-[11px] text-muted-foreground tabular-nums">{editStep + 1} / {EDIT_TABS.length}</span>
            <Button variant="outline" size="sm" disabled={editStep >= EDIT_TABS.length - 1}
              onClick={() => setEditTab(EDIT_TABS[Math.min(EDIT_TABS.length - 1, editStep + 1)])}>
              Next <ChevronDown className="w-4 h-4 ml-1 -rotate-90" />
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setEditId(null); setEf(null); }}>Cancel</Button>
              <Button size="sm" onClick={saveEdit} disabled={update.isPending}>
                {update.isPending ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null} Save changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Pick a picture for one ad ─────────────────────────────────── */}
      <MediaPickerDialog
        index={mediaFor}
        onOpenChange={(o) => { if (!o) setMediaFor(null); }}
        options={mediaOptions.data as MediaOptions | undefined}
        loading={mediaOptions.isLoading}
        surface={mediaFor != null ? ef?.creatives[mediaFor]?.platform : undefined}
        current={mediaFor != null ? ef?.creatives[mediaFor] ?? null : null}
        totalAds={ef?.creatives.length ?? 0}
        onPick={(patch, applyAll) => {
          if (mediaFor == null) return;
          if (applyAll) { setAllCreatives(patch); toast.success(`Applied to all ${ef?.creatives.length ?? 0} ads`); }
          else setCreative(mediaFor, patch);
          setMediaFor(null);
        }}
        onClear={() => { if (mediaFor != null) setCreative(mediaFor, { imageUrl: undefined, videoUrl: undefined }); }}
        onGenerate={generateForCreative}
        generating={genCreativeImage.isPending}
        onUpload={uploadBrandImage}
      />

      {/* ── Regenerate ────────────────────────────────────────────────── */}
      <Dialog open={!!refineId} onOpenChange={(o) => { if (!o) { setRefineId(null); setInstruction(""); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Wand2 className="w-4 h-4 text-primary" /> Regenerate</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">Tell your crew what to change, or leave it blank for a completely fresh take.</p>
          <div className="flex flex-wrap gap-1.5">
            {["Make it cheaper", "Target families", "Focus on Instagram", "Punchier headlines", "Go wider", "More premium"].map((p) => (
              <button key={p} onClick={() => setInstruction(p)}
                className={`text-[11px] rounded-full border px-2.5 py-1 transition ${instruction === p ? "border-primary bg-primary/10 text-primary" : "border-dashed border-border text-muted-foreground hover:text-foreground hover:border-primary/50"}`}>{p}</button>
            ))}
          </div>
          <Textarea autoFocus value={instruction} onChange={(e) => setInstruction(e.target.value)}
            placeholder="e.g. make it cheaper and focus on Instagram" className="min-h-[80px]" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setRefineId(null); setInstruction(""); }}>Cancel</Button>
            <div className="relative">
              {regenerate.isPending && <GlowEffect intensity="strong" duration={2.6} className="rounded-md text-primary" />}
              <Button className="relative" disabled={regenerate.isPending} onClick={() => refineId && regenerate.mutate({ id: refineId, instruction: instruction.trim() || undefined })}>
                {regenerate.isPending ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Regenerating…</> : <><RefreshCw className="w-4 h-4 mr-1.5" /> Regenerate</>}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Launch checklist ──────────────────────────────────────────── */}
      <Dialog open={!!handoff} onOpenChange={(o) => { if (!o) setHandoff(null); }}>
        {/* One scrollbar on the dialog, not a nested pane per card, at 375px a nested
            scroller is the difference between "long page" and "trapped". */}
        <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardList className="w-4 h-4 text-primary" /> Launch checklist, {handoff?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Create it <span className="text-foreground">paused</span>, check targeting + budget, then turn it on.
          </p>
          {handoff && <HandoffView strategyId={handoff.id} plan={handoff.plan} text={handoff.text} />}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setHandoff(null)}>Close</Button>
            <Button onClick={() => { if (handoff) { navigator.clipboard.writeText(handoff.text); toast.success("Checklist copied"); } }}>
              <Copy className="w-4 h-4 mr-1.5" /> Copy checklist
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
