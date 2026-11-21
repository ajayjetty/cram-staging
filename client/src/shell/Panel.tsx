/**
 * The side panel: what you are looking at, while you keep talking.
 *
 * Closed by default and closed most of the time. It opens because the conversation
 * produced something worth looking at, never because somebody navigated to it.
 *
 * ## Why cards belong here and not in the thread
 *
 * They used to render in BOTH, which is how the owner read the same list twice in one
 * answer and how a caveat printed on a card printed again underneath it. One home for a
 * card makes that impossible rather than merely guarded against.
 *
 * It also gives a card room. A deal list squeezed into a 720px conversation has to choose
 * between columns; the same list in a 480px panel beside the conversation shows the stage,
 * the rate and who is waiting without dropping anything.
 *
 * ## The rule this surface lives by
 *
 * NOTHING HERE HAS AN ACTION BUTTON, with exactly one exception: an approval, where
 * something is genuinely held and waiting on the owner. Everything else offers the same
 * two affordances, ask about this, or close it.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { ValueList, BeforeItGoes, type ValueRow } from "./Provenance";
import { trpc } from "@/lib/trpc";
import type { OpenThing } from "@shared/openThing";
import type { ListTable } from "@shared/cards";
import { ACTION_OF_LINK, type DocLook } from "@shared/looks";
import { actionButton, btn, DocChip } from "@/lib/looks";
import { sortedRows, tableCsv } from "@shared/listTable";
import { WorkbookView } from "./Workbook";
import { DocumentFields } from "@/components/DocumentPanel";


export type PanelContent = {
  /** Which live panel this is, for one that keeps itself current while shown (reportReads.ts). */
  key?: string;
  /** What the owner is looking at, in their words. */
  title: string;
  /** A line under the title: dates, counts, status. Never a warning. */
  subtitle?: string;
  /**
   * Lines under the title that he must be able to read whole: each on its own line, wrapped, never cut off (the
   * reads panel's status, time and what he can do; the owner's screen, 10-10: one long line was cut mid-word and
   * the time and what he can do, which came after it, were never seen).
   */
  lines?: string[];
  /**
   * What kind of thing it is, which decides how the body reads.
   *
   * `note` is for anything not yet given a shape, and it renders plain text
   * rather than guessing at a layout.
   */
  kind?: "document" | "list" | "stack" | "approval" | "note" | "media" | "draft" | "outbound" | "work" | "workbook";
  /** For `workbook`: the upload whose saved rows it shows as a spreadsheet (Workbook.tsx). */
  workbook?: { documentId: number; fileName: string };
  /** A row's table opened in the panel (a saved file of this chat's): Workbook.tsx workbookPanel. */
  onOpenSheet?: (documentId: number, fileName: string) => void;
  /** For `document`: every field with where it came from. */
  values?: ValueRow[];
  /** For `list`: the rows, already in the order the answer chose. */
  rows?: Array<{ name: string; meta?: string; right?: string; hint?: string;
    /** A section's title among the rows (a person's card: Who, Permission to contact, Deals; contactCard.ts). */
    heading?: boolean;
    /** A page the row is (a document made for them): its name opens it. */
    href?: string;
    /** A word that needs his eye beside the row ("out of date since Oct 20"). */
    flag?: string;
    /** How the word at the right reads (#89): working amber with a moving dot, good green with a check, gap red. */
    tone?: RowTone;
    /** A file the row is (a lease he uploaded): opened and downloaded from here (the test lane's Flow 4, 10-14). */
    file?: { open: string; download: string };
    /** A file whose saved rows open as a table (an upload with spaces saved). */
    sheet?: { documentId: number; fileName: string };
    /** Its earlier versions, folded under it (11-05): each kept and reachable. */
    earlier?: Array<{ name: string; meta?: string; href?: string }> }>;
  /** For `list`: every record as a table to sort, open one by one and download (shared/cards.ts ListTable). */
  table?: ListTable;
  /** The search's other matches when the answer names the ones it is about (shared/cards.ts ListCard.rest): one tap away. */
  rest?: { rows: Array<{ name: string; meta?: string; right?: string }>; tableRows?: ListTable["rows"] };
  /** For `stack`: the pieces one ask produced, including the ones that never went out. */
  pieces?: Array<{ name: string; meta?: string; done?: boolean }>;
  /** For `approval`: what is held, and the two things worth a look before it goes. */
  held?: { what: string; to?: string; worthALook: string[] };
  /** Sentences the owner can say about this. Always full sentences, never commands. */
  ask?: string[];
  /** For `outbound` and `work`: the state decides what the body says. */
  state?: string;
  /** For `outbound`: who it reaches, by name. */
  to?: Array<{ name: string; detail?: string }>;
  total?: number;
  worthALook?: string[];
  sentAt?: string;
  /** For `work`: the plan, in order. */
  steps?: Array<{ title: string; state: string; when?: string }>;
  when?: string;
  needsYou?: string;
  /** Buttons the card carries. Only `outbound` in the held state ever has one. */
  actions?: Array<{ label: string; prompt: string }>;
  /**
   * Where the thing IS: the PDF, the Word file, the deal page. Every card kind may carry
   * these; the letter-of-intent card carried three and the panel drew none of them, so
   * the owner opened "Letter of intent" and got one line of note and no letter.
   */
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; /** What it does, typed (shared/cards.ts): its colour. */ icon?: "file" | "download" | "open" | "deal" }>;
  /** The document it is, by its kind's look (shared/looks.ts): its chip beside the title. */
  look?: DocLook;
  /** For `draft`: what is NOT filled, each with the one thing that would fill it. */
  blanks?: Array<{ label: string; why: string }>;
  /** For `draft`: roughly how long the writing is. */
  wordCount?: number;
  /** For `media`: the pictures themselves, large. */
  media?: Array<{ url: string; kind?: "image" | "video"; label?: string; alt?: string }>;
  /** For `note`, and the server's own text under any other kind. */
  body?: string;
  /** Sending the owner back into the conversation with this thing in focus. */
  onAsk?: (sentence: string) => void;
  /**
   * WHAT THIS IS (Improvement 4): sent with the next message, so "it" means the thing open
   * here. A document's panel also shows what changed since its draft before.
   */
  /** A person's card (contactCard.ts): drawn without the chat's Now line above it. */
  personCard?: boolean;
  about?: OpenThing;
  /**
   * THE RECORD ITSELF, BY ITS OWN ADDRESS (tracker 21-25 T4): what this chat made (a document /d/<slug>, a website's or a page's
   * draft or live address from its kind's openOf), shown framed in the panel: the thing, never a copy of the card under the answer.
   */
  frame?: string;
  /**
   * The writes this thing takes, as controls. The same writes the conversation's doors
   * make, on the same procedures, so a stage moved here and a stage said out loud are
   * one code path. Each control is one change; there is no form.
   */
  controls?: Control[];
};

export type Control =
  | { kind: "select"; label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => Promise<void> | void }
  | { kind: "text"; label: string; placeholder?: string; value?: string; submit: string; multiline?: boolean; onSubmit: (v: string) => Promise<void> | void }
  | { kind: "fields"; label: string; fields: Array<{ name: string; placeholder: string; value?: string; options?: Array<{ value: string; label: string }>; /** A day or a number is typed as one (g5-rent). */ type?: "text" | "date" | "number" }>; submit: string; onSubmit: (v: Record<string, string>) => Promise<void> | void }
  | { kind: "button"; label: string; danger?: boolean; confirm?: string; onClick: () => Promise<void> | void };

export function Panel({ content: opened, reads, now, rest, kept, pinned = false, onClose, onHide, onLink }: {
  content: PanelContent | null;
  /**
   * THIS CHAT'S FILES AND THEIR READS (the owner's top priority, 10-21), kept apart from what is open: an answer, a record or a
   * document opening never takes them off. They stand under what is happening now, above what is open.
   */
  reads?: PanelContent | null;
  /**
   * THE WORKSPACE OF THIS CHAT (the owner's priority, 10-21, #87): what is happening now, always at the top (Workspace.tsx
   * NowPart); and, when nothing is opened, what this chat did, what he can do next and what he can do while he waits.
   */
  now?: ReactNode;
  rest?: ReactNode;
  /** What stays reachable above whatever is opened (the documents this chat made or changed, with their Open buttons). */
  kept?: ReactNode;
  /** Kept open beside the chat (a desk's width): nothing to close but what is opened. */
  pinned?: boolean;
  onClose: () => void;
  /** Close the panel where it is kept open beside the chat (the owner 11-05: it can be collapsed and closed). */
  onHide?: () => void;
  /** The shell's chance to answer an in-app link itself (a deal opens here, a place navigates without a reload). True when it did. */
  onLink?: (href: string) => boolean;
}) {
  /**
   * Escape closes it. The panel is a thing you glance at and dismiss, and the close button
   * is in the far corner from where the eye is. Registered unconditionally so the hook
   * order never changes with `content`.
   */
  const content = opened ?? null;
  /** Folded to its title: the panel stays, its body out of the way (the owner 11-05). */
  const [folded, setFolded] = useState(false);
  /** This chat's files, under what is happening now. */
  const readsAbove = reads ?? null;
  /** Something to close: what is opened, or the panel itself where it is not kept open. */
  const closes = !!content || !pinned;
  useEffect(() => {
    if (!closes) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closes, onClose]);

  /**
   * A NEW THING OPENS AT ITS TOP.
   *
   * The panel kept the scroll of whatever was open before, so a terms change opened the
   * deal halfway down, below the very terms that had just changed. When what is shown
   * changes (a different title or subtitle), the panel goes back to the top; a refresh of
   * the same thing keeps its place.
   */
  const scroller = useRef<HTMLDivElement | null>(null);
  const shownKey = content ? `${content.title}|${content.subtitle ?? ""}` : "this chat";
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); setDoc(null); }, [shownKey]);
  /** A letter opened from a row, shown here beside the chat (the owner 11-05); the list one tap back. */
  const [doc, setDoc] = useState<{ url: string; name: string } | null>(null);
  const openHere = (href: string, name: string): boolean => {
    if (onLink?.(href)) return true;
    if (href.startsWith("http") && !href.startsWith(window.location.origin)) return false;
    setDoc({ url: href, name }); scroller.current?.scrollTo({ top: 0 }); return true;
  };

  if (!content && !readsAbove && !now) return null;
  /** A workbook takes the whole panel, widened beside the chat (Shell.tsx), with its own scroll both ways. */
  const sheet = content?.kind === "workbook" && content.workbook ? content.workbook : null;

  return (
    <>
      {/*
        A SHEET WHEN THERE IS NO ROOM, A COLUMN WHEN THERE IS.

        It was 480 fixed pixels at every width. Beside a 240px rail that leaves a 1280px
        laptop 560px of conversation, and a 1024px screen barely 300, narrower than the
        phone, with the 720px measure the whole layout is built around collapsing on the
        one surface that matters. Below that it simply did not fit.

        So under `lg` it stops taking space from the conversation and slides over it
        instead, which is the same gesture as the phone's sheet. The scrim only exists in
        that mode: on a wide screen the panel sits BESIDE the conversation and the
        conversation stays live, which is the whole point of looking and talking at once.
      */}
      {pinned ? null : (
        <div
          onClick={onClose}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 right-0 z-50 flex w-full ${sheet ? "max-w-none" : "max-w-[480px]"} flex-col animate-in fade-in slide-in-from-right-8 duration-200 ease-out border-l border-[var(--shell-line)] bg-[var(--shell-panel)] shadow-2xl lg:static lg:z-auto lg:h-full ${sheet ? "lg:w-full" : "lg:w-[480px]"} lg:max-w-none lg:shrink-0 lg:shadow-none`}
      >
      {/* RESULTS OPEN AS A TAB OVER THE PANEL (spec A3): the chat's panel stays one tap back, never replaced. */}
      {content && now && !content.personCard ? (
        <nav aria-label="Panel tabs" className="flex items-end gap-1 border-b border-[var(--shell-line)] px-3 pt-2 text-[12.5px]">
          <button onClick={onClose} className="rounded-t-md px-3 py-1.5 opacity-55 transition hover:opacity-100">This chat</button>
          <span className="-mb-px flex min-w-0 items-center gap-1.5 rounded-t-md border border-b-0 border-[var(--shell-line)] bg-[var(--shell-panel)] px-3 py-1.5 font-medium">
            <span className="truncate">{content.title}</span>
          </span>
        </nav>
      ) : null}
      <header className="flex items-start justify-between gap-3 border-b border-[var(--shell-line)] px-4 py-3">
        {content?.look ? <DocChip look={content.look} size={32} /> : null}
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-[14px] font-medium leading-snug">{content ? content.title : "This chat"}</h2>
          {content?.subtitle && (
            <p className="mt-0.5 break-words text-[12px] opacity-50">{content.subtitle}</p>
          )}
          {content?.lines?.filter(Boolean).map((line, i) => (
            <p key={i} className={`${i === 0 ? "mt-0.5" : "mt-1"} text-[12px] leading-snug ${i === 0 ? "opacity-70" : "opacity-50"}`}>{line}</p>
          ))}
        </div>
        <button onClick={() => setFolded((f) => !f)} aria-label={folded ? "Open the panel" : "Fold the panel"}
          className="shrink-0 rounded-md p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100">
          {folded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        {!closes && onHide ? (
          <button onClick={onHide} aria-label="Close panel" className="shrink-0 rounded-md p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100"><X className="h-4 w-4" /></button>
        ) : null}
        {closes ? (
          <button
            onClick={onClose}
            aria-label={content && pinned ? "Back to this chat" : "Close panel"}
            className="shrink-0 rounded-md p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      {folded ? null : sheet ? <WorkbookView key={sheet.documentId} documentId={sheet.documentId} /> : (
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {/* NOW STAYS IN VIEW UNDER THE TITLE (#102, the owner 10-22: it slid up under the title while a turn ran and the rows
            below it grew): held at the top of the panel's scroll, on the panel's own background. */}
        {/* A PERSON'S CARD CARRIES NO CHAT LINE (Stable 1.0 item 1, the owner 10-28: "Now: nothing is running" sat inside it). */}
        {/* THE BUTTONS ARE THIS CHAT'S (the owner 11-05): an answer opened over it starts on its own rows. */}
        {now && !content ? <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-1 max-h-[55vh] overflow-y-auto bg-[var(--shell-panel)] px-4 pt-4">{now}</div> : null}
        {readsAbove ? (
          <section aria-label="Files in this chat" className="mb-5 rounded-lg border border-[var(--shell-line)] px-3 py-3">
            <div className="text-[13px] font-medium">{readsAbove.title}</div>
            {readsAbove.lines?.filter(Boolean).map((line, i) => (
              <p key={i} className={`mt-0.5 text-[12px] leading-snug ${i === 0 ? "opacity-70" : "opacity-50"}`}>{line}</p>
            ))}
            <div className="mt-2"><Body content={readsAbove} /></div>
          </section>
        ) : null}
        {!content ? rest : (<>
        {/* An answer list is its own rows only (the owner 11-05: a deal's documents tab showed this chat's files under it). */}
        {content.kind === "list" ? null : kept}
        {doc ? (
          <div>
            <button onClick={() => setDoc(null)} className={`${btn("quiet").className} mb-2`}>Back to {content.title}</button>
            <div className="text-[13px] font-medium">{doc.name}</div>
            <iframe src={doc.url} title={doc.name} className="mt-2 h-[70vh] w-full rounded-lg border border-[var(--shell-line)] bg-white" />
          </div>
        ) : <Body content={content} openHere={openHere} />}
        {content.about?.type === "document" && (content.about.id || content.about.slug) ? (
          <SinceLastDraft id={content.about.id} slug={content.about.slug} />
        ) : null}

        {/*
          THE DOCUMENT ITSELF. A letter card opened to four buttons and no letter; the
          owner said "I still can't see the content of the PDF". When a link is a PDF the
          panel shows it, and the buttons sit under it for saving and editing.
        */}
        {content.frame ? (
          <iframe src={content.frame} title={content.title} className="mt-4 h-[62vh] w-full rounded-lg border border-[var(--shell-line)] bg-white" />
        ) : null}
        {/*
          ITS FIELDS AND VERSIONS, under the paper itself (the owner's queue 11-05; desk ruling (a)): each field with where it comes from,
          a deal term or a record's field edited on its record and the paper made again, the earlier versions folded and kept. The one
          change to this surface's no-action rule: he asked to edit the document beside the chat.
        */}
        {content.kind === "document" && content.about?.type === "document" && content.about.id != null ? <DocumentFields documentId={content.about.id} /> : null}
        {(() => {
          if (content.frame) return null;
          // A page we host (the front page /p/<id>, a landing page /s/<slug>) is shown in
          // the panel itself: "show me my front page" should show it, not print a link.
          // parse-only: URL syntax
          const page = content.links?.find((l) => l.url && /\/(p|s)\/[^/?#]+\/?$/.test(new URL(l.url, window.location.origin).pathname) && l.url.startsWith(window.location.origin));
          // parse-only: file extension or MIME type
          if (!page || content.links?.some((l) => l.url && l.url.includes(".pdf"))) return null;
          return (
            <iframe
              src={page.url}
              title={content.title}
              className="mt-4 h-[62vh] w-full rounded-lg border border-[var(--shell-line)] bg-white"
            />
          );
        })()}
        {(() => {
          // parse-only: file extension or MIME type
          const pdf = content.links?.find((l) => l.url && l.url.includes(".pdf") && !l.url.includes("download=1"));
          return pdf ? (
            // HIS OWN FILE, FROM THIS PAGE'S OWN ADDRESS (3200, 11-05: the letter frame showed the sign-in page): a card's link is
            // built on the server's configured address, which may not be the one he signed in on, so its sign-in never reached the
            // frame. The same path, on this origin. parse-only: URL syntax
            <iframe
              src={(() => { const u = new URL(pdf.url!, window.location.origin); return u.pathname + u.search; })()}
              title={content.title}
              className="mt-4 h-[62vh] w-full rounded-lg border border-[var(--shell-line)] bg-white"
            />
          ) : null;
        })()}

        {content.links?.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {content.links.map((l) => (
              <a
                key={`${l.label}-${l.url ?? l.link}`}
                href={l.url ?? l.link}
                target={l.url ? "_blank" : undefined}
                rel={l.url ? "noreferrer" : undefined}
                onClick={(e) => {
                  // An in-app link is the shell's to answer: a deal opens in this panel,
                  // a place navigates without reloading the app. A full navigation on
                  // "View deal" lost the conversation and landed on the list.
                  if (!l.url && l.link && onLink?.(l.link)) e.preventDefault();
                }}
                // What it does, by its typed icon (shared/looks.ts ACTION_OF_LINK): the primary filled, the others outlined.
                className={actionButton(l.icon ? ACTION_OF_LINK[l.icon] : null, !!l.primary).className}
                style={actionButton(l.icon ? ACTION_OF_LINK[l.icon] : null, !!l.primary).style}
              >
                {l.label}
              </a>
            ))}
          </div>
        ) : null}

        {content.controls?.length ? (
          <div className="mt-5 border-t border-[var(--shell-line)] pt-4">
            <div className="text-[12px] opacity-45">Change</div>
            <div className="mt-2 flex flex-col">
              {content.controls.map((c, i) => <ControlRow key={`${c.label}-${i}`} control={c} first={i === 0} />)}
            </div>
          </div>
        ) : null}

        {/*
          The chips. Full sentences in the owner's words, never a command to memorise, and
          never a generic suggestion: they are written from what is actually true of THIS
          thing. A chip offering to draft a letter for a deal that already has one is worse
          than no chip at all.
        */}
        {content.ask?.length ? (
          <div className="mt-5 border-t border-[var(--shell-line)] pt-4">
            <div className="text-[12px] opacity-45">Ask about this</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {content.ask.map((s) => (
                <button
                  key={s}
                  onClick={() => content.onAsk?.(s)}
                  className={`text-left ${btn("chip").className}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        </>)}
      </div>
      )}
      </aside>
    </>
  );
}


const field = "w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[13px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]";
const sendBtn = btn("primary").className;
const sendStyle = { background: "var(--shell-send)", color: "var(--shell-send-fg)" } as const;

/**
 * One control, one change. A select applies on choice. Text and fields open on a click
 * and close on submit, so a panel with six possible changes still reads as six quiet
 * rows. A dangerous button asks once, inline, and never with a dialog: the viewer shows
 * none, and a dialog is the wrong register for "archive" anyway.
 */
function ControlRow({ control, first }: { control: Control; first: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [arm, setArm] = useState(false);
  const [text, setText] = useState(control.kind === "text" ? control.value ?? "" : "");
  const [vals, setVals] = useState<Record<string, string>>(() =>
    control.kind === "fields" ? Object.fromEntries(control.fields.map((f) => [f.name, f.value ?? ""])) : {});
  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true);
    try { await fn(); setOpen(false); setArm(false); }
    catch (e) { toast.error((e as Error)?.message || "That did not go through."); }
    finally { setBusy(false); }
  };
  const border = first ? "" : "border-t border-[var(--shell-line)]";

  if (control.kind === "select") {
    return (
      <label className={`flex items-center justify-between gap-3 py-2.5 ${border}`}>
        <span className="text-[13px]">{control.label}</span>
        <select
          value={control.value}
          disabled={busy}
          onChange={(e) => void run(() => control.onChange(e.target.value))}
          className="max-w-[55%] rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-2 py-1.5 text-[13px] outline-none"
        >
          {control.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    );
  }
  if (control.kind === "button") {
    return (
      <div className={`flex items-center justify-between gap-3 py-2.5 ${border}`}>
        {/* THE LABEL ONCE (the test lane, 10-13, #18: a letter's panel read "Approve and email it to ..." twice, the row's
            words and its button): before it is pressed the button carries it; once pressed, the words stand beside Yes. */}
        {control.confirm && !arm ? null : <span className="text-[13px]">{control.label}</span>}
        {control.confirm && !arm ? (
          <button onClick={() => setArm(true)} className={`${btn("secondary").className} ${control.danger ? "text-red-400" : ""}`}>
            {control.label}
          </button>
        ) : (
          <div className="flex items-center gap-2">
            {control.confirm && <span className="text-[12px] opacity-55">{control.confirm}</span>}
            <button disabled={busy} onClick={() => void run(control.onClick)} className={`${sendBtn} ${control.danger ? "bg-red-500/90 text-white" : ""}`} style={control.danger ? undefined : sendStyle}>
              {busy ? "…" : "Yes"}
            </button>
            {control.confirm && <button onClick={() => setArm(false)} className="text-[12px] opacity-55">No</button>}
          </div>
        )}
      </div>
    );
  }
  // text and fields: a disclosure row
  return (
    <div className={`py-2.5 ${border}`}>
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-3 text-left">
        <span className="text-[13px]">{control.label}</span>
        <span className="text-[12px] opacity-45">{open ? "Close" : "Edit"}</span>
      </button>
      {open && control.kind === "text" && (
        <div className="mt-2 flex flex-col gap-2">
          {control.multiline
            ? <textarea className={`${field} min-h-[72px]`} value={text} placeholder={control.placeholder} onChange={(e) => setText(e.target.value)} autoFocus />
            : <input className={field} value={text} placeholder={control.placeholder} onChange={(e) => setText(e.target.value)} autoFocus />}
          <div><button disabled={busy || !text.trim()} onClick={() => void run(() => control.onSubmit(text.trim()))} className={sendBtn} style={sendStyle}>{busy ? "…" : control.submit}</button></div>
        </div>
      )}
      {open && control.kind === "fields" && (
        <div className="mt-2 flex flex-col gap-2">
          {control.fields.map((f) => f.options ? (
            <select key={f.name} className={field} value={vals[f.name] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))}>
              <option value="">{f.placeholder}</option>
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input key={f.name} className={field} type={f.type ?? "text"} aria-label={f.placeholder} value={vals[f.name] ?? ""} placeholder={f.placeholder} onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))} />
          ))}
          <div><button disabled={busy || !Object.values(vals).some((v) => v.trim())} onClick={() => void run(() => control.onSubmit(vals))} className={sendBtn} style={sendStyle}>{busy ? "…" : control.submit}</button></div>
        </div>
      )}
    </div>
  );
}

function Body({ content, openHere }: { content: PanelContent; /** A row's link opened beside the chat; true when it was. */ openHere?: (href: string, name: string) => boolean }) {
  if (content.kind === "draft") return <DraftBody content={content} />;
  if (content.kind === "outbound") return <OutboundBody content={content} />;
  if (content.kind === "work") return <WorkBody content={content} />;
  if (content.kind === "media" && content.media?.length) return <MediaBody content={content} />;
  if (content.kind === "document" && content.values?.length) return <ValueList rows={content.values} />;

  if (content.kind === "approval" && content.held) {
    return (
      <BeforeItGoes
        what={content.held.what}
        to={content.held.to}
        worthALook={content.held.worthALook}
      />
    );
  }

  if (content.kind === "list" && content.table?.rows.length) return <TableBody table={content.table} note={content.body} rest={content.rest?.tableRows} />;

  if (content.kind === "list" && content.rows?.length) {
    return (
      <div className="flex flex-col">
        {content.rows.map((r, i) => r.heading ? (
          <div key={`${r.name}-${i}`} className={`text-[11px] font-medium uppercase tracking-wide opacity-45 ${i ? "pt-5" : ""} pb-1`}>{r.name}</div>
        ) : (
          <div
            key={`${r.name}-${i}`}
            title={r.hint}
            className={`flex items-baseline justify-between gap-3 py-2.5 ${
              i && !content.rows![i - 1].heading ? "border-t border-[var(--shell-line)]" : ""
            }`}
          >
            <div className="min-w-0">
              <div className="text-[13px]">{r.href ? <a href={r.href} target="_blank" rel="noreferrer" onClick={(e) => { if (openHere?.(r.href!, r.name)) e.preventDefault(); }} className="underline-offset-2 hover:underline">{r.name}</a> : r.name}</div>
              {r.meta && <div className="mt-0.5 text-[12px] opacity-50">{r.meta}</div>}
              {r.flag && <div className="mt-0.5 text-[12px] text-[var(--shell-gap,#b45309)]">{r.flag}</div>}
              {r.earlier?.length ? (
                <details className="mt-1 text-[12px]">
                  <summary className="cursor-pointer opacity-60 hover:opacity-100">Earlier versions ({r.earlier.length})</summary>
                  <ul className="mt-1 space-y-1 pl-3">{r.earlier.map((e, j) => (
                    <li key={j}>{e.href ? <a href={e.href} target="_blank" rel="noreferrer" onClick={(ev) => { if (openHere?.(e.href!, e.name)) ev.preventDefault(); }} className="underline-offset-2 hover:underline">{e.name}</a> : e.name}{e.meta ? <span className="opacity-50"> · {e.meta}</span> : null}</li>
                  ))}</ul>
                </details>
              ) : null}
            </div>
            {r.sheet && content.onOpenSheet ? (
              <button onClick={() => content.onOpenSheet?.(r.sheet!.documentId, r.sheet!.fileName)} className={`shrink-0 ${btn("secondary").className}`}>
                Open the table
              </button>
            ) : r.file ? (
              <div className="flex shrink-0 gap-3 text-[12px]">
                <a href={r.file.open} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:underline">Open</a>
                <a href={r.file.download} className="opacity-70 underline-offset-2 hover:underline hover:opacity-100">Download</a>
              </div>
            ) : r.right && <RowRight right={r.right} tone={r.tone} />}
          </div>
        ))}
        {content.rest?.rows.length ? <OtherMatches rows={content.rest.rows} /> : null}
        {/* Under the rows, the records whole when the card carries them (a campaign's email as written; night #12), or its
            note: a list panel showed its rows only, so the panel added nothing to the card. */}
        {content.body && (
          <div className="mt-3 whitespace-pre-wrap rounded-xl border border-[var(--shell-line)] p-3 text-[13px] leading-relaxed opacity-85">
            {content.body}
          </div>
        )}
      </div>
    );
  }

  if (content.kind === "stack" && content.pieces?.length) {
    return (
      <div className="flex flex-col gap-3">
        {content.pieces.map((p) => (
          /*
            A piece that never went out is shown, greyed, rather than hidden. It is often
            the most useful row on the screen, and a shelf that shows only successes is
            lying by omission.
          */
          <div key={p.name} className={p.done === false ? "opacity-55" : undefined}>
            <div className="text-[13px]">{p.name}</div>
            {p.meta && <div className="mt-0.5 text-[12px] opacity-50">{p.meta}</div>}
          </div>
        ))}
      </div>
    );
  }

  // THE THING ITSELF IS SHOWN, NO FILLER ABOVE IT (screen-rules N3: an open letter read "Nothing to show here yet" over its frame).
  if (!content.body) return null;
  return <p className="text-[13px] leading-relaxed opacity-70">{content.body}</p>;
}

/**
 * Something written, with what is NOT filled leading.
 *
 * A letter of intent with five unfilled lines reads as finished, we measured one on the
 * live account, letterhead and date and address filled, five placeholders, stored as
 * ready. Putting the holes under the text means nobody scrolls to them.
 */
function DraftBody({ content }: { content: PanelContent }) {
  const blanks = content.blanks ?? [];
  return (
    <div>
      {blanks.length > 0 && (
        <div
          className="mb-4 rounded-xl px-3.5 py-3"
          style={{ background: "var(--tint-orange)", color: "var(--tint-orange-fg)" }}
        >
          <p className="text-[13px] font-medium">
            {blanks.length === 1 ? "One thing is still blank" : `${blanks.length} things are still blank`}
          </p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {blanks.map((b) => (
              <li key={b.label} className="text-[12.5px] leading-relaxed">
                <span className="font-medium">{b.label}</span>
                {b.why ? <span className="opacity-80">, {b.why}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* An EMPTY array is a claim and worth saying out loud. Omitted means nobody
          checked, and we do not say anything we did not check. */}
      {content.blanks && blanks.length === 0 && (
        <p className="mb-4 text-[12.5px]" style={{ color: "var(--tint-green-fg)" }}>
          Every blank found on the form is filled. A blank written another way would not have been found, so read it before it goes.
        </p>
      )}

      {content.wordCount ? (
        <p className="mb-2 text-[12px] opacity-45">About {content.wordCount.toLocaleString()} words</p>
      ) : null}

      <div className="whitespace-pre-wrap text-[13.5px] leading-[1.75] opacity-90">{content.body ?? ""}</div>
    </div>
  );
}

function MediaBody({ content }: { content: PanelContent }) {
  const [saving, setSaving] = useState<string | null>(null);

  /**
   * Fetched as a blob rather than linked with `download`.
   *
   * The images live on a storage host, and a cross-origin `<a download>` is IGNORED by
   * every browser, it navigates instead, so the owner loses the panel and lands on a
   * bare image. If the host refuses the fetch we open it in a new tab and say what to
   * do, which is honest and still gets them the file.
   */
  const save = async (url: string, name: string) => {
    setSaving(url);
    try {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch {
      window.open(url, "_blank", "noopener");
      toast("Opened it in a new tab", { description: "Right-click the image and choose Save image as." });
    } finally {
      setSaving(null);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success("Copied. Paste it into the post."),
      () => toast.error("Could not copy. Select the text and copy it."),
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {content.media!.map((m, i) => (
        <figure key={`${m.url}-${i}`} className="m-0">
          <div className="overflow-hidden rounded-xl border border-[var(--shell-line)] bg-[var(--shell-hover)]">
            {m.kind === "video" ? (
              <video src={m.url} controls className="w-full" />
            ) : (
              <img src={m.url} alt={m.alt ?? m.label ?? ""} className="w-full" />
            )}
          </div>
          {m.label && <figcaption className="mt-1.5 text-[12.5px] opacity-55">{m.label}</figcaption>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={/* parse-only: a file name made from the title */ () => void save(m.url, `${(content.title || "image").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${i + 1}.png`)}
              disabled={saving === m.url}
              className={btn("secondary").className}
            >
              {saving === m.url ? "Saving…" : "Save"}
            </button>
            {m.label && (
              <button
                onClick={() => copy(m.label!)}
                className={btn("secondary").className}
              >
                Copy the caption
              </button>
            )}
          </div>
        </figure>
      ))}
      {content.body && <p className="text-[13px] leading-relaxed opacity-55">{content.body}</p>}
      <p className="text-[12px] leading-relaxed opacity-40">
        Save it, then post from the app you are already signed in to. Nothing here posts
        anything for you.
      </p>
    </div>
  );
}



/**
 * Something leaving the building, held or already gone.
 *
 * WHO IT REACHES COMES FIRST, by name. "Send to your lapsed customers" is a number;
 * people are people, and every send that went wrong in this product's history went wrong
 * because nobody could see who was on the list. When the list is a sample the real count
 * is stated, because showing eight of forty and implying it is forty is the same failure
 * in a smaller font.
 *
 * The Approve button is an ordinary card action: a prompt through the same orchestrator
 * and the same band-3 gate as every other send. This panel has no private route to the
 * sender and must never get one.
 */
function OutboundBody({ content }: { content: PanelContent }) {
  const sent = content.state === "sent";
  const to = content.to ?? [];
  const more = (content.total ?? to.length) - to.length;

  return (
    <div className="flex flex-col gap-4">
      <div
        className="rounded-xl px-3.5 py-3"
        style={
          sent
            ? { background: "var(--tint-green)", color: "var(--tint-green-fg)" }
            : { background: "var(--tint-orange)", color: "var(--tint-orange-fg)" }
        }
      >
        <p className="text-[13px] font-medium">
          {sent ? "This went out" : "Nothing has been sent yet"}
        </p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed opacity-90">
          {sent
            ? `${content.sentAt ? `Sent ${content.sentAt}. ` : ""}Reaching ${content.total ?? to.length} ${(content.total ?? to.length) === 1 ? "person" : "people"}.`
            : "It goes only when you say so."}
        </p>
      </div>

      {to.length > 0 && (
        <div>
          <p className="mb-1.5 text-[12px] opacity-45">
            Who it reaches{content.total ? ` · ${content.total}` : ""}
          </p>
          <div className="flex flex-col">
            {to.map((r, i) => (
              <div key={`${r.name}-${i}`} className={`py-2 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
                <div className="text-[13px]">{r.name}</div>
                {r.detail && <div className="mt-0.5 text-[12px] opacity-50">{r.detail}</div>}
              </div>
            ))}
          </div>
          {more > 0 && (
            <p className="mt-2 text-[12px] opacity-50">
              and {more} more. The full list is what goes, not these {to.length}.
            </p>
          )}
        </div>
      )}

      {content.worthALook?.length ? (
        <div>
          <p className="mb-1.5 text-[12px] opacity-45">Worth a look first</p>
          <ul className="flex flex-col gap-1">
            {content.worthALook.map((w) => (
              <li key={w} className="text-[13px] leading-relaxed opacity-80">{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {content.body && (
        <div>
          <p className="mb-1.5 text-[12px] opacity-45">What it says</p>
          <div className="whitespace-pre-wrap rounded-xl border border-[var(--shell-line)] p-3 text-[13px] leading-relaxed opacity-85">
            {content.body}
          </div>
        </div>
      )}

      {!sent && content.actions?.length ? (
        <div className="flex flex-wrap gap-2 border-t border-[var(--shell-line)] pt-3">
          {content.actions.map((a) => (
            <button
              key={a.label}
              onClick={() => content.onAsk?.(a.prompt)}
              className={btn("primary").className}
              style={btn("primary").style}
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const WORK_WORD: Record<string, string> = {
  started: "Running now",
  queued: "On your list",
  waiting: "Waiting on you",
  done: "Done",
};

/**
 * Work that takes time. Started, queued, waiting, done.
 *
 * `waiting` is the only state that reads as urgent, because it is the only one the owner
 * can do anything about. A screen where every row looks like it needs attention is a
 * screen nobody reads.
 */
function WorkBody({ content }: { content: PanelContent }) {
  const state = content.state ?? "started";
  const waiting = state === "waiting";

  return (
    <div className="flex flex-col gap-4">
      <div
        className="rounded-xl px-3.5 py-3"
        style={
          waiting
            ? { background: "var(--tint-orange)", color: "var(--tint-orange-fg)" }
            : state === "done"
              ? { background: "var(--tint-green)", color: "var(--tint-green-fg)" }
              : { background: "var(--shell-hover)" }
        }
      >
        <p className="text-[13px] font-medium">
          {WORK_WORD[state] ?? "Running now"}
          {content.when ? ` · ${content.when}` : ""}
        </p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed opacity-90">{content.body}</p>
        {waiting && content.needsYou && (
          <p className="mt-1.5 text-[12.5px] font-medium">{content.needsYou}</p>
        )}
      </div>

      {content.steps?.length ? (
        <div>
          <p className="mb-1.5 text-[12px] opacity-45">The plan</p>
          <div className="flex flex-col">
            {content.steps.map((st, i) => (
              <div
                key={`${st.title}-${i}`}
                className={`flex items-baseline justify-between gap-3 py-2.5 ${
                  i ? "border-t border-[var(--shell-line)]" : ""
                } ${st.state === "done" ? "opacity-55" : ""}`}
              >
                <div className="min-w-0">
                  <div className="text-[13px]">{st.title}</div>
                  {st.when && <div className="mt-0.5 text-[12px] opacity-50">{st.when}</div>}
                </div>
                <div className="shrink-0 text-[12px] opacity-50">{WORK_WORD[st.state] ?? ""}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * THE CHANGE MARKED (Improvement 4). A redraft is a new document; this says what moved since
 * the draft before it (same kind, and the same deal or the same client: a survey is never
 * compared with another client's, Bug 268), each field "was X, now Y". Nothing when it is
 * the first draft.
 */
function SinceLastDraft({ id, slug }: { id?: number; slug?: string }) {
  const q = trpc.deliverables.changesSince.useQuery({ id, slug }, { staleTime: 60_000 });
  const d = q.data;
  // NOTHING CHANGED IS NOT SAID (screen-rules N5): the section shows only when something changed.
  if (!d || !d.changes.length) return null;
  const when = d.previousAt ? new Date(d.previousAt as unknown as string).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  return (
    <section className="mt-5 rounded-lg border border-[var(--shell-line)] p-3">
      <h3 className="text-[12.5px] font-medium">Changed since the last draft{when ? ` (${when})` : ""}</h3>
      {(
        <ul className="mt-2 space-y-1.5 text-[13px]">
          {d.changes.map((c) => (
            <li key={c.name}>
              <span className="font-medium">{c.name}:</span>{" "}
              {c.was === null ? <span>new, {c.now}</span>
                : c.now === null ? <span className="opacity-70">taken out (was {c.was})</span>
                : <span>{c.now} <span className="opacity-55">(was {c.was})</span></span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


/**
 * THE RECORDS AS A TABLE (the owner's test, 10-18, rule 9): each record's few facts, figures first; a heading sorts by its
 * column (again: the other way); a row opens to the record whole; the whole list downloads as a spreadsheet.
 */
/** The search's other matches under the ones the answer is about, on a tap (shared/cards.ts ListCard.rest). */
/** A row's state word (#89): with a tone, coloured by it, a moving dot while it works and a check when it is good; else quiet. */
export type RowTone = "working" | "good" | "gap";
function RowRight({ right, tone }: { right: string; tone?: RowTone }) {
  if (!tone) return <div className="shrink-0 text-[12px] opacity-50">{right}</div>;
  const color = `var(--state-${tone})`;
  return (
    <div className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium" style={{ color }}>
      {tone === "working" && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: color }} aria-hidden="true" />}
      {tone === "good" && <i className="ti ti-check text-[13px]" aria-hidden="true" />}
      {right}
    </div>
  );
}

function OtherMatches({ rows }: { rows: Array<{ name: string; meta?: string; right?: string }> }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col">
      <button onClick={() => setShown((x) => !x)} className="self-start py-2 text-[12px] font-medium underline-offset-2 hover:underline">
        {shown ? "Show only the ones in the answer" : `Show the other ${rows.length} ${rows.length === 1 ? "match" : "matches"}`}
      </button>
      {shown && rows.map((r, i) => (
        <div key={`${r.name}-${i}`} className="flex items-baseline justify-between gap-3 border-t border-[var(--shell-line)] py-2.5">
          <div className="min-w-0">
            <div className="text-[13px]">{r.name}</div>
            {r.meta && <div className="mt-0.5 text-[12px] opacity-50">{r.meta}</div>}
          </div>
          {r.right && <div className="shrink-0 text-[12px] opacity-50">{r.right}</div>}
        </div>
      ))}
    </div>
  );
}

function TableBody({ table: named, note, rest = [] }: { table: ListTable; note?: string; /** The other matches, shown on a tap. */ rest?: ListTable["rows"] }) {
  const [sort, setSort] = useState<{ col: number; up: boolean } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  // The rows the answer is about first; the other matches under them once he asks; the spreadsheet holds every one.
  const table = all && rest.length ? { ...named, rows: [...named.rows, ...rest] } : named;
  const rows = sort ? sortedRows(table, sort.col, sort.up) : table.rows;
  const by = (col: number) => setSort((s) => (s?.col === col ? { col, up: !s.up } : { col, up: true }));
  const download = () => {
    const url = URL.createObjectURL(new Blob([tableCsv({ ...named, rows: [...named.rows, ...rest] })], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${table.file}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const head = (label: string, col: number) => (
    <th key={col} className="whitespace-nowrap px-2 py-1.5 text-left font-medium">
      <button onClick={() => by(col)} className="underline-offset-2 hover:underline">
        {label}{sort?.col === col ? (sort.up ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-[12px]">
        <span className="opacity-60">
          {rest.length ? `${named.rows.length} in the answer · ` : `${table.rows.length} in all · `}tap a heading to sort
          {rest.length ? (
            <>
              {" · "}
              <button onClick={() => setAll((x) => !x)} className="font-medium underline-offset-2 hover:underline">
                {all ? "Show only the ones in the answer" : `Show the other ${rest.length} ${rest.length === 1 ? "match" : "matches"}`}
              </button>
            </>
          ) : null}
        </span>
        <button onClick={download} className="font-medium underline-offset-2 hover:underline">Download spreadsheet</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="opacity-60">
            <tr>{head(table.name, -1)}{table.columns.map((c, i) => head(c.label, i))}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const key = r.id ?? i;
              const isOpen = open === key;
              return [
                <tr key={`r${key}`} onClick={() => setOpen(isOpen ? null : key)} className="cursor-pointer border-t border-[var(--shell-line)] hover:bg-[var(--shell-hover)]">
                  <td className="px-2 py-1.5 align-top">{r.name}</td>
                  {r.cells.map((c, j) => (
                    <td key={j} className={`px-2 py-1.5 align-top ${table.columns[j]?.figure ? "whitespace-nowrap" : ""} ${c.sort == null ? "opacity-40" : ""}`}>{c.text}</td>
                  ))}
                </tr>,
                isOpen ? (
                  <tr key={`w${key}`}>
                    <td colSpan={table.columns.length + 1} className="px-2 pb-3 pt-1">
                      <div className="flex flex-col gap-1 text-[12.5px]">
                        {r.whole.map((w, j) => (
                          <div key={j}>{w.label ? <span className="opacity-60">{w.label}: </span> : null}{w.value}</div>
                        ))}
                        {r.notStated.length ? <div className="opacity-50">not stated: {r.notStated.join(", ")}</div> : null}
                      </div>
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
      {note && <div className="whitespace-pre-wrap text-[12.5px] opacity-70">{note}</div>}
    </div>
  );
}
