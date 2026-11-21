/**
 * THE CARD FOR A PAPER JUST FILLED AND FILED (the tester's retest, 10-12, T1 on the frozen list: a filled form could not be
 * opened; the fill ran in the background and its message came back bare). Every fill that files a paper adds this card,
 * so the links ride the message wherever it is written from, the chat or the background (routers.ts capabilityJob
 * carries a turn's cards into the delivered message): Open (the PDF, shown in the panel), Download PDF, the Word file when
 * the paper is one, and View deal. Its blanks are listed as still blank. Nothing is sent by it.
 */
import { lookOf } from "./documentKinds";
import { and, eq, sql } from "drizzle-orm";
import { chatMessages } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { absoluteUrl, replyWithCard } from "./cardText";
import { foundFilledChip } from "../../templates/verify";
import type { DiffCard } from "../../../shared/cards";

/**
 * A document's card, as a letter's is (loiWork.ts): its status ("Draft: found blanks filled", or how many blanks are
 * still to fill), what it is about and where it is filed, its blanks as rows (the owner's screen, 10-12: as a list card
 * with no rows, its line under the reply read "filed in Library · 0 in the list"). `about`: the deal or the person it
 * is for. `found`: how many found blanks the fill filled, when the fill counted them.
 */
/**
 * THROUGH cardText.ts, AS EVERY CARD OF THIS MODULE GOES (cardTextParity.test.ts; red from stable-2026-10-12-7 until the
 * desk's line, 10-12): the card is handed over by replyWithCard, and what comes back is its addresses as plain lines
 * (Open, Download PDF, the Word file), for the text a phone reads, which shows no card. "" outside a turn.
 */
/** A filled paper's blanks, each once and none empty: the one count the letter's card, a client's summary and the send's hold all read (plan 11-03, 2.3b). Pure. */
export function blanksOf(list: readonly unknown[]): string[] {
  return Array.from(new Set(list.map(String).filter((b) => b.trim())));
}

export function addFiledPaperCard(o: { title: string; slug: string; word: boolean; dealId?: number | null; blanks?: string[]; about?: string | null; found?: number; /** The filed document's #id, so its card can be marked when a newer copy replaces it. */ documentId?: number | null;
  /** The kind it is filed as (deliverables.kind): its look on every screen (documentKinds.ts lookOf, shared/looks.ts). */ kind: string }): string {
  const look = lookOf(o.kind);
  const base = absoluteUrl(`/d/${o.slug}`);
  const blanks = blanksOf(o.blanks ?? []);
  return replyWithCard({
    kind: "diff",
    title: o.title,
    ...(look ? { look } : {}),
    ...(o.documentId ? { document: o.documentId } : {}),
    subtitle: [o.about?.trim(), "filed in Library"].filter(Boolean).join(" · "),
    status: blanks.length
      ? { label: `${blanks.length} blank${blanks.length === 1 ? "" : "s"} to fill`, tone: "warn" }
      : { label: foundFilledChip(o.found ?? 0), tone: "good" },
    changes: blanks.map((b) => ({ field: b, after: "still blank" })),
    links: [
      { label: "Open", url: `${base}.pdf`, primary: true, icon: "open" },
      { label: "Download PDF", url: `${base}.pdf?download=1`, icon: "download" },
      ...(o.word ? [{ label: "Word (.docx)", url: `${base}.docx`, icon: "file" as const }] : []),
      ...(o.dealId ? [{ label: "View deal", link: `/deals/${o.dealId}`, icon: "deal" as const }] : []),
    ],
    note: `${blanks.length ? "" : "Every blank found on the form is filled. A blank written another way would not have been found, so read it before it goes. "}In Library, Documents. Nothing has been sent.`,
  } as DiffCard, []) ?? "";
}

/**
 * A FILED DOCUMENT'S CARD SAYS WHEN A NEWER COPY REPLACED IT (the desk, 10-14, as a round's card says it was undone):
 * the conversation keeps every card as it was sent; the one carrying this document's #id is marked "Replaced" in place,
 * its status and note before kept on it, and put back when the replace is undone (`replacedBy` null). Nothing is
 * deleted. Returns how many cards were marked; a failed read or write is thrown to the caller.
 */
export async function markDocumentCards(businessId: number, documentId: number, replacedBy: number | null): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: chatMessages.id, metadata: chatMessages.metadata }).from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), sql`${chatMessages.metadata} @> ${JSON.stringify({ cards: [{ kind: "diff", document: documentId }] })}::jsonb`));
  let marked = 0;
  for (const row of rows) {
    const meta = (row.metadata ?? {}) as { cards?: Array<DiffCard & Record<string, unknown>> };
    const cards = (meta.cards ?? []).map((c) => {
      if (c.kind !== "diff" || c.document !== documentId) return c;
      if (replacedBy != null) {
        marked++;
        return { ...c, was: c.was ?? { status: c.status, note: c.note }, status: { label: "Replaced", tone: "plain" as const }, note: `Replaced by a newer copy (#${replacedBy}). Nothing has been sent.` };
      }
      if (!c.was) return c;
      marked++;
      const { was, ...rest } = c;
      return { ...rest, status: was.status, note: was.note };
    });
    await db.update(chatMessages).set({ metadata: { ...meta, cards } } as never)
      .where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.id, row.id)));
  }
  return marked;
}

/**
 * A PAGE MADE FROM THE RECORDS, PRIVATE UNTIL HE PUBLISHES IT (the harness on stable-20, flow 2, 10-12: the activity
 * report's reply and the negotiation write-up had no card and no link he could press; the link was only in what Claude
 * reads). The card opens the page and its PDF, says it is private, and says nothing was sent. Returns the addresses as
 * plain lines for the text a phone reads; "" outside a turn.
 */
export function addPrivatePageCard(o: { title: string; slug: string; about?: string | null; dealId?: number | null; /** The kind it is filed as: its look. */ kind: string }): string {
  const base = absoluteUrl(`/d/${o.slug}`);
  const look = lookOf(o.kind);
  return replyWithCard({
    kind: "diff",
    title: o.title,
    ...(look ? { look } : {}),
    subtitle: [o.about?.trim(), "filed in Library"].filter(Boolean).join(" · "),
    status: { label: "Private until you publish it", tone: "warn" },
    changes: [],
    links: [
      { label: "Open", url: base, primary: true, icon: "open" },
      { label: "Download PDF", url: `${base}.pdf?download=1`, icon: "download" },
      ...(o.dealId ? [{ label: "View deal", link: `/deals/${o.dealId}`, icon: "deal" as const }] : []),
    ],
    note: "Only you can open it until you publish it. Nothing has been sent.",
  } as DiffCard, []) ?? "";
}
