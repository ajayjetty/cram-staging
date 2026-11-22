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

function useChatAttachment() {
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




