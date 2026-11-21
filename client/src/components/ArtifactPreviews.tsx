/**
 * What the crew just made, shown in the reply.
 *
 * WHY THIS EXISTS
 *
 * Every receipt used to end by giving directions: "Open the Design Studio to tweak the
 * text, colors, and QR", "Open the Social Media tab to review and approve it". The crew did
 * the work and then sent the owner to find it, past a twenty-item sidebar, into a list of
 * fifty-odd drafts, looking for the one made ten seconds ago. On the account this was built
 * against there were 54 campaign drafts and 64 social posts already waiting; the newest one
 * is genuinely hard to pick out.
 *
 * Every hop is a place to give up, and all of them come AFTER the work was already done.
 * That is what makes the product feel like it did nothing.
 *
 * So: show the thing, and let them accept it here. One sentence in, one finished thing out,
 * one tap to keep it.
 */
import { useState } from "react";
import { Check, Loader2, Pencil, ArrowRight, ImageIcon } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

export type ArtifactPreview = {
  kind: "social_post" | "design" | "microsite";
  id?: number;
  title?: string;
  text?: string;
  imageUrl?: string | null;
  imagePending?: boolean;
  url?: string;
  link?: string;
};

export default function ArtifactPreviews({
  previews,
  onOpen,
}: {
  previews: ArtifactPreview[];
  onOpen?: (link: string) => void;
}) {
  if (!previews?.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {previews.map((p, i) => (
        <PreviewCard key={`${p.kind}-${p.id ?? i}`} preview={p} onOpen={onOpen} />
      ))}
    </div>
  );
}

function PreviewCard({ preview, onOpen }: { preview: ArtifactPreview; onOpen?: (link: string) => void }) {
  const utils = trpc.useUtils();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(preview.text ?? "");
  const [done, setDone] = useState<"approved" | null>(null);

  // The image is generated after the reply lands, so the live row is the only place it
  // will ever appear. Polled briefly rather than left as a permanent placeholder.
  const posts = trpc.socialPosts.listMine.useQuery(undefined, {
    enabled: preview.kind === "social_post" && !!preview.id,
    refetchInterval: (q) => {
      const row = (q.state.data as Array<{ id: number; imageUrl?: string | null }> | undefined)
        ?.find((x) => x.id === preview.id);
      return row?.imageUrl ? false : 5000;
    },
  });
  const livePost = preview.kind === "social_post"
    ? (posts.data as Array<{ id: number; content: string; imageUrl?: string | null }> | undefined)
      ?.find((x) => x.id === preview.id)
    : undefined;

  const approve = trpc.socialPosts.approve.useMutation({
    onSuccess: () => {
      setDone("approved");
      toast.success("Approved, it's ready to publish.");
      void utils.socialPosts.listMine.invalidate();
      void utils.dashboard.getPendingActions.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const editContent = trpc.socialPosts.editContent.useMutation({
    onSuccess: () => {
      setEditing(false);
      toast.success("Updated.");
      void utils.socialPosts.listMine.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const body = livePost?.content ?? preview.text ?? "";
  const image = preview.kind === "social_post" ? livePost?.imageUrl : preview.imageUrl;
  const stillMaking = preview.kind === "social_post" && !image;

  return (
    <div className="rounded-xl border border-border bg-background/40 p-3">
      <div className="flex items-start gap-3">
        {(image || stillMaking) && (
          <div className="w-20 h-20 shrink-0 rounded-lg overflow-hidden border border-border/60 bg-muted/40 flex items-center justify-center">
            {image ? (
              <img src={image} alt={preview.title ?? "preview"} className="w-full h-full object-cover" />
            ) : (
              /* Not a spinner over nothing, it says which of the two states this is. */
              <div className="flex flex-col items-center gap-1 text-muted-foreground">
                <ImageIcon className="w-4 h-4" />
                <span className="text-[9px] leading-none">making</span>
              </div>
            )}
          </div>
        )}
        {/* A page has no image, so the page IS the thumbnail. Rendered live and scaled
            down, with pointer events off so it reads as a picture rather than a tiny
            website the owner can get lost inside. */}
        {preview.kind === "microsite" && preview.url && (
          <div className="w-20 h-20 shrink-0 rounded-lg overflow-hidden border border-border/60 bg-white relative">
            <iframe
              src={preview.url}
              title={preview.title ?? "landing page"}
              loading="lazy"
              tabIndex={-1}
              aria-hidden="true"
              className="absolute top-0 left-0 origin-top-left pointer-events-none border-0"
              style={{ width: 1024, height: 1024, transform: "scale(0.078)" }}
            />
          </div>
        )}
        {preview.kind === "design" && !image && (
          <div className="w-20 h-20 shrink-0 rounded-lg border border-border/60 bg-muted/40 flex items-center justify-center text-muted-foreground">
            <ImageIcon className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {preview.title && (
            <div className="text-[13px] font-medium text-foreground leading-snug break-words">{preview.title}</div>
          )}
          {editing ? (
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={4}
              className="mt-1.5 w-full text-xs rounded-lg border border-border bg-background p-2 outline-none focus:border-primary/60"
            />
          ) : (
            body && <p className="mt-1 text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">{body}</p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {preview.kind === "social_post" && preview.id != null && (
              editing ? (
                <>
                  <button
                    disabled={editContent.isPending || !draft.trim()}
                    onClick={() => editContent.mutate({ postId: preview.id!, content: draft.trim() })}
                    className="text-[11px] rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {editContent.isPending ? "Saving…" : "Save wording"}
                  </button>
                  <button
                    onClick={() => { setEditing(false); setDraft(body); }}
                    className="text-[11px] rounded-full border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </>
              ) : done === "approved" ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-500">
                  <Check className="w-3 h-3" /> Approved
                </span>
              ) : (
                <>
                  <button
                    disabled={approve.isPending}
                    onClick={() => approve.mutate({ postId: preview.id! })}
                    className="inline-flex items-center gap-1 text-[11px] rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {approve.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                    Use it
                  </button>
                  <button
                    onClick={() => { setDraft(body); setEditing(true); }}
                    className="inline-flex items-center gap-1 text-[11px] rounded-full border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="w-3 h-3" /> Change the wording
                  </button>
                </>
              )
            )}
            {preview.kind === "microsite" && preview.url && (
              <a
                href={preview.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] rounded-full border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
              >
                View the live page
              </a>
            )}
            {preview.link && onOpen && (
              <button
                onClick={() => onOpen(preview.link!)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                Open it <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
