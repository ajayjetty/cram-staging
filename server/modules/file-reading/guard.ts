/**
 * NO SILENT ROUTING (the owner's addition, 10-22): the upload pipeline has exactly one route, new extract, validate, save. Every
 * function of the old upload path (the removal list sent to the desk 10-22, items 1-27, the D and U items) calls oldPathCalled
 * first: inside an upload_v2 job it is counted and THROWS "old upload path called", so a hidden reroute crashes in testing and is
 * named in the route report. Outside the job (the chat, the other paths that still use a U item) it does nothing.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type Run = { jobId: number | null; docId: number; oldCalls: string[] };
const inJob = new AsyncLocalStorage<Run>();

/** Runs the upload_v2 job's work with the guard on. */
export function asUploadV2<T>(run: { jobId: number | null; docId: number }, fn: () => Promise<T>): Promise<T> {
  return inJob.run({ ...run, oldCalls: [] }, fn);
}

/**
 * Work that follows a save and is no part of the upload's route (his client pages told of a new report): run outside the guard,
 * as any other feature of his listings runs.
 */
export function outsideUploadV2<T>(fn: () => Promise<T>): Promise<T> {
  return inJob.exit(fn);
}

/** The old functions called inside the current upload_v2 job so far (the route report's count). */
export function oldCallsNow(): string[] {
  return [...(inJob.getStore()?.oldCalls ?? [])];
}

/** Every old call any upload_v2 job made in this process, by function, for the route report. */
export const OLD_CALLS = new Map<string, number>();

export class OldUploadPathCalled extends Error {
  constructor(readonly fn: string) {
    super(`old upload path called: ${fn}. The upload has one route (extract, validate, save); this function belongs to the old one.`);
    this.name = "OldUploadPathCalled";
  }
}

/** The first line of every old upload function: inside an upload_v2 job, counted and refused. */
export function oldPathCalled(fn: string): void {
  const run = inJob.getStore();
  if (!run) return;
  run.oldCalls.push(fn);
  OLD_CALLS.set(fn, (OLD_CALLS.get(fn) ?? 0) + 1);
  // The line the golden test's route report counts (scripts/golden-upload.ts).
  console.error(`[upload_v2] OLD UPLOAD PATH CALLED: ${fn} (upload #${run.docId}, job ${run.jobId ?? "none"})`);
  throw new OldUploadPathCalled(fn);
}
