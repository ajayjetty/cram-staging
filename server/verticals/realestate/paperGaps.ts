/**
 * PAPERS THAT WAIT ON HIM (the test lane's T7 40 and 41, 10-13): "what's outstanding" did not see a survey made and
 * never sent, nor a letter of intent drafted before the other side's latest round. Two gaps, counted from the rows:
 *   - a letter of intent or a survey made in the last 30 days that has not gone from here and is not held for his
 *     yes (a held one is already among the held things);
 *   - the newest letter on an open deal that is behind the deal's latest round (loiWork draftsBehind, the same
 *     check the documents list says).
 * Nothing is sent.
 */
import { and, eq } from "drizzle-orm";
import { tasks } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { type Gap } from "../../gaps";
import { forClaude } from "../../whichOne";
import { deliverableHeadlines } from "./deliverablesRead";
import { storedKeysFor } from "./documentKinds";
import { listDeals } from "./deals";
import { heldRowsOf } from "./heldSendStore";

const DAY_MS = 86_400_000;
/** How far back a paper made and not sent is said: older ones are on the documents list. */
export const NOT_SENT_DAYS = 30;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export async function paperGaps(businessId: number, nowMs: number): Promise<Gap[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [docs, rows, deals] = await Promise.all([
    deliverableHeadlines(businessId),
    heldRowsOf(businessId, { status: ["held", "sent"] }),
    listDeals(businessId),
  ]);
  const titleOf = new Map(deals.map((d) => [d.id, d.title] as const));
  const kindOf = new Map(deals.map((d) => [d.id, d.kind] as const));
  // Which documents went from here, and which are held for his yes, by the drafts that carry them.
  const sent = new Set<number>();
  const held = new Set<number>();
  for (const r of rows) {
    if (!r.draft.attachedFor) continue;
    (r.status === "sent" ? sent : held).add(r.draft.attachedFor.documentId);
  }
  const kinds = new Set([...storedKeysFor("loi"), ...storedKeysFor("survey")]);
  const since = nowMs - NOT_SENT_DAYS * DAY_MS;
  const forWhom = (d: (typeof docs)[number]) => {
    const deal = d.dealId ? titleOf.get(Number(d.dealId)) : null;
    const who = deal ?? (d.clientName ?? "").trim();
    // Not named twice: a letter titled after its deal carries the deal's first part already (the test lane on af9c2ea6).
    const head = who.split(",")[0].trim().toLowerCase();
    // parse-only: display: not printed twice; nothing is decided; resolver-ok: a document title's wording for display
    return who && !d.title.toLowerCase().includes(head) ? `${d.title} for ${who}` : d.title;
  };
  const notSent = docs.filter((d) => kinds.has(String(d.kind).toLowerCase()) && new Date(d.createdAt as unknown as string).getTime() >= since && !sent.has(d.id) && !held.has(d.id));

  // The newest letter on each open deal, and whether it is behind.
  const newest = new Map<number, (typeof docs)[number]>();
  for (const d of docs) {
    const id = Number(d.dealId);
    if (String(d.kind).toLowerCase() !== "loi" || !Number.isInteger(id) || !titleOf.has(id) || newest.has(id)) continue;
    newest.set(id, d);
  }
  const { draftsBehind } = await import("./loiWork");
  const behind = await draftsBehind(businessId, Array.from(newest.entries()).map(([dealId, d]) => ({ id: d.id, dealId, dealKind: kindOf.get(dealId) })));

  const out: Gap[] = [];
  if (behind.size) {
    const n = behind.size;
    const named = Array.from(newest.values()).filter((d) => behind.has(d.id)).map((d) => { const b = behind.get(d.id)!; return `${forWhom(d)} (behind ${b.version ? `round ${b.version}` : "its deal"}: ${b.what})`; });
    out.push({
      key: "letter_behind_round",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "letter of intent is", "letters of intent are")} behind ${plural(n, "its deal's", "their deals'")} latest terms:`,
      names: named,
      next: { tool: "fill_letter", say: forClaude('fill_letter {"dealId":<the deal\'s #id>,"templateId":<his form\'s #id>} makes the letter again from its latest terms, on his word.') },
    });
  }
  if (notSent.length) {
    const n = notSent.length;
    out.push({
      key: "paper_not_sent",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "document was", "documents were")} made in the last ${NOT_SENT_DAYS} days and not sent from here:`,
      names: notSent.map(forWhom),
      // ONLY THESE, NOT EVERY LETTER (the owner's #3638, 10-13: "tell me the ones with LOI on the files" was answered from this
      // line, and a letter older or already sent was left out). Claude is told what it covers, and the call that lists them all.
      next: { tool: "email_document", say: forClaude(`email_document with the deal and documentId holds one for his send; nothing goes without his yes. This line is only papers made in the last ${NOT_SENT_DAYS} days and not sent, not every letter on file.`) },
    });
  }
  return out;
}
