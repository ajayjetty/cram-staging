/**
 * The list of things produced and waiting to be read.
 *
 * Band 2. Nothing here blocks anything: the document exists, the work behind it carried
 * on, and this is what the owner looks at when they get to it. That distinction is the
 * whole feature. An approval queue stops the line; a review queue does not, and almost
 * everything that used to sit in the first belongs in the second.
 *
 * Two rules keep it from becoming the wall of counts it replaced. An item says what to
 * look at rather than that something exists, and anything already dealt with leaves. A
 * queue that only grows is one the owner stops opening.
 */
import { and, eq } from "drizzle-orm";
import { getDb } from "./db";
import { reviewItems } from "../drizzle/schema";
import { REVIEW_ITEM } from "./entities/horizontal/inbox";
import { rowOf, rowsOf } from "./entities/store";
import { bandOf } from "../shared/bands";

export type ReviewKind =
  | "draft_document" | "fill_contract" | "compose_survey"
  | "flag_confidential" | "flag_compliance" | "review_counter" | "read_application"
  | "client_feedback"
  /**
   * Work a person on OUR side has to pick up.
   *
   * Every other kind here is for the owner to look at. This one is the opposite: the crew
   * could not do what was asked, and rather than telling the owner "I can't" and leaving
   * them stuck, the task is handed to an operator who can. The owner is told a person has
   * it, which is the whole promise of human-in-the-loop, and the half that was missing:
   * there was a queue for things the owner must approve and no queue at all for things we
   * must do for them.
   */
  | "operator_handoff";

export type NewReview = {
  businessId: number;
  kind: ReviewKind;
  title: string;
  /** One line on what to look at, in the owner's language. */
  summary?: string | null;
  subjectType?: "deliverable" | "deal" | "document" | "template";
  subjectId?: number;
  /** The stored file it opens (a filled contract's PDF), by its storage key. */
  fileKey?: string | null;
  /** A building owner's answer on a document; a client's reaction on their page. */
  decision?: "approve" | "changes" | null;
  reaction?: "like" | "pass" | null;
  /** Who answered, as they wrote their name; their words; the property a client reacted to. */
  fromName?: string | null;
  comment?: string | null;
  propertyAddress?: string | null;
  /**
   * Document, not a fact: the check's own rows kept verbatim for the record (a flag's leaks or findings, a filled
   * contract's paragraphs and what was dropped); no code reads a value out of them. Every value read is a typed field above.
   */
  rows?: Record<string, unknown>;
};

/**
 * File something for review.
 *
 * Refuses anything that is not band 2. A band 1 item here would be noise the owner
 * learns to ignore, and a band 3 item here would be an approval that never blocked,
 * which is the dangerous direction: something would leave without a yes.
 */
export async function addReview(input: NewReview) {
  const band = bandOf(input.kind);
  if (band !== 2) {
    throw new Error(
      `${input.kind} is band ${band} and cannot go in the review queue. ` +
      (band === 3 ? "It has to be approved, not reviewed." : "It should just run.")
    );
  }
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.insert(reviewItems).values({
    businessId: input.businessId,
    kind: input.kind,
    title: input.title.trim().slice(0, 240),
    summary: input.summary ?? null,
    subjectType: input.subjectType ?? null,
    subjectId: input.subjectId ?? null,
    fileKey: input.fileKey ?? null,
    decision: input.decision ?? null,
    reaction: input.reaction ?? null,
    fromName: input.fromName?.slice(0, 120) ?? null,
    comment: input.comment ?? null,
    propertyAddress: input.propertyAddress ?? null,
    payload: (input.rows ?? null) as never,
    status: "open",
  } as never).returning();
  return row;
}

/**
 * Two handoffs are the same job when they are filed with the same words (bug 24), case and
 * spacing aside. A follow-up turn ("so is someone doing it?") re-filed the job the turn
 * before had already handed on, and the operator list showed it twice.
 *
 * EXACT, not alike (Improvement 34). This used to strip a list of filler words and call two
 * titles the same job when most of their words overlapped: a word list judging Claude's
 * words. Now only the same title is the same job. A reworded follow-up files a second item
 * the owner can tick off; two different jobs are never merged into one.
 */
export function sameHandoff(a: string, b: string): boolean {
  const n = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase(); // parse-only: whitespace and line breaks
  return !!n(a) && n(a) === n(b);
}

/**
 * An open handoff filed with this exact title, if there is one. Still open is what matters,
 * not how recent: business 36 had the same "photograph the loading dock" job open three
 * times, filed hours apart. The window only stops a job forgotten for weeks being matched.
 */
export async function openSameHandoff(businessId: number, title: string, withinMs = 14 * 86_400_000) {
  const rows = newestMade(await rowsOf<ReviewItem>(REVIEW_ITEM, businessId, { kind: ["operator_handoff"], status: ["open", "read"] }));
  const since = Date.now() - withinMs;
  return rows.find((r) => new Date(r.createdAt as unknown as string).getTime() >= since && sameHandoff(String(r.title ?? ""), title)) ?? null;
}

/** The open queue, newest first. `limit` null is every open item (the screen's "N more" tap). */
export async function openReviews(businessId: number, limit: number | null = 50) {
  const rows = newestMade(await rowsOf<ReviewItem>(REVIEW_ITEM, businessId, { status: ["open", "read"] }));
  return limit == null ? rows : rows.slice(0, limit);
}

type ReviewItem = typeof reviewItems.$inferSelect;
/** Newest made first, as the queue has always read (the store hands them newest #id first). */
const newestMade = (rows: ReviewItem[]): ReviewItem[] => rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

/** How many items are open in all, so a list that stops at 50 says how many more (bug 5). */
export async function countOpenReviews(businessId: number): Promise<number> {
  return (await rowsOf(REVIEW_ITEM, businessId, { status: ["open", "read"] })).length;
}

/**
 * One item by id, whatever its status, scoped to the business, so another tenant's id
 * finds nothing. Opening a file must not depend on the item still being in the queue: the
 * chat card that produced it keeps its Open button after the owner ticks it done.
 */
export async function reviewById(businessId: number, id: number) {
  return rowOf<ReviewItem>(REVIEW_ITEM, businessId, id);
}

/** Every item about one subject (a deal, a document), newest first, whatever its status. */
export async function reviewsForSubject(businessId: number, subjectType: string, subjectId: number) {
  // The subject is the item's own bookkeeping (no fact of it): its two columns, on the same table.
  return newestMade(await rowsOf<ReviewItem>(REVIEW_ITEM, businessId, {}, { where: [eq(reviewItems.subjectType, subjectType), eq(reviewItems.subjectId, subjectId)] }));
}

/** Open items of the given kinds, e.g. which documents still carry a legal flag. */
export async function openReviewsOfKind(businessId: number, kinds: string[]) {
  if (!kinds.length) return [];
  return rowsOf<ReviewItem>(REVIEW_ITEM, businessId, { kind: kinds, status: ["open", "read"] });
}

/** Items of the given kinds whatever their status, newest first, an answer stays an answer after it is read. */
export async function reviewsOfKind(businessId: number, kinds: string[]) {
  if (!kinds.length) return [];
  return newestMade(await rowsOf<ReviewItem>(REVIEW_ITEM, businessId, { kind: kinds }));
}

export async function markRead(businessId: number, id: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(reviewItems)
    .set({ status: "read", readAt: new Date() } as never)
    .where(and(eq(reviewItems.businessId, businessId), eq(reviewItems.id, id)));
}

/** Dealt with, one way or the other. Both outcomes take it off the list. */
export async function resolveReview(businessId: number, id: number, outcome: "done" | "dismissed") {
  const db = await getDb();
  if (!db) return;
  await db.update(reviewItems)
    .set({ status: outcome, resolvedAt: new Date() } as never)
    .where(and(eq(reviewItems.businessId, businessId), eq(reviewItems.id, id)));
}

/**
 * The line the owner reads on the card.
 *
 * Kept away from the database so the wording is testable, and written to say what to do
 * rather than what happened. "A document was created" is a log entry; "check the two
 * figures I could not account for" is a thing a person can finish.
 */
/** What the line is made from, each a typed figure or choice (the counts the writer has; an answer's own values). */
export type ReviewLineFacts = {
  problems?: number; untraced?: number; missing?: number; leaks?: number; findings?: number; changed?: number;
  decision?: "approve" | "changes" | null; comment?: string | null;
};

export function reviewLine(kind: ReviewKind, p: ReviewLineFacts): string {
  switch (kind) {
    case "fill_contract": {
      const problems = Number(p.problems ?? 0);
      if (!problems) return "Filled and accounted for. Worth a read before it goes out.";
      const untraced = Number(p.untraced ?? 0);
      const missing = Number(p.missing ?? 0);
      const bits = [
        untraced ? `${untraced} I cannot account for` : "",
        missing ? `${missing} still blank` : "",
      ].filter(Boolean);
      return `${bits.join(", ")}. Not ready to send.`;
    }
    case "flag_confidential": {
      const n = Number(p.leaks ?? 0);
      return n === 1
        ? "One figure here also appears in a file that stays in your account unless you approve the send."
        : `${n} figures here also appear in files that stay in your account unless you approve the send.`;
    }
    case "flag_compliance": {
      const n = Number(p.findings ?? 0);
      return `${n} thing${n === 1 ? "" : "s"} in the wording to look at before this is used.`;
    }
    case "review_counter": {
      const missing = Number(p.missing ?? 0);
      const changed = Number(p.changed ?? 0);
      if (!missing && !changed) return "Their draft matches what was agreed.";
      const bits = [
        missing ? `${missing} agreed term${missing === 1 ? "" : "s"} I cannot find at all` : "",
        changed ? `${changed} changed` : "",
      ].filter(Boolean);
      return `${bits.join(", ")}.`;
    }
    case "client_feedback": {
      const comment = (p.comment ?? "").trim();
      const head = p.decision === "approve" ? "Approved." : "They asked for changes.";
      return comment ? `${head} “${comment}”` : head;
    }
    case "read_application":
      return "Read and summarised. The protected fields are left on the form.";
    case "compose_survey":
    case "draft_document":
    default:
      return "Written and waiting for you.";
  }
}
