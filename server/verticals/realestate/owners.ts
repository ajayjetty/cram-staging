/**
 * A MANAGER RUNNING OTHER OWNERS' BUILDINGS (New feature 56; the plan is
 *
 * An owner is a contact who owns buildings (the building's own `ownerContactId`). For each
 * owner: their buildings with the same facts the portfolio gives, their approval limit,
 * what is waiting on them, and a private page they open with no login: what they own, what came
 * in, what went out, what is owed, and what needs them (a repair quote over their limit, with
 * Approve and Decline).
 *
 * Claude fills typed fields (the building's op owner, entities/propertyOps.ts); the limit is the manager's figure, kept only when in
 * his words. An owner's answer comes from their page or from the manager's word; either is a
 * line on the repair, and the manager is told. What the owner types is quoted, cut short, and
 * read by no model. Nothing here sends anything.
 */
import { createHash } from "node:crypto";
import { stampIn, zoneOf } from "./zone";
import { addressOf, makeLimiter } from "../../_core/rateLimit";
import { outsideWords } from "./outsideWords";
import type { Express, Request, Response } from "express";
import { getBusinessById, getCustomersByBusinessId, insertFeedItem } from "../../db";
import { sendPush } from "../../push";
import { agentTypeFor } from "../../../shared/workOwners";
import { listProperties } from "./deals";
import { isDocSlug } from "./docSlug";
import { ownerFileBySlug, readOwnerFile, type OwnerFile } from "./ownerStore";
import { buildingFacts, summarise, type BuildingFacts } from "./entities/tenancyReads";
import { ownerStillAsked } from "./repairRules";
import { appendToRepair } from "./tenantOps";
import { factsOf, repairTaskRow, saveRepair } from "./repairStore";
import { backgroundWriteFailed } from "../../notRead";
import { withBusinessScope } from "../../tenant";

type Contact = { id: number; name: string };

/** Whole dollars read as whole; a figure with cents keeps them, so the page and the manager's list say the same number. */
import { moneySaid as usd } from "../../entities/display";
import { safeZone } from "../../timezone";
// parse-only: a percent figure format
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export const NOTE_MAX = 500;

type Waiting = { taskId: number; issue: string; address: string; amount: number; at: string };

/**
 * What the page calls one waiting quote: made from the page's own private address, the repair
 * and the moment the quote was recorded. The repair's number never leaves the server (it counts
 * every task on the platform), and a quote recorded again has another key, so an answer to an
 * older one is not an answer to this one.
 */
const quoteKey = (slug: string, w: Pick<Waiting, "taskId" | "at">): string =>
  createHash("sha256").update(`${slug}:${w.taskId}:${w.at}`).digest("hex").slice(0, 20);

/**
 * The repair quotes waiting on one owner, across their buildings. Pure.
 * `paidToo` is for an ANSWER coming in: a quote paid since their page was opened is no longer
 * asked about, but an answer they give to it is still theirs to give and is recorded (nothing
 * is blocked; found by review, 10-01).
 */
export function waitingOn(contactId: number, facts: BuildingFacts[], paidToo = false): Waiting[] {
  return facts.flatMap((b) => b.repairs
    // Not once it is paid (Bug 165): the owner's page does not ask them to approve work already paid for.
    .filter(({ r, f }) => r.status !== "done" && f.quote?.owner?.contactId === contactId && (paidToo ? f.quote.owner.status === "waiting" : ownerStillAsked(f.quote, f.cost)))
    .map(({ r, f }) => ({ taskId: r.taskId, issue: r.issue, address: b.building.address, amount: f.quote!.amount, at: f.quote!.at })));
}

// ── The owner's page ─────────────────────────────────────────────────────────────

/** Thirty answers an hour from one address; twenty an hour for one owner's page, whoever asks (the address can be forged, the page cannot). */
const byAddress = makeLimiter(30, 60 * 60_000);
const byPage = makeLimiter(20, 60 * 60_000);
/** Wrong addresses from one caller, before the database is asked at all. */
const misses = makeLimiter(30, 60 * 60_000);
function answerAllowed(ip: string, now = Date.now()): boolean { return byAddress.allow(ip, now); }
/** The owner's own words, as plain text that cannot pass for ours (outsideWords.ts). */
export const cleanNote = (v: unknown): string | null => outsideWords(v, NOTE_MAX);

/** The page. Only this owner's buildings; every value from outside is escaped. Pure. */
function renderOwnerPage(owner: { name: string }, biz: { name: string; phone?: string | null }, theirs: BuildingFacts[], waiting: Waiting[], slug: string, today: string, nowMs: number, zone: string): string {
  const year = Number(today.slice(0, 4));
  const blocks = theirs.map((b) => {
    const s = summarise(b, today, nowMs, zone);
    const st = b.statements.filter((x) => x.year === year);
    const sum = (k: "grossIncome" | "totalOut" | "netToOwner") => st.reduce((n, x) => n + x[k], 0);
    const repairCost = b.repairs.filter(({ f }) => f.cost?.amount && new Date(f.cost.at).getUTCFullYear() === year).reduce((n, { f }) => n + Number(f.cost!.amount), 0);
    return `<div class="box"><h2>${esc(b.building.address)}</h2>
<p>${s.tenants} tenant${s.tenants === 1 ? "" : "s"} in place${s.units ? ` of ${s.units} units` : ""}. Rent roll ${esc(usd(s.rentRoll))} a month${s.rentsStated < s.tenants ? ` (from the ${s.rentsStated} leases that state a rent)` : ""}.</p>
<p><span class="lab">Came in and went out, ${year}</span><br>${st.length ? `Income ${esc(usd(sum("grossIncome")))}, out ${esc(usd(sum("totalOut")))}, net to you ${esc(usd(sum("netToOwner")))} (from ${st.length} statement${st.length === 1 ? "" : "s"}).` : "No statement is on file for this year yet."}${repairCost ? ` Repairs cost ${esc(usd(repairCost))}.` : ""}</p>
<p><span class="lab">Owed by tenants</span><br>${s.owed > 0 ? `${esc(usd(s.owed))} from ${s.behind} tenant${s.behind === 1 ? "" : "s"}.` : "Nothing on file as owed."}</p>
<p><span class="lab">Repairs open</span><br>${s.repairsOpen}</p></div>`;
  }).join("");
  const needs = waiting.length ? waiting.map((w) => `<div class="ask" data-key="${esc(quoteKey(slug, w))}" data-amount="${w.amount}"><p><b>${esc(w.issue)}</b> at ${esc(w.address)}: a quote of <b>${esc(usd(w.amount))}</b>.</p>
<textarea maxlength="${NOTE_MAX}" placeholder="A note (optional)"></textarea>
<button data-answer="approve">Approve</button><button class="alt" data-answer="decline">Decline</button></div>`).join("") : `<p>Nothing needs your approval right now.</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(owner.name)}: your buildings</title>
<style>body{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;background:#f6f6f4;color:#161616}main{max-width:640px;margin:0 auto;padding:20px 16px 48px}h1{font-size:22px;margin:8px 0 2px}h2{font-size:17px;margin:0 0 6px}p{margin:6px 0}.who{font-size:13px;color:#666}.box{background:#fff;border:1px solid #e3e3df;border-radius:12px;padding:14px 16px;margin-top:14px}.lab{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#777}button{border:0;border-radius:10px;padding:12px 18px;font-size:15px;font-weight:600;margin:8px 8px 0 0;background:#161616;color:#fff}button.alt{background:#fff;color:#161616;border:1px solid #cfcfca}textarea{width:100%;box-sizing:border-box;border:1px solid #cfcfca;border-radius:10px;padding:10px;font:inherit;min-height:52px}.ask{border-top:1px solid #eee;padding-top:10px;margin-top:10px}.ask:first-child{border-top:0;margin-top:0;padding-top:0}#msg{margin-top:10px;font-size:14px}</style></head><body><main>
<div class="who">${esc(biz.name)}${biz.phone ? ` · ${esc(biz.phone)}` : ""}</div>
<h1>${esc(owner.name)}</h1>
<div class="box"><div class="lab">Needs you</div>${needs}<div id="msg" role="status"></div></div>
${blocks || `<div class="box"><p>No building is on file for you yet.</p></div>`}
</main><script>(function(){var slug=${JSON.stringify(slug)};var msg=document.getElementById("msg");
document.querySelectorAll(".ask").forEach(function(box){var bs=box.querySelectorAll("button");function lock(on){bs.forEach(function(x){x.disabled=on})}bs.forEach(function(b){b.addEventListener("click",function(){lock(true);msg.textContent="Sending...";
fetch("/o/"+slug+"/answer",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:box.getAttribute("data-key"),amount:Number(box.getAttribute("data-amount")),answer:b.getAttribute("data-answer"),note:box.querySelector("textarea").value})})
.then(function(r){return r.json().then(function(j){if(r.ok&&j.ok){location.reload()}else{lock(false);msg.textContent=j.why||"That did not go through. Try again."}})}).catch(function(){lock(false);msg.textContent="That did not go through. Try again."})})})});
})();</script></body></html>`;
}

/** The owner's answer on a quote, written on the repair, and the manager told. */
/**
 * `shown` is the figure the owner's page showed them. An answer is for THAT figure: if the
 * quote has changed since the page was opened, the answer is refused and they are asked to
 * look again, so nobody approves a number they never saw. A closed repair takes no answer.
 * The write goes through the repair's store only if the repair is still at the version read, so a
 * double tap, or Approve and Decline sent together, records one answer and refuses the other.
 */
async function recordOwnerAnswer(businessId: number, contactId: number, ownerName: string, repairId: number, answer: "approve" | "decline", note: string | null, by: "page" | "manager" = "page", shown?: number): Promise<{ ok: true; line: string } | { ok: false; why: string }> {
  // Unreadable is said, never "not waiting on you" (G8, 10-17); nothing is written.
  let hit: Awaited<ReturnType<typeof repairTaskRow>>;
  try { hit = await repairTaskRow(businessId, repairId); } catch (e) {
    console.error(`[owners] biz=${businessId} repair=${repairId}: the quote could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { ok: false, why: "The quote could not be read just now, so your answer was not recorded. Try again in a moment." };
  }
  const task = hit?.task;
  const facts = hit ? factsOf(hit.row) : null;
  if (!task || task.status === "done" || !facts?.quote?.owner || facts.quote.owner.contactId !== contactId) return { ok: false, why: "That quote is not waiting on you." };
  if (facts.quote.owner.status !== "waiting") return { ok: false, why: "That quote was already answered." };
  if (by === "page" && !(typeof shown === "number" && Math.abs(shown - facts.quote.amount) < 0.005)) return { ok: false, why: "The quote has changed since this page was opened. Reload the page to see it, then answer." };
  const status = answer === "approve" ? "approved" : "declined";
  facts.quote = { ...facts.quote, owner: { ...facts.quote.owner, status, at: new Date().toISOString(), by, note } };
  const w = await saveRepair(businessId, hit!.row, facts, { op: "owner_answer" });
  if (!w.ok) return { ok: false, why: w.stale ? "That quote was already answered." : w.refused };
  const what = `${hit!.row.issue} at ${hit!.row.propertyLabel}`;
  const line = `${ownerName} ${status} the ${usd(facts.quote.amount)} quote for the ${what}${note ? `: "${note}"` : ""}`;
  await appendToRepair(businessId, task.id, `${stampIn(await zoneOf(businessId))}: ${line}. (${by === "page" ? "from the owner's page" : "by your word"})`);
  // The feed says THAT they wrote, not what: the feed is read by the morning briefing's model
  // and drawn as markdown on one screen. The words are on the repair's log, quoted.
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `${status === "approved" ? "✅" : "✋"} ${ownerName} ${status} the ${usd(facts.quote.amount)} quote for the ${what}.${note ? " They wrote a note: it is on the repair." : ""}`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  void sendPush(businessId, { title: `${ownerName} ${status} a quote`, body: line.slice(0, 160), data: { tab: "today" } }).catch((e) => backgroundWriteFailed("the phone alert for an owner's answer", e));
  return { ok: true, line };
}

async function pageData(slug: string, from: string): Promise<{ file: OwnerFile & { businessId: number }; owner: Contact; theirs: BuildingFacts[] } | null> {
  // parse-only: our own slug prefix
  if (!isDocSlug(slug) || !slug.startsWith("owner-")) return null;
  // A caller who keeps asking for addresses that are not pages stops reaching the database.
  if (misses.spent(from)) return null;
  const file = await ownerFileBySlug(slug);
  if (!file) { misses.allow(from); return null; }
  // Whose page it is was looked up across accounts; everything after reads that one account only.
  return withBusinessScope(file.businessId, async () => {
    // A failed read is thrown (the page says something went wrong), never "this link is not an owner's page" (G8, 10-17).
    const owner = ((await getCustomersByBusinessId(file.businessId)) as Contact[]).find((c) => c.id === file.contactId);
    if (!owner) return null;
    const theirs = (await buildingFacts(file.businessId)).filter((b) => b.building.ownerContactId === file.contactId);
    return { file, owner, theirs };
  });
}

export function registerOwnerPageRoutes(app: Express) {
  app.get("/o/:slug", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "");
      const d = await pageData(slug, addressOf(req));
      if (!d) return void res.status(404).type("html").send("<!doctype html><title>Not found</title><body>This link is not an owner's page.</body>");
      const biz = (await withBusinessScope(d.file.businessId, () => getBusinessById(d.file.businessId))) as { name?: string; phone?: string | null; timezone?: string | null } | undefined;
      const nowMs = Date.now();
      const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: safeZone(biz?.timezone) });
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.status(200).type("html").send(renderOwnerPage(d.owner, { name: biz?.name ?? "", phone: biz?.phone ?? null }, d.theirs, waitingOn(d.file.contactId, d.theirs), slug, today, nowMs, safeZone(biz?.timezone)));
    } catch (e) {
      console.error("[owners/page]", (e as Error)?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });

  app.post("/o/:slug/answer", async (req: Request, res: Response) => {
    try {
      const ip = addressOf(req);
      // The address first, before any lookup: a caller over the limit costs the database nothing.
      if (!answerAllowed(ip)) return void res.status(429).json({ ok: false, why: "Too many answers from here just now. Try again in a while." });
      const d = await pageData(String(req.params.slug ?? ""), ip);
      if (!d) return void res.status(404).json({ ok: false });
      if (!byPage.allow(String(d.file.contactId))) return void res.status(429).json({ ok: false, why: "Too many answers on this page just now. Try again in a while." });
      const b = (req.body ?? {}) as { key?: unknown; answer?: unknown; note?: unknown; amount?: unknown };
      const key = typeof b.key === "string" ? b.key : "";
      const answer = b.answer === "approve" ? "approve" : b.answer === "decline" ? "decline" : null;
      if (!key || !answer) return void res.status(400).json({ ok: false, why: "Reload the page, then answer." });
      // Only a quote on one of THEIR buildings now, on a repair still open, and the quote as it
      // stands: a building since gone to another owner, a repair since closed, or a quote
      // recorded again since the page was opened has no such key.
      const slug = String(req.params.slug ?? "");
      const repairId = waitingOn(d.file.contactId, d.theirs, true).find((w) => quoteKey(slug, w) === key)?.taskId;
      if (repairId == null) return void res.status(409).json({ ok: false, why: "That quote is not waiting on you as this page shows it. Reload the page to see what is." });
      const r = await withBusinessScope(d.file.businessId, () => recordOwnerAnswer(d.file.businessId, d.file.contactId, d.owner.name, repairId, answer, cleanNote(b.note), "page", typeof b.amount === "number" ? b.amount : Number.NaN));
      if (!r.ok) return void res.status(409).json({ ok: false, why: r.why });
      console.log(`[owners] biz=${d.file.businessId} owner=${d.file.contactId} ${answer} repair=${repairId}`);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error("[owners/answer]", (e as Error)?.message);
      res.status(500).json({ ok: false });
    }
  });
}
