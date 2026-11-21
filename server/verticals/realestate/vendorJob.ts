/**
 * A PAGE FOR THE VENDOR OR TECH, NO LOGIN (New feature 51; the plan is
 * Next Phase - Planning Phase/PLAN-new-feature-51-vendor-page.md).
 *
 * The vendor gets a private link to the ONE job: the address, the problem, the photos, who to
 * call, and four things to press: on my way, done, add a photo, add an invoice. Each updates the
 * repair and tells the manager. No account: whoever holds the link can answer, as with any
 * link a manager sends (the same trust as the client page, New feature 39).
 *
 * What keeps it safe: the address is unguessable; only this one job is on the page, and never
 * the tenant's number; whatever the vendor types is QUOTED to the manager, cut short, and read
 * by no model; files are an image or a PDF of a bounded size; a cap per address per hour; a
 * closed repair takes nothing. "Done" from the vendor does not close the repair: that is the
 * manager's.
 *
 * The slug lives on the repair's own row (repairs.vendorSlug, g10c), and the page is found by it. Everything the page
 * writes (its address, what the vendor did, the files) goes through the repair's store (G3.3), on the version read.
 */
import { backgroundWriteFailed } from "../../notRead";
import { createHash } from "node:crypto";
import { stampIn, zoneOf } from "./zone";
import { safeZone } from "../../timezone";
import type { Express, Request, Response } from "express";
import { getBusinessById, getBusinessDocumentRows, insertBusinessDocument, insertFeedItem } from "../../db";
import { ENV } from "../../_core/env";
import { sendPush } from "../../push";
import { storageGetBytes, storagePut } from "../../storage";
import { agentTypeFor } from "../../../shared/workOwners";
import { documentSlug, isDocSlug } from "./docSlug";
import { addressOf, makeLimiter } from "../../_core/rateLimit";
import { outsideWords } from "./outsideWords";
import { unitWords } from "./repairTenant";
import { appendToRepair, repairOf, type RepairRecord } from "./tenantOps";
import { factsOf, repairBySlug, repairTaskRow, saveRepair, type RepairFacts, type RepairRow, type RepairTaskRow } from "./repairStore";
import { theIssue } from "./repairWords";

export const NOTE_MAX = 500;
export const FILE_MAX_BYTES = 15 * 1024 * 1024;
const FILE_TYPES = new Map<string, string>([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["image/heic", "heic"], ["application/pdf", "pdf"]]);
const PER_HOUR = 40;
/** What one job's page takes, whoever is asking: the address can be forged, the job cannot. */
const PER_JOB_HOUR = 60;
export const MAX_EVENTS = 100;
export const MAX_FILES = 20;
/** Wrong addresses from one caller, before the database is asked at all. */
const MISSES_HOUR = 30;
const byAddress = makeLimiter(PER_HOUR, 60 * 60_000);
const byJob = makeLimiter(PER_JOB_HOUR, 60 * 60_000);
const misses = makeLimiter(MISSES_HOUR, 60 * 60_000);

type VendorEvent = NonNullable<NonNullable<RepairFacts["vendorPage"]>["events"]>[number];

/** True when this address may act now; records the act when it may. */
export function actAllowed(ip: string, now = Date.now()): boolean { return byAddress.allow(ip, now); }
/** True when this job's page may take another update this hour. */
export function jobAllowed(taskId: number, now = Date.now()): boolean { return byJob.allow(String(taskId), now); }

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); // parse-only: HTML escaping
/** The vendor's own words, as plain text that cannot pass for ours (outsideWords.ts). */
export const cleanNote = (v: unknown): string | null => outsideWords(v, NOTE_MAX);
const base = () => (ENV.appUrl || "").replace(/\/$/, ""); // parse-only: a URL's trailing slash
export const jobUrl = (slug: string) => `${base()}/j/${slug}`;

export type Job = { task: RepairTaskRow; row: RepairRow; repair: RepairRecord; facts: RepairFacts };

/** The files a vendor's page shows and serves: the job's photos and invoice, less what an earlier vendor added. Pure. */
export function pageFiles(f: RepairFacts): number[] {
  const hidden = new Set(f.vendorPage?.hidden ?? []);
  return [...(f.photos ?? []), ...(f.cost?.invoiceFileId ? [f.cost.invoiceFileId] : [])].filter((id) => !hidden.has(id));
}

/**
 * The page a job should have now, given who it is for. Pure.
 *
 * The same link for the same vendor, ever after. A DIFFERENT vendor gets a new link: the old
 * one stops working (no repair carries it), and what the earlier vendor added there, their
 * photos and their invoice, is not shown to the next one.
 */
export function pageFor(facts: RepairFacts, forVendor: number | undefined, newSlug: () => string, at: string): { page: NonNullable<RepairFacts["vendorPage"]>; changed: boolean } {
  const old = facts.vendorPage;
  if (old?.slug && (old.forVendor == null || forVendor == null || old.forVendor === forVendor)) {
    return old.forVendor == null && forVendor != null ? { page: { ...old, forVendor }, changed: true } : { page: old, changed: false };
  }
  const hidden = old ? Array.from(new Set([...(old.hidden ?? []), ...(old.files ?? []), ...(facts.cost?.invoiceFileId ? [facts.cost.invoiceFileId] : [])])) : [];
  return { page: { slug: newSlug(), at, events: [], files: [], ...(forVendor != null ? { forVendor } : {}), ...(hidden.length ? { hidden } : {}) }, changed: true };
}

/** The repair's page: made the first time it is needed, and made again when the job goes to another vendor. */
export async function ensureVendorPage(businessId: number, taskId: number, vendorId?: number): Promise<{ slug: string; url: string } | null> {
  // A repair is a task with its row in repairs (repairStore.ts), read through its store.
  const hit = await repairTaskRow(businessId, taskId);
  if (!hit) return null;
  const facts = factsOf(hit.row);
  const { page, changed } = pageFor(facts, vendorId ?? facts.vendorId, () => documentSlug("job", ""), new Date().toISOString());
  // The address the page is found by, on the repair's own row, through its store: a new vendor's slug replaces the old one,
  // which then finds nothing. Written on the version read; another write since is refused and thrown, never laid over.
  if (changed) {
    const w = await saveRepair(businessId, hit.row, { ...facts, vendorPage: page }, { op: "vendor_page" });
    if (!w.ok) throw new Error(`The vendor's page for repair #${taskId} was not made: ${w.refused}`);
  }
  return { slug: page.slug, url: jobUrl(page.slug) };
}

/** The one job a link is for, or null: an address that is not ours, or no repair carries it. */
export async function jobBySlug(slug: string): Promise<Job | null> {
  if (!isDocSlug(slug)) return null;
  // The repair whose page this is, by its own typed slug (repairs.vendorSlug, g10c), read through its store.
  const hit = await repairBySlug(slug);
  if (!hit) return null;
  return { task: hit.task, row: hit.row, repair: repairOf(hit.task, hit.row, hit.held), facts: factsOf(hit.row) };
}

const WHAT: Record<VendorEvent["what"], string> = {
  on_my_way: "is on the way", done: "says it is done", note: "left a note", photo: "added a photo", invoice: "added an invoice",
};

/** The line the manager reads. The vendor's words are quoted, never followed. */
export function eventLine(job: Job, e: VendorEvent): string {
  const who = /* rule4-ok: the words said in place of a name not on file, never stored as a value */ job.facts.vendorName ?? "The vendor";
  return `${who} ${WHAT[e.what]} for ${theIssue(job.repair.issue)} at ${job.repair.propertyLabel}${e.note ? `: "${e.note}"` : ""}`;
}

/** What the vendor's act adds to the repair's facts, laid onto facts read a moment ago. Pure. */
export function withEvent(fresh: RepairFacts, slug: string, e: VendorEvent, add: { photoId?: number; invoiceFileId?: number } = {}): RepairFacts | null {
  const page = fresh.vendorPage;
  // The link was replaced (the job went to another vendor) while this request was on its way.
  if (!page || page.slug !== slug) return null;
  const fileId = add.photoId ?? add.invoiceFileId;
  return {
    ...fresh,
    ...(add.photoId != null ? { photos: Array.from(new Set([...(fresh.photos ?? []), add.photoId])) } : {}),
    ...(add.invoiceFileId != null ? { cost: { ...(fresh.cost ?? { amount: 0, at: e.at }), invoiceFileId: add.invoiceFileId } } : {}),
    vendorPage: { ...page, events: [...(page.events ?? []), e].slice(-MAX_EVENTS), ...(fileId != null ? { files: Array.from(new Set([...(page.files ?? []), fileId])) } : {}) },
  };
}

/**
 * One thing the vendor did: on the repair's facts and its log, and the manager is told.
 *
 * THE ROW IS READ AGAIN HERE, just before it is written. The request's own copy can be many
 * seconds old (an upload), and writing it back whole erased what the manager, the owner or
 * the vendor's other request had saved meanwhile: a quote's approval, a paid flag, the first
 * photo. Only the vendor's own additions are laid onto the fresh facts. False when the
 * repair was closed, removed or given a new link in the meantime: nothing is written.
 */
export async function recordEvent(job: Job, e: VendorEvent, add: { photoId?: number; invoiceFileId?: number } = {}): Promise<boolean> {
  let saved = false;
  // Written through the repair's store only if the repair is still at the version read; a write that lost reads again.
  for (let tries = 0; tries < 4 && !saved; tries++) {
    const now = await repairTaskRow(job.task.businessId, job.task.id);
    if (!now || now.task.status === "done") return false;
    const facts = withEvent(factsOf(now.row), job.facts.vendorPage!.slug, e, add);
    if (!facts) return false;
    const w = await saveRepair(job.task.businessId, now.row, facts, { op: "vendor_page" });
    if (w.ok) saved = true;
    else if (!w.stale) return false;
  }
  if (!saved) return false;
  const line = eventLine(job, e);
  await appendToRepair(job.task.businessId, job.task.id, `${stampIn(await zoneOf(job.task.businessId), new Date(e.at))}: ${line}. (from the vendor's page)`);
  // The feed says THAT the vendor wrote, not what: the feed is read by the morning briefing's
  // model and drawn as markdown on one screen, and a stranger's words belong in neither. The
  // words themselves are on the repair's own log, quoted, and in the notification.
  const who = /* rule4-ok: the words said in place of a name not on file, never stored as a value */ job.facts.vendorName ?? "The vendor";
  await insertFeedItem({
    businessId: job.task.businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `🔧 ${who} ${WHAT[e.what]} for ${theIssue(job.repair.issue)} at ${job.repair.propertyLabel}.${e.note ? " They wrote a note: it is on the repair." : ""}`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: job.task.id },
  } as never).catch((e) => backgroundWriteFailed("the vendor update note in the feed", e));
  void sendPush(job.task.businessId, { title: `${job.repair.issue} at ${job.repair.propertyLabel}`, body: line.slice(0, 160), data: { tab: "today" } }).catch((e) => backgroundWriteFailed("the vendor update alert to his phone", e));
  return true;
}

/** The page. Every value from outside is escaped; the tenant's number is never on it. Pure. */
export function renderJobPage(job: Job, biz: { name: string; phone?: string | null; timezone?: string | null }, slug: string): string {
  const r = job.repair, f = job.facts;
  const closed = r.status === "done";
  const day = f.scheduledFor ? new Date(`${f.scheduledFor}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }) : "";
  const files = pageFiles(f);
  const events = (f.vendorPage?.events ?? []).slice(-8).reverse();
  const zone = safeZone(biz.timezone);
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(r.issue)} at ${esc(r.propertyLabel)}</title>
<style>body{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;background:#f6f6f4;color:#161616}main{max-width:560px;margin:0 auto;padding:20px 16px 48px}h1{font-size:22px;margin:8px 0 2px}p{margin:6px 0}.who{font-size:13px;color:#666}.box{background:#fff;border:1px solid #e3e3df;border-radius:12px;padding:14px 16px;margin-top:14px}.lab{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#777}.urgent{color:#b3261e;font-weight:600}button,.btn{display:block;width:100%;box-sizing:border-box;border:0;border-radius:10px;padding:14px;font-size:16px;font-weight:600;margin-top:10px;background:#161616;color:#fff;text-align:center}button.alt,.btn.alt{background:#fff;color:#161616;border:1px solid #cfcfca}textarea{width:100%;box-sizing:border-box;border:1px solid #cfcfca;border-radius:10px;padding:10px;font:inherit;min-height:64px}img{max-width:100%;border-radius:8px;margin-top:8px}.ev{font-size:14px;color:#444}#msg{margin-top:10px;font-size:14px}</style></head><body><main>
<div class="who">${esc(biz.name)}</div>
<h1>${esc(r.issue)}</h1>
<p>${esc(r.propertyLabel)}${r.unit ? `, ${esc(unitWords(r.unit))}` : ""}</p>
${r.urgency === "emergency" ? `<p class="urgent">Urgent</p>` : ""}
<div class="box"><div class="lab">The problem, as reported</div><p>${esc(r.corrected || r.reported || r.issue)}</p>${day ? `<p><span class="lab">Scheduled</span><br>${esc(day)}</p>` : ""}</div>
<div class="box"><div class="lab">Who to call</div><p>${esc(biz.name)}${biz.phone ? `<br><a href="tel:${esc(biz.phone)}">${esc(biz.phone)}</a>` : ""}</p></div>
${files.length ? `<div class="box"><div class="lab">Photos and files</div>${files.map((id) => `<p><a href="/j/${esc(slug)}/file/${id}">Open file ${id}</a></p>`).join("")}</div>` : ""}
${closed ? `<div class="box"><p>This job is closed. Thank you.</p></div>` : `<div class="box"><div class="lab">Update the job</div>
<textarea id="note" maxlength="${NOTE_MAX}" placeholder="A note for the manager (optional)"></textarea>
<button data-act="on_my_way">On my way</button>
<button data-act="done">Done</button>
<button class="alt" data-act="note">Send the note only</button>
<label class="btn alt">Add a photo<input id="photo" type="file" accept="image/*" hidden></label>
<label class="btn alt">Add an invoice<input id="invoice" type="file" accept="image/*,application/pdf" hidden></label>
<div id="msg" role="status"></div></div>`}
${events.length ? `<div class="box"><div class="lab">So far</div>${events.map((e) => `<p class="ev">${esc(when(e.at))}: ${esc(WHAT[e.what])}${e.note ? `: "${esc(e.note)}"` : ""}</p>`).join("")}</div>` : ""}
</main>${closed ? "" : `<script>(function(){var slug=${JSON.stringify(slug)};var msg=document.getElementById("msg");var note=document.getElementById("note");
function say(t){msg.textContent=t}
function post(path,body){return fetch("/j/"+slug+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{ok:r.ok&&j.ok,why:j.why}})})}
document.querySelectorAll("button[data-act]").forEach(function(b){b.addEventListener("click",function(){say("Sending...");post("/act",{action:b.getAttribute("data-act"),note:note.value}).then(function(r){if(r.ok){location.reload()}else{say(r.why||"That did not go through. Try again.")}}).catch(function(){say("That did not go through. Try again.")})})});
["photo","invoice"].forEach(function(kind){var input=document.getElementById(kind);input.addEventListener("change",function(){var f=input.files&&input.files[0];if(!f)return;if(f.size>${FILE_MAX_BYTES}){say("That file is too large (15 MB at most).");return}say("Sending...");var rd=new FileReader();rd.onload=function(){var b64=String(rd.result).split(",")[1]||"";post("/file",{kind:kind,name:f.name,type:f.type,contentBase64:b64,note:note.value}).then(function(r){if(r.ok){location.reload()}else{say(r.why||"That did not go through. Try again.")}}).catch(function(){say("That did not go through. Try again.")})};rd.readAsDataURL(f)})});
})();</script>`}</body></html>`;
}

const ipOf = (req: Request) => addressOf(req);
/** A job by the address in the request; a caller who keeps asking for addresses that are not jobs stops reaching the database. */
async function jobOf(req: Request): Promise<Job | null> {
  const slug = String(req.params.slug ?? "");
  if (!isDocSlug(slug) || !slug.startsWith("job-")) return null;
  const who = ipOf(req);
  if (misses.spent(who)) return null;
  const job = await jobBySlug(slug);
  if (!job) misses.allow(who);
  return job;
}
const TOO_MANY = "This page has taken as many updates as it can for now. Call the office instead.";
const notFound = (res: Response) => void res.status(404).type("html").send("<!doctype html><title>Not found</title><body>This link is not a job page.</body>");

/** A file the vendor added: an image or a PDF of a bounded size, or why not. Pure. */
export function readFile(body: unknown): { kind: "photo" | "invoice"; ext: string; type: string; bytes: Buffer; name: string } | { why: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const kind = b.kind === "invoice" ? "invoice" : b.kind === "photo" ? "photo" : null;
  if (!kind) return { why: "Choose a photo or an invoice." };
  const type = String(b.type ?? "").toLowerCase();
  const ext = FILE_TYPES.get(type);
  if (!ext || (kind === "photo" && type === "application/pdf")) return { why: "Only a photo or a PDF can be added." };
  let bytes: Buffer;
  try { bytes = Buffer.from(String(b.contentBase64 ?? ""), "base64"); } catch { return { why: "That file could not be read." }; }
  if (!bytes.length) return { why: "That file is empty." };
  if (bytes.length > FILE_MAX_BYTES) return { why: "That file is too large (15 MB at most)." };
  // The vendor's own file name is not kept: a name is words, and a file's name is read by the
  // phone line's model as the title of a reference document. The file is named by us.
  return { kind, ext, type, bytes, name: `${kind}.${ext}` };
}

export function registerVendorJobRoutes(app: Express) {
  app.get("/j/:slug", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      const job = await jobOf(req);
      if (!job) return notFound(res);
      const biz = await getBusinessById(job.task.businessId);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.status(200).type("html").send(renderJobPage(job, { name: biz?.name ?? "", phone: (biz as { phone?: string | null } | undefined)?.phone ?? null, timezone: (biz as { timezone?: string | null } | undefined)?.timezone ?? null }, slug));
    } catch (e) {
      console.error("[vendorJob/page]", (e as Error)?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });

  app.post("/j/:slug/act", async (req: Request, res: Response) => {
    try {
      const job = await jobOf(req);
      if (!job) return void res.status(404).json({ ok: false });
      if (job.repair.status === "done") return void res.status(410).json({ ok: false, why: "This job is closed." });
      if (!actAllowed(ipOf(req))) return void res.status(429).json({ ok: false, why: "Too many updates from here just now. Try again in a while." });
      if ((job.facts.vendorPage?.events?.length ?? 0) >= MAX_EVENTS || !jobAllowed(job.task.id)) return void res.status(429).json({ ok: false, why: TOO_MANY });
      const action = String((req.body as { action?: unknown })?.action ?? "");
      if (action !== "on_my_way" && action !== "done" && action !== "note") return void res.status(400).json({ ok: false });
      const note = cleanNote((req.body as { note?: unknown })?.note);
      if (action === "note" && !note) return void res.status(400).json({ ok: false, why: "Write the note first." });
      if (!(await recordEvent(job, { at: new Date().toISOString(), what: action, note }))) return void res.status(410).json({ ok: false, why: "This job is closed." });
      console.log(`[vendorJob] biz=${job.task.businessId} repair=${job.task.id} ${action}`);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error("[vendorJob/act]", (e as Error)?.message);
      res.status(500).json({ ok: false });
    }
  });

  app.post("/j/:slug/file", async (req: Request, res: Response) => {
    try {
      const job = await jobOf(req);
      if (!job) return void res.status(404).json({ ok: false });
      if (job.repair.status === "done") return void res.status(410).json({ ok: false, why: "This job is closed." });
      if (!actAllowed(ipOf(req))) return void res.status(429).json({ ok: false, why: "Too many updates from here just now. Try again in a while." });
      // What one job takes, whoever asks: so many updates, so many files. Storage is not a flood's to fill.
      if ((job.facts.vendorPage?.events?.length ?? 0) >= MAX_EVENTS || (job.facts.vendorPage?.files?.length ?? 0) >= MAX_FILES || !jobAllowed(job.task.id)) {
        return void res.status(429).json({ ok: false, why: TOO_MANY });
      }
      const file = readFile(req.body);
      if ("why" in file) return void res.status(400).json({ ok: false, why: file.why });
      const what = file.kind === "invoice" ? "Invoice" : "Photo";
      const { key } = await storagePut(`docs/${job.task.businessId}/repair-${job.task.id}-${Date.now()}.${file.ext}`, file.bytes, file.type, { bucket: ENV.supabaseDocsBucket });
      // No text is stored with it: a document's text is what the phone line answers callers from,
      // and nothing a stranger sent, or that says where a repair is, belongs there.
      const doc = await insertBusinessDocument({
        businessId: job.task.businessId, fileName: `repair-${job.task.id}-${file.name}`, mimeType: file.type, charCount: 0, extractedText: "",
        fileKey: key, fileSize: file.bytes.length, contentHash: createHash("sha256").update(file.bytes).digest("hex"),
        label: `${what} from the vendor: ${job.repair.issue} at ${job.repair.propertyLabel}`.slice(0, 200),
        ...(job.repair.propertyId ? { propertyId: job.repair.propertyId } : {}),
      } as never);
      const saved = await recordEvent(job, { at: new Date().toISOString(), what: file.kind, note: cleanNote((req.body as { note?: unknown })?.note) },
        file.kind === "invoice" ? { invoiceFileId: doc.id } : { photoId: doc.id });
      if (!saved) return void res.status(410).json({ ok: false, why: "This job is closed." });
      console.log(`[vendorJob] biz=${job.task.businessId} repair=${job.task.id} ${file.kind} file=${doc.id}`);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error("[vendorJob/file]", (e as Error)?.message);
      res.status(500).json({ ok: false, why: "That file could not be saved. Try again." });
    }
  });

  // A file of THIS job only: a photo or the invoice on the repair's own facts.
  app.get("/j/:slug/file/:id", async (req: Request, res: Response) => {
    try {
      const job = await jobOf(req);
      const id = Number(req.params.id);
      const mine = job ? new Set(pageFiles(job.facts)) : new Set<number>();
      if (!job || !Number.isInteger(id) || !mine.has(id)) return notFound(res);
      const doc = ((await getBusinessDocumentRows(job.task.businessId)) as Array<{ id: number; fileKey?: string | null; mimeType?: string | null }>).find((d) => d.id === id);
      if (!doc?.fileKey) return notFound(res);
      const bytes = await storageGetBytes(doc.fileKey);
      res.setHeader("Cache-Control", "private, no-store");
      res.status(200).type(/* rule4-ok: the response's content type when the file kept none, its bytes as they are; never said */ doc.mimeType || "application/octet-stream").send(bytes);
    } catch (e) {
      console.error("[vendorJob/file get]", (e as Error)?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });
}
