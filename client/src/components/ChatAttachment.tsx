/**
 * A file sent WITH a chat message.
 *
 * Never on its own. A file with no words leaves the crew guessing what it is for, and a
 * guess about a rent roll is how the wrong report gets made, so the send button stays off
 * until there is a sentence to go with it. The hook only uploads at the moment of sending:
 * picking a file and then clearing it stores nothing.
 *
 * Shown only where the account's module handles files in chat (attachInChat), so an
 * account whose trade has nothing to do with a file never sees the paperclip.
 */
import { trpc } from "@/lib/trpc";
import { MAX_DOCUMENT_MB, notAddedWhy, overLimitWhy } from "@shared/fileSize";
import { FileText, Paperclip, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

const ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.txt,.md";
// The same limit as a file dropped anywhere else, and as the server's own (Bug 266).
const MAX_MB = MAX_DOCUMENT_MB;
const MAX_BYTES = MAX_MB * 1024 * 1024;

export function useChatAttachment() {
  const vertical = trpc.dashboard.getVerticalModule.useQuery(undefined, { staleTime: 5 * 60_000 });
  const addDocument = trpc.business.addDocument.useMutation();
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    // Named, with its size: "that file" was whichever one he had just picked, and nothing said how far over it was (Bug 266).
    if (f.size > MAX_BYTES) { toast.error(`${f.name} was not added: ${overLimitWhy(f.size, MAX_MB, "a document")}.`, { duration: Infinity, closeButton: true }); return; }
    setFile(f);
  };

  /** Upload the picked file, if any. Resolves to the ids to send, or null when it failed. */
  const upload = async (): Promise<number[] | undefined | null> => {
    if (!file) return undefined;
    try {
      const contentBase64 = await toBase64(file);
      // Sent with his message (held): that message's turn names and imports it; no import of its own starts (fileImport.ts).
      const doc = await addDocument.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64, held: true });
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      return [doc.id];
    } catch (e) {
      // Named, with why, in a message that stays until he closes it (Bug 283: it vanished).
      toast.error(`${file.name} was not added: ${notAddedWhy(e)}`, { duration: Infinity, closeButton: true });
      return null;
    }
  };

  return {
    enabled: !!vertical.data?.attachInChat,
    file, pick, upload, inputRef,
    clear: () => { setFile(null); if (inputRef.current) inputRef.current.value = ""; },
    uploading: addDocument.isPending,
  };
}

export function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
}

type Att = ReturnType<typeof useChatAttachment>;

export function AttachButton({ att, disabled, className = "" }: { att: Att; disabled?: boolean; className?: string }) {
  if (!att.enabled) return null;
  return (
    <>
      <input ref={att.inputRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => att.pick(e.target.files?.[0])} />
      <button
        type="button"
        disabled={disabled}
        onClick={() => att.inputRef.current?.click()}
        title="Attach a file (send it with a message)"
        aria-label="Attach a file"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 ${className}`}
      >
        <Paperclip className="h-4 w-4" />
      </button>
    </>
  );
}

export function AttachmentChip({ att, hasText }: { att: Att; hasText: boolean }) {
  if (!att.enabled || !att.file) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-primary">
        <FileText className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{att.file.name}</span>
        <button type="button" onClick={att.clear} aria-label="Remove file" className="rounded hover:bg-primary/20">
          <X className="h-3.5 w-3.5" />
        </button>
      </span>
      {!hasText && <span className="text-muted-foreground">Say what it's for, then send.</span>}
      {att.uploading && <span className="text-muted-foreground">Uploading…</span>}
    </div>
  );
}
