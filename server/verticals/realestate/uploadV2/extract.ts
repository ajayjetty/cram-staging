/**
 * PHASE 2 OF THE UPLOAD PIPELINE: EXTRACT (UPLOAD-PLAN, the owner's approval 10-22, with the accuracy loop inside it).
 *  1. The parser cache is looked up by the layout fingerprint (pages.ts): a parser kept for this layout is put in the sandbox.
 *  2. ONE CALL in Claude's sandbox: Claude samples the pages, writes (or runs the kept) parser, and runs the loop of the prompt
 *     (prompt.ts) to its progress rule; it hands back listings.jsonl, properties.jsonl, report.json and parser.py.
 *  3. Every line is checked by zod (handback.ts).
 *  4. THE PER-PAGE FALLBACK for the pages still failing (flagged by Claude, a line refused by the check, a page with zero rows on
 *     the last round), one call per page with the property context already found; its rows replace the parser's on that page,
 *     each marked as from the fallback. A fallback line refused fails the job with its page. ONLY WHEN A FEW PAGES ARE FLAGGED
 *     (the owner, 10-23, L102): more than FALLBACK_PAGES_MOST pages, or more than FALLBACK_SHARE_MOST of the document, and no page
 *     is read one at a time: the best round is saved as it is and the upload is marked for review, said in the log.
 *  5. The parser is kept by its fingerprint (outside account data), or put right when a kept one was fixed.
 * Each phase's time is measured. THE LOOP'S CAP IN CODE (the owner, 10-23, L102b): Claude writes its best-so-far files after every
 * round (prompt.ts); the call is ended as soon as a report.json it wrote holds 1 + FIX_ROUNDS_MOST rounds, or FIX_MINUTES_MOST
 * minutes after the first report.json with round 1 came back, and the newest file of each name is the hand-back (roundsCap). The
 * other timeout is a stuck connection (no stream event).
 */
import { and, eq, sql } from "drizzle-orm";
import { parserCache } from "../../../../drizzle/schema";
import { getDb } from "../../../db";
import { checkHandBack, LISTINGS_FILE, PAGES_FILE, PARSER_FILE, PROPERTIES_FILE, readReport, REPORT_FILE, SCHEMA_VERSION, storedOf, type HandBack, type PropertyLine, type Round, type SuiteLine } from "./handback";
import { extractionPrompt, FIX_ROUNDS_MOST, fixMinutesMost, pagePrompt, type ExtraKey } from "./prompt";
import type { Page } from "../../../modules/file-reading/pages";

/** No stream event for this long is a stuck connection (env UPLOAD_STUCK_MS): the one timeout of the read. */
export const stuckMs = (): number => Number(process.env.UPLOAD_STUCK_MS) || 600_000;

/** What the sandbox call hands back: the files it left in its output folder. */
export type SandboxFile = { name: string; text: string; bytes?: Buffer };
/** Which limit of the loop's cap ended the call, and the rounds the newest report.json held (L102b). */
export type CapHit = { by: "rounds" | "minutes" | "no-round"; rounds: number };

/**
 * NO ROUND CAME BACK IN TIME (the owner's plain time limit, 10-23, L102b): no report.json FIX_MINUTES_MOST minutes after the parser
 * call started, so the call was ended with nothing to keep. The job saves nothing and marks the upload's run review (job.ts).
 */
export class NoRoundInTime extends Error {
  constructor(readonly minutes: number) { super(`no round came back in ${minutes} minutes; the parser call was ended and nothing was saved`); this.name = "NoRoundInTime"; }
}
/** The call the pipeline makes in Claude's sandbox; the model's part, stood in by the tests. `capped`: the cap ended it (roundsCap). */
export type SandboxCall = (a: { businessId: number; docId: number; instruction: string; extra: Array<{ name: string; text: string }>; signal: AbortSignal; onStep: (s: string) => void }) => Promise<{ files: SandboxFile[]; callMs: number; capped?: CapHit }>;

/** The files the cap keeps: the four the loop writes after every round. */
const ROUND_FILES = [LISTINGS_FILE, PROPERTIES_FILE, REPORT_FILE, PARSER_FILE];

/**
 * THE LOOP'S CAP, WATCHED IN THE STREAM (the owner, 10-23, L102b). Each code run's result block comes whole in the stream (the
 * [code-run] log: a result's start and end at the same ms, its "content" the ids of the files that run left in $OUTPUT_DIR; gate 2's
 * run 18 left four). For each new id its name is looked up (metadata only); a report.json is downloaded (small) and its rounds read
 * typed (handback.ts readReport). The call is ended AT THE LIMIT (the desk, 10-23): as soon as a report holds 1 + roundsMost rounds,
 * or minutesMs after the first report.json holding round 1 came back (our clock only; the sandbox's clock is never compared with
 * ours). And when no report.json has come back minutesMs after the call started, the call is ended with nothing kept (no-round). `handBack` gives the
 * newest file of each of the four names, written before the end. A lookup that fails is logged and that file is not kept.
 */
export function roundsCap(a: { name: (id: string) => Promise<string>; download: (id: string) => Promise<SandboxFile>; abort: (why: Error) => void;
  log: (line: string) => void; roundsMost: number; minutesMs: number }) {
  const seen = new Set<string>();
  const newest = new Map<string, { id: string; seq: number; file?: SandboxFile }>();
  const pending: Promise<void>[] = [];
  let seq = 0, rounds = 0, hit: CapHit | null = null;
  let clock: ReturnType<typeof setTimeout> | undefined;
  // From the call's start (this watch is made just before it): no report with a round by then ends it with nothing to keep.
  const first = setTimeout(() => { if (!rounds) end("no-round"); }, a.minutesMs);
  (first as { unref?: () => void }).unref?.();
  const end = (by: CapHit["by"]) => {
    if (hit) return;
    hit = { by, rounds };
    a.log(`the cap ended the parser call: ${by === "rounds" ? `${rounds} rounds, the first run and its ${a.roundsMost} fix rounds` : by === "minutes" ? `${Math.round(a.minutesMs / 1000)} s since round 1 came back` : `no round came back ${Math.round(a.minutesMs / 1000)} s after the call started`}; rounds so far ${rounds}`);
    a.abort(new Error(`the loop's cap (${by}) ended the call after ${rounds} round${rounds === 1 ? "" : "s"}`));
  };
  const take = async (id: string, at: number) => {
    const name = await a.name(id);
    if (!ROUND_FILES.includes(name)) return; // parse-only: membership in a typed list of file names, our own
    const had = newest.get(name);
    if (had && had.seq > at) return;
    const file = name === REPORT_FILE ? await a.download(id) : undefined;
    newest.set(name, { id, seq: at, ...(file ? { file } : {}) });
    if (!file) return;
    const n = readReport(file.text, []).rounds.length;
    rounds = Math.max(rounds, n);
    if (n >= 1 && !clock && !hit) { clock = setTimeout(() => end("minutes"), a.minutesMs); (clock as { unref?: () => void }).unref?.(); }
    if (n >= 1 + a.roundsMost) end("rounds");
  };
  return {
    /** The ids of the files a code run left, from its result block as the stream gave it. */
    onResult(ids: string[]) {
      for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const at = ++seq;
        pending.push(take(id, at).catch((e: unknown) => a.log(`a file the call wrote (${id}) could not be looked at: ${(e as Error)?.message ?? e}`)));
      }
    },
    get hit(): CapHit | null { return hit; },
    /** The newest file of each of the four names, downloaded now (the report already is). */
    async handBack(): Promise<SandboxFile[]> {
      await Promise.all(pending);
      const out: SandboxFile[] = [];
      for (const name of ROUND_FILES) {
        const f = newest.get(name);
        if (f) out.push(f.file ?? await a.download(f.id));
      }
      return out;
    },
    stop() { clearTimeout(first); if (clock) clearTimeout(clock); },
  };
}
/** The call for one page of the fallback: Claude's lines for that page, as text. */
export type PageCall = (a: { businessId: number; docId: number; pageNo: number; instruction: string; signal: AbortSignal }) => Promise<string>;

/** The production sandbox call: the document and its text (and a kept parser) in the sandbox, one streamed call with code execution. */
export const sandboxCall: SandboxCall = async ({ businessId, docId, instruction, extra, signal, onStep }) => {
  const { openForSandbox, filesApiUploader } = await import("../../../sandboxFiles");
  const opened = await openForSandbox(businessId, [docId]);
  // The document in the sandbox, and a scan's pages shown as images too (openForSandbox's own rule for a scan).
  const docParts = opened.parts;
  const part = docParts.find((x) => x.type === "container_upload");
  if (!part) throw new Error(`the document could not be put in the sandbox${opened.notOpened.length ? `: ${opened.notOpened.join("; ")}` : ""}`);
  const up = await filesApiUploader();
  const parts = [];
  for (const f of extra) parts.push({ type: "container_upload", file_id: (await up({ bytes: Buffer.from(f.text, "utf8"), name: f.name, mimeType: "text/plain" })).id, name: f.name });
  return sandboxStream({ businessId, docId, content: [{ type: "text", text: instruction, cache_control: { type: "ephemeral" } }, ...docParts, ...parts], signal, onStep });
};

/**
 * THE STREAMED CALL ITSELF, WITH THE LOOP'S CAP (roundsCap): one call with code execution, its stream watched for each code run's
 * files. Ended by the cap, the newest files written before it are the hand-back (none written: it fails with its reason). Else the
 * files of the reply, as before.
 */
export async function sandboxStream({ businessId, docId, content, signal, onStep }: { businessId: number; docId: number; content: unknown[]; signal: AbortSignal; onStep: (s: string) => void }): Promise<{ files: SandboxFile[]; callMs: number; capped?: CapHit }> {
  const { downloadSandboxFile, fileIdsWritten, sandboxFileName } = await import("../../../sandboxFiles");
  const { invokeLLM } = await import("../../../_core/llm");
  const { modelFor } = await import("../../../_core/models");
  const ctl = new AbortController();
  if (signal.aborted) ctl.abort(); else signal.addEventListener("abort", () => ctl.abort(), { once: true });
  const cap = roundsCap({ name: sandboxFileName, download: downloadSandboxFile, abort: (why) => ctl.abort(why), roundsMost: FIX_ROUNDS_MOST, minutesMs: fixMinutesMost() * 60_000,
    log: (line) => console.log(`[upload_v2] biz=${businessId} doc=${docId} ${line}`) });
  // THE STUCK-CONNECTION TIMEOUT: closed only when the stream has said nothing for stuckMs.
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { if (quiet) clearTimeout(quiet); quiet = setTimeout(() => ctl.abort(new Error(`the connection said nothing for ${Math.round(stuckMs() / 1000)} s`)), stuckMs()); (quiet as { unref?: () => void }).unref?.(); };
  alive();
  const t0 = Date.now();
  let sinceRun = "";
  try {
    let out: Awaited<ReturnType<typeof invokeLLM>>;
    try {
      out = await invokeLLM({ model: modelFor.reportCodeReader(), purpose: "upload.extract", codeExecution: true, signal: ctl.signal,
        messages: [{ role: "user", content }] as never,
        onText: (piece) => { sinceRun += piece; alive(); },
        onCodeRun: () => { const line = sinceRun.split("\n").map((l) => l.trim()).filter(Boolean).pop(); if (line) onStep(line.slice(0, 140)); sinceRun = ""; alive(); },
        onStreamEvent: (event) => {
          alive();
          // A code run's result, whole on its block's start: the ids of the files it left (sandboxFiles.ts fileIdsWritten, the same read).
          const e = event as { type?: string; content_block?: unknown };
          if (e.type === "content_block_start") { const ids = fileIdsWritten([e.content_block]); if (ids.length) cap.onResult(ids); }
        } });
    } catch (e) {
      const hit = cap.hit;
      if (!hit) throw e;
      // Nothing came back in time: nothing is kept, whatever the call left (the job marks it for review).
      if (hit.by === "no-round") return { files: [], callMs: Date.now() - t0, capped: hit };
      const files = await cap.handBack();
      if (!files.length) throw new Error(`the loop's cap (${hit.by}) ended the parser call after ${hit.rounds} round${hit.rounds === 1 ? "" : "s"}, before it wrote any file`);
      console.log(`[upload_v2] biz=${businessId} doc=${docId} the cap's hand-back: the newest ${files.map((f) => f.name).join(", ")} written before the end (${hit.rounds} rounds, by ${hit.by})`);
      return { files, callMs: Date.now() - t0, capped: hit };
    }
    const message = out.choices[0]?.message as { claude?: { content?: unknown } } | undefined;
    const files: SandboxFile[] = [];
    for (const id of fileIdsWritten(message?.claude?.content)) files.push(await downloadSandboxFile(id));
    return { files, callMs: Date.now() - t0 };
  } finally { if (quiet) clearTimeout(quiet); cap.stop(); }
}

/** The production page call: one page's text to Claude, its lines back (no sandbox). */
export const pageCall: PageCall = async ({ instruction, signal }) => {
  const { invokeLLM } = await import("../../../_core/llm");
  const { modelFor } = await import("../../../_core/models");
  const out = await invokeLLM({ model: modelFor.reportCodeReader(), purpose: "upload.page", signal, messages: [{ role: "user", content: instruction }] });
  const c = out.choices[0]?.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => ("text" in x ? String((x as { text: string }).text) : "")).join("") : "";
};

/** The parser kept for this layout, when one is (written for this hand-back's version). */
export async function cachedParser(fingerprint: string): Promise<{ id: number; program: string } | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select({ id: parserCache.id, program: parserCache.program }).from(parserCache)
    .where(and(eq(parserCache.fingerprint, fingerprint), eq(parserCache.schemaVersion, SCHEMA_VERSION))).limit(1);
  return row ?? null;
}

/** The parser kept by its fingerprint: a new one made, a kept one put right when Claude fixed it, its use counted. Its id. */
export async function keepParser(fingerprint: string, program: string, hit: { id: number; program: string } | null): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  if (hit) {
    const fixed = program !== hit.program;
    await db.update(parserCache).set({ uses: sql`${parserCache.uses} + 1`, lastUsedAt: new Date(), ...(fixed ? { program, fixedAt: new Date() } : {}) }).where(eq(parserCache.id, hit.id));
    return hit.id;
  }
  const [row] = await db.insert(parserCache).values({ fingerprint, program, schemaVersion: SCHEMA_VERSION, uses: 1, lastUsedAt: new Date() })
    .onConflictDoUpdate({ target: parserCache.fingerprint, set: { program, schemaVersion: SCHEMA_VERSION, uses: sql`${parserCache.uses} + 1`, lastUsedAt: new Date() } })
    .returning({ id: parserCache.id });
  return row?.id ?? null;
}

/** THE PAGE READ'S SANITY LIMIT (the owner, 10-23, L102): flagged pages above either of these, and none is read one at a time. */
export const FALLBACK_PAGES_MOST = 10;
export const FALLBACK_SHARE_MOST = 0.2;

/** Whether the flagged pages are too many to read one at a time: more than FALLBACK_PAGES_MOST, or more than FALLBACK_SHARE_MOST of the document. Pure. */
export const tooManyFlagged = (flagged: number, pages: number): boolean => flagged > FALLBACK_PAGES_MOST || flagged > FALLBACK_SHARE_MOST * pages;

export type Extracted = HandBack & {
  /** The suites and properties the fallback read, by page. */ fallbackPages: number[];
  /** The pages the check left failing; when they are too many (tooManyFlagged), none is read and the upload is for review. */ flaggedPages: number[]; needsReview: boolean;
  /** The text of each page Claude OCR'd (phase 8). */ ocrPages: Page[];
  /** Each suite line's origin: from the fallback or the parser, by its place in `suites`. */ fromFallback: boolean[];
  parserId: number | null; cacheHit: boolean;
  ms: { parser: number; fixRounds: number[]; fallback: number; call: number };
};

/**
 * THE BEST ROUND, BY THE PROMPT'S OWN RULE (prompt.ts THE LOOP 4): the fewest failures, typed on each round; of rounds with the same
 * count, the earliest. A round that gives no failures count is not ranked over one that gives a count; with no count on any, the
 * earliest. Pure.
 */
export function bestRound(rounds: Round[]): Round | undefined {
  let best: Round | undefined;
  for (const r of [...rounds].sort((x, y) => x.round - y.round))
    if (!best || (r.failures != null && (best.failures == null || r.failures < best.failures))) best = r;
  return best;
}

/** The newest file of a name the call left. Pure. */
const fileNamed = (files: SandboxFile[], name: string) => files.filter((f) => f.name === name).pop();

/**
 * A page's lines from the fallback, each made the stored shape as the parser's are (a value not of its type kept as none with
 * its raw, flagged); the page's own number on every line. A page that gives no line, or a line that is not JSON, fails. Pure.
 */
export function pageLinesOf(pageNo: number, text: string, flags: string[]): { suites: SuiteLine[]; properties: PropertyLine[] } | { why: string } {
  const suites: SuiteLine[] = [], properties: PropertyLine[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{"));
  if (!lines.length) return { why: `page ${pageNo}: the fallback gave no lines` };
  for (let i = 0; i < lines.length; i++) {
    let v: Record<string, unknown>;
    try { v = JSON.parse(lines[i]) as Record<string, unknown>; } catch { return { why: `page ${pageNo}: the fallback's line ${i + 1} is not whole JSON` }; }
    const { kind, ...rest } = v;
    const line = storedOf(kind === "property" ? "property" : "suite", { ...rest, page: pageNo }, `the fallback of page ${pageNo}, line ${i + 1}`, flags);
    if (kind === "property") properties.push(line as PropertyLine); else suites.push(line as SuiteLine);
  }
  return { suites, properties };
}

export class ExtractionFailed extends Error {
  constructor(message: string, readonly pages: number[] = []) { super(message); this.name = "ExtractionFailed"; }
}

/** One document extracted, to its fallback. Throws ExtractionFailed only when the call itself handed back nothing to save. */
export async function extract(a: { businessId: number; docId: number; fileName: string; sandboxName: string; pages: Page[]; fingerprint: string | null; extraKeys: ExtraKey[];
  /** The pages with no text layer, OCR'd first (phase 8); a scan has no layout to cache (fingerprint null). */ scanned: number[];
  signal: AbortSignal; onStep: (s: string) => void; sandbox?: SandboxCall; page?: PageCall;
  /** Runs one call in the process's places for model calls (marketReportReader.ts turnInPlace). */ inPlace: <T>(what: string, run: () => Promise<T>) => Promise<T> }): Promise<Extracted> {
  const sandbox = a.sandbox ?? sandboxCall, onePage = a.page ?? pageCall;
  const hit = a.fingerprint ? await cachedParser(a.fingerprint) : null;
  const textName = `${a.sandboxName}.txt`;
  const instruction = extractionPrompt({ uploadId: a.docId, fileName: a.fileName, sandboxName: a.sandboxName, textName, pages: a.pages.length, cached: hit ? `cached_${PARSER_FILE}` : null, extraKeys: a.extraKeys, scanned: a.scanned });
  const text = a.pages.map((p) => `${p.text}\n\n-- ${p.pageNo} of ${a.pages.length} --\n`).join("\n");
  a.onStep(hit ? "Running the parser kept for this layout" : "Writing a parser for this layout");
  const got = await a.inPlace("the extraction call", () => sandbox({ businessId: a.businessId, docId: a.docId, instruction, signal: a.signal, onStep: a.onStep,
    extra: [{ name: textName, text }, ...(hit ? [{ name: `cached_${PARSER_FILE}`, text: hit.program }] : [])] }));
  // NOTHING THE CALL HANDS BACK IS A REASON TO REFUSE THE FILE (the owner, 10-22): what is missing or cannot be read is flagged.
  // Only a call that handed back no suites and no properties at all, of a document that holds listings, has nothing to save.
  if (got.capped?.by === "no-round") throw new NoRoundInTime(fixMinutesMost());
  const textOf = (n: string) => fileNamed(got.files, n)?.text ?? null;
  const back = checkHandBack({ listings: textOf(LISTINGS_FILE), properties: textOf(PROPERTIES_FILE), report: textOf(REPORT_FILE) });
  const flags = [...back.flags];
  if (got.capped) flags.push(`the parser call was ended by the loop's cap (${got.capped.by === "rounds" ? `1 + ${FIX_ROUNDS_MOST} rounds` : `${fixMinutesMost()} minutes after round 1`}) after ${got.capped.rounds} round${got.capped.rounds === 1 ? "" : "s"}; the newest files it wrote are the hand-back`);
  if (textOf(LISTINGS_FILE) == null && textOf(PROPERTIES_FILE) == null && !back.report.no_listings)
    throw new ExtractionFailed(`the extraction call handed back no ${LISTINGS_FILE} and no ${PROPERTIES_FILE}${got.files.length ? ` (it left ${got.files.map((f) => f.name).join(", ")})` : ""}`);
  if (textOf(PARSER_FILE) == null) flags.push(`${PARSER_FILE} was not handed back; no parser is kept for this layout`);
  // Each round's time from the program's own clock (differences only, so no clock is compared with ours): the fix rounds; the
  // parser's writing (sampling, writing, its first run) is the rest of the call. A round with no time gives none.
  const rounds = [...back.report.rounds].sort((x, y) => x.round - y.round);
  const fixRounds = rounds.slice(1).flatMap((r, i) => (r.ended_at != null && rounds[i].ended_at != null ? [Math.max(0, Math.round((r.ended_at - rounds[i].ended_at!) * 1000))] : []));
  const parserMs = Math.max(0, got.callMs - fixRounds.reduce((s, x) => s + x, 0));
  // THE BEST ROUND'S ZERO-ROW PAGES (L102b): the output handed back is the best round's (prompt.ts), so its pages are the ones
  // still failing; the last round may be one that was discarded (gate 2: round 2's 64 zero-row pages beside round 1's none).
  const best = bestRound(rounds);
  const flaggedPages = Array.from(new Set([...back.report.flagged_pages, ...(best?.pages_with_zero_rows ?? [])])).filter((p) => p >= 1 && p <= a.pages.length).sort((x, y) => x - y);
  // Too many flagged pages is the parser's check failing, not the pages: none is read one at a time, the best round is saved and
  // the upload is marked for review (job.ts), said here in the log for the owner.
  const needsReview = tooManyFlagged(flaggedPages.length, a.pages.length);
  if (needsReview) {
    flags.push(`${flaggedPages.length} of ${a.pages.length} pages were flagged by the parser's check; none was read one at a time (more than ${FALLBACK_PAGES_MOST} pages or ${Math.round(FALLBACK_SHARE_MOST * 100)}% of the document): the best round is saved as it is, for review`);
    console.error(`[upload_v2] NEEDS REVIEW biz=${a.businessId} doc=${a.docId} "${a.fileName}": ${flaggedPages.length} of ${a.pages.length} pages flagged by the parser's check (pages ${flaggedPages.join(", ")}); no page read one at a time; ${back.suites.length} suites and ${back.properties.length} properties from the best round saved`);
  }
  const fallbackPages = needsReview ? [] : flaggedPages;
  let suites = back.suites, properties = back.properties;
  const fromFallback = suites.map(() => false);
  const tF = Date.now();
  if (fallbackPages.length) {
    a.onStep(`Reading ${fallbackPages.length} page${fallbackPages.length === 1 ? "" : "s"} one at a time`);
    const contextOf = (pageNo: number) => properties.filter((p) => p.page === pageNo || p.page === pageNo - 1)
      .map((p) => ({ property_id: p.property_id.value, address: p.address.value, contact: p.contact_name.value }));
    const results = await Promise.all(fallbackPages.map((pageNo) => a.inPlace(`page ${pageNo}`, async () => {
      const pg = a.pages[pageNo - 1];
      const out = await onePage({ businessId: a.businessId, docId: a.docId, pageNo, signal: a.signal, instruction: pagePrompt({ fileName: a.fileName, pageNo, text: pg.text, context: contextOf(pageNo), extraKeys: a.extraKeys }) });
      return { pageNo, lines: pageLinesOf(pageNo, out, flags) };
    })));
    // A page the fallback could not read keeps the parser's rows of that page, flagged: never a reason to refuse the file.
    for (const r of results) if ("why" in r.lines) flags.push(`${r.lines.why}; the parser's rows of page ${r.pageNo} are kept`);
    const onPages = new Set(results.filter((r) => !("why" in r.lines)).map((r) => r.pageNo));
    const keep = suites.map((s) => s.page == null || !onPages.has(s.page));
    suites = suites.filter((_, i) => keep[i]);
    const origin = fromFallback.filter((_, i) => keep[i]);
    properties = properties.filter((p) => p.page == null || !onPages.has(p.page));
    for (const r of results) {
      if ("why" in r.lines) continue;
      const l = r.lines;
      suites.push(...l.suites); origin.push(...l.suites.map(() => true));
      properties.push(...l.properties);
    }
    fromFallback.splice(0, fromFallback.length, ...origin);
  }
  const fallbackMs = fallbackPages.length ? Date.now() - tF : 0;
  const program = textOf(PARSER_FILE);
  const parserId = a.fingerprint && program != null ? await keepParser(a.fingerprint, program, hit) : hit?.id ?? null;
  // THE PAGES CLAUDE OCR'D (phase 8): each {page, text}; a line that is not one is named.
  const ocrPages: Page[] = [];
  const ocrLines = (fileNamed(got.files, PAGES_FILE)?.text ?? "").split("\n").filter((x) => x.trim());
  for (let i = 0; i < ocrLines.length; i++) {
    const l = ocrLines[i];
    let o: { page?: unknown; text?: unknown };
    try { o = JSON.parse(l) as typeof o; } catch { flags.push(`${PAGES_FILE} line ${i + 1} is not whole JSON; that page's text is not kept`); continue; }
    if (typeof o.page === "number" && Number.isInteger(o.page) && o.page > 0 && typeof o.text === "string") ocrPages.push({ pageNo: o.page, text: o.text });
    else flags.push(`${PAGES_FILE} line ${i + 1} is no {page, text}; that page's text is not kept`);
  }
  if (a.scanned.length && !ocrPages.length) flags.push(`the scanned page${a.scanned.length === 1 ? "" : "s"} ${a.scanned.join(", ")} came back with no OCR text`);
  return { suites, properties, report: back.report, refused: back.refused, flags, fallbackPages, flaggedPages, needsReview, ocrPages, fromFallback, parserId, cacheHit: !!hit,
    ms: { parser: parserMs, fixRounds, fallback: fallbackMs, call: got.callMs } };
}
