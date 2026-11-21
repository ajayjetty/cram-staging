/**
 * Library: everything the business made and sent, on one shelf.
 *
 * ## The rule this screen lives by
 *
 * NOTHING HERE HAS AN ACTION BUTTON. No Send, no New, no Request. Two affordances only:
 * ask about this, which drops back into the conversation with the thing in focus, and
 * approve where something is genuinely waiting. The owner's words: it should not feel
 * like a 1990s dashboard to send a review campaign.
 *
 * If a button starts to feel necessary here, that is the assistant failing to do something
 * it should, and the fix belongs in the back end rather than in a toolbar.
 *
 * ONE EXCEPTION, by the owner's own ask (10-01, Improvement 50): "New document" on the
 * Documents shelf, for a real-estate account. The five documents made from a form he checks
 * (a flyer, a valuation, an owner statement, a survey, an offering memorandum) had their
 * form on the earlier design's page; it is a page of this app now (NewDocument.tsx), and
 * this button and the chat's "Make the flyer" both open it. Beside it, "Your forms": his own
 * Word forms, filled from a deal (YourForms.tsx), which lived on that same earlier page.
 *
 * ## Why a grid and not a table
 *
 * This is content. A post, a flyer, a design and a survey are judged by eye, and a table of
 * filenames is the thing that makes somebody stop opening a screen. Deals are a table, and
 * deals are deliberately not here.
 */
import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { LIBRARY_KINDS, faceFor, kindById, nameOnCard, statusOnCard } from "./libraryKinds";
import type { PanelContent } from "./Panel";
import { readyLinks } from "./docLinks";
import type { ValueRow } from "./Provenance";
import { NewDocument } from "./NewDocument";
import { YourForms } from "./YourForms";
import { ListSearch, rowMatches } from "./ListSearch";
import { FORMS_PAGE, NEW_DOCUMENT_PAGE, isFormsPath, isNewDocumentPath } from "@shared/newDocument";
import { NotRead, notReadSaid } from "./NotRead";
import { namePossessive } from "../../../shared/possessive";
import { draftGroupKey } from "./draftGroup";
import { workbookPanel } from "./Workbook";
import { FileRow } from "./Knowledge";

const when = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : "";
};

/** A row's own words for the search box: its short text fields, never a long body or a link. */
function wordsOf(r: unknown): string[] {
  return Object.entries((r ?? {}) as Record<string, unknown>)
    // parse-only: machine key names
    .filter(([k, v]) => typeof v === "string" && v.length <= 300 && !/url|link|slug|key|id$/i.test(k))
    .map(([, v]) => v as string);
}

export function Library({ onOpenPanel, onAsk }: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (sentence: string) => void }) {
  const [here, go] = useLocation();
  // The search box (New feature 90): every shelf narrowed to what holds the words.
  const [q, setQ] = useState("");
  const has = <T,>(rows: T[]): T[] => (q.trim() ? rows.filter((r) => rowMatches(q, ...wordsOf(r))) : rows);
  const search = useSearch();
  const selected = here.split("/")[3] || "all";
  const kind = kindById(selected);
  // The form that makes a document is a page of this place, and a real-estate account's only.
  const making = isNewDocumentPath(here);
  const module = trpc.dashboard.getVerticalModule.useQuery(undefined, { staleTime: 60_000 });
  const canMake = (module.data as { module?: string | null } | undefined)?.module === "realestate";

  // The only real source today. Everything else in the switcher declares itself unwired
  // rather than rendering an empty shelf, which would read as "you have none".
  const docs = trpc.deliverables.list.useQuery(undefined, { enabled: kind.query === "deliverables" });
  const utilsDocs = trpc.useUtils();
  const withdrawDoc = trpc.deliverables.withdraw.useMutation();
  /** Off the shelf: the same helper "delete that draft" runs (docWork.ts). Restorable by chat. */
  const onWithdraw = async (id: number, title: string) => {
    await withdrawDoc.mutateAsync({ id });
    toast.success(`${title} is off the shelf. Say "bring back ${title}" to restore it.`);
    await utilsDocs.deliverables.list.invalidate();
    onOpenPanel(null);
  };
  const releaseDoc = trpc.deliverables.release.useMutation();
  /** His own press on a document held for his review: what "release it" does in the chat. */
  const onRelease = async (id: number, title: string) => {
    try {
      await releaseDoc.mutateAsync({ id });
      toast.success(`${title} is released. It can be opened and sent now.`);
      await utilsDocs.deliverables.list.invalidate();
      onOpenPanel(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "It could not be released just now.");
      // Released elsewhere meanwhile: the shelf is read again so it stops saying Held.
      void utilsDocs.deliverables.list.invalidate();
      onOpenPanel(null);
    }
  };
  // The shelf's own route: the rows, and the parts of the log that could not be read just now.
  const sent = trpc.sent.shelf.useQuery(undefined, { enabled: kind.query === "sent" });
  // Posts feed their own shelf AND the All shelf. A drafted Instagram post that only
  // appeared under Posts was "nowhere" to the owner, who looks at All (bug 28).
  const posts = trpc.socialPosts.listMine.useQuery(undefined, {
    enabled: kind.query === "posts" || kind.id === "all",
    refetchInterval: kind.query === "posts" ? 8000 : 20000,
  });
  // THE POSTS ARE ASKED FOR AGAIN EVERY FEW SECONDS, and a question asked again with nothing yet in hand reads as
  // "loading" while it retries: a shelf whose load keeps failing flipped between "could not be read" and "Getting
  // them…" every eight seconds (the pictures of 10-10). Once it has failed it stays said as failed until it is read.
  const [postsFailed, setPostsFailed] = useState(false);
  useEffect(() => { if (posts.isError) setPostsFailed(true); else if (posts.isSuccess) setPostsFailed(false); }, [posts.isError, posts.isSuccess]);
  const postsNotRead = postsFailed && !posts.data;
  const postRows = has(kind.id === "all" ? ((posts.data ?? []) as PostRow[]) : []);
  // Pages: landing pages, blog posts, FAQ pages. Their own shelf, and on All above the rest.
  const pages = trpc.microsites.list.useQuery(undefined, { enabled: kind.query === "pages" || kind.id === "all" });
  const pageRows = has(kind.id === "all" ? ((pages.data ?? []) as PageRow[]).filter((p) => p.status !== "archived") : []);
  // Partners (New feature 20): the partnerships and his halves of their joint offers.
  const partners = trpc.coMarketing.listPartnerships.useQuery(undefined, { enabled: kind.query === "partners" });
  const joint = trpc.coMarketing.listCampaigns.useQuery(undefined, { enabled: kind.query === "partners" });
  // Campaigns (the test lane's Flow 6, 10-15: "Campaigns are not shown here yet" with a draft on file): every campaign, drafts too.
  const campaignsQ = trpc.marketer.getCampaigns.useQuery(undefined, { enabled: kind.query === "campaigns" });
  // Uploads (phase 9): his reports with saved spaces, each opened as its table.
  const uploadsQ = trpc.deliverables.uploadTables.useQuery(undefined, { enabled: kind.query === "uploads" });
  // Drafts (the one way of working, 10-22): what Claude wrote, the newest version of each, read only.
  const draftsQ = trpc.drafts.list.useQuery(undefined, { enabled: kind.query === "drafts" });
  // His uploads, the same list as Knowledge's; this shelf shows those only sent in chat (D8, the server's onKnowledgeShelf).
  const chatFilesQ = trpc.business.listDocuments.useQuery(undefined, { enabled: kind.query === "chatFiles" });

  /**
   * ONE CARD PER DOCUMENT, NOT ONE PER DRAFT.
   *
   * A letter drafted four times is four rows, and the shelf showed four identical cards
   * while the documents that ARE different sat below the fold. Newest wins, the list
   * arrives newest first, and the card says how many earlier drafts stand behind it, so
   * nothing is hidden and nothing is repeated.
   *
   * A paper filled on one of his forms is grouped by its form and record (draftGroup.ts);
   * anything else by kind and title.
   */
  const items = useMemo(() => {
    if (kind.query !== "deliverables") return [];
    const rows = (docs.data ?? []) as Array<Record<string, unknown>>;
    const groups = new Map<string, { item: Record<string, unknown>; earlier: number }>();
    for (const d of rows) {
      // A paper filled on one of his forms by that form and its record; anything else by kind and title (draftGroup.ts).
      const key = draftGroupKey(d);
      const seen = groups.get(key);
      if (seen) seen.earlier += 1;
      else groups.set(key, { item: d, earlier: 0 });
    }
    return Array.from(groups.values()).filter((g) => !q.trim() || rowMatches(q, ...wordsOf(g.item)));
  }, [docs.data, kind.query, q]);

  // The parts of this shelf whose own load failed, by name. On All that is the documents, the pages and the posts;
  // on a documents shelf, the documents alone.
  const allParts = kind.id === "all" ? 3 : 1;
  const allFailed = [docs.isError ? "Your documents" : "", kind.id === "all" && pages.isError ? "your pages" : "", kind.id === "all" && postsNotRead ? "your posts" : ""]
    .filter(Boolean).map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w));

  // Keyed by its address: arriving again from the chat with another kind starts it afresh.
  // The page reads the address itself, not the router's copy of it: that copy has been decoded
  // once already, and decoding it again garbled a sentence with a percent sign ("50%deposit").
  const asked = typeof window !== "undefined" ? window.location.search : search;
  if (making) return <NewDocument key={search} search={asked} onBack={() => go("/app/library/document")} />;
  if (isFormsPath(here)) return <YourForms key={search} search={asked} onBack={() => go("/app/library/document")} />;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-4 py-8 sm:px-8">
        {/* On a phone the line under the title takes the whole width, the buttons under it (the screen pass, 10-12, #9:
            it was squeezed beside them, a word or two a line). */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="text-[20px] font-medium tracking-tight">Library</h1>
            <p className="mt-1.5 text-[13px] opacity-50">
              Everything you have made and sent. Ask about any of it to do something with it.
            </p>
          </div>
          {canMake && (kind.id === "all" || kind.id === "document") && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => go(FORMS_PAGE)}
                className="rounded-lg border border-[var(--shell-line)] px-3.5 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)]"
              >
                Your forms
              </button>
              <button
                onClick={() => go(NEW_DOCUMENT_PAGE)}
                className="rounded-lg bg-[var(--shell-send)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--shell-send-fg)] transition hover:opacity-90"
              >
                New document
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-1.5 border-b border-[var(--shell-line)] pb-4">
          {LIBRARY_KINDS.filter((k) => !k.only || (k.only === "realestate" && canMake)).map((k) => (
            <button
              key={k.id}
              onClick={() => go(k.id === "all" ? "/app/library" : `/app/library/${k.id}`)}
              className={`rounded-full border px-3 py-1.5 text-[13px] transition ${
                k.id === selected
                  ? "border-transparent bg-[var(--shell-send)] font-medium text-[var(--shell-send-fg)]"
                  : "border-[var(--shell-line)] opacity-70 hover:bg-[var(--shell-hover)] hover:opacity-100"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {kind.query !== null && <ListSearch value={q} onChange={setQ} placeholder="Find a document, page or post by its name" />}

        {kind.query === "pages" ? (
          // A shelf whose own load failed says so, never that it is empty (piece 5 of the sweep, 10-10).
          pages.isError ? <NotRead center what="Your pages" /> :
          <PagesShelf rows={has(((pages.data ?? []) as PageRow[]).filter((p) => p.status !== "archived"))} loading={pages.isLoading} onOpen={onOpenPanel} ask={onAsk} />
        ) : kind.query === "posts" ? (
          postsNotRead ? <NotRead center what="Your posts" /> :
          <PostsShelf rows={has((posts.data ?? []) as PostRow[])} loading={posts.isLoading} onOpen={onOpenPanel} ask={onAsk} />
        ) : kind.query === "sent" ? (
          sent.isError ? <NotRead center what="What has gone out" /> :
          <SentShelf rows={has((sent.data?.rows ?? []) as SentRow[])} notRead={sent.data?.notRead ?? []} loading={sent.isLoading} onOpen={onOpenPanel} ask={onAsk} />
        ) : kind.query === "campaigns" ? (
          campaignsQ.isError ? <NotRead center what="Your campaigns" /> :
          <CampaignsShelf rows={has((campaignsQ.data ?? []) as unknown as CampaignRow[])} loading={campaignsQ.isLoading} onOpen={onOpenPanel} ask={onAsk} />
        ) : kind.query === "drafts" ? (
          draftsQ.isError ? <NotRead center what="Your drafts" /> :
          <DraftsShelf rows={has((draftsQ.data ?? []) as DraftRow[])} loading={draftsQ.isLoading} ask={onAsk} />
        ) : kind.query === "chatFiles" ? (
          chatFilesQ.isError ? <NotRead center what="The files you sent in chat" /> :
          <ChatFilesShelf rows={has(((chatFilesQ.data ?? []) as Array<Record<string, unknown>>).filter((f) => f.onKnowledgeShelf === false))} loading={chatFilesQ.isLoading} onOpen={onOpenPanel} ask={onAsk} />
        ) : kind.query === "uploads" ? (
          uploadsQ.isError ? <NotRead center what="Your uploads" /> :
          <UploadsShelf rows={has(uploadsQ.data ?? [])} loading={uploadsQ.isLoading} onOpen={onOpenPanel} />
        ) : kind.query === "partners" ? (
          partners.isError || joint.isError ? <NotRead center what="Your partners" /> :
          <PartnersShelf
            rows={has((partners.data ?? []) as unknown as PartnerRow[])}
            joint={(joint.data ?? []) as unknown as JointRow[]}
            loading={partners.isLoading || joint.isLoading}
            onOpen={onOpenPanel}
            ask={onAsk}
          />
        ) : kind.query === null ? (
          /**
           * NOT "nothing here". The distinction is the whole product: a shelf that shows
           * nothing when the source is missing is indistinguishable from a business that
           * has nothing, and that is the false absence this codebase has spent a month on.
           */
          <div className="py-16 text-center">
            <p className="text-[14px]">{kind.label} are not shown here yet.</p>
            <p className="mx-auto mt-2 max-w-[420px] text-[13px] leading-relaxed opacity-50">
              Your {kind.label.toLowerCase()} are there, and asking in chat still reaches them.
              This screen does not show them yet.
            </p>
          </div>
        ) : docs.isLoading ? (
          <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>
        ) : allFailed.length > 0 && !items.length && !postRows.length && !pageRows.length ? (
          // Nothing came and a part could not be read: said, with which part when it is not all of them.
          <NotRead center what={allFailed.length === allParts ? "Your library" : allFailed.join(" and ")} />
        ) : q.trim() && !items.length && !postRows.length && !pageRows.length ? (
          <div className="py-16 text-center text-[13px] opacity-50">Nothing on this shelf matches "{q}".</div>
        ) : !items.length && !postRows.length && !pageRows.length ? (
          <div className="py-16 text-center">
            <p className="text-[14px]">Nothing on the shelf yet.</p>
            <p className="mt-2 text-[13px] opacity-50">
              Say "draft the LOI" or "make the survey" and the first one lands here.
            </p>
          </div>
        ) : (
          <>
            {/* On All: a part that could not be read is named above what was read, never left out as if there were none. */}
            {allFailed.length > 0 && <p className="mt-4 text-[12px] opacity-60" role="status">{notReadSaid(allFailed.join(" and "))}</p>}
            {pageRows.length > 0 && (
              <>
                <h2 className="mt-6 text-[13px] font-medium opacity-60">Pages</h2>
                <PagesShelf rows={pageRows} loading={false} onOpen={onOpenPanel} ask={onAsk} />
              </>
            )}
            {postRows.length > 0 && (
              <>
                <h2 className="mt-6 text-[13px] font-medium opacity-60">Posts</h2>
                <PostsShelf rows={postRows} loading={false} onOpen={onOpenPanel} ask={onAsk} />
              </>
            )}
            {items.length > 0 && (
              <>
                {postRows.length > 0 && <h2 className="mt-8 text-[13px] font-medium opacity-60">Documents</h2>}
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {items.map(({ item, earlier }) => (
                    <Card key={String(item.id)} item={item} earlier={earlier} onOpen={onOpenPanel} ask={onAsk} onWithdraw={onWithdraw} onRelease={onRelease} />
                  ))}
                </div>
                <p className="mt-4 text-[12px] leading-relaxed opacity-45">
                  Click one to read it. To change or send one, ask in chat.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type DraftRow = {
  id: number; kind: string; what: string; title: string; state: string; version: number; madeAt: string;
  link: string | null; open: string | null; account: string | null; picture: string | null; shows: string[]; words: string | null; toCheck: number;
  to: string | null;
};

/** The Drafts shelf: what Claude wrote, newest first, read only; a page opens at its own address, anything else is asked about in chat. */
function DraftsShelf({ rows, loading, ask }: { rows: DraftRow[]; loading: boolean; ask: (s: string) => void }) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No drafts yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Ask for a page or a post in chat and its draft lands here.</p>
      </div>
    );
  }
  return (
    <div className="mt-5 flex flex-col">
      {rows.map((r, i) => (
        <div key={r.id} className={`flex items-start justify-between gap-3 py-3 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
          <span className="min-w-0">
            <span className="block truncate text-[14px]">{r.title}</span>
            <span className="mt-0.5 block text-[12.5px] opacity-55">
              {[r.account ? `${r.what} for ${r.account}` : r.what, r.state, `made ${when(r.madeAt)}`, r.version > 1 ? `version ${r.version}` : "", r.toCheck ? `${r.toCheck} to check` : "", r.open ?? ""].filter(Boolean).join(" · ")}
            </span>
            {r.shows.length > 0 && <span className="mt-1 block text-[13px]">{r.shows.join(" · ")}</span>}
            {r.to && <span className="mt-1 block text-[13px]">To {r.to}</span>}
            {r.words && <span className="mt-1 block whitespace-pre-line text-[13px] opacity-80">{r.words}</span>}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1.5">
            {r.link && <a href={r.link} target="_blank" rel="noopener" className="text-[12.5px] font-medium hover:underline">Open the page</a>}
            <button onClick={() => ask(`About my draft "${r.title}": `)} className="text-[12.5px] opacity-70 hover:opacity-100">Ask about it</button>
          </span>
        </div>
      ))}
    </div>
  );
}

type UploadRow = { documentId: number; fileName: string; uploadedAt: string | null; spaces: number; listings: number };

/** The Uploads shelf: each report he sent whose spaces are saved, newest first; a tap opens its table beside the chat. */
/** The documents he sent with his messages, newest first (D8): each opens as it does on Knowledge; "keep it" is his word in chat. */
function ChatFilesShelf({ rows, loading, onOpen, ask }: { rows: Array<Record<string, unknown>>; loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void }) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No files sent in chat yet.</p>
        <p className="mt-2 text-[13px] opacity-50">A document you send with a message is filed here. Say "keep it in my knowledge" to add one to Knowledge.</p>
      </div>
    );
  }
  return (
    <div className="mt-5 flex flex-col">
      {rows.map((f, i) => <FileRow key={String(f.id ?? i)} file={f} first={i === 0} onOpenPanel={onOpen} onAsk={ask} />)}
    </div>
  );
}

function UploadsShelf({ rows, loading, onOpen }: { rows: UploadRow[]; loading: boolean; onOpen: (c: PanelContent | null) => void }) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No reports with saved spaces yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Send a market report in chat and its table lands here once it is saved.</p>
      </div>
    );
  }
  const n = (v: number) => v.toLocaleString("en-US");
  return (
    <div className="mt-5 flex flex-col">
      {rows.map((r, i) => (
        <button
          key={r.documentId}
          onClick={() => onOpen(workbookPanel(r.documentId, r.fileName))}
          className={`flex items-center justify-between gap-3 py-3 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
        >
          <span className="min-w-0">
            <span className="block truncate text-[14px]">{r.fileName}</span>
            <span className="mt-0.5 block text-[12.5px] opacity-55">
              {[`${n(r.spaces)} ${r.spaces === 1 ? "space" : "spaces"} saved`, r.uploadedAt ? `uploaded ${when(r.uploadedAt)}` : ""].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span className="shrink-0 text-[12.5px] font-medium">Open the table</span>
        </button>
      ))}
    </div>
  );
}

type CampaignRow = { id: number; title: string; content: string; status: string; goal?: string | null; createdAt: string | Date; sentAt?: string | Date | null; scheduledFor?: string | Date | null };

/** Where a campaign stands, in his words. */
function campaignState(r: CampaignRow): string {
  switch (r.status) {
    case "draft": return "Draft, not sent";
    case "approved": return "Approved, not sent yet";
    case "scheduled": return r.scheduledFor ? `Goes out ${when(r.scheduledFor)}` : "Waiting to go out";
    case "sent": return r.sentAt ? `Sent ${when(r.sentAt)}` : "Sent";
    case "rejected": return "Set aside";
    default: return "Not sent";
  }
}

/** The Campaigns shelf: one card per campaign, drafts first; opened, the whole copy. Nothing sends from here. */
function CampaignsShelf({ rows, loading, onOpen, ask }: {
  rows: CampaignRow[]; loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void;
}) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No campaigns yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Ask in chat for an email to your customers and the draft lands here.</p>
      </div>
    );
  }
  const sorted = [...rows].sort((a, b) => Number(b.status === "draft") - Number(a.status === "draft") || b.id - a.id);
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {sorted.map((c) => (
          <button
            key={c.id}
            onClick={() => onOpen({
              title: c.title,
              subtitle: `${campaignState(c)} · ${words(c.content)} words · made ${when(c.createdAt)}`,
              kind: "draft",
              body: c.content || "No copy on it yet.",
              ask: [`Who would ${c.title} go to?`, `Make ${c.title} shorter`, ...(c.status === "draft" ? [`Send ${c.title}`] : [])],
              onAsk: ask,
            })}
            className="overflow-hidden rounded-xl border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]"
          >
            <div className="flex h-[88px] items-center justify-center" style={{ background: "var(--tint-blue)" }}>
              <i className="ti ti-mail text-[22px]" style={{ color: "var(--tint-blue-fg)" }} aria-hidden="true" />
            </div>
            <div className="px-2.5 py-2.5">
              <div className="truncate text-[12px] opacity-50">{campaignState(c)}</div>
              <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug">{c.title}</div>
            </div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[12px] leading-relaxed opacity-45">Click one to read it. To change or send one, ask in chat.</p>
    </>
  );
}

type PostRow = {
  id: number; platform: string; content: string; imageUrl: string | null; imagePending?: boolean | null; status: string;
  createdAt: string | Date; scheduledAt?: string | Date | null; postedAt?: string | Date | null; failureReason?: string | null;
};

/** A day and a clock time, for a post that has one ("Fri, Sep 26, 6:00 PM"). */
const whenAt = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
};

/**
 * The state of a post, in words the owner would use. Every status the row can hold has
 * a line here: a queued one says when it goes, a posted one says when it went, one that
 * needs a person says why, in the platform's own words.
 */
function postState(r: PostRow): string {
  switch (r.status) {
    case "draft": return "Draft";
    case "approved": return "Approved";
    case "queued": return r.scheduledAt ? `Goes out ${whenAt(r.scheduledAt)}` : "Waiting to go out";
    case "posted": return r.postedAt ? `Posted ${whenAt(r.postedAt)}` : "Posted";
    case "manual_required": return "Connect the account to post this";
    case "failed": return r.failureReason ? `Failed: ${r.failureReason}` : "Failed";
    case "rejected": return "Skipped";
    default: return "Not posted yet";
  }
}

/**
 * The Posts shelf: the picture and the first line, one card per post. A post whose
 * picture is still being made says so and fills in on the next read (the shelf polls
 * while open), never a broken image.
 */
function PostsShelf({ rows, loading, onOpen, ask }: {
  rows: PostRow[]; loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void;
}) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No posts yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Say "draft an Instagram post about the new studio" and the first one lands here, picture and all.</p>
      </div>
    );
  }
  const asks = (r: PostRow): string[] => {
    if (r.status === "draft") return ["Post it now", "Post it tomorrow at 9am", "Make it shorter", "Use a different picture"];
    if (r.status === "queued") return ["Hold that post", "Make another one like this"];
    return ["Make another one like this"];
  };
  const open = (r: PostRow) => onOpen({
    about: { type: "post", id: r.id, label: `${r.platform} post` },
    title: `${r.platform.charAt(0).toUpperCase() + r.platform.slice(1)} post`,
    subtitle: `${postState(r)} · ${when(r.createdAt)}`,
    kind: r.imageUrl ? "media" : "draft",
    media: r.imageUrl ? [{ url: r.imageUrl, kind: "image", label: r.content.slice(0, 80) }] : undefined,
    body: r.status === "manual_required"
      ? `${r.content}\n\n${r.failureReason ?? "That account isn't connected yet."} Connect ${r.platform} on the Social page (Connect accounts) and say "post it" again, or post it by hand from here.`
      : r.content,
    ask: asks(r),
    onAsk: ask,
  });
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {sorted.map((r) => (
          <button key={r.id} onClick={() => open(r)} className="overflow-hidden rounded-xl border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]">
            {r.imageUrl ? (
              <img src={r.imageUrl} alt="" className="aspect-square w-full object-cover" />
            ) : (
              <div className="flex aspect-square w-full items-center justify-center bg-[var(--shell-hover)] px-4 text-center text-[12px] opacity-50">
                {r.imagePending ? "Picture on its way" : "No picture"}
              </div>
            )}
            <div className="px-2.5 py-2.5">
              <div className="truncate text-[12px] opacity-50">{r.platform} · {postState(r)}</div>
              <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug">{r.content}</div>
            </div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[12px] leading-relaxed opacity-45">Open one to read it and save the picture. Posting is a sentence in chat: "post it now" or "post it Friday at 6pm". A post with a time goes out at that time; "hold that post" pulls it back. Nothing goes out without your yes.</p>
    </>
  );
}

/* ── pages: landing pages, blog posts, FAQ pages ─────────────────────────── */

type PageRow = {
  id: number; title: string; slug: string; status: string; templateType?: string | null;
  heroHeadline?: string | null; heroSubhead?: string | null; contentJson?: unknown;
  publishedAt?: string | Date | null; updatedAt?: string | Date | null; createdAt: string | Date; views?: number | null;
};

/** What a hosted page IS, in words. Mirrors server/contentWork.ts `pageWord`. */
function pageKind(p: PageRow): string {
  if (p.templateType !== "post") return "Landing page";
  const sections = Array.isArray(p.contentJson) ? (p.contentJson as Array<{ type?: string }>) : [];
  const faq = sections.some((s) => s?.type === "faq");
  const rich = sections.filter((s) => s?.type === "rich_text").length;
  return faq && rich <= 1 ? "FAQ page" : "Blog post";
}
const pageState = (p: PageRow): string => (p.status === "published" ? "Published" : p.status === "archived" ? "Taken down" : "Draft");

/** The page's words, for reading in the panel: the headline, the line under it, then each section's text. */
function pageCopy(p: PageRow): string {
  const sections = Array.isArray(p.contentJson) ? (p.contentJson as Array<Record<string, unknown>>) : [];
  const parts: string[] = [];
  if (p.heroHeadline) parts.push(String(p.heroHeadline));
  if (p.heroSubhead) parts.push(String(p.heroSubhead));
  for (const s of sections) {
    if (!s) continue;
    const heading = typeof s.heading === "string" ? s.heading : "";
    if (typeof s.body === "string") parts.push(`${heading ? `${heading}\n` : ""}${s.body}`);
    else if (Array.isArray(s.items)) parts.push(`${heading ? `${heading}\n` : ""}${(s.items as Array<Record<string, unknown>>).map((i) => [i.q ?? i.title ?? i.name, i.a ?? i.description].filter(Boolean).join(": ")).join("\n")}`);
    else if (heading) parts.push(heading);
  }
  return parts.join("\n\n");
}

/**
 * The Pages shelf. One card per hosted page with its kind and its state in words; a page
 * opens to its copy, its address when public, and the sentences that change it. Editing
 * is a sentence in chat (Block 5): "make it shorter", "rewrite the intro", "take it down".
 */
function PagesShelf({ rows, loading, onOpen, ask }: {
  rows: PageRow[]; loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void;
}) {
  // The front page exists for every business, so the shelf is never empty of it.
  const me = trpc.business.getMine.useQuery();
  const frontId = (me.data as { id?: number } | undefined)?.id ?? null;
  // His site's address and whether it is public yet (the owner, 10-25: nothing is public until he says yes; sitePublic.ts).
  const site = me.data as { siteAddress?: string; siteOpen?: boolean } | undefined;
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Getting them…</div>;
  if (!rows.length && !frontId) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No pages yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Say "make a landing page for the January offer" or "draft a blog post about ..." and the first one lands here.</p>
      </div>
    );
  }
  const open = (p: PageRow) => {
    const published = p.status === "published";
    const url = `${window.location.origin}/s/${p.slug}`;
    onOpen({
      about: { type: "page", id: p.id, label: p.title },
      title: p.title,
      subtitle: `${pageKind(p)} · ${pageState(p)}${p.publishedAt ? ` · since ${when(p.publishedAt)}` : ""}${p.views ? ` · ${p.views} views` : ""}`,
      kind: "draft",
      body: pageCopy(p) || "No copy on it yet.",
      links: [
        ...(published ? [{ label: "Open the page", url, primary: true }] : []),
        { label: "Edit in the page editor", link: `/microsites?focus=${p.id}` },
      ],
      ask: [
        `Make ${p.title} shorter`,
        `Rewrite the intro of ${p.title}`,
        published ? `Take ${p.title} down` : `Publish ${p.title}`,
        `What does ${p.title} say?`,
      ],
      onAsk: ask,
    });
  };
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  const front = frontId && site?.siteAddress ? site.siteAddress : null;
  const frontOpen = !!site?.siteOpen;
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {front ? (
          <button
            onClick={() => onOpen({
              title: "Your front page", subtitle: frontOpen ? "Public · your profile and what you published to it" : "Not public yet · only you can see it",
              kind: "note", body: frontOpen
                ? `${front}\n\nChange it by saying it: "publish this on my page: ...", "we're closed Mondays now".`
                : `${front}\n\nNo one else can open it yet. It goes public when you publish your website or put something on your page: "publish my website", "publish this on my page: ...".`,
              links: frontOpen ? [{ label: "Open your front page", url: front, primary: true }] : [],
              ask: ["What does my front page say?", "Publish this on my page: "], onAsk: ask,
            })}
            className="overflow-hidden rounded-xl border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]"
          >
            <div className="flex h-[88px] items-center justify-center" style={{ background: "var(--tint-blue)" }}>
              <i className="ti ti-home text-[22px]" style={{ color: "var(--tint-blue-fg)" }} aria-hidden="true" />
            </div>
            <div className="px-2.5 py-2.5">
              <div className="truncate text-[12px] opacity-50">Front page · {frontOpen ? "Live" : "Not public yet"}</div>
              <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug">Your front page</div>
            </div>
          </button>
        ) : null}
        {sorted.map((p) => (
          <button key={p.id} onClick={() => open(p)} className="overflow-hidden rounded-xl border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]">
            <div className="flex h-[88px] items-center justify-center" style={{ background: "var(--tint-green)" }}>
              <i className={`ti ti-${p.templateType === "post" ? "article" : "world"} text-[22px]`} style={{ color: "var(--tint-green-fg)" }} aria-hidden="true" />
            </div>
            <div className="px-2.5 py-2.5">
              <div className="truncate text-[12px] opacity-50">{pageKind(p)} · {pageState(p)}</div>
              <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug">{p.title}</div>
            </div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[12px] leading-relaxed opacity-45">Open one to read it. Changing it is a sentence in chat: "make it shorter", "rewrite the intro", "take it down", "publish it Tuesday". A published page changes live; "undo that" puts it back.</p>
    </>
  );
}

/* ── partners: proposed, agreed, sent (New feature 20) ─────────────────────── */

type PartnerRow = {
  id: number; status: string; partnerName: string | null; partnerEmail: string | null; partnerPhone: string | null;
  partnerWebsite: string | null; partnerAddress: string | null; partnerBusinessId: number | null; note: string | null;
  proposalMessage: string | null; proposalSentAt: string | Date | null; inviteSentAt: string | Date | null;
  createdAt: string | Date; incoming: boolean; onPlatform: boolean; theyConfirmed: boolean;
  partner: { id: number | null; name: string } | null;
};
type JointRow = {
  id: number; partnerBusinessId: number | null; partnerName: string | null; title: string; offer: string | null;
  sharedMessage: string | null; launchAt: string | Date | null; status: string; sentCampaignId: number | null;
};

/** His joint offers with this partner, newest first. */
function offersWith(p: PartnerRow, joint: JointRow[]): JointRow[] {
  const otherId = p.partner?.id ?? null;
  const name = (p.partnerName ?? "").trim().toLowerCase();
  return joint
    .filter((c) => (otherId ? c.partnerBusinessId === otherId : !c.partnerBusinessId && (c.partnerName ?? "").trim().toLowerCase() === name))
    .sort((a, b) => b.id - a.id);
}

/** Where a partner stands, from the rows alone: which shelf section, and the line for it. */
function partnerStage(p: PartnerRow, joint: JointRow[]): { section: "proposed" | "agreed" | "sent"; line: string; offer?: JointRow } {
  const offer = offersWith(p, joint)[0];
  if (p.status === "active") {
    if (offer?.status === "active") {
      const ahead = offer.launchAt && new Date(offer.launchAt as string).getTime() > Date.now();
      return { section: "sent", line: ahead ? `Joint offer goes out ${when(offer.launchAt)}` : "Joint offer shared with your customers", offer };
    }
    return { section: "agreed", line: offer ? "Agreed · joint offer drafted" : "Agreed · no offer drafted yet", offer };
  }
  if (p.incoming) return { section: "proposed", line: "They proposed this to you", offer };
  if (p.proposalSentAt) return { section: "proposed", line: `Pitch sent ${when(p.proposalSentAt)}`, offer };
  return { section: "proposed", line: p.proposalMessage ? "Pitch drafted, not sent" : "Added", offer };
}

/**
 * The Partners shelf: a list in three sections, proposed, agreed and sent (his half of a joint
 * offer gone to his own customers, or scheduled). Each opens its panel with what is on file
 * and the sentences that move it on. Nothing here sends: every chip is a sentence in chat, and
 * a send waits for his yes there.
 */
function PartnersShelf({ rows, joint, loading, onOpen, ask }: {
  rows: PartnerRow[]; joint: JointRow[]; loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void;
}) {
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Reading your partners…</div>;
  const live = rows.filter((p) => p.status !== "declined");
  const declined = rows.length - live.length;
  if (!live.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">No partners yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Say "find businesses near me to partner with" and pick the ones to track; they land here.{declined ? ` ${declined} declined ${declined === 1 ? "is" : "are"} not shown.` : ""}</p>
      </div>
    );
  }
  const nameOf = (p: PartnerRow) => p.partner?.name || p.partnerName || "A partner";
  const open = (p: PartnerRow) => {
    const name = nameOf(p);
    const stage = partnerStage(p, joint);
    const offer = stage.offer;
    const contact = [
      p.onPlatform ? "On Cram: the pitch goes in your thread with them" : p.partnerEmail ? `Email: ${p.partnerEmail}` : "No email on file",
      p.partnerPhone ? `Phone: ${p.partnerPhone}` : "",
      p.partnerAddress ? `Address: ${p.partnerAddress}` : "",
      p.note ? `Note: ${p.note}` : "",
    ].filter(Boolean);
    const body = stage.section === "proposed"
      ? [...contact, "", p.proposalMessage ? `The pitch:\n${p.proposalMessage}` : "No pitch drafted."]
      : [...contact, "", offer?.offer ? `The deal: ${offer.offer}` : "No deal recorded yet.",
        ...(offer?.launchAt ? [`Launch: ${when(offer.launchAt)}`] : []),
        ...(offer?.sharedMessage ? ["", `Your half, to your own customers:\n${offer.sharedMessage}`] : [])];
    const asks: string[] = [];
    if (stage.section === "proposed" && !p.incoming && !p.proposalSentAt && p.proposalMessage) asks.push(`Send the pitch to ${name} (partner #${p.id})`);
    if (stage.section === "agreed" && offer) asks.push(`Share joint offer #${offer.id} with my customers`);
    if (stage.section !== "sent") asks.push(`Mark ${name} (partner #${p.id}) as declined`);
    asks.push(`What is the latest with ${name} (partner #${p.id})?`);
    onOpen({
      about: { type: "record", id: p.id, label: `partner #${p.id} ${name}` },
      title: name,
      subtitle: stage.line,
      kind: "draft",
      body: body.join("\n"),
      ...(p.partnerWebsite ? { links: [{ label: "Their website", url: p.partnerWebsite }] } : {}),
      ask: asks,
      onAsk: ask,
      // What each side gives, typed here and said into the conversation as one sentence, so
      // the terms reach record_partner_deal in his own words. Nothing is recorded from here.
      ...(stage.section !== "sent" ? {
        controls: [{
          kind: "fields" as const,
          label: `Record the deal with ${name}`,
          fields: [
            { name: "we", placeholder: `What you give ${namePossessive(name)} customers` },
            { name: "they", placeholder: "What they give yours" },
            { name: "launch", placeholder: "Launch date (optional)" },
          ],
          submit: "Say it",
          onSubmit: (v: Record<string, string>) => {
            const we = (v.we ?? "").trim();
            const they = (v.they ?? "").trim();
            if (!we || !they) throw new Error("Say what each side gives.");
            const launch = (v.launch ?? "").trim();
            ask(`Record the deal with ${name} (partner #${p.id}): we give their customers ${we}; they give ours ${they}${launch ? `; launch ${launch}` : ""}.`);
          },
        }],
      } : {}),
    });
  };
  const sections: Array<{ key: "proposed" | "agreed" | "sent"; label: string }> = [
    { key: "proposed", label: "Proposed" },
    { key: "agreed", label: "Agreed" },
    { key: "sent", label: "Sent" },
  ];
  const staged = live.map((p) => ({ p, stage: partnerStage(p, joint) }));
  return (
    <div className="mt-2">
      {sections.map(({ key, label }) => {
        const inSection = staged.filter((x) => x.stage.section === key);
        return (
          <div key={key}>
            <h2 className="mt-5 text-[13px] font-medium opacity-55">{label} <span className="font-normal opacity-70">· {inSection.length}</span></h2>
            {inSection.length ? (
              <div className="mt-1 flex flex-col">
                {inSection.map(({ p, stage }) => (
                  <button key={p.id} onClick={() => open(p)} className="flex w-full items-center gap-3 border-t border-[var(--shell-line)] py-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px]">{nameOf(p)}</span>
                      <span className="mt-0.5 block truncate text-[12px] opacity-50">{[stage.line, p.onPlatform ? "on Cram" : p.partnerEmail ? "email on file" : "no email"].join(" · ")}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-1 border-t border-[var(--shell-line)] py-3 text-[12px] opacity-45">None.</p>
            )}
          </div>
        );
      })}
      <p className="mt-4 text-[12px] leading-relaxed opacity-45">
        Open one to see what is on file. Moving it on is a sentence in chat: "send the pitch", "record the deal", "share the offer with my customers". Sends wait for your yes, and your offer goes only to your own customers who take your email.{declined ? ` ${declined} declined ${declined === 1 ? "is" : "are"} not shown.` : ""}
      </p>
    </div>
  );
}

type SentRow = { id: string; kind: string; what: string; to: { name: string; detail?: string }; state: "held" | "sent" | "opened" | "failed"; at: string | Date; note?: string };
const STATE_WORD: Record<SentRow["state"], string> = { held: "Waiting for your yes", sent: "Sent", opened: "Opened", failed: "Failed" };

/**
 * The Sent shelf: a list, not a grid. A send has no face to show; what matters is who,
 * when and whether it is held, sent, opened or failed, and those read best in a column.
 */
function SentShelf({ rows, notRead, loading, onOpen, ask }: {
  rows: SentRow[]; /** The parts of the log the server could not read just now, in his words. */ notRead: string[];
  loading: boolean; onOpen: (c: PanelContent | null) => void; ask: (s: string) => void;
}) {
  const utils = trpc.useUtils();
  const approve = trpc.sent.approve.useMutation({
    onSuccess: (r) => { toast.success((r as { note?: string })?.note ?? "Sent"); utils.sent.shelf.invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const skip = trpc.sent.skip.useMutation({
    onSuccess: () => { toast.success("Skipped; nothing sent"); utils.sent.shelf.invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const [arming, setArming] = useState<string | null>(null);
  if (loading) return <div className="py-16 text-center text-[13px] opacity-40">Reading what went out…</div>;
  // Each part of the log that could not be read, named: never "Nothing has gone out yet" over a read that failed.
  const partLines = notRead.length ? (
    <div className="mt-4 rounded-xl border border-[var(--shell-line)] px-4 py-3 text-[12px] leading-relaxed opacity-70" role="status">
      {notRead.map((w) => <p key={w}>{w} could not be read just now.</p>)}
      <p className="opacity-70">Try again in a moment.</p>
    </div>
  ) : null;
  if (!rows.length && partLines) return partLines;
  if (!rows.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-[14px]">Nothing has gone out yet.</p>
        <p className="mt-2 text-[13px] opacity-50">Campaigns, review requests, texts and emails land here once they go, and anything held for your yes shows first.</p>
      </div>
    );
  }
  const held = rows.filter((r) => r.state === "held");
  const gone = rows.filter((r) => r.state !== "held");
  const open = (r: SentRow) => onOpen({
    title: r.what,
    subtitle: `${STATE_WORD[r.state]} · ${when(r.at)}`,
    kind: "outbound",
    state: r.state === "held" ? "held" : "sent",
    to: [r.to],
    total: 1,
    sentAt: r.state === "held" ? undefined : when(r.at),
    body: r.note,
    ask: r.state === "held" ? [`Send it`, `What is waiting for my yes?`] : [`What went to ${r.to.name}?`, `What have I sent this week?`],
    onAsk: ask,
  });
  const busy = approve.isPending || skip.isPending;
  const Row = ({ r }: { r: SentRow }) => (
    <div className="flex w-full items-center gap-3 border-t border-[var(--shell-line)] py-3">
      <button onClick={() => open(r)} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[14px]">{r.what} <span className="opacity-50">· {r.to.name}</span></span>
        <span className="mt-0.5 block truncate text-[12px] opacity-50">{[when(r.at), r.to.detail, r.note].filter(Boolean).join(" · ")}</span>
      </button>
      {r.state === "held" ? (
        // The yes, inline and in two steps: the first click shows what a second one does,
        // because a send is the one thing on this shelf that cannot be taken back.
        arming === r.id ? (
          <span className="flex shrink-0 items-center gap-2 text-[12px]">
            <span className="opacity-55">{r.kind === "review reply" ? `Post the reply to ${r.to.name}?` : `Send to ${r.to.name}?`}</span>
            <button disabled={busy} onClick={() => { approve.mutate({ id: r.id }); setArming(null); }} className="rounded-lg px-3 py-1.5 font-medium disabled:opacity-40" style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}>{r.kind === "review reply" ? "Yes, post" : "Yes, send"}</button>
            <button onClick={() => setArming(null)} className="opacity-55">No</button>
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-2">
            <button disabled={busy} onClick={() => setArming(r.id)} className="rounded-lg border border-[var(--shell-line-strong)] px-3 py-1.5 text-[12px] disabled:opacity-40">{r.kind === "review reply" ? "Post" : "Send"}</button>
            <button disabled={busy} onClick={() => skip.mutate({ id: r.id })} className="text-[12px] opacity-55 hover:opacity-100 disabled:opacity-40">Skip</button>
          </span>
        )
      ) : (
        <span className={`shrink-0 text-[12px] ${r.state === "failed" ? "opacity-80" : "opacity-50"}`}>{STATE_WORD[r.state]}</span>
      )}
    </div>
  );
  return (
    <div className="mt-2">
      {partLines}
      {held.length ? (
        <>
          <h2 className="mt-4 text-[13px] font-medium opacity-55">Waiting for your yes <span className="font-normal opacity-70">· {held.length}</span></h2>
          <div className="mt-1 flex flex-col">{held.map((r) => <Row key={r.id} r={r} />)}</div>
        </>
      ) : null}
      <h2 className="mt-6 text-[13px] font-medium opacity-55">Sent <span className="font-normal opacity-70">· {gone.length}</span></h2>
      <div className="mt-1 flex flex-col">{gone.map((r) => <Row key={r.id} r={r} />)}</div>
      <p className="mt-4 text-[12px] leading-relaxed opacity-45">Opens are known for campaign emails only; a text or a plain email says sent, never read.</p>
    </div>
  );
}

/**
 * What a document opens as.
 *
 * Built from what the row already carries. Anything we do NOT know is said rather than
 * guessed: a document whose fields have not been read back yet says so, because inventing
 * a tidy list of values here would be the same failure the provenance design exists to
 * prevent, one layer up.
 */
function openDocument(
  item: Record<string, unknown>,
  onOpen: (c: PanelContent | null) => void,
  ask: (sentence: string) => void,
  onWithdraw?: (id: number, title: string) => Promise<void>,
  onRelease?: (id: number, title: string) => Promise<void>,
): void {
  const title = String(item.title ?? "Untitled");
  const ready = String(item.status ?? "") === "ready";
  // HELD FOR HIS REVIEW is not "still a draft": it is finished and waits on his look, for a
  // reason the record holds (a clause to check, something that may be confidential). The shelf
  // used to call it a draft, with no reason and no way to release it but the chat.
  const held = String(item.status ?? "") === "needs_owner";
  const heldWhy = String(item.heldWhy ?? "").trim();
  // The records it was made from moved on since (Improvement 6): why, and the one sentence
  // that makes it again, first among the sentences below.
  const stale = (item.outOfDate ?? null) as { why: string; update: string } | null;

  const values: ValueRow[] = [
    {
      label: "Status",
      value: ready ? "Ready" : held ? "Held for your review" : "Still a draft",
      source: "record",
      from: ready ? "filed and openable" : held ? "finished; it waits for you to look and release it" : "not finished, so nothing can be sent from it",
    },
    ...(held && heldWhy && heldWhy !== String(item.onlyYou ?? "").trim() ? [{ label: "Why it is held", value: heldWhy, source: "record" as const, from: "what the check found when it was made" }] : []),
    // A letter only he can open until he sends it or shares its link (the desk, 10-15).
    ...(String(item.onlyYou ?? "").trim() ? [{ label: "Who can open it", value: String(item.onlyYou), source: "record" as const, from: "kept with the letter when it was made" }] : []),
    ...(stale ? [{ label: "Out of date", value: stale.why, source: "record" as const, from: "what it was made from has changed since" }] : []),
    ...(!stale && item.outOfDateUnchecked ? [{ label: "Out of date", value: "Could not be checked just now", source: "record" as const, from: "what it was made from could not be read" }] : []),
  ];
  if (item.address) {
    values.push({
      label: "Property",
      value: String(item.address),
      source: "record",
      from: "from the property on the deal",
    });
  }
  if (item.dealTitle) {
    values.push({
      label: "For",
      value: String(item.dealTitle),
      source: "record",
      from: "the deal this document was made on",
    });
  }
  if (item.createdAt) {
    values.push({
      label: "Made",
      value: when(item.createdAt),
      source: "record",
      from: "when it was built, from the round on file at the time",
    });
  }

  const docId = Number(item.id);
  onOpen({
    // What "it" means while this is open, and what the panel compares with the draft before (Improvement 4).
    ...(Number.isInteger(docId) && docId > 0 ? { about: { type: "document" as const, id: docId, label: title } } : {}),
    title,
    subtitle: held ? "Held for your review" : stale ? "Out of date" : ready ? "Ready" : "Draft",
    kind: "document",
    values,
    // Sentences, from what is true of THIS document. A draft is not offered for sending.
    ask: [
      ...(stale ? [stale.update] : []),
      ...(ready
        ? ["What is still blank on this?", "Who should this go to?", `Which deal is ${title} for?`]
        : held
          // Finished and waiting on him: nothing to "finish".
          ? ["Why is this held?", `Which deal is ${title} for?`]
          : ["What is still blank on this?", "Finish this one"]),
    ],
    onAsk: ask,
    // A held document is read before it is released: its own page opens for him while it is held.
    ...(held && item.shareUrl ? { links: [{ label: "Open it", url: String(item.shareUrl), primary: true }] } : {}),
    // A READY one opens as the chat's card does (the tester's retest, 10-12, T1: "openable" with nothing to open): the
    // PDF, shown in this panel, Download PDF, the Word file when the paper is one, and its deal.
    ...(ready && item.pdfUrl ? { links: readyLinks(item) } : {}),
    ...(onWithdraw || (held && onRelease) ? {
      controls: [
        ...(held && onRelease ? [{
          kind: "button" as const, label: "Release",
          confirm: `Release it once you have read it: it may then be opened and sent. ${heldWhy ? `It was held because: ${heldWhy}` : "It was held for your review."}`,
          onClick: () => onRelease(Number(item.id), title),
        }] : []),
        ...(onWithdraw ? [{
          kind: "button" as const, label: "Delete", danger: true,
          confirm: "Off the shelf and its link stops opening. Anything already sent stays sent. Say \"bring it back\" to restore it.",
          onClick: () => onWithdraw(Number(item.id), title),
        }] : []),
      ],
    } : {}),
  });
}

function Card({
  item, earlier, onOpen, ask, onWithdraw, onRelease,
}: {
  item: Record<string, unknown>;
  earlier: number;
  onOpen: (c: PanelContent | null) => void;
  ask: (sentence: string) => void;
  onWithdraw?: (id: number, title: string) => Promise<void>;
  onRelease?: (id: number, title: string) => Promise<void>;
}) {
  const title = String(item.title ?? "Untitled");
  const status = String(item.status ?? "");
  // Its OWN kind. Every card used to be painted with the document tint and carry the same
  // page icon, so a survey, a flyer and a letter of intent were one indistinguishable
  // wall of colour. A kind we have no family for gets the neutral card, not a guess.
  const { tint, icon } = faceFor(item.kind);

  return (
    <button
      onClick={() => openDocument(item, onOpen, ask, onWithdraw, onRelease)}
      className="overflow-hidden rounded-xl border border-[var(--shell-line)] text-left transition hover:border-[var(--shell-line-strong)]"
    >
      <div
        className="flex h-[88px] items-center justify-center"
        style={{ background: tint ? `var(--tint-${tint})` : "var(--shell-hover)" }}
      >
        <i
          className={`ti ti-${icon} text-[22px]`}
          style={{ color: tint ? `var(--tint-${tint}-fg)` : "var(--shell-fg)", opacity: tint ? 1 : 0.4 }}
          aria-hidden="true"
        />
      </div>
      <div className="px-2.5 py-2.5">
        <div className="line-clamp-2 text-[13px] leading-snug">{title}</div>
        {/* Which deal it is for, when the title does not already say it. */}
        {/* parse-only: display, the deal's title not printed twice */ item.dealTitle && !title.toLowerCase().includes(String(item.dealTitle).toLowerCase()) ? (
          <div className="mt-0.5 truncate text-[12px] opacity-60">For {String(item.dealTitle)}</div>
        ) : null}
        <div className="mt-1 text-[12px] opacity-50">
          {/* Status in WORDS, never a colour. A shelf of green and red is a dashboard. */}
          {nameOnCard(item.kind, title, item.paper) ? `${nameOnCard(item.kind, title, item.paper)} \u00b7 ` : ""}
          {statusOnCard(item)}
          {when(item.createdAt) ? ` \u00b7 ${when(item.createdAt)}` : ""}
          {earlier ? ` \u00b7 ${earlier} earlier draft${earlier === 1 ? "" : "s"}` : ""}
        </div>
      </div>
    </button>
  );
}
