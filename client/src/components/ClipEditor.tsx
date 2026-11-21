/**
 * ClipEditor, pick a start/end on a brand video and cut a short clip out of it.
 *
 * The trim itself runs server-side (`media.clip` → ffmpeg stream copy). This is
 * just the in/out picker: a <video>, a two-thumb range, and a preview.
 *
 * `onClipped` hands the new URL back to Settings, which appends it to the brand kit
 * AND persists it immediately. Media is deliberately not left staged behind "Save
 * Profile": the server-side checks that matter, Trim's own ownership check, the
 * microsite hero, social images, all read the SAVED list, so a staged-only clip is
 * invisible to every one of them. Uploading a video and then being told "that video
 * isn't in your Brand Kit" when trimming it was exactly this bug.
 */
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { trpc } from "@/lib/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import { Loader2, Play, Scissors } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

// `media: mediaRouter` is registered in the appRouter, so `trpc.media.*` is fully
// typed end to end. Derive the config shape from the router's own output rather than
// re-declaring it here, the limits then can't drift from what the server enforces.
export type MediaConfig = inferRouterOutputs<AppRouter>["media"]["config"];
const mediaApi = () => trpc.media;

/**
 * Is clipping switched on for this environment? Settings uses this to decide
 * whether to show a Trim affordance at all, rather than letting owners click
 * into a "that feature is off" error.
 *
 * `retry: false` because until `media: mediaRouter` is registered server-side
 * this path 404s, the tRPC client proxy resolves it fine, the request just
 * fails, and we degrade to "no Trim button" instead of retry-storming on every
 * Settings load. It stays sensible after registration too: a failed feature-flag
 * lookup should fail closed, not hammer.
 */
export function useClipConfig(enabled: boolean) {
  return mediaApi().config.useQuery(undefined, { enabled, retry: false });
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Client-side mirror of `isVideo` in server/media.ts. The server module can't be
 * imported here (it pulls in node:child_process), so this is the ONE client
 * definition, import it instead of re-inlining the regex. Keep it in sync with
 * VIDEO_EXT_RE server-side.
 */
// parse-only: video file extensions
export const isVideoUrl = (u: string): boolean => /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(u);

/** "1:23.4", clip lengths are short, so tenths matter to the owner. */
function fmt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00.0";
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

const STEP = 0.1;

type Props = {
  /** The brand video to trim. Null closes/blanks the dialog. */
  sourceUrl: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Receives the stored clip URL. The caller is responsible for staging + saving it. */
  onClipped: (url: string) => void;
  config?: MediaConfig;
};

export default function ClipEditor({ sourceUrl, open, onOpenChange, onClipped, config }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const clip = mediaApi().clip.useMutation();

  const minLen = config?.minClipSeconds ?? 0.5;
  const maxLen = config?.maxClipSeconds ?? 120;

  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Set while "Play selection" is running, so the timeupdate handler knows to
  // stop at the out-point instead of letting the whole video run on.
  const stopAtRef = useRef<number | null>(null);

  // Reset every time a different video is opened.
  useEffect(() => {
    if (!open) return;
    setDuration(0);
    setRange([0, 0]);
    setLoadError(null);
    stopAtRef.current = null;
  }, [open, sourceUrl]);

  const onLoadedMetadata = () => {
    const d = videoRef.current?.duration ?? 0;
    if (!Number.isFinite(d) || d <= 0) {
      // Some containers report Infinity until fully buffered. Nothing sensible
      // to trim against, so say so rather than sending garbage to the server.
      setLoadError("Couldn't read this video's length. Try re-uploading it as MP4.");
      return;
    }
    setDuration(d);
    setRange([0, Math.min(d, maxLen)]);
  };

  const [start, end] = range;
  const selected = Math.max(0, end - start);
  const tooLong = selected > maxLen;
  const tooShort = selected < minLen;
  const canClip = !!sourceUrl && !loadError && duration > 0 && !tooLong && !tooShort && !clip.isPending;

  // Keep the preview frame on the in-point as the owner drags.
  const seekTo = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    stopAtRef.current = null;
    v.pause();
    try {
      v.currentTime = Math.min(Math.max(t, 0), Math.max(duration - 0.05, 0));
    } catch {
      /* seeking before metadata is ready, harmless */
    }
  };

  const playSelection = () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      v.currentTime = start;
    } catch {
      /* ignore */
    }
    stopAtRef.current = end;
    void v.play().catch((e) => console.error("[clip editor] the selection could not play", e));
  };

  const onTimeUpdate = () => {
    const v = videoRef.current;
    const stopAt = stopAtRef.current;
    if (!v || stopAt === null) return;
    if (v.currentTime >= stopAt) {
      v.pause();
      stopAtRef.current = null;
    }
  };

  const submit = async () => {
    if (!sourceUrl) return;
    try {
      const result = await clip.mutateAsync({ sourceUrl, startSec: start, endSec: end });
      onClipped(result.url);
      toast.success(`Clip created (${fmt(result.durationSec)}) and saved to your Brand Kit.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the clip.");
    }
  };

  const lengthNote = useMemo(() => {
    if (tooLong) return `Selection is ${fmt(selected)}, the maximum clip length is ${maxLen}s.`;
    if (tooShort && duration > 0) return `Selection is too short, clips must be at least ${minLen}s.`;
    return null;
  }, [tooLong, tooShort, selected, duration, maxLen, minLen]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-primary" /> Trim video
          </DialogTitle>
          <DialogDescription>
            Drag the handles to pick the part you want. The clip is saved as a new item in your Brand
            Kit, the original video is left untouched.
          </DialogDescription>
        </DialogHeader>

        {sourceUrl && (
          <video
            ref={videoRef}
            src={sourceUrl}
            className="w-full max-h-[45vh] rounded-lg bg-black"
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={onTimeUpdate}
            onError={() => setLoadError("Couldn't load this video.")}
          />
        )}

        {loadError ? (
          <p className="text-sm text-red-400">{loadError}</p>
        ) : (
          <div className="space-y-3">
            <Slider
              value={range}
              min={0}
              max={duration || 1}
              step={STEP}
              minStepsBetweenThumbs={Math.max(1, Math.ceil(minLen / STEP))}
              disabled={!duration}
              onValueChange={(v: number[]) => setRange([v[0] ?? 0, v[1] ?? 0])}
              onValueCommit={(v: number[]) => seekTo(v[0] ?? 0)}
              aria-label="Clip start and end"
            />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Start <span className="font-mono text-foreground">{fmt(start)}</span>
              </span>
              <span>
                Length{" "}
                <span className={`font-mono ${tooLong || tooShort ? "text-red-400" : "text-foreground"}`}>
                  {fmt(selected)}
                </span>
              </span>
              <span>
                End <span className="font-mono text-foreground">{fmt(end)}</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={playSelection} disabled={!duration}>
                <Play className="w-3.5 h-3.5 mr-1.5" /> Play selection
              </Button>
            </div>

            {lengthNote && <p className="text-xs text-red-400">{lengthNote}</p>}

            {/* Honest about the tradeoff: trimming without re-encoding is instant
                and free, but it can only cut at a keyframe. */}
            <p className="text-xs text-muted-foreground">
              Clips are cut without re-encoding, so they're instant and lossless, but the start can
              land up to a few seconds earlier than the handle, at the nearest keyframe.
            </p>
          </div>
        )}

        <DialogFooter className="sm:justify-between gap-2">
          <p className="text-xs text-muted-foreground">Saved to your Brand Kit automatically.</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={clip.isPending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!canClip}>
              {clip.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Trimming…
                </>
              ) : (
                <>
                  <Scissors className="w-4 h-4 mr-2" /> Create clip
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
