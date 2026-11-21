/**
 * WORK OUR TEAM DOES BY HAND, FROM BRIEF TO PROOF (New feature 61, the half with no database change).
 *
 * A task only our team can do (add schema to a site we do not host, submit a press release,
 * create a listing) carries:
 *
 *   a brief     the steps, what is needed (logins, files), what done looks like, and what code
 *               can check on the proof. Typed fields, from Claude or from the code that files it.
 *   a proof     a link. Done is refused without one.
 *   a check     what code found at that link: it loaded; the page carries schema. Kept beside
 *               the proof. A check that fails does not stop Done (a page behind a login cannot
 *               be read by us), it is shown, and a person verifies the rest. The link is
 *               someone else's page, so loading it is done carefully: only a public address,
 *               judged by where the name really leads; a limit on how much is read and for
 *               how long; and no pattern that a page could be built to stall.
 *   verified    one click by us, with who and when.
 *
 * The brief, the proof and who verified it are typed columns of the task (G3.5; task contract), written
 * through the task's store. No model call. No pattern reads anybody's
 * words: the only parsing here is of a web address and of a page's own markup.
 */

import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import type { Task } from "../drizzle/schema";
import { PROOF_CHECKS, type ProofCheck } from "./entities/horizontal/taskVocabulary";

export { PROOF_CHECKS, type ProofCheck };


export type Brief = { steps: string[]; needs: string; done: string; check: ProofCheck };
export type Who = { id: number; name: string };
export type CheckResult = { kind: ProofCheck; ok: boolean; found: string; at: string };
export type Proof = { link: string; note: string | null; check: CheckResult; by: Who; at: string };
export type Verified = { by: Who; at: string };

// parse-only: collapses whitespace
const line = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/**
 * The brief as given, or null when a part is missing. Steps and what done looks like are
 * required; "what is needed" may honestly be nothing.
 */
export function cleanBrief(raw: { steps?: unknown; needs?: unknown; done?: unknown; check?: unknown } | null | undefined): Brief | null {
  if (!raw) return null;
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).map((s) => line(s)).filter(Boolean);
  const done = line(raw.done);
  if (!steps.length || !done) return null;
  // parse-only: checks a typed enum value
  const check = (PROOF_CHECKS as readonly string[]).includes(String(raw.check)) ? (raw.check as ProofCheck) : "link_loads";
  // Every proof is a link, so the least a check does is load it.
  return { steps, needs: line(raw.needs), done, check: check === "none" ? "link_loads" : check };
}

/** What Claude is told when it files a task for our team without its brief. Nothing is filed. */
export const BRIEF_MISSING = `Nothing was filed. A task for our team needs its brief: "steps" (each step, in order), "needs" (the logins or files, or leave it empty) and "doneLooksLike". Call add_task again with them in brief.`;

/**
 * The brief for a task being filed, from the tool's typed fields. A task only our team can do
 * carries one, always: the person who picks it up was not in the conversation. A reminder is the
 * owner's own whatever kind was passed, and every other kind has no brief.
 */
export function briefForTask(args: {
  kind?: string | null; remind?: unknown; steps?: unknown; needs?: unknown; doneLooksLike?: unknown; proofCheck?: unknown;
}): { brief: Brief | null; refuse: string | null } {
  const reminder = args.remind === true || args.remind === "yes" || args.remind === "true";
  if (args.kind !== "manager_only" || reminder) return { brief: null, refuse: null };
  const brief = cleanBrief({ steps: args.steps, needs: args.needs, done: args.doneLooksLike, check: args.proofCheck });
  return brief ? { brief, refuse: null } : { brief: null, refuse: BRIEF_MISSING };
}

type BriefCols = Pick<Task, "briefStepLines" | "briefNeeds" | "briefDone" | "briefCheck">;
type ProofCols = Pick<Task, "proofLink" | "proofNote" | "proofCheckKind" | "proofCheckOk" | "proofCheckFound" | "proofCheckAt" | "proofById" | "proofByName" | "proofAt">;
type VerifiedCols = Pick<Task, "verifiedById" | "verifiedByName" | "verifiedAt">;
const iso = (d: Date | string | null | undefined): string => (d ? new Date(d).toISOString() : "");

/** A brief as the task's typed columns (G3.5: no JSON). Pure. */
export function briefValues(brief: Brief): Partial<BriefCols> {
  return { briefStepLines: brief.steps, briefNeeds: brief.needs || null, briefDone: brief.done, briefCheck: brief.check };
}

/** The brief a task carries, from its typed columns, or null (a task filed before briefs, or one that is not ours). */
export function briefOf(t: Partial<BriefCols>): Brief | null {
  return cleanBrief({ steps: t.briefStepLines, needs: t.briefNeeds, done: t.briefDone, check: t.briefCheck });
}

/** The proof on a finished task, from its typed columns, or null. */
export function proofOf(t: Partial<ProofCols>): Proof | null {
  if (!t.proofLink || t.proofById == null || t.proofCheckFound == null) return null;
  return {
    link: t.proofLink, note: t.proofNote || null,
    // parse-only: checks a typed enum value
    check: { kind: (PROOF_CHECKS as readonly string[]).includes(String(t.proofCheckKind)) ? (t.proofCheckKind as ProofCheck) : "link_loads", ok: t.proofCheckOk === true, found: t.proofCheckFound, at: iso(t.proofCheckAt) },
    by: { id: t.proofById, name: t.proofByName ?? "" }, at: iso(t.proofAt),
  };
}

export function verifiedOf(t: Partial<VerifiedCols>): Verified | null {
  return t.verifiedById != null ? { by: { id: t.verifiedById, name: t.verifiedByName ?? "" }, at: iso(t.verifiedAt) } : null;
}

/** A proof as the task's typed columns, given with Done (taskStore.ts completeTask facts). Pure. */
export function proofValues(proof: Proof): Record<string, unknown> {
  return {
    proofLink: proof.link, proofNote: proof.note, proofCheckKind: proof.check.kind, proofCheckOk: proof.check.ok, proofCheckFound: proof.check.found,
    proofCheckAt: proof.check.at ? new Date(proof.check.at) : null, proofById: proof.by.id, proofByName: proof.by.name, proofAt: new Date(proof.at),
  };
}

// ── The proof's address ──────────────────────────────────────────────────────────

/**
 * Addresses on our own side, or reserved: loopback, private, link-local (the cloud's metadata
 * address is one), carrier-grade NAT, benchmarking, multicast and the rest of the top of the
 * range; and for IPv6 the same kinds, plus every IPv4 address written inside an IPv6 one.
 */
const INWARD = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) INWARD.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2002::", 16],
] as const) INWARD.addSubnet(net, bits, "ipv6");

/** Is this numeric address one the server must never load. Anything that is not an address is refused too. */
export function isInwardAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return true;
  if (family === 4) return INWARD.check(address, "ipv4");
  // An IPv4 address written inside an IPv6 one has no business being a proof's address. (It is
  // refused here by its spelling: as a block-list rule it would match every IPv4 address too.)
  // parse-only: IPv6-mapped address syntax (blocks private hosts)
  if (/^::ffff:/i.test(address) || /^::\d+\.\d+\.\d+\.\d+$/.test(address)) return true;
  return INWARD.check(address, "ipv6");
}

/**
 * A web address the server may be asked to load, judged by how it is WRITTEN: http or https, on
 * the standard port, with no login in it, and a host that is a name on the public web or a
 * public numeric address. What the name RESOLVES to is judged separately, at load time
 * (`loadable`), because a public-looking name can point inward.
 */
export function publicLink(raw: unknown): { ok: true; url: URL } | { ok: false; why: string } {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, why: "no link was given" };
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, why: "that is not a web address" }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, why: "the link must start with https:// or http://" };
  if (u.username || u.password) return { ok: false, why: "the link must not carry a login" };
  if (u.port) return { ok: false, why: "the link must be on the standard web port" };
  // "localhost." is localhost: a trailing dot changes nothing about where a name leads.
  // parse-only: hostname brackets and trailing dots
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const numeric = isIP(host) !== 0;
  const inward = numeric
    ? isInwardAddress(host)
    // parse-only: hostname suffixes of private networks
    : !host.includes(".") || host === "localhost" || /\.(localhost|local|localdomain|internal|lan|home|corp|intranet|svc|cluster\.local)$/.test(host) || /^\d+$/.test(host);
  if (inward) return { ok: false, why: "that address is not on the public web" };
  return { ok: true, url: u };
}

/** The schema types a page declares in its own markup (JSON-LD blocks), in the order found. */
export function schemaTypes(html: string): string[] {
  const out: string[] = [];
  const add = (v: unknown, depth = 0): void => {
    if (depth > 6 || out.length >= 40) return;
    if (Array.isArray(v)) { v.slice(0, 200).forEach((x) => add(x, depth + 1)); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const t = o["@type"];
    // parse-only: dedupes JSON-LD type names
    for (const name of Array.isArray(t) ? t : [t]) if (typeof name === "string" && name && !out.includes(name)) out.push(name.slice(0, 80));
    add(o["@graph"], depth + 1);
  };
  // One pass, never backing up: a page built to stall a pattern matcher only makes this stop early.
  const lower = html.toLowerCase();
  let at = 0;
  for (let blocks = 0; blocks < 300; blocks++) {
    const open = lower.indexOf("<script", at);
    if (open === -1) break;
    const tagEnd = lower.indexOf(">", open);
    if (tagEnd === -1) break;
    const close = lower.indexOf("</script", tagEnd);
    if (close === -1) break;
    // parse-only: HTML script type attribute
    if (lower.slice(open, Math.min(tagEnd, open + 2000)).includes("application/ld+json")) {
      try { add(JSON.parse(html.slice(tagEnd + 1, close).trim())); } catch { /* a block that is not JSON declares nothing */ }
    }
    at = close + 8;
  }
  return out;
}

const TIMEOUT_MS = 10_000;
/** Every hop together: a chain of slow redirects is not five times ten seconds. */
const TOTAL_MS = 15_000;
const MAX_HOPS = 4;
const MAX_BYTES = 1_000_000;

export type Loaded = { status: number; location: string | null; body: string };
export type ProofWeb = {
  /** Every address the name leads to. */
  resolve: (host: string) => Promise<string[]>;
  /** One GET to that exact address, reading at most `maxBytes` of the page when asked to. */
  get: (url: URL, address: string, opts: { body: boolean; maxBytes: number; timeoutMs: number }) => Promise<Loaded>;
};

/** One request to the address already checked, so the name cannot lead somewhere else between the check and the load. */
function getPinned(url: URL, address: string, opts: { body: boolean; maxBytes: number; timeoutMs: number }): Promise<Loaded> {
  return new Promise((done, fail) => {
    const family = isIP(address) === 6 ? 6 : 4;
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send({
      // parse-only: hostname trailing dots
      method: "GET", host: url.hostname.replace(/\.+$/, ""), path: `${url.pathname}${url.search}`, agent: false, timeout: opts.timeoutMs,
      // No compression: a small download must not unpack into a large one.
      headers: { "user-agent": "Cram proof check", accept: "text/html,*/*", "accept-encoding": "identity" },
      lookup: ((_host: string, o: { all?: boolean }, cb: (...a: unknown[]) => void) => (o?.all ? cb(null, [{ address, family }]) : cb(null, address, family))) as never,
    }, (res) => {
      const status = res.statusCode ?? 0;
      const location = typeof res.headers.location === "string" ? res.headers.location : null;
      if (!opts.body || status >= 300) { res.destroy(); done({ status, location, body: "" }); return; }
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size <= opts.maxBytes) parts.push(c);
        else { parts.push(c.subarray(0, Math.max(0, c.length - (size - opts.maxBytes)))); res.destroy(); done({ status, location, body: Buffer.concat(parts).toString("utf8") }); }
      });
      res.on("end", () => done({ status, location, body: Buffer.concat(parts).toString("utf8") }));
      res.on("error", fail);
    });
    req.on("timeout", () => { const e = new Error("timed out"); e.name = "TimeoutError"; req.destroy(e); });
    req.on("error", fail);
    req.end();
  });
}

const REAL_WEB: ProofWeb = {
  resolve: async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address),
  get: getPinned,
};

/**
 * May this address be loaded: written as a public address (`publicLink`), and EVERY address its
 * name leads to is public too. Returns the one address to connect to.
 */
async function loadable(link: string, web: ProofWeb): Promise<{ ok: true; url: URL; address: string } | { ok: false; why: string }> {
  const written = publicLink(link);
  if (!written.ok) return written;
  // parse-only: hostname brackets and trailing dots
  const host = written.url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (isIP(host)) return { ok: true, url: written.url, address: host };
  let addresses: string[];
  try { addresses = await web.resolve(host); } catch { return { ok: false, why: "that name does not lead anywhere" }; }
  if (!addresses.length) return { ok: false, why: "that name does not lead anywhere" };
  if (addresses.some(isInwardAddress)) return { ok: false, why: "that name leads to an address that is not on the public web" };
  return { ok: true, url: written.url, address: addresses[0] };
}

/**
 * Load the proof and say what is there. The name is resolved here and the request goes to the
 * address that was checked; each redirect is checked the same way before it is followed, so
 * neither a public-looking name nor a public page can send us inward. The page is read to a
 * limit and no further. Never throws: a page we cannot read is a result too.
 */
export async function checkProof(link: string, kind: ProofCheck, web: ProofWeb = REAL_WEB, now = new Date()): Promise<CheckResult> {
  const want: ProofCheck = kind === "none" ? "link_loads" : kind;
  const result = (ok: boolean, found: string): CheckResult => ({ kind: want, ok, found, at: now.toISOString() });
  const started = Date.now();
  let at = await loadable(link, web);
  if (!at.ok) return result(false, at.why);
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const left = TOTAL_MS - (Date.now() - started);
      if (left <= 0) return result(false, "the page did not answer in time");
      const res = await web.get(at.url, at.address, { body: want === "page_has_schema", maxBytes: MAX_BYTES, timeoutMs: Math.min(TIMEOUT_MS, left) });
      if (res.status >= 300 && res.status < 400) {
        if (!res.location) return result(false, `the link answered ${res.status} with nowhere to go`);
        let next: string;
        try { next = new URL(res.location, at.url).href; } catch { return result(false, "the link sends us on to something that is not a web address"); }
        const to = await loadable(next, web);
        if (!to.ok) return result(false, `the link sends us on to an address we will not load: ${to.why}`);
        at = to;
        continue;
      }
      if (res.status >= 400 || res.status < 200) return result(false, `the page answered ${res.status}; it may be behind a login, so look at it yourself`);
      if (want === "link_loads") return result(true, `the page loaded (${res.status})`);
      const types = schemaTypes(res.body);
      return types.length
        ? result(true, `the page loaded and carries schema: ${types.join(", ")}`)
        : result(false, "the page loaded but carries no schema");
    }
    return result(false, "the link redirected too many times");
  } catch (e) {
    const name = (e as Error)?.name;
    return result(false, name === "TimeoutError" || name === "AbortError" ? "the page did not answer in time" : "the page could not be reached");
  }
}

// ── The briefs code writes ───────────────────────────────────────────────────────

/** A directory listing our team creates or claims (server/directories.ts). */
export function listingBrief(directory: string): Brief {
  return {
    steps: [
      `Search ${directory} for the business by its name and its phone number.`,
      "If a page is already there, claim it. Do not make a second.",
      "If there is none, create it with exactly the details in this task.",
      "Check the name, address and phone read the same as in the task.",
    ],
    needs: `A login on ${directory} for our team; the details in this task.`,
    done: `The business has one page on ${directory} with the right name, address and phone, and it is public.`,
    check: "link_loads",
  };
}

/** A press release our team sends to the outlets the owner agreed (server/pressRelease.ts). */
export function pressReleaseBrief(outlets: string[]): Brief {
  return {
    steps: [
      outlets.length ? `Send the release in this task to: ${outlets.join(", ")}.` : "Agree the outlets with the owner, then send the release in this task to each.",
      "Send it as written. Change no word of it.",
      "Give the owner as the contact for questions.",
    ],
    needs: "Our team's sending address; each outlet's news desk address or its submission form.",
    done: "Each outlet has the release. The proof is the published story, or the outlet's submission page if it has not run yet.",
    check: "link_loads",
  };
}
