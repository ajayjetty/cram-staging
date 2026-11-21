/**
 * The gate every document passes through on its way to being finished.
 *
 * There is one way to mark a document ready, and it runs on the way through: a document going
 * out that repeats a confidential file of his is held, and a trade's own legal flag (a valuation
 * called an appraisal) holds it beside the words. A composer cannot skip it, because skipping it
 * means not publishing. The text it reads is only what WE produced plus his marketing copy, never
 * his standing clauses or disclaimer.
 */
import { getBusinessDocumentOf, getBusinessDocumentStarts, updateDeliverable } from "../db";
import { deliverableLegalFlags, deliverables } from "../../drizzle/schema";
import { addReview, reviewLine } from "../reviewQueue";
import { checkOutbound, OUTBOUND_HELD, type ConfidentialityCheck, type ConfidentialSource } from "../confidential";
import { CLASSIFY_CHARS, type FileKind } from "../fileKind";
import { kindOf } from "../fileNames";
import { backgroundWriteFailed } from "../notRead";

/**
 * A legal rule's flag on words we wrote (a valuation called an appraisal). Shown beside the draft
 * and the document is held for the owner; the words are never cut. Fair housing is not a word list
 * (the owner, 10-05): the call that writes the copy is told the rules (fairHousing.ts), and every
 * outgoing piece waits for his yes.
 */
export type Finding = {
  severity: "block" | "warn" | "note";
  /** The exact text that triggered it, as it appears in the copy. */
  match: string;
  category: string;
  /** Plain English, aimed at a broker, not a lawyer. */
  why: string;
  suggestion?: string;
};

export type PublishInput = {
  businessId: number;
  deliverableId: number;
  /** The composed document, whatever shape its kind uses. */
  sections: Record<string, unknown>;
  /**
   * The text to check. REQUIRED, and deliberately has no default.
   *
   * A composer that has nothing to declare here is a composer that has not thought about
   * it, and the type system asks the question rather than letting silence answer it.
   * Pass the prose we generated and any marketing copy the owner typed. Do NOT pass their
   * standing clauses, their disclaimer or a schedule of what customers pay.
   */
  checkText: string;
  /**
   * A trade's own legal check on the words we wrote (a valuation called an appraisal).
   * Flagged beside the draft and the document is held; the words are never cut (Improvement 34).
   */
  legalFlags?: Finding[];
  /**
   * The public source the document was built from, when there is one (a survey's market
   * export). A figure it states is public, so it never holds the document as a leak (Bug 59).
   */
  publicText?: string;
  /**
   * It goes to someone outside his account: an outside client survey, a client page, a flyer or an
   * offering memorandum. Only then is it held when it repeats a financial statement, a title report or
   * a disclosure of his (the owner's rule, 10-04, confidential.ts OUTBOUND_HELD).
   */
  outbound?: boolean;
  /**
   * ONLY HE CAN OPEN IT UNTIL HE SHARES IT (the test lane, 10-14: a survey he said to leave unpublished opened for
   * anyone with its link). Held for him by rule, as a client page is; his yes to send it, or to share its link, releases it.
   */
  heldUntilShared?: boolean;
};

export type PublishResult = {
  /** Legal flags at block or warn level. What the owner is actually shown. */
  flags: number;
  /** Whether this repeats something the owner gave us in confidence. */
  confidentiality?: ConfidentialityCheck | undefined;
  /** Held for a legal flag (not an appraisal): the owner reads it first. */
  legalHold?: boolean;
  /** Held for him by rule until he sends or shares it (PublishInput.heldUntilShared). */
  heldUntilShared?: boolean;
};

/**
 * Run the check, attach the result, mark it ready. In that order.
 *
 * The check never blocks publication. A document that refused to exist because a phrase
 * looked risky would be worse than one that exists with a flag on it, and the owner is
 * the one licensed to make that judgement, not us. What we guarantee is that they were
 * told before it left.
 */
export async function publishDeliverable(input: PublishInput): Promise<PublishResult> {
  const text = (input.checkText ?? "").trim();

  // THREE KINDS GO OUT ONLY WITH HIS YES FOR THAT SEND (the owner, 10-04): inside his account every
  // file is usable everywhere; a document going OUT that repeats a financial statement, a title report
  // or a disclosure of his is held, naming the file. Nothing else is held for what a file is.
  const confidentiality = input.outbound && text
    ? await checkOutboundFiles(input.businessId, text, input.publicText).catch((e): ConfidentialityCheck => {
      // His files could not be read to check this against: it is HELD, never marked ready unchecked (fails closed).
      console.error(`[publish] biz=${input.businessId} deliverable=${input.deliverableId}: his files could not be read for the outbound check, so it is held: ${(e as Error)?.message}`);
      return { leaks: [], said: "Your files could not be read just now to check this against before it goes out, so it is held for your look.", needsOwner: true };
    })
    : undefined;

  // Band 2. Anything worth the owner's eyes goes on the review list, which does not
  // block: the document exists either way and the next piece of work carries on. Before
  // this, a confidentiality find changed a status and told nobody.
  // A TRADE'S OWN LEGAL RULE IS ON TOP (Improvement 34): it flags the phrase beside the draft and
  // holds it for the owner. It never rewrites or drops the words.
  const legal = (input.legalFlags ?? []).filter((f) => f.severity !== "note");
  const flags = legal.length;
  if (confidentiality?.needsOwner) {
    await addReview({
      businessId: input.businessId,
      kind: "flag_confidential",
      title: String((input.sections as { title?: string })?.title ?? "A document"),
      summary: reviewLine("flag_confidential", { leaks: confidentiality.leaks.length }),
      subjectType: "deliverable",
      subjectId: input.deliverableId,
      rows: { leaks: confidentiality.leaks },
    }).catch((e) => backgroundWriteFailed("the review list line for a held document (the document itself is held)", e));
  }
  if (flags > 0) {
    await addReview({
      businessId: input.businessId,
      kind: "flag_compliance",
      title: String((input.sections as { title?: string })?.title ?? "A document"),
      summary: reviewLine("flag_compliance", { findings: flags }),
      subjectType: "deliverable",
      subjectId: input.deliverableId,
      rows: { findings: legal },
    }).catch((e) => backgroundWriteFailed("the review list line for a flagged document (the document itself is held)", e));
  }

  // The composed document as it renders, and the hold in its own typed columns and rows (step 6, 10-19): every reader of
  // the hold reads these (docWork.ts heldBecause, onlyUntilShared, oldOpenLink); the copy inside the sections is the
  // document as it was always written, read by nothing.
  const { inOneTransaction } = await import("../tenant");
  await inOneTransaction(input.businessId, async () => {
    await updateDeliverable(input.businessId, input.deliverableId, {
      sections: {
        ...input.sections, confidentiality,
        ...(input.heldUntilShared ? { heldUntilShared: true } : {}),
        ...(flags ? { legalFlags: legal.map((f) => ({ match: f.match, category: f.category, why: f.why, ...(f.suggestion ? { suggestion: f.suggestion } : {}) })) } : {}),
      },
      heldForOwner: confidentiality ? confidentiality.needsOwner : null,
      heldSaid: confidentiality ? confidentiality.said : null,
      gateHeldUntilShared: input.heldUntilShared ? true : null,
      // Something that repeats a private figure, or that a legal rule flags, is held for the
      // owner rather than marked ready. It is not refused: plenty of these are fine, and a
      // gate whose only answer is no gets switched off, after which it protects nothing.
      status: confidentiality?.needsOwner || flags > 0 || input.heldUntilShared ? "needs_owner" : "ready",
    });
    // The flags its sections carry, as its hold reads them: the gate's own when it flagged any, else what the composer put in.
    const { writeChildList } = await import("../entities/childRows");
    const kept: Array<Partial<Finding>> = flags
      ? legal.map((f) => ({ match: f.match, category: f.category, why: f.why, suggestion: f.suggestion }))
      : ((input.sections as { legalFlags?: Array<Partial<Finding>> }).legalFlags ?? []);
    await writeChildList(LEGAL_FLAG_ROWS, input.businessId, input.deliverableId,
      kept.map((f) => ({ match: String(f.match ?? ""), category: String(f.category ?? ""), why: String(f.why ?? ""), suggestion: f.suggestion ?? null, severity: f.severity ?? null })));
  });

  return { confidentiality, flags, legalHold: flags > 0, ...(input.heldUntilShared ? { heldUntilShared: true } : {}) };
}

/**
 * THE OWNER RELEASES WHAT THE GATE HELD (Bug 58).
 *
 * The gate holds a document that repeats a confidential figure; the owner, having seen why,
 * releases it. The write lives here so the gate stays the only thing that marks a document
 * ready. Who and when are kept on the confidentiality record the gate wrote.
 */
export async function releaseHeldDocument(
  businessId: number,
  deliverableId: number,
  userId: number,
  at: string,
): Promise<void> {
  // Who and when in the hold's own columns; the document's sections take the same release as they always have.
  const { getDb } = await import("../db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { and, eq } = await import("drizzle-orm");
  const [row] = await db.select({ sections: deliverables.sections }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, deliverableId))).limit(1);
  const sections = (row?.sections ?? {}) as Record<string, unknown>;
  const conf = (sections.confidentiality ?? {}) as Record<string, unknown>;
  await updateDeliverable(businessId, deliverableId, {
    status: "ready",
    sections: { ...sections, confidentiality: { ...conf, needsOwner: false, releasedBy: userId, releasedAt: at } },
    heldForOwner: false, releasedById: userId, releasedAt: new Date(at),
  });
}

/** A document's legal flags, the gate's rows (deliverableLegalFlags). */
const LEGAL_FLAG_ROWS = {
  table: deliverableLegalFlags, parent: deliverableLegalFlags.deliverableId, business: deliverableLegalFlags.businessId,
  position: deliverableLegalFlags.position, removedAt: deliverableLegalFlags.removedAt,
};


/**
 * The status a document is in after the gate has looked at it.
 *
 * This lives here rather than in the routes because the gate is the only thing that
 * knows. Three routes used to return "ready" as a constant, written back when ready was
 * the only outcome; left alone they would have told the owner a document was ready while
 * the public route refused to serve it, which is worse than either answer on its own.
 */
export function statusFrom(gate: Pick<PublishResult, "confidentiality" | "legalHold" | "heldUntilShared">) {
  return gate.confidentiality?.needsOwner || gate.legalHold || gate.heldUntilShared ? ("needs_owner" as const) : ("ready" as const);
}

/** Never tell someone a document is ready to send while it is waiting on them. */
export function readyLine(title: string, gate: Pick<PublishResult, "confidentiality" | "legalHold">): string {
  return gate.confidentiality?.needsOwner || gate.legalHold
    ? `${title} is written, and there is something in it worth a look before you send it.`
    : `${title} is written and ready to send.`;
}

/**
 * His financial statements, title reports and disclosures, by the kind Claude named each, and every
 * file not named yet, read whole and checked against a document going out (OUTBOUND_HELD).
 */
export async function checkOutboundFiles(businessId: number, text: string, publicText = ""): Promise<ConfidentialityCheck | undefined> {
  // A failed read throws: the caller holds the document, never "nothing to check against".
  const docs = await getBusinessDocumentStarts(businessId, CLASSIFY_CHARS);
  if (!docs?.length) return undefined;
  const sources: ConfidentialSource[] = [];
  for (const d of docs) {
    if (!d.start) continue;
    const fileName = d.label || d.fileName || "a file you uploaded";
    // The name Claude gave the file (the upload op name). A file it has not named yet is held as if it were
    // one of those (fail closed): what it is is not known.
    const kind = kindOf(d) as FileKind;
    const unnamed = !(d as { kind?: string | null }).kind;
    // parse-only: typed document kind in a list
    if (!OUTBOUND_HELD.includes(kind) && !unnamed) continue;
    const whole = (await getBusinessDocumentOf(businessId, d.id))?.extractedText ?? d.start;
    sources.push({ fileName, kind, text: whole, ...(unnamed ? { unnamed: true } : {}) });
  }
  if (!sources.length) return undefined;
  return checkOutbound(text, sources, publicText);
}
