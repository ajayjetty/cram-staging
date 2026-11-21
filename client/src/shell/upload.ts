/**
 * One way in for a file, wherever it is dropped.
 *
 * The Knowledge page had the drop zone and the composer's paperclip had nothing behind
 * it: a button drawn, no handler, on the surface the owner uses most. And a file dropped
 * in Knowledge wrote its "Sent X" turn and its reading into the conversation on the
 * server (business.addDocument does that on purpose: what happened in the conversation
 * belongs to it) while the conversation on screen never re-read the feed, so the turn
 * appeared only after a refresh. Both places share this now, and the feed is re-read the
 * moment a document lands.
 *
 * Routed by what the file IS. A photograph or a video goes to the media library; anything
 * else is a document: a market export, a template, a lease. Asking the owner which of our
 * two tables their file belongs in is our filing problem, not theirs.
 *
 * Photos and videos are then said in the conversation, once per batch ("Sent a.jpg,
 * b.jpg"), the same as a document is, so "add these to the website" knows which ones.
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { MAX_DOCUMENT_MB, notAddedWhy, overLimitWhy } from "@shared/fileSize";

export const bytesOf = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      resolve(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => reject(new Error("Could not read that file"));
    r.readAsDataURL(file);
  });

const isMedia = (file: File) => file.type.startsWith("image/") || file.type.startsWith("video/");

/** Why a failed upload was not added, in words for the owner: one wording for every place a file is added (shared/fileSize.ts). */
const whyNot = notAddedWhy;
const count = (n: number) => n.toLocaleString("en-US");

export function useUploader() {
  const utils = trpc.useUtils();
  const addDoc = trpc.business.addDocument.useMutation();
  const addMedia = trpc.library.upload.useMutation();
  const saySent = trpc.library.sent.useMutation();
  const sayNotAdded = trpc.library.notAdded.useMutation();
  const [busy, setBusy] = useState(false);
  /** Files sent with his words, while they are kept: their names, how many are kept, and since when (the status line). */
  const [keeping, setKeeping] = useState<{ names: string[]; kept: number; since: number } | null>(null);
  // The state above is what the screen draws; this is what a second drop reads, at once: the
  // names of the files being added now, or null when nothing is.
  const running = useRef<Set<string> | null>(null);

  /** `threadId`: the conversation open on screen, so the "Sent ..." line lands there. */
  const take = async (files: File[], opts?: { threadId?: number | "new" }): Promise<{ documents: number; pictures: number; threadId?: number }> => {
    if (!files.length) return { documents: 0, pictures: 0 };
    // FILES SENT WHILE OTHERS ARE STILL BEING ADDED ARE SAID, NOT DROPPED (the reader, 10-02).
    // A drop or a paste during an upload returned with nothing: no upload, no word. With
    // documents of up to 50 MB an upload takes a while, so this is said in a message that stays.
    if (running.current) {
      // The same files dropped again are being added already: nothing is said to be missing.
      const already = files.filter((f) => running.current!.has(f.name));
      const others = files.filter((f) => !running.current!.has(f.name));
      if (already.length) toast.message(`${already.length === 1 ? `${already[0].name} is` : `${count(already.length)} of these files are`} already being added.`);
      if (!others.length) return { documents: 0, pictures: 0 };
      const why = "the files you sent just before were still being added. Send it again when they are done";
      toast.error(
        `${others.length === 1 ? "One file was" : `${count(others.length)} files were`} not added: ${others.map((f) => f.name).join(", ")}. The files you sent just before were still being added. Send ${others.length === 1 ? "it" : "them"} again when they are done.`,
        { duration: Infinity, closeButton: true },
      );
      // In the conversation too, when it is one that exists (a new one is still being started by the first batch).
      if (typeof opts?.threadId === "number") {
        await sayNotAdded.mutateAsync({ files: others.slice(0, 60).map((f) => ({ name: f.name, why })), more: Math.max(0, others.length - 60), threadId: opts.threadId }).catch(() => null);
        await utils.dashboard.getFeed.invalidate();
      }
      return { documents: 0, pictures: 0 };
    }
    running.current = new Set(files.map((f) => f.name));
    setBusy(true);
    let documents = 0;
    let pictures = 0;
    const landed: Array<{ id: number; name: string }> = [];
    // Every file that was not added, with why. Said once at the end, in a message that stays on
    // the screen and in the conversation: a refusal used to be a toast that vanished among the
    // "Added" ones, and four of eighteen files went missing with nothing left to say so (Bug 266).
    // `size` rides with one whose upload was tried: the server then checks whether it arrived after all.
    const refused: Array<{ name: string; why: string; size?: number }> = [];
    // The conversation the lines go to. A new one is started by the first file that lands,
    // and every later file and message of the batch goes to that same one.
    let threadId: number | undefined;
    const thread = () => threadId ?? opts?.threadId;
    try {
      for (const file of files) {
        const media = isMedia(file);
        // The server's own ceilings, said here so a refusal arrives before the upload
        // rather than after a minute of waiting.
        // A document: 50 MB, what the server takes (Bug 266: it was 10, and his own documents run 12 to 18).
        const capMb = media ? (file.type.startsWith("video/") ? 50 : 8) : MAX_DOCUMENT_MB;
        if (file.size === 0) { refused.push({ name: file.name, why: "it is empty" }); continue; }
        if (file.size > capMb * 1024 * 1024) {
          refused.push({ name: file.name, why: overLimitWhy(file.size, capMb, media ? (file.type.startsWith("video/") ? "a video" : "a picture") : "a document") });
          continue;
        }
        // A folder, or a file moved since it was picked, cannot be read here at all: said as that.
        let contentBase64: string;
        try { contentBase64 = await bytesOf(file); }
        catch { refused.push({ name: file.name, why: "it could not be read from this computer (a folder, or a file that has been moved)" }); continue; }
        try {
          if (media) {
            const row = await addMedia.mutateAsync({ fileName: file.name, mimeType: file.type, contentBase64 });
            pictures += 1;
            if (row?.id) landed.push({ id: row.id, name: file.name });
          } else {
            const r = await addDoc.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64, threadId: thread() });
            documents += 1;
            // The first conversation is 0: it is carried like any other, so the lines for this
            // batch (what was sent, what was not added) are all written in the same one.
            if (typeof r?.threadId === "number") threadId = threadId ?? r.threadId;
            // Added; what it is, Claude reads and names in the background (no rule guesses it here).
            const said = r?.reading?.says;
            toast.success(said ? `Added ${file.name}: ${said}.` : `Added ${file.name}.`);
          }
        } catch (e) {
          refused.push({ name: file.name, why: whyNot(e), ...(media ? {} : { size: file.size }) });
        }
      }
      if (documents) {
        await Promise.all([utils.business.listDocuments.invalidate(), utils.dashboard.getFeed.invalidate()]);
      }
      if (pictures) {
        if (landed.length) {
          const said = await saySent.mutateAsync({ assetIds: landed.map((l) => l.id), names: landed.map((l) => l.name), threadId: thread() }).catch(() => null);
          threadId = threadId ?? said?.threadId;
        }
        await Promise.all([utils.library.list.invalidate(), utils.dashboard.getFeed.invalidate()]);
        toast.success(`Added ${count(pictures)} ${pictures === 1 ? "file" : "files"} to your library.`);
      }
      if (refused.length) {
        // In the conversation first: the server also finds any file that did arrive although
        // its upload failed on the way back, and that one is not said as missing.
        const said = await sayNotAdded.mutateAsync({
          files: refused.slice(0, 60), more: Math.max(0, refused.length - 60), landed: documents + pictures, threadId: thread(),
        }).catch(() => null);
        if (said?.threadId != null) threadId = threadId ?? said.threadId;
        const arrived = new Set(said?.arrived ?? []);
        const missing = refused.filter((r) => !arrived.has(r.name));
        // One message that stays until he closes it, naming every file and why.
        if (missing.length) {
          toast.error(
            `${missing.length === 1 ? "One file was" : `${count(missing.length)} files were`} not added: ${missing.map((r) => `${r.name} (${r.why})`).join("; ")}`,
            { duration: Infinity, closeButton: true },
          );
        }
        await Promise.all([utils.business.listDocuments.invalidate(), utils.dashboard.getFeed.invalidate()]);
      }
    } finally {
      running.current = null;
      setBusy(false);
    }
    return { documents, pictures, threadId };
  };

  /**
   * FILES SENT WITH HIS WORDS (Bug 343). Each is stored and read, and nothing is said in the
   * conversation on its own: the message they go with is the turn, and says them. Returns the
   * ids to send with the message; a file not added is said in one message that stays, as above.
   */
  const hold = async (files: File[], /** When he pressed Send: the seconds on screen count from here, through the answer. */ sentAt: number = Date.now(),
    /** The chat it is sent in (tracker 21-25 T5): kept on the file, so a read of it started later (overnight) lists there. */ threadId?: number): Promise<{ documentIds: number[]; photoIds: number[]; documentNames: string[]; photoNames: string[] }> => {
    const documentIds: number[] = [];
    const photoIds: number[] = [];
    const documentNames: string[] = [];
    const photoNames: string[] = [];
    const refused: Array<{ name: string; why: string }> = [];
    if (!files.length) return { documentIds, photoIds, documentNames, photoNames };
    running.current = new Set(files.map((f) => f.name));
    setBusy(true);
    setKeeping({ names: files.map((f) => f.name), kept: 0, since: sentAt });
    const bump = () => setKeeping((k) => (k ? { ...k, kept: k.kept + 1 } : k));
    try {
      for (const file of files) {
        const media = isMedia(file);
        const capMb = media ? (file.type.startsWith("video/") ? 50 : 8) : MAX_DOCUMENT_MB;
        if (file.size === 0) { refused.push({ name: file.name, why: "it is empty" }); continue; }
        if (file.size > capMb * 1024 * 1024) { refused.push({ name: file.name, why: overLimitWhy(file.size, capMb, media ? (file.type.startsWith("video/") ? "a video" : "a picture") : "a document") }); continue; }
        let contentBase64: string;
        try { contentBase64 = await bytesOf(file); }
        catch { refused.push({ name: file.name, why: "it could not be read from this computer (a folder, or a file that has been moved)" }); continue; }
        try {
          if (media) {
            // A picture sent with his words is that chat's attachment: kept in his knowledge only when he says so (media.ts onlyAChatAttachment).
            const row = await addMedia.mutateAsync({ fileName: file.name, mimeType: file.type, contentBase64, uploadedVia: "chat" });
            if (row?.id) { photoIds.push(row.id); photoNames.push(file.name); bump(); }
          } else {
            // A document sent with his words is filed in his Library, in Knowledge only on his word (the owner, 10-23, D8).
            const r = await addDoc.mutateAsync({ fileName: file.name, mimeType: file.type || undefined, contentBase64, held: true, uploadedVia: "chat", ...(threadId != null ? { threadId } : {}) });
            if (r?.id) { documentIds.push(r.id); documentNames.push(r.fileName ?? file.name); bump(); }
          }
        } catch (e) {
          refused.push({ name: file.name, why: whyNot(e) });
        }
      }
      if (documentIds.length) void utils.business.listDocuments.invalidate();
      if (photoIds.length) void utils.library.list.invalidate();
      if (refused.length) {
        toast.error(
          `${refused.length === 1 ? "One file was" : `${count(refused.length)} files were`} not added: ${refused.map((r) => `${r.name} (${r.why})`).join("; ")}`,
          { duration: Infinity, closeButton: true },
        );
      }
    } finally {
      running.current = null;
      setBusy(false);
      setKeeping(null);
    }
    return { documentIds, photoIds, documentNames, photoNames };
  };

  return { take, hold, busy, keeping };
}
