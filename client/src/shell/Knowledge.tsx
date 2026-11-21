/**
 * Knowledge: what the product was GIVEN, as opposed to what it made.
 *
 * The split from Library matters and is easy to get wrong. A market export dropped in is
 * Knowledge. The survey built from it is Library. Inputs on one shelf, outputs on the
 * other, and neither screen has to explain itself.
 *
 * ## Dropping a file here and dropping it in the conversation are the same act
 *
 * The owner asked for files to be easy to reach. The answer is not a better file manager,
 * it is that there is only one gesture: a market export dropped into chat gets read and
 * lands here, and a file dropped here is available to the next thing they say. This screen
 * is where they go to CHECK what it has, not where they go to feed it.
 *
 * ## What it refuses to do
 *
 * It does not summarise a document it has not read. A file still being processed says so.
 * A caption the product generated is labelled as ours, not presented as the owner's own
 * description of their file, because a made-up caption on somebody's own document is the
 * kind of small wrongness that makes a person distrust everything around it.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { FORMS_PAGE } from "@shared/newDocument";
import { useUploader } from "./upload";
import type { PanelContent } from "./Panel";
import type { ValueRow } from "./Provenance";
import { NotRead } from "./NotRead";
import { KnowledgeFeedSection } from "./KnowledgeFeed";
import { wholeRows, type RecordShown } from "@/lib/recordWhole";

/**
 * A file's bytes, for the two procedures that take base64.
 *
 * Stripping the `data:…;base64,` prefix here rather than server-side, because both
 * `business.addDocument` and `library.upload` already expect the bare payload and a
 * client that sends the prefix fails validation with a message about the wrong thing.
 */

const when = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : "";
};

const size = (bytes: unknown): string => {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`;
};

export function Knowledge({
  onOpenPanel, onAsk,
}: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void }) {
  const utils = trpc.useUtils();
  const business = trpc.business.getMine.useQuery();
  const docs = trpc.business.listDocuments.useQuery(undefined, { enabled: !!business.data });
  const media = trpc.library.list.useQuery();

  /**
   * THE SCREEN SAID "DROP A FILE HERE" AND THERE WAS NOWHERE TO DROP ONE.
   *
   * The whole premise of this page is that handing the product a file and saying something
   * to it are the same act. It has said so in its own subtitle since it was written, under
   * a read-only list. A product that states an affordance it does not have is worse than
   * one that never claimed it: the owner tries, nothing happens, and they stop believing
   * the other sentences too.
   *
   * ONE control, routed by what the file IS rather than by which list the owner aimed at.
   * A photograph is material the crew composes with and belongs in the media library; a
   * market export or a template is reference and belongs in documents. Asking somebody to
   * know which of our two tables their file goes in is our filing problem, not theirs.
   */
  const { take, busy } = useUploader();
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  /** The photograph being looked at, if any. Captioning and removal live in there. */
  const [open, setOpen] = useState<Record<string, unknown> | null>(null);


  // A document only sent in chat is in the Library, not here, until he says to keep it (D8; the server's onKnowledgeShelf).
  const files = ((docs.data ?? []) as Array<Record<string, unknown>>).filter((f) => f.onKnowledgeShelf !== false);
  const assets = (media.data ?? []) as Array<Record<string, unknown>>;
  const biz = business.data as Record<string, unknown> | undefined;
  const about = String(biz?.knowledgeBase ?? "").trim();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <h1 className="text-[20px] font-medium tracking-tight">Knowledge</h1>
        <p className="mt-1.5 text-[13px] opacity-50">
          What it has been given. Drop a file here or into the conversation, it is the same thing.
        </p>

        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(Array.from(e.dataTransfer.files ?? []));
          }}
          onClick={() => fileRef.current?.click()}
          className={`mt-5 cursor-pointer rounded-xl border border-dashed px-4 py-5 text-center transition ${
            over ? "border-[var(--shell-line-strong)] bg-[var(--shell-hover)]" : "border-[var(--shell-line)]"
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (fileRef.current) fileRef.current.value = "";
              void take(files);
            }}
          />
          <p className="text-[13px]">
            {busy ? "Reading…" : over ? "Let go" : "Drop a file here, or click to choose one"}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed opacity-45">
            A form of yours, a market export, a price list, photos from a site visit. It works
            out which is which.
          </p>
        </div>

        {/* His reports address (plan item d): a report or flyer emailed to it from his or his team's address is added here. */}
        {typeof biz?.reportsInbox === "string" ? (
          <p className="mt-2 text-[12px] leading-relaxed opacity-60">
            Or email reports and flyers to <span className="select-all font-medium">{biz.reportsInbox}</span> from your own or your
            team's address. Each attachment is added here and read like a file you drop in.
          </p>
        ) : null}

        {/* What he told it, dated and typed, with his use of each (the owner's knowledge feed, 10-22). */}
        <KnowledgeFeedSection />

        <Section title="What it knows about the business">
          {about ? (
            <button
              onClick={() =>
                onOpenPanel({
                  title: "About the business",
                  kind: "note",
                  body: about,
                  ask: ["This is out of date, let me correct it"],
                  onAsk,
                })
              }
              className="w-full rounded-xl border border-[var(--shell-line)] p-4 text-left transition hover:border-[var(--shell-line-strong)]"
            >
              <p className="line-clamp-3 text-[13px] leading-relaxed opacity-80">{about}</p>
              <p className="mt-2 text-[12px] opacity-45">Tap to read it all</p>
            </button>
          ) : business.isError ? (
            <NotRead what="What it knows about the business" />
          ) : (
            <Empty
              line="Nothing written down about the business yet."
              hint="Tell it what you do in the conversation and it will keep it here."
            />
          )}
        </Section>

        <Section title={`Documents${files.length ? ` · ${files.length}` : ""}`}>
          {docs.isLoading ? (
            <Loading />
          ) : (business.isError || docs.isError) && !files.length ? (
            <NotRead what="Your documents" />
          ) : !files.length ? (
            <Empty
              line="No documents yet."
              hint="Your own letter of intent form, a market export, a price list. Drop one here, or send one in chat and say to keep it."
            />
          ) : (
            <div className="flex flex-col">
              {/* The files of one message together (Improvement 136): by the message id each file came with, nothing read from them. */}
              {uploadGroups(files).map((g, gi) => (
                <div key={`g-${gi}`} className={gi ? "mt-4" : ""}>
                  {g.length > 1 ? <p className="pb-1 text-[11.5px] uppercase tracking-wide opacity-45">Sent together · {when(g[0].createdAt)}</p> : null}
                  {g.map((f, i) => (
                    <FileRow key={String(f.id ?? i)} file={f} first={i === 0} onOpenPanel={onOpenPanel} onAsk={onAsk} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </Section>

        <TemplatesSection />

        <Section title={`Photos and video${assets.length ? ` · ${assets.length}` : ""}`}>
          {media.isLoading ? (
            <Loading />
          ) : media.isError && !assets.length ? (
            <NotRead what="Your photos and video" />
          ) : !assets.length ? (
            <Empty line="Nothing here yet." hint="Photos from a site visit, footage from a job." />
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {assets.map((a, i) => (
                <button
                  key={String(a.id ?? i)}
                  onClick={() => setOpen(a)}
                  className="overflow-hidden rounded-lg border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]"
                >
                  {/* The picture, where there is one. A tinted square with an icon is a
                      placeholder for a file you cannot see, and these are photographs:
                      the whole reason to open this screen is to look at them. */}
                  <div
                    className="flex h-[76px] items-center justify-center overflow-hidden"
                    style={{ background: "var(--tint-violet)" }}
                  >
                    {a.url && String(a.kind) !== "video" ? (
                      <img src={String(a.url)} alt="" className="h-full w-full object-cover" />
                    ) : a.url ? (
                      <video src={String(a.url)} className="h-full w-full object-cover" muted />
                    ) : (
                      <i
                        className={`ti ti-${String(a.kind) === "video" ? "video" : "photo"} text-[20px]`}
                        style={{ color: "var(--tint-violet-fg)" }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="truncate px-2 py-1.5 text-[12px] opacity-60" title={String(a.status) === "ready" && a.caption ? `We see: ${String(a.caption)}` : undefined}>
                    {/* Our caption is labelled as ours. A generated description presented
                        as the owner's own is a small wrongness that costs trust broadly. */}
                    {String(a.status) === "ready" && a.caption
                      ? `We see: ${String(a.caption)}`
                      : String(a.status) === "pending"
                        ? "Still reading it"
                        : "Not read"}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Section>
      </div>

      {open && <AssetView asset={open} onClose={() => setOpen(null)} onAsk={(s) => { setOpen(null); onAsk(s); }} />}
    </div>
  );
}

/**
 * One photograph, big, with the two things the old Content Library could do and this
 * screen could not: correct the caption, and get rid of it.
 *
 * ## Why the caption is editable at all
 *
 * Everything else the crew writes about a file is OURS and labelled as ours. A caption is
 * different: it is what the product will USE when it reaches for a picture, so a wrong one
 * is not a cosmetic error, it is the reason a photograph of the loading dock ends up in a
 * post about the lobby. The owner is the only one who can settle it.
 *
 * Correcting it replaces our reading with theirs, which is why the field is labelled as
 * what it is for rather than as "caption".
 */
function AssetView({ asset, onClose, onAsk }: { asset: Record<string, unknown>; onClose: () => void; onAsk: (sentence: string) => void }) {
  const utils = trpc.useUtils();
  const [caption, setCaption] = useState(String(asset.caption ?? ""));
  // Change this picture (New feature 23): his words go to the conversation, where Claude edits
  // the photo by its # and saves a new one beside it.
  const [change, setChange] = useState("");
  const [confirming, setConfirming] = useState(false);

  const annotate = trpc.library.annotate.useMutation({
    onSuccess: () => { utils.library.list.invalidate(); toast.success("Saved"); onClose(); },
    onError: (e) => toast.error(e.message),
  });
  const remove = trpc.library.remove.useMutation({
    onSuccess: () => { utils.library.list.invalidate(); toast.success("Removed"); onClose(); },
    onError: (e) => toast.error(e.message),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const id = Number(asset.id);
  const video = String(asset.kind) === "video";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-[var(--shell-line)] bg-[var(--shell-bg)]"
      >
        <div className="flex max-h-[46vh] items-center justify-center bg-[var(--shell-hover)]">
          {asset.url ? (
            video
              ? <video src={String(asset.url)} controls className="max-h-[46vh] w-full object-contain" />
              : <img src={String(asset.url)} alt="" className="max-h-[46vh] w-full object-contain" />
          ) : (
            <p className="py-16 text-[13px] opacity-50">This one has no file behind it.</p>
          )}
        </div>

        <div className="p-4">
          <label className="block text-[13px] font-medium">What this shows</label>
          <p className="mt-0.5 text-[12px] leading-relaxed opacity-45">
            {asset.caption
              ? "This is our reading of it. Correct it and yours is what gets used."
              : "Nothing read off it yet. Say what it shows and the crew can reach for it."}
          </p>
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="The loading dock, north elevation"
            className="mt-2 w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
          />

          {/* The photo or video whole, every fact by its label as the server's display says it (the owner's order, 10-20). */}
          {wholeRows(asset.shown as RecordShown | null | undefined).length > 0 && (
            <dl className="mt-4 flex flex-col gap-1.5 text-[13px]">
              {wholeRows(asset.shown as RecordShown | null | undefined).map((r, i) => (
                <div key={i}>
                  <dt className="text-[12px] opacity-50">{r.name}</dt>
                  <dd className="whitespace-pre-wrap break-words">{r.meta}</dd>
                </div>
              ))}
            </dl>
          )}

          {!video && asset.url ? (
            <div className="mt-4">
              <label className="block text-[13px] font-medium">Change this picture</label>
              <p className="mt-0.5 text-[12px] leading-relaxed opacity-45">A new photo is saved beside this one; this one is kept.</p>
              <div className="mt-2 flex gap-2">
                <input
                  value={change}
                  onChange={(e) => setChange(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && change.trim()) onAsk(`Edit photo #${id}: ${change.trim()}`); }}
                  placeholder="Make it brighter"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
                />
                <button
                  onClick={() => onAsk(`Edit photo #${id}: ${change.trim()}`)}
                  disabled={!change.trim()}
                  className="rounded-lg border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40"
                >
                  Edit
                </button>
              </div>
            </div>
          ) : null}

          {asset.url ? (
            <button
              onClick={() => onAsk(`Make a post with my ${video ? "video" : "photo"} #${id}`)}
              className="mt-3 text-[13px] opacity-70 underline-offset-2 hover:underline hover:opacity-100"
            >
              Use it in a post
            </button>
          ) : null}

          <div className="mt-4 flex items-center justify-between gap-3">
            {/*
              Two presses to delete, and the second one says what goes. There is no undo
              behind this: the file leaves storage and anything composed from it later
              simply will not find it.
            */}
            {confirming ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => remove.mutate({ assetId: id })}
                  disabled={remove.isPending}
                  className="rounded-lg px-3 py-1.5 text-[13px] font-medium disabled:opacity-40"
                  style={{ background: "var(--tint-magenta)", color: "var(--tint-magenta-fg)" }}
                >
                  {remove.isPending ? "Removing…" : "Yes, remove it"}
                </button>
                <button onClick={() => setConfirming(false)} className="text-[13px] opacity-55 hover:opacity-100">
                  Keep it
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirming(true)} className="text-[13px] opacity-55 hover:opacity-100">
                Remove
              </button>
            )}

            <div className="flex items-center gap-2">
              <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13px] opacity-60 hover:opacity-100">
                Close
              </button>
              <button
                onClick={() => annotate.mutate({ assetId: id, caption: caption.trim() })}
                disabled={annotate.isPending || caption.trim() === String(asset.caption ?? "")}
                className="rounded-lg px-3 py-1.5 text-[13px] font-medium transition disabled:opacity-40"
                style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}
              >
                {annotate.isPending ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FileRow({
  file, first, onOpenPanel, onAsk,
}: {
  file: Record<string, unknown>;
  first: boolean;
  onOpenPanel: (c: PanelContent | null) => void;
  onAsk: (s: string) => void;
}) {
  const name = String(file.fileName ?? file.name ?? "Untitled");
  // `listDocuments` sends a 200-character `preview` of the extracted text, never the text
  // itself. Checking `extractedText` here meant every file the product had already read
  //, the export it scored 457 listings from an hour earlier, showed as "Stored, not
  // read yet". A non-empty preview is the proof it was read.
  const read = Boolean(file.preview || file.extractedText || file.content);

  // What Claude named it when it came (the upload op name), when it was named.
  // parse-only: our own key or enum shown as words, or words back to the key
  const kind = typeof file.kind === "string" && file.kind && file.kind !== "unknown" ? file.kind.replace(/_/g, " ") : "";
  const values: ValueRow[] = [
    ...(kind ? [{ label: "What it is", value: kind.charAt(0).toUpperCase() + kind.slice(1), source: "record" as const, from: "as Claude read it when it came" }] : []),
    {
      label: "Read",
      value: read ? "Yes" : "Not yet",
      source: "record",
      from: read
        ? "it has been read, so it can be searched and quoted"
        : "it is kept, but it has not been read yet",
    },
    { label: "Added", value: when(file.createdAt), source: "record", from: "when it was uploaded" },
  ];
  if (size(file.sizeBytes)) {
    values.push({ label: "Size", value: size(file.sizeBytes), source: "record", from: "as stored" });
  }

  return (
    <button
      onClick={() =>
        onOpenPanel({
          title: name,
          subtitle: read ? "Read" : "Not read yet",
          kind: "document",
          values,
          // Open it, or file it where it belongs (Improvement 136: "click and say these files go into the thing").
          ask: read ? [`What does ${name} say?`, `File ${name} under the client, deal or building it belongs to`] : undefined,
          onAsk,
        })
      }
      className={`flex items-center gap-3 py-3 text-left ${first ? "" : "border-t border-[var(--shell-line)]"}`}
    >
      <i className="ti ti-file text-[17px] opacity-40" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]">{name}</span>
        <span className="mt-0.5 block text-[12px] opacity-50">
          {kind ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)} · ` : ""}
          {read ? "Read" : "Stored, not read yet"}
          {when(file.createdAt) ? ` · ${when(file.createdAt)}` : ""}
        </span>
      </span>
    </button>
  );
}

/**
 * The firm's own templates, by name. A letter is drafted on the one the owner names ("draft
 * the LOI on the short LOI"), so the names matter, and they are renamed here or in chat
 * ("rename the Kestrow template to Standard LOI"). Drawn only when there are templates:
 * an account with no trade module never sees an empty section about contracts.
 */
function TemplatesSection() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const list = trpc.templates.list.useQuery(undefined, { retry: false });
  const rename = trpc.templates.rename.useMutation({
    onSuccess: () => { utils.templates.list.invalidate(); toast.success("Renamed"); },
    onError: (e) => toast.error(e.message),
  });
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const rows = (list.data ?? []) as Array<{ id: number; name: string; kind: string; fileName: string; updatedAt: string | Date }>;
  // A load that failed is said, never left out as if he had no forms (piece 5 of the sweep, 10-10).
  if (list.isError && !rows.length) return <Section title="Your forms"><NotRead what="Your forms" /></Section>;
  if (!rows.length) return null;
  const KIND: Record<string, string> = { loi_lease: "Lease letter of intent", loi_purchase: "Purchase offer", lease: "Lease", listing_agreement: "Listing agreement", rep_agreement: "Representation agreement", late_notice: "Late rent notice", renewal_offer: "Lease renewal offer", rent_increase: "Rent increase notice", entry_notice: "Notice of entry", default_notice: "Default and cure notice", option_reminder: "Option reminder", estoppel: "Estoppel certificate", move_out: "Move-out letter", other: "Other" };
  return (
    <Section title={`Your forms · ${rows.length}`}>
      <div className="flex flex-col">
        {rows.map((t, i) => (
          <div key={t.id} className={`flex items-center gap-3 py-3 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
            {editing === t.id ? (
              <form
                className="flex min-w-0 flex-1 items-center gap-2"
                onSubmit={(e) => { e.preventDefault(); if (draft.trim().length >= 2) { rename.mutate({ id: t.id, name: draft.trim() }); setEditing(null); } }}
              >
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-1.5 text-[14px] outline-none focus:border-[var(--shell-line-strong)]"
                />
                <button type="submit" className="rounded-lg px-3 py-1.5 text-[13px] font-medium" style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}>Save</button>
                <button type="button" onClick={() => setEditing(null)} className="text-[13px] opacity-55">Cancel</button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">{t.name}</span>
                  <span className="mt-0.5 block truncate text-[12px] opacity-50">{KIND[t.kind] ?? t.kind} · {t.fileName} · {when(t.updatedAt)}</span>
                </span>
                <button onClick={() => { setEditing(t.id); setDraft(t.name); }} className="text-[12px] opacity-55 hover:opacity-100">Rename</button>
              </>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed opacity-45">A letter is drafted on the newest of its kind unless you name one: "draft the LOI on the {rows[0].name}".</p>
      <button onClick={() => go(FORMS_PAGE)} className="mt-2 text-[12.5px] underline-offset-2 opacity-70 transition hover:underline hover:opacity-100">Add a form, or check its blanks</button>
    </Section>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-7">
    <h2 className="mb-2.5 text-[13px] font-medium opacity-55">{title}</h2>
    {children}
  </section>
);

const Loading = () => <div className="py-6 text-[13px] opacity-40">Reading…</div>;

const Empty = ({ line, hint }: { line: string; hint: string }) => (
  <div className="rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
    <p className="text-[13px]">{line}</p>
    <p className="mt-1 text-[12px] leading-relaxed opacity-50">{hint}</p>
  </div>
);

/**
 * Files newest first, grouped only when one message carried them: by the message's id the server gives each file
 * (sentWith). A file with none stands alone; nothing is grouped by the time it came (the test lane, 10-15). Pure.
 */
function uploadGroups(files: Array<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
  const groups: Array<Array<Record<string, unknown>>> = [];
  const byMessage = new Map<number, Array<Record<string, unknown>>>();
  for (const f of files) {
    const m = typeof f.sentWith === "number" ? f.sentWith : null;
    const g = m != null ? byMessage.get(m) : undefined;
    if (g) { g.push(f); continue; }
    const fresh = [f];
    if (m != null) byMessage.set(m, fresh);
    groups.push(fresh);
  }
  return groups;
}
