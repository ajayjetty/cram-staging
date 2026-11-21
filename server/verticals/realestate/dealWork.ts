
import { dealChoices, openDealById, readDealId, saidDealId } from "./dealChoice";
import { getDeal } from "./deals";
import { getBusinessById } from "../../db";
import { safeZone } from "../../timezone";
import { LEASE_FIELD_LABELS, lastAgreed, PURCHASE_FIELD_LABELS } from "./dealTerms";
import { notWorkedOnDeal, workedOnDeal, wroteOnDeal } from "./lastList";
import { focusCandidates } from "./dealContext";
import { buildAddendum, canProduce, describeBlocked } from "./addendum";
import { addendumHtml } from "./addendumDoc";
import { htmlToPdf } from "../../deliverables/pdf";
import { addReview, reviewLine } from "../../reviewQueue";
import { insertDeliverable } from "../../db";
import type { DiffCard } from "../../../shared/cards";

/** The first letter up, for a title ("Jordan Pell's needs", "The plumbing client's needs"). */
import { storagePut } from "../../storage";
import { ENV } from "../../_core/env";
import { absoluteUrl, replyWithCard } from "./cardText";
import { reviewFileHref } from "../../reviewFileRoute";
import { agentTypeFor } from "../../../shared/workOwners";
import { forClaude } from "../../whichOne";
import { resultLine, resultText } from "../../sendResult";
import { familyOfDeal, termsOfOtherKind } from "./kindFits";
import { documentSlug } from "./docSlug";
import { isPurchaseKind } from "../../../shared/dealWords";

/** A read whose failure the caller says in words ("could not be read just now"): logged by name, handed back as null (G8, 10-17). */
const unreadAs = (what: string) => (e: unknown): null => {
  console.error(`[deal] ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return null;
};

type Biz = { id: number; name: string };

/**
 * Which deal they meant, or a question.
 *
 * Shared by everything below, because "the Harrison deal" has to mean the same thing
 * whichever sentence it appears in, and because a wrong match here writes one client's
 * terms onto another client's file.
 *
 * A WRITE GOES ON THE DEAL CLAUDE NAMED BY ITS ID, AND NO OTHER (Bug 121, Improvement 33). A
 * write with no id changes nothing: the name Claude typed narrows the deals SHOWN, never picks
 * one, and recency picks nothing. Bug 121 was one words match to one deal that belonged to
 * another client, so even a single match is shown, not taken. A READ may find its deal by the
 * name Claude typed, or the deal written in this session; its answer carries the #id for the
 * write that follows. His sentence is never read for which deal (the owner's rule, 10-05).
 */
export async function dealOfCall(
  businessId: number,
  reference: string | undefined,
  terms?: Record<string, unknown>,
  dealId?: number | string | null,
  use: "write" | "read" = "write",
): Promise<{ dealId: number } | { ask: string }> {
  if (saidDealId(dealId)) {
    const id = readDealId(dealId);
    const deal = id == null ? null : await openDealById(businessId, id);
    if (!deal) {
      // An id that is no open deal was not worked on (the door marked it when the call named it, lastList.ts).
      if (id != null) notWorkedOnDeal(businessId, id);
      return { ask: `There is no open deal #${String(dealId).replace(/^#/, "").trim()}. Nothing was changed.\n${await dealChoices(businessId)}` }; // parse-only: our own #id
    }
    // Terms of the other side of the trade from the deal's stored kind are not refused here
    // (audit category B, 10-06): the round says the kind to Claude (termsKindNote).
    void terms;
    workedOnDeal(businessId, deal.id);
    return { dealId: deal.id };
  }
  // NO DEAL IS TAKEN BY ITS NAME (G3.13; ENTITY-CONTRACT-DESIGN.md 2.6): an exact title too only narrows the deals listed,
  // each with its #id, and the deal is named by that id (Bug 129's exact-title pick is retired).
  const candidates = await focusCandidates(businessId);
  if (!candidates.length) {
    return { ask: resultText("There are no deals on file yet.", { deals: 0 }, [{ job: "new_client" }, { job: "open_deal" }, { job: "save_listing" }]) };
  }
  // The deal Claude named (its typed reference), matched against the deals' own names. His
  // sentence is not read for a building (the owner's rule, 10-05): Claude passes the id or the name.
  // THE WORDS ONLY NARROW THE DEALS SHOWN, ON A READ AS ON A WRITE (the audit, 10-05): a name
  // matched by its words, or the deal written last, used to answer a read by itself.
  const lead = use === "write" ? undefined : "Which deal? Nothing was read; pass its id.";
  // A NAME NARROWS NOTHING (item 2.8): every deal is listed with its #id, and resolve_entity finds the one he named.
  void reference;
  // The deals with their ids, so Claude can pick the one his words name and continue (Bug 128). The deals whose recorded
  // terms carry a term this call changes come first (the desk's word, 10-12).
  return { ask: await dealChoices(businessId, [], { ...(lead ? { lead } : {}), ...(terms && Object.keys(terms).length ? { fields: Object.keys(terms) } : {}) }) };
}

/** Which side of the trade a set of term fields belongs to, or null when it does not say. */
function familyOfTerms(fields: string[]): "purchase" | "lease" | null {
  const purchase = new Set(Object.keys(PURCHASE_FIELD_LABELS));
  const lease = new Set(Object.keys(LEASE_FIELD_LABELS));
  const p = fields.some((f) => purchase.has(f) && !lease.has(f));
  const l = fields.some((f) => lease.has(f) && !purchase.has(f));
  if (p && !l) return "purchase";
  if (l && !p) return "lease";
  return null;
}

/** The term family of a deal, by its stored kind compared exactly (a sale listing or a buyer rep is a purchase), never a pattern. */
const familyOfKind = (kind: string | null | undefined): "purchase" | "lease" => (isPurchaseKind(kind) ? "purchase" : "lease");

/** What carries a lost deal on: only new terms, or his word (the desk's decision on Bug 244). */
export const LOST_CARRY_ON = `\n\n${resultLine({ lost: true, onHisWord: true }, [{ job: "change_a_record", kind: "deal", args: { op: "close", patch: { outcome: "reopen" } } }, { job: "save_round" }])}`;
const lostWhenWhy = (lostOn: string, reason: string): string => (lostOn ? ` (${lostOn}${reason ? `: ${reason}` : ""})` : reason ? ` (${reason})` : "");

/**
 * When and why a deal was marked lost, from its own record, as it is said in brackets after
 * "is marked lost": " (October 1: they went with a cheaper building)". "" when neither is on it.
 * The day from its typed closedAt, the why from the close's own line on the record of changes (dealWrites.ts endedWhy,
 * the one reader op propose uses too); never a "Lost: " line read out of his notes (the lifecycle's rule 4, 10-20).
 */
export async function lostFacts(businessId: number, deal: { id: number; closedAt?: unknown }): Promise<string> {
  const tz = safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | null)?.timezone);
  const { endedWhy } = await import("./entities/dealWrites");
  const was = await endedWhy(businessId, deal as never, tz);
  return lostWhenWhy(was.on, was.why);
}

/**
 * TERMS OF THE OTHER SIDE OF THE TRADE, ON A DEAL THAT IS NEITHER A LEASE NOR A PURCHASE BY ITS STORED KIND, ARE
 * SAID, NOT REFUSED (audit category B, 10-06): the stored kind is told to Claude beside the result, with the tool
 * that changes it. On a lease deal or a purchase deal they are turned back before anything is written, on the
 * owner's word of 10-10 (kindFits.ts), so this note is never reached there. Pure.
 */
export function termsKindNote(deal: { id: number; kind: string } | null | undefined, fields: string[]): string {
  const family = familyOfTerms(fields);
  if (!deal || !family || familyOfKind(deal.kind) === family) return "";
  // ONE TABLE DECIDES BOTH (the test lane, 10-10: a packet on a sale listing was told its commission and listing
  // term "are lease terms"). On a lease deal or a purchase deal the terms of the other kind are the ones the kind
  // check itself names (kindFits.ts); a term it does not name, a listing's commission among them, is not remarked on.
  const named = familyOfDeal(deal.kind) ? termsOfOtherKind(deal.kind, fields) : fields;
  if (!named.length) return "";
  return `\n\n${resultLine({ dealId: deal.id, dealKind: deal.kind, termsFamily: family, terms: named, refused: false }, [{ job: "change_a_record", kind: "deal", ids: { targetId: deal.id }, args: { op: "set_kind" } }])}`;
}

// ── Draft an addendum ───────────────────────────────────────────────────────────

export type AddendumArgs = {
  deal?: string;
  dealId?: number | string;
  contractTitle?: string;
  amended?: Array<{ label: string; /** The term's field key, as a round of terms names it, when it has one. */ field?: string; from?: string; to: string }>;
  struck?: Array<{ reference: string; text?: string }>;
  added?: string[];
};

export async function execDraftAddendum(
  biz: Biz,
  args: AddendumArgs,
  said: string
): Promise<string> {
  const found = await dealOfCall(biz.id, args.deal, undefined, args.dealId);
  if ("ask" in found) return found.ask;

  const candidates = await focusCandidates(biz.id);
  const deal = candidates.find(c => c.dealId === found.dealId);

  // THE CHANGES ARE CLAUDE'S TYPED LISTS, never read out of his sentence (the owner's rule,
  // 10-05). With none passed, nothing is drafted and Claude is told to pass them.
  if (!args.amended?.length && !args.struck?.length && !args.added?.length) {
    return `Nothing was drafted: no change was passed for the addendum. What changes, what is struck, or what is added?` +
      `\n\n${resultLine({ made: false, needs: ["amended", "struck", "added"] }, [{ job: "fill_document", kind: "addendum" }])}`;
  }

  const a = buildAddendum({
    contract: {
      title: args.contractTitle ?? "the lease",
      parties: deal?.parties ?? [],
      property: deal?.address ?? null,
    },
    amended: args.amended ?? [],
    struck: args.struck ?? [],
    added: args.added ?? [],
    saidBy: said,
  });

  if (!canProduce(a)) return describeBlocked(a);

  const html = addendumHtml(a, {
    footer: `Prepared by ${biz.name}. This records terms the parties agreed. It is not legal advice.`,
  });
  const pdf = await htmlToPdf(html);

  let link = "";
  // ⚠️ The stored file's key used to be thrown away right here. The PDF existed in storage
  // and nothing pointed at it: the review item only named the deal, so "To read" opened the
  // deal page, and "It is in your files" named a place that did not exist. The key now rides
  // on the review item, and the owner is told where the file actually is.
  let fileKey: string | null = null;
  if (pdf) {
    try {
      const { key } = await storagePut(
        `addenda/${biz.id}/${Date.now()}.pdf`,
        pdf,
        "application/pdf",
        { bucket: ENV.supabaseDocsBucket }
      );
      fileKey = key || null;
      link = key ? `\n\nThe PDF is under **To read** on Today, ready to drop into DocuSign.` : "";
    } catch {
      link = "";
    }
  }
  // A PDF that did not come out, or was not kept, is said: never left to read as if there were none to make.
  if (!fileKey) link = `\n\nThe PDF did not come out this time (the PDF maker failed or ran out of time); it is made again on the next ask.`;

  // Where the owner will LOOK for it: Files -> Documents, like every other document,
  // titled by the deal they call it by. It existed only as a review-item payload, so
  // "where did it go" had no good answer, and the heading named the property address,
  // which read as a different deal to an owner who says "the Redwood lease".
  const dealRecord = await getDeal(biz.id, found.dealId);
  const docTitle = `${a.heading}: ${dealRecord?.title ?? deal?.address ?? "the deal"}`;
  // The document's own public address (/d/<slug>.pdf, served by public.ts). Kept, because
  // it is the ONE link that opens on a phone without a session: the card's other buttons
  // go through /api/review-file, which bounces an unauthenticated Safari to the sign-in
  // page. A broker reading this on site wants the PDF, not a login.
  let docSlug: string | null = null;
  if (fileKey) {
    try {
      const { randomUUID } = await import("node:crypto");
      const slug = documentSlug("addendum", docTitle);
      // The answer names the deal it wrote on (Bug 622): marked as the write is made (whichDealWritten.ts).
      wroteOnDeal(biz.id, found.dealId);
      const filed = await insertDeliverable({
        businessId: biz.id, kind: "addendum", title: docTitle, status: "ready",
        dealId: found.dealId, fileKey, fileName: `${docTitle}.pdf`, slug,
      }) as { id?: number } | undefined;
      // As made, for a send asked with it (0217), as fileDocument notes every other.
      if (filed?.id) (await import("../../_core/turnPayload")).noteDocumentMade(filed.id);
      docSlug = slug;
    } catch { /* the review-item copy still carries the file */ }
  }

  // Band 2: written and filed to be read. It does not go anywhere until they send it.
  const review = await addReview({
    businessId: biz.id,
    kind: "fill_contract",
    title: docTitle,
    summary: reviewLine("fill_contract", { problems: a.dropped.length, untraced: 0, missing: a.dropped.length }),
    subjectType: "deal",
    subjectId: found.dealId,
    fileKey, rows: { paragraphs: a.paragraphs, dropped: a.dropped },
  }).catch(unreadAs(`the To read entry for deal #${found.dealId}`));
  // Said as filed only when it was (G8, 10-17).
  const filedSaid = review ? "Nothing was sent. It is also under To read on Today." : "Nothing was sent. It could not be put under To read on Today just now.";

  const body = a.paragraphs.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const tail = a.dropped.length ? `\n\n${describeBlocked(a)}` : "";

  // The reply IS the document: what changed, and the buttons to open it. Text alone told the
  // owner a PDF existed and left them to go and find it.
  let beforeUnread = false;
  const record = await getDeal(biz.id, found.dealId).catch((e: unknown) => { beforeUnread = true; return unreadAs(`deal #${found.dealId}`)(e); });
  const agreed = await lastAgreed(biz.id, found.dealId, record?.kind).catch((e: unknown) => { beforeUnread = true; return unreadAs(`deal #${found.dealId}'s agreed terms`)(e); });
  const agreedTerms = (agreed?.terms ?? {}) as Record<string, string | undefined>;
  const where = deal?.address ?? record?.title ?? "";
  const card: DiffCard = {
    kind: "diff" as const,
    title: a.heading,
    subtitle: [where, "filled from what you said, checked against it"].filter(Boolean).join(" · "),
    status: a.dropped.length
      ? { label: `${a.dropped.length} figure${a.dropped.length === 1 ? "" : "s"} left out`, tone: "gap" as const }
      : fileKey
        ? { label: "Ready to send", tone: "good" as const }
        : { label: "PDF not made yet", tone: "gap" as const },
    changes: [
      ...(args.amended ?? []).map((t) => ({
        field: t.label,
        // "Before" is the owner's own last agreed figure, by the term's typed field key, not the model's recollection of it.
        before: t.from ?? (t.field ? agreedTerms[t.field] : undefined) ?? undefined,
        after: t.to,
      })),
      ...(args.struck ?? []).map((s) => ({ field: `Clause ${s.reference}`, after: "struck" })),
      ...(args.added ?? []).map((text) => ({ field: "Added", after: text })),
      { field: "Everything else", after: "unchanged" },
    ],
    links: [
      ...(review && fileKey
        ? [
            { label: "Open PDF", url: reviewFileHref(review.id), primary: true, icon: "file" as const },
            { label: "Download for DocuSign", url: reviewFileHref(review.id, { download: true }), icon: "download" as const },
          ]
        : []),
      { label: "View deal", link: `/deals/${found.dealId}`, icon: "deal" as const },
    ],
    actions: [{ label: "Change something", prompt: `I want to change the ${a.heading.toLowerCase()} for ${where || "this deal"}.` }],
    note: `${filedSaid}${beforeUnread ? " The agreed terms could not be read just now, so what each was before is not shown." : ""}`,
    agent: agentTypeFor("contract_addendum"),
  };
  // The terms and the addresses stay in the WORDS as well as on the card. "Drafted the
  // First Addendum for 2200 Alder Ave." was the entire reply on the phone, no figure to
  // check, and no route to the PDF, because the buttons only exist on the web.
  const changed = card.changes
    .filter((c) => c.field !== "Everything else")
    .map((c) => (c.before ? `${c.field}: ${c.before} → ${c.after}` : `${c.field}: ${c.after}`));
  const carded = replyWithCard(card, [
    `Drafted the ${a.heading}${where ? ` for ${where}` : ""}.`,
    changed.length ? `${changed.join(" · ")}. Everything else unchanged.` : "Everything else unchanged.",
    tail.trim(),
    ...(beforeUnread ? ["The agreed terms could not be read just now, so what each was before is not shown."] : []),
    filedSaid,
  ]);
  if (carded) {
    // The card's own buttons go through /api/review-file, which needs a session. This is
    // the same PDF at its public address, the one that opens in the phone's browser.
    return docSlug ? `${carded}\nFrom your phone: ${absoluteUrl(`/d/${docSlug}.pdf`)}` : carded;
  }
  // No turn to hold a card (a headless run): the full text, as before.
  return `**${a.heading}**\n\n${body}${tail}${link}`;
}
