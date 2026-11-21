/**
 * FILES SENT WITH HIS WORDS, AS ONE MESSAGE (Bug 343).
 *
 * What the owner sees of his own message: his words, then the names of what he sent, never a
 * record number. What Claude reads, here and in the history: the same, with each file's id, so
 * it reads a document with read_file and knows which photos "these" are. Pictures first, then
 * documents, each as one line. Pure.
 */
export type AttachedPhoto = { id: number; kind: string; name?: string | null };
export type AttachedDocument = {
  id: number; fileName: string;
  /** When it was first on file: a file sent again is the one on file (Improvement 136). */
  onFileSince?: Date | string | null;
  /** Sent in this conversation moments ago and still being handled by the turn it came with (holdSentFiles). */
  beingHandled?: boolean;
  /** What Claude named it (upload op name), or null when it is not named yet. */
  kind?: string | null;
};

/** A file whose row is older than this was on file before this message: it was sent again. */
export const SENT_AGAIN_AFTER_MS = 10 * 60 * 1000;

export function attachedTurn(words: string, photos: AttachedPhoto[], documents: AttachedDocument[], now = new Date(),
  /** The trade names its files (its upload op name): files not named yet are named in this turn. */
  namesFiles = false): { forClaude: string; shown: string } {
  const label = (p: AttachedPhoto) => (p.name && p.name.trim()) || (p.kind === "photo" ? "a photo" : "a video");
  const claude = [words];
  const shown = [words];
  if (photos.length) {
    claude.push(`📎 ${photos.map((p) => `${label(p)} (${p.kind === "photo" ? "photo" : "video"} #${p.id}, sent with this message)`).join(", ")}`);
    shown.push(`📎 ${photos.map(label).join(", ")}`);
  }
  if (documents.length) {
    claude.push(`📎 ${documents.map((d) => `${d.fileName} (file #${d.id}, sent with this message)`).join(", ")}`);
    shown.push(`📎 ${documents.map((d) => d.fileName).join(", ")}`);
    // WHAT HAPPENED TO THE FILES, AS FACTS FOR CLAUDE (Improvement 136, the owner 10-04: "tell the user
    // okay I'll store this in your files ... and if they are duplicate we should know"). Claude says it,
    // once, in its own words. Whether one is a newer version of a file already on file is Claude's to
    // judge from reading both, never a rule on names or dates.
    const again = documents.filter((d) => d.onFileSince && now.getTime() - new Date(d.onFileSince).getTime() > SENT_AGAIN_AFTER_MS);
    // THE SAME FILE SENT AGAIN WHILE IT IS STILL BEING READ (the realtor's hour, 10-07: one signed
    // agreement sent three times in 30 seconds got three full readings and three near-identical replies).
    const inHand = documents.filter((d) => d.beingHandled);
    // NAMED IN THIS TURN (the owner, 10-19: no separate naming pass, which cost about two minutes before a file's listings
    // could start). The turn has each file whole; its answer says what the file is, and the name goes in as typed fields.
    const unnamed = namesFiles ? documents.filter((d) => !d.beingHandled && !d.kind) : [];
    claude.push([
      "[For you, not the owner: each file he sent is kept in his files (Knowledge), filed by what you name it.",
      ...(inHand.length ? [`Sent in this conversation moments ago and still being worked on from his earlier message: ${inHand.map((d) => `${d.fileName} (file #${d.id})`).join(", ")}. Do not read or handle it again now; say briefly that it came through and is still being worked on, and answer only what else he asked.`] : []),
      ...(again.length ? [`Already on file before this message, so not stored twice: ${again.map((d) => `${d.fileName} (on file since ${new Date(d.onFileSince!).toISOString().slice(0, 10)})`).join(", ")}; say once that he already has it and you used the one on file.`] : []),
      ...(unnamed.length ? [`Not named yet: ${unnamed.map((d) => `${d.fileName} (file #${d.id})`).join(", ")}. Say in your answer what ${unnamed.length === 1 ? "it is" : "each is"}, and in this same turn name ${unnamed.length === 1 ? "it" : "them"} with change_record kind upload op name${unnamed.length > 1 ? " (op name_each for all at once)" : ""}: its kind, as the op's form describes. That starts at once what follows from its kind (a market report's or export's listings read and saved).`] : []),
      "If one is a newer version of a file he already has, read both, say what changed, and keep both.",
      // The line that it is kept is the app's own, under the answer (answerFooter.ts, the one footer), read back from the stored rows.
      "The app says under your answer that it is kept in his files; do not say it yourself.",
      // A FILE SENT WITH A QUESTION IS ANSWERED ABOUT THAT FILE (the realtor's #3640 and #3641, 10-13: "identify any
      // potential problems with this lease" was answered "this isn't Broadway Coffee's lease", tied to an open task he never
      // named). The one line of model text the owner allowed for it.
      "Answer what he asked, about this file, from the file itself. Tie it to a client, deal, building or task only when he names one or the file itself names that party; otherwise, at most one line at the end may ask whether it belongs somewhere.]",
    ].join(" "));
  }
  return { forClaude: claude.join("\n\n"), shown: shown.join("\n\n") };
}

/** How long a file sent with a message counts as still in hand when its turn never said it ended. */
/**
 * HIS OWN WORDS, WITHOUT WHAT THIS FILE ADDED TO THE TURN (the harness on stable-20, c5a1, 10-12: a client's needs on
 * the deal panel read "... 📎 Woodland industrial 10-8.pdf (file #1) ... [For you, not the owner: each file he sent is
 * kept ..."). attachedTurn above adds, each as a paragraph of its own, the files' line ("📎 ...") and the note for
 * Claude ("[For you, not the owner: ...]"); a store of his words takes them back out here, by those fixed starts of our
 * own writing. Nothing of his is read for meaning. Pure.
 */
export function hisWordsOf(turn: string | null | undefined): string {
  return String(turn ?? "").split("\n\n").filter((p) => { const t = p.trim(); return !t.startsWith("📎") && !t.startsWith("[For you, not the owner:"); }).join("\n\n").trim();
}

export const IN_HAND_MS = 5 * 60 * 1000;

/** The files a running turn is handling: "business:conversation:file" to when it took them. */
const inHand = new Map<string, number>();

/**
 * THE FILES A TURN TAKES IN HAND (the realtor's hour, 10-07). A file sent in a conversation is held by
 * the turn it came with until that turn ends (`release`) or IN_HAND_MS passes. A later message in the
 * same conversation bringing the same file (the same upload is the same file id: business.addDocument
 * finds it by its hash) gets it back in `already`, and its turn tells Claude it is still being handled.
 */
export function holdSentFiles(businessId: number, thread: number, ids: number[], now = Date.now()): { already: number[]; release: () => void } {
  const already: number[] = [];
  const mine: string[] = [];
  for (const id of Array.from(new Set(ids))) {
    const key = `${businessId}:${thread}:${id}`;
    const since = inHand.get(key);
    if (since != null && now - since < IN_HAND_MS) { already.push(id); continue; }
    inHand.set(key, now);
    mine.push(key);
  }
  return { already, release: () => { for (const k of mine) if (inHand.get(k) === now) inHand.delete(k); } };
}
