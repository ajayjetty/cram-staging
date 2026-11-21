/**
 * A FILE ADDED WITHOUT A MESSAGE IS READ AND IMPORTED ON ITS OWN (the owner, 10-19). A file sent with his words is named by
 * that message's own turn (attachedTurn.ts). A file added from the Library, Knowledge or Settings has no turn: with the
 * naming pass deleted it was never named or imported until some later turn happened to read it.
 *
 * Not a naming pass in front of the file: nothing waits on this, and the file is open to every turn from the moment it is
 * stored. It is the IMPORT itself, one unattended turn with the file whole in it (filesSent): the same model call names the
 * file through the trade's upload op name (typed fields: its kind, a brochure's facts), which starts what follows from its
 * kind at once (a market report's or export's read), and puts what belongs in his book from it (a deal's parties and price, a lease's terms) onto his records, every
 * one of those HELD for his yes with the file's own words (holdWrites, New feature 96). Only the naming runs.
 *
 * On screen: the job's own line says what is happening while it works (the running strip, web; Open work, web and phone),
 * and its outcome says what the file was read as and how many changes wait for his yes. Shared code: the trade's words are
 * its own (VerticalModule.importFileInstruction).
 */
import { backgroundWriteFailed } from "./notRead";
import { opRun } from "./records/change";

/** The job's name, for starting it again after a restart (jobs.ts startAgainWith). */
export const IMPORT_FILE_JOB = "import_file";

/**
 * THE CHAT A FILE WAS SENT IN (tracker 21-25 T5, L117; businessDocuments.threadId, 0231), or null when it kept none: the chat a read
 * of it started with no chat in scope (a file added on its own, a report read overnight) belongs to. A failed read throws.
 */
export async function chatOfUpload(businessId: number, documentId: number): Promise<number | null> {
  const [{ UPLOAD }, { rowsOf }, { businessDocuments }, { eq }] = await Promise.all([
    import("./entities/horizontal/upload"), import("./entities/store"), import("../drizzle/schema"), import("drizzle-orm"),
  ]);
  const [d] = await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, {}, { where: [eq(businessDocuments.id, documentId)] });
  return d?.threadId ?? null;
}

/** The one change the import runs itself: the file's own name (the trade's upload op name). Every other write is held. Read when used. */
const naming = (): string => opRun("upload", "name");

type Biz = { id: number; name: string; userId: number; timezone?: string | null };

async function importNow(businessId: number, documentId: number, jobId?: number): Promise<import("./jobs").JobOutcome> {
  const { moduleObjectFor } = await import("./verticalModule");
  const trade = await moduleObjectFor(businessId);
  if (!trade?.importFileInstruction) return { message: "This account's trade imports no files." };
  const { getBusinessById, getBusinessDocumentOf } = await import("./db");
  const biz = (await getBusinessById(businessId)) as Biz | undefined;
  const doc = (await getBusinessDocumentOf(businessId, documentId)) as { fileName: string; kind?: string | null; extractedText?: string | null; conversationWroteAt?: Date | string | null } | undefined;
  if (!biz || !doc) return { message: "The file was removed before it could be read." };
  // A turn already named it, or wrote from it (he asked about it meanwhile): that turn imported it; nothing is done twice.
  if (doc.kind || doc.conversationWroteAt) return { message: `${doc.fileName} was already read in a conversation.`, result: { kind: doc.kind ?? null, documentId } };
  const { relabelRunningJob } = await import("./jobs");
  if (jobId) await relabelRunningJob(jobId, `Reading ${doc.fileName}: what it is and what goes in your book`);
  const text = doc.extractedText ?? "";
  // THE SAME PROGRESS CARD AS A FILE SENT WITH A MESSAGE: the trade's watch of files sent (a brokerage's report reads panel on
  // the web and card on the phone: waiting, reading the pages, saving the listings, done) starts now and shows the import once
  // the naming below starts its read. Never waited on.
  try { trade.onAttachment?.("", [{ id: documentId, fileName: doc.fileName, text }], businessId); }
  catch (e) { console.error(`[file import] biz=${businessId} #${documentId}: the progress card could not be started:`, (e as Error)?.message); }
  const instruction = trade.importFileInstruction(documentId, doc.fileName);
  const ran = await (await import("./routers")).goalStepThroughLoop(biz as never, biz.userId, instruction, {
    tz: biz.timezone ?? null, said: instruction, source: "file imported", caller: "background", filesSent: [documentId],
    holdWrites: { said: text, from: doc.fileName, runs: [naming()], uploadId: documentId },
  });
  const after = (await getBusinessDocumentOf(businessId, documentId)) as { kind?: string | null; conversationWroteAt?: Date | string | null } | undefined;
  // ONE WRITER PER UPLOAD (D2, the owner's yes 10-21): a conversation of his wrote from this file while it was read here, so what
  // this read held from it is set aside (heldSteps.ts), never his yes to give twice.
  if (after?.conversationWroteAt && ran.kind !== "failed" && ran.heldIds.length) {
    const { setAsideFromUploads } = await import("./heldSteps");
    const off = await setAsideFromUploads(businessId, [documentId]);
    console.log(`[file import] biz=${businessId} doc=${documentId} written from in a conversation meanwhile: ${off.length} held step(s) set aside`);
  }
  const kind = after?.kind ?? null;
  // THE STEPS WAITING FOR HIS YES, READ BACK (rule 5): the run's held steps that Waiting for you lists now.
  const heldCount = ran.kind === "failed" || !ran.heldIds.length ? 0 : await heldNow(businessId, ran.heldIds);
  const what = kind ? (trade.fileKinds?.[kind] ?? null) : null;
  console.log(`[file import] biz=${businessId} doc=${documentId} ${kind ? `named ${kind}` : "not named"}; ${heldCount} change(s) held for his yes; turn ${ran.kind}`);
  if (ran.kind === "failed" && !kind) throw new Error(`${doc.fileName} could not be read: ${ran.note}`);
  const message = [
    kind ? `Read ${doc.fileName}${what ? ` as ${what}` : ""}.` : `${doc.fileName} is stored; what it is could not be worked out, so ask about it in a conversation.`,
    heldCount ? `${heldCount} change${heldCount === 1 ? "" : "s"} from it ${heldCount === 1 ? "waits" : "wait"} for your yes under Waiting for you.` : "",
  ].filter(Boolean).join(" ");
  return { message, result: { kind, documentId, held: heldCount }, ...(heldCount ? { notify: true } : {}) };
}

/**
 * Start the import of one file added without a message, for a trade that imports files. Never throws, never waits: the
 * upload returns at once and the file is usable while this runs.
 */
export async function importInBackground(businessId: number, documentId: number, fileName: string, /** The chat it was sent in (tracker 21-25 T5). */ thread?: number | null): Promise<void> {
  const { moduleObjectFor } = await import("./verticalModule");
  let trade: Awaited<ReturnType<typeof moduleObjectFor>>;
  try { trade = await moduleObjectFor(businessId); }
  catch (e) { console.error(`[file import] biz=${businessId} #${documentId}: the trade could not be read, so ${fileName} was not imported:`, (e as Error)?.message); return; }
  if (!trade?.importFileInstruction) return;
  const { runInBackground } = await import("./jobs");
  await runInBackground(businessId, "document", `Reading ${fileName}`, (job) => importNow(businessId, documentId, job.id), { name: IMPORT_FILE_JOB, args: { documentId } }, thread != null ? { thread } : {})
    .then(() => undefined)
    .catch((e) => console.error(`[file import] biz=${businessId} #${documentId} could not start:`, (e as Error)?.message));
}

// An import cut by a restart is started again (jobs.ts), registered as this file loads.
void import("./jobs").then(({ startAgainWith }) => startAgainWith(IMPORT_FILE_JOB, (biz, a, job) => importNow(biz, Number(a.documentId), job.id))).catch((e) => backgroundWriteFailed("restart pick-up for a file's import", e));

/** How many of these held steps are waiting for his yes now (heldSteps.ts heldStepsWaiting, the list Waiting for you shows). */
async function heldNow(businessId: number, ids: number[]): Promise<number> {
  const { heldStepsWaiting } = await import("./heldSteps");
  const waiting = new Set((await heldStepsWaiting(businessId)).map((h) => h.id));
  return ids.filter((id) => waiting.has(id)).length;
}
