/**
 * THE UPLOAD PIPELINE'S ONE ROUTE (UPLOAD-PLAN phases 1 to 4, the owner's approval 10-22 and his additions): the upload's read job
 * (marketReportReader.ts readReport, run in the background as every read is, its state polled on the job's row) runs exactly
 * this: the pages stored, extract (with the loop and the per-page fallback), validate, save in one transaction, then the checks
 * after the save. A step that fails fails the job, with its reason and its pages, and nothing of the document is stored. It never
 * falls back to the old path: inside this job every old upload function throws (guard.ts).
 * Every phase's time goes on the run's row (extraction_runs): text, parser writing, each fix round, fallback, save, checks.
 */
import { asUploadV2, oldCallsNow, outsideUploadV2 } from "../../../modules/file-reading/guard";
import { fingerprintOf, pagesOf, storePages } from "../../../modules/file-reading/pages";
import { bestRound, extract, ExtractionFailed, NoRoundInTime, type PageCall, type SandboxCall } from "./extract";
import { saveDocument } from "./save";
import { checkAfterSave, extraKeysOf, patchRun, RUN_REVIEW, RUN_SAVED, startRun } from "./runs";
import { REVIEW_LINE } from "../../../../shared/uploadReview";
import { PIPELINE } from "./handback";
import { unplacedLines, unplacedOf } from "./unplaced";
import { backgroundWriteFailed } from "../../../notRead";

/** The model's part, replaceable by a test's stand-in (the real calls otherwise). */
export const modelPart: { sandbox?: SandboxCall; page?: PageCall } = {};

export type UploadV2Outcome = { message: string; result: Record<string, unknown> };

/** One document through the pipeline, to its save; the checks after the save run after it, on their own. Throws on a failed step. */
export async function runUploadV2(a: { businessId: number; docId: number; fileName: string; name: string; text: string; createdAt: Date | string | null;
  jobId: number | null; signal: AbortSignal; onStep: (s: string) => void; inPlace: <T>(what: string, run: () => Promise<T>) => Promise<T> }): Promise<UploadV2Outcome> {
  return asUploadV2({ jobId: a.jobId, docId: a.docId }, async () => {
    const t0 = Date.now();
    // THE DATABASE AT THE CODE'S MIGRATION FIRST (the owner, 10-22): behind, the job fails now, naming the missing tags, and no
    // model is called; nothing is written, the run's own row included (its table may be one of the missing).
    await (await import("../../../dbVersion")).uploadReady();
    const runId = await startRun(a.businessId, a.docId, a.jobId);
    const fail = async (e: unknown): Promise<never> => {
      const pages = e instanceof ExtractionFailed ? e.pages : [];
      const why = `${(e as Error)?.message ?? String(e)}${pages.length ? ` (pages ${pages.join(", ")})` : ""}`;
      await patchRun(runId, { status: "failed", failedWhy: why.slice(0, 4000), totalMs: Date.now() - t0, finishedAt: new Date(), flags: oldCallsNow().map((f) => `old upload path called: ${f}`) }).catch((e) => backgroundWriteFailed("marking an upload run as failed", e));
      throw new Error(`${a.name} was not read: ${why}. Nothing of it was stored.`);
    };
    try {
      // PHASE 1: the text of each page, stored.
      const tText = Date.now();
      const pages = pagesOf(a.text);
      await storePages(a.businessId, a.docId, pages, "pdfjs");
      // PHASE 8: a page with no text layer (documentLimits.ts pageNeedsEyes, the one rule: counted, never read) is OCR'd first in
      // the read, then the same pipeline; a document all of whose pages are scans has no layout to cache.
      const { pageNeedsEyes } = await import("../../../documentLimits");
      const scanned = pages.filter((p) => pageNeedsEyes(p.text.trim().length)).map((p) => p.pageNo);
      const allScanned = scanned.length === pages.length;
      const fingerprint = allScanned ? null : fingerprintOf(pages);
      const textMs = Date.now() - tText;
      await patchRun(runId, { pages: pages.length, textMethod: allScanned ? "ocr" : "pdfjs", textMs, fingerprint });
      // PHASE 2: extract, the loop inside it, then the fallback.
      const { safeFileName } = await import("../../../sandboxFiles");
      const got = await extract({ businessId: a.businessId, docId: a.docId, fileName: a.fileName, sandboxName: safeFileName(a.fileName), pages, fingerprint,
        extraKeys: await extraKeysOf(a.businessId), scanned, signal: a.signal, onStep: a.onStep, inPlace: a.inPlace, sandbox: modelPart.sandbox, page: modelPart.page });
      // The OCR'd pages' text kept as each page's text, and the read flagged as lower accuracy.
      if (got.ocrPages.length) await storePages(a.businessId, a.docId, got.ocrPages, "ocr");
      if (scanned.length) got.flags.unshift(`${scanned.length === pages.length ? "the whole document" : `page${scanned.length === 1 ? "" : "s"} ${scanned.join(", ")}`} had no text layer and ${scanned.length === 1 ? "was" : "were"} read by OCR: lower accuracy, to check`);
      // The run's row holds the round whose output was handed back: the best (extract.ts bestRound), not the last.
      const best = bestRound(got.report.rounds);
      await patchRun(runId, { cacheHit: got.cacheHit, parserMs: got.ms.parser, fixRoundsMs: got.ms.fixRounds, fallbackMs: got.ms.fallback, rounds: got.report.rounds.length,
        unparsedLines: best?.unparsed_lines ?? null, pagesWithZeroRows: best?.pages_with_zero_rows ?? [], fallbackPages: got.fallbackPages,
        statedListings: got.report.stated_listings, statedSpaces: got.report.stated_spaces, extractedSpaces: got.suites.length, extractedProperties: got.properties.length,
        extractedListings: new Set(got.suites.map((s) => s.property_id.value)).size });
      if (got.report.no_listings && !got.suites.length) {
        await patchRun(runId, { status: "saved", storedSpaces: 0, storedProperties: 0, totalMs: Date.now() - t0, finishedAt: new Date(), statusLine: `No listings in ${a.name}.` });
        return { message: `Finished ${a.name}: no listing is in it, so nothing was added to your listings.`, result: { documentId: a.docId, listings: 0, noListings: true, pipeline: PIPELINE, finished: true, deliveredToChat: true } };
      }
      // HELD FOR REVIEW, NOTHING SAVED (the desk's design, 10-23, L102b; rule 18): an upload marked review writes no listing, building,
      // contact or reading, so no record he has changes and nothing of it is in any answer. Only its checked hand-back is kept (keep.ts,
      // with the parser kept above) and its run marked review; he is told the one line (REVIEW_LINE); the owner's
      // scripts/rc1/upload-review.ts --release saves it from the kept hand-back with no model call (keep.ts resaveV2).
      if (got.needsReview) {
        const keptId = await import("./keep").then((m) => m.keepHandBack(a.businessId, a.docId, a.text, got.suites, got.fromFallback, got.properties, got.parserId, got.report.report_date));
        const totalMs = Date.now() - t0;
        await patchRun(runId, { status: RUN_REVIEW, storedSpaces: 0, storedProperties: 0, totalMs, finishedAt: new Date(), statusLine: REVIEW_LINE, flags: got.flags });
        console.log(`[upload_v2] biz=${a.businessId} doc=${a.docId} saved for review, nothing saved to his records: ${got.suites.length} suites, ${got.properties.length} properties kept as hand-back #${keptId} in ${Math.round(totalMs / 1000)}s (run ${runId}; ${got.flaggedPages.length} of ${pages.length} pages flagged)`);
        return { message: REVIEW_LINE, result: { documentId: a.docId, review: true, listings: new Set(got.suites.map((s) => s.property_id.value ?? s.address.value)).size, spaces: got.suites.length, properties: got.properties.length,
          pipeline: PIPELINE, runId, handBackKept: keptId, stagesMs: { text: textMs, parser: got.ms.parser, fixRounds: got.ms.fixRounds, fallback: got.ms.fallback, total: totalMs }, finished: true, deliveredToChat: true } };
      }
      // PHASE 3: the save, one transaction.
      a.onStep(`Saving ${got.suites.length.toLocaleString("en-US")} suites`);
      const tSave = Date.now();
      const saved = await saveDocument({ businessId: a.businessId, doc: { id: a.docId, fileName: a.fileName, createdAt: a.createdAt }, reportDate: got.report.report_date, coverage: got.report.coverage, suites: got.suites, fromFallback: got.fromFallback,
        properties: got.properties, parserId: got.parserId, jobId: a.jobId });
      const saveMs = Date.now() - tSave;
      // The hand-back kept with the upload, so a later fix to the save saves it again with no model call (keep.ts).
      const keptId = await import("./keep").then((m) => m.keepHandBack(a.businessId, a.docId, a.text, got.suites, got.fromFallback, got.properties, got.parserId, got.report.report_date))
        .catch((e: unknown) => { console.error(`[upload_v2] biz=${a.businessId} doc=${a.docId} the hand-back was NOT kept: ${(e as Error)?.message ?? e}`); return null; });
      const totalMs = Date.now() - t0;
      await patchRun(runId, { status: RUN_SAVED, saveMs, totalMs, storedSpaces: saved.suitesStored, storedProperties: saved.propertiesStored, finishedAt: new Date() });
      // PHASE 4: the checks after the save has committed, on this document's rows only; flags only, they change nothing. Ended
      // before the job ends (a few ms measured): a query still in flight when the job's own row is ended met it on one connection
      // (the lifecycle suite's C8, a read started inside a change's transaction).
      const checks = checkAfterSave({ businessId: a.businessId, docId: a.docId, fileName: a.name, runId, stated: { listings: got.report.stated_listings, spaces: got.report.stated_spaces, properties: got.report.stated_properties },
        extracted: { suites: got.suites.length, properties: got.properties.length }, storedProperties: saved.propertiesStored, fallbackPages: got.fallbackPages, notStored: saved.notStored.length,
        valueFlags: [...got.flags, ...saved.flags, ...saved.flagsOfDiffers] });
      lastChecks.set(`${a.businessId}:${a.docId}`, checks);
      await checks;
      // A REPORT NEW TO HIS LISTINGS IS NEWS FOR HIS CLIENT PAGES (New feature 38), as the read before it told them, once committed;
      // its kind of space is not read from words here (null). Never throws. His new listings are placed on the map by the
      // scheduler's own round (listingCoords.ts geocodeTick), as listings missing a point are.
      if (!saved.seenBefore && saved.suitesStored) await outsideUploadV2(() => import("../clientPageRefresh").then((m) => m.refreshClientPages(a.businessId, [{ documentId: a.docId, fileName: a.fileName, observedAt: saved.observedAt, kind: null, keys: new Set(saved.keys) }])))
        .catch((e: unknown) => console.error(`[upload_v2] biz=${a.businessId} doc=${a.docId} the client pages were not told of the new report: ${(e as Error)?.message ?? e}`));
      // THE SAME FILE UPLOADED BEFORE (D1, the owner's yes 10-21; sameTextUploads.ts, kept as it was): an earlier upload with this
      // very text is read again by this read, so what only its readings hold is taken off, by marking, never deleted.
      let sameSaid = "";
      const same = await import("../sameTextUploads").then((m) => m.samePlan(a.businessId, a.docId)).catch((e: unknown) => { console.error(`[upload_v2] biz=${a.businessId} doc=${a.docId} the same-text check could not run: ${(e as Error)?.message ?? e}`); return null; });
      if (same?.readingsOff.length) {
        try {
          const w = await (await import("../sameTextUploads")).applySame(a.businessId, same);
          if (w.listings || w.values) sameSaid = ` It is the same file as ${same.earlier.map((e) => e.fileName).join(", ")}, uploaded earlier: ${[w.listings ? `${w.listings.toLocaleString("en-US")} listing${w.listings === 1 ? "" : "s"} only that read had taken off` : "", w.values ? `${w.values.toLocaleString("en-US")} value${w.values === 1 ? "" : "s"} now as this read gives ${w.values === 1 ? "it" : "them"}` : ""].filter(Boolean).join(" and ")}.`;
        } catch (e) { sameSaid = ` It is the same file as ${same.earlier.map((x) => x.fileName).join(", ")}, uploaded earlier; what only that read had is still in your listings, because it could not be taken off.`; console.error(`[upload_v2] biz=${a.businessId} doc=${a.docId} the same text: not taken off: ${(e as Error)?.message ?? e}`); }
      }
      const listings = new Set(got.suites.map((s) => s.property_id.value ?? s.address.value)).size;
      const notStored = saved.notStored.length ? ` ${saved.notStored.length} suite${saved.notStored.length === 1 ? " was" : "s were"} the same suite twice and ${saved.notStored.length === 1 ? "is" : "are"} kept once.` : "";
      console.log(`[upload_v2] biz=${a.businessId} doc=${a.docId} saved ${saved.suitesStored} suites, ${saved.propertiesStored} properties in ${Math.round(totalMs / 1000)}s (text ${textMs} ms, parser ${got.ms.parser} ms, fix rounds ${got.ms.fixRounds.join("/") || "none"} ms, fallback ${got.ms.fallback} ms, save ${saveMs} ms; cache ${got.cacheHit ? "hit" : "miss"}; ${got.needsReview ? `NEEDS REVIEW: ${got.flaggedPages.length} of ${pages.length} pages flagged, none read one at a time` : `${got.fallbackPages.length} page${got.fallbackPages.length === 1 ? "" : "s"} read one at a time`})`);
      // WHAT IT COULD NOT PLACE, SAID BEFORE "FINISHED" (build-1030 M3, L217): the columns kept aside, and a question for each field
      // matching needs that no row states; with a question the upload does not say it is finished.
      const unplaced = unplacedOf(got.suites, got.properties);
      const placed = `${saved.suitesStored.toLocaleString("en-US")} suites in ${saved.propertiesStored.toLocaleString("en-US")} properties are in your listings.`;
      return { message: `${unplaced.notStated.length ? `Read ${a.name}: ${placed}` : `Finished ${a.name}: ${placed}`}${notStored}${sameSaid}${unplacedLines(unplaced)}`,
        result: { documentId: a.docId, listings, spaces: saved.suitesStored, spacesRead: got.suites.length, properties: saved.propertiesStored, listingsMade: saved.listingsMade, listingsUpdated: saved.listingsUpdated, listingsBack: saved.listingsBack,
          contactsMade: saved.contactsMade, contactsFound: saved.contactsFound, pipeline: PIPELINE, runId, handBackKept: keptId, valuesFlagged: got.flags.length + saved.flags.length, cacheHit: got.cacheHit, fallbackPages: got.fallbackPages,
          ...(saved.notStored.length ? { notStored: saved.notStored } : {}), ...(saved.differs.length ? { differs: saved.differs } : {}), stagesMs: { text: textMs, parser: got.ms.parser, fixRounds: got.ms.fixRounds, fallback: got.ms.fallback, save: saveMs, total: totalMs },
          keptAside: unplaced.keptAside, notStated: unplaced.notStated, finished: true, deliveredToChat: true } };
    } catch (e) {
      // NO ROUND CAME BACK IN TIME (the owner's plain time limit, L102b): nothing is saved, the run is marked review and he is told
      // the review line, as for a read held for review; there is no hand-back to release, so the owner reads it again.
      if (e instanceof NoRoundInTime) {
        const totalMs = Date.now() - t0;
        await patchRun(runId, { status: RUN_REVIEW, storedSpaces: 0, storedProperties: 0, totalMs, finishedAt: new Date(), statusLine: REVIEW_LINE, failedWhy: e.message, flags: [e.message] }).catch((e) => backgroundWriteFailed("marking an upload run for review", e));
        console.error(`[upload_v2] NEEDS REVIEW biz=${a.businessId} doc=${a.docId} "${a.fileName}": no round came back in ${e.minutes} minutes; the parser call was ended, nothing saved (run ${runId})`);
        return { message: REVIEW_LINE, result: { documentId: a.docId, review: true, listings: 0, spaces: 0, properties: 0, pipeline: PIPELINE, runId, handBackKept: null, stagesMs: { total: totalMs }, finished: true, deliveredToChat: true } };
      }
      return fail(e);
    }
  });
}

/** The checks after the save, by account and upload, while they run (the golden test waits on them). */
export const lastChecks = new Map<string, Promise<{ statusLine: string; flags: string[] } | null>>();
