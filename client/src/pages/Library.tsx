/**
 * The Content Library, Cleo's workroom shelf (Brain B2).
 * Every photo/video the business uploads, captioned + tagged by the crew so it can
 * be USED: social posts pull real footage from here instead of generating stock.
 */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { Image as ImageIcon, Loader2, Pencil, Trash2, Upload, Video } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { notAddedWhy, overLimitWhy } from "@shared/fileSize";

/** How many files this page takes in one go. */
const AT_A_TIME = 6;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      // parse-only: the comma of a data URL
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function LibraryPage() {
  const utils = trpc.useUtils();
  const assets = trpc.library.list.useQuery(undefined, { refetchInterval: 15000 });
  const upload = trpc.library.upload.useMutation({
    onSuccess: () => { utils.library.list.invalidate(); toast.success("Added. Your crew is cataloguing it now"); },
    // A refusal is said by the picker below, with the file's name, in a message that stays (Bug 283).
  });
  const annotate = trpc.library.annotate.useMutation({
    onSuccess: () => { utils.library.list.invalidate(); toast.success("Saved"); },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.library.remove.useMutation({
    onSuccess: () => { utils.library.list.invalidate(); toast.success("Removed"); },
    onError: (e) => toast.error(e.message),
  });

  const fileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<{ id: number; caption: string } | null>(null);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    // Six at a time here. The ones past the sixth were dropped without a word (Bug 283): they are named.
    const refused: string[] = files.slice(AT_A_TIME).map((f) => `${f.name} (only ${AT_A_TIME} at a time here: add it again)`);
    for (const f of files.slice(0, AT_A_TIME)) {
      // The server's own limits, said before the upload: a picture 8 MB, a video 50 MB.
      const capMb = f.type.startsWith("video/") ? 50 : 8;
      if (f.size > capMb * 1024 * 1024) { refused.push(`${f.name} (${overLimitWhy(f.size, capMb, f.type.startsWith("video/") ? "a video" : "a picture")})`); continue; }
      try {
        const contentBase64 = await fileToBase64(f);
        await upload.mutateAsync({ fileName: f.name, mimeType: f.type || "image/jpeg", contentBase64 });
      } catch (err) {
        refused.push(`${f.name} (${notAddedWhy(err)})`);
      }
    }
    // One message that stays until he closes it, naming every file and why.
    if (refused.length) {
      const named = refused.slice(0, 10).join("; ");
      const more = refused.length > 10 ? `; and ${(refused.length - 10).toLocaleString("en-US")} more` : "";
      toast.error(`${refused.length === 1 ? "One file was" : `${refused.length.toLocaleString("en-US")} files were`} not added: ${named}${more}`, { duration: Infinity, closeButton: true });
    }
  };

  const rows = assets.data ?? [];

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-5xl px-2 py-6">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Content Library</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Your real photos and videos. Cleo captions each one and uses them in your posts, your footage, not stock.
            </p>
          </div>
          <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={onPick} />
          <Button onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
            {upload.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Uploading…</> : <><Upload className="mr-2 h-4 w-4" /> Add media</>}
          </Button>
        </div>

        {assets.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : rows.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
              <ImageIcon className="h-8 w-8 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground max-w-sm">
                Nothing here yet. Add photos of your space, your work, your people, the crew can only use what it has.
              </p>
              <Button variant="outline" onClick={() => fileRef.current?.click()}>Upload your first photos</Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {rows.map(a => (
              <div key={a.id} className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
                <div className="relative aspect-square bg-muted/40">
                  {a.kind === "photo"
                    ? <img src={a.url} alt={a.caption ?? ""} className="h-full w-full object-cover" loading="lazy" />
                    : <video src={a.url} className="h-full w-full object-cover" muted playsInline />}
                  {a.kind === "video" && (
                    <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Video className="h-3 w-3" /> VIDEO
                    </span>
                  )}
                  {a.status === "pending" && (
                    <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Loader2 className="h-3 w-3 animate-spin" /> Cataloguing…
                    </span>
                  )}
                  {a.status === "failed" && (
                    <span className="absolute bottom-2 left-2 rounded-full bg-amber-500/80 px-2 py-0.5 text-[10px] font-semibold text-black">
                      Needs a caption
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  {editing?.id === a.id ? (
                    <div className="space-y-2">
                      <Input
                        value={editing.caption}
                        autoFocus
                        onChange={(e) => setEditing({ id: a.id, caption: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") { annotate.mutate({ assetId: a.id, caption: editing.caption }); setEditing(null); } }}
                      />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => { annotate.mutate({ assetId: a.id, caption: editing.caption }); setEditing(null); }}>Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                      </div>
                    </div>
                  ) : (
                    <p className="line-clamp-2 min-h-[2.2rem] text-xs text-muted-foreground">
                      {a.caption || (a.status === "pending" ? "The crew is looking at this one…" : "No caption yet, add one so the crew can use it.")}
                    </p>
                  )}
                  {Array.isArray(a.tags) && (a.tags as string[]).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {(a.tags as string[]).map(t => (
                        <span key={t} className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{t}</span>
                      ))}
                    </div>
                  )}
                  <div className="mt-auto flex justify-end gap-1">
                    <button
                      className="rounded p-1 text-muted-foreground/60 hover:text-foreground"
                      title="Edit caption"
                      onClick={() => setEditing({ id: a.id, caption: a.caption ?? "" })}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      className="rounded p-1 text-muted-foreground/60 hover:text-destructive"
                      title="Remove"
                      onClick={() => remove.mutate({ assetId: a.id })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
