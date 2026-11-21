/**
 * The deal panel, as a hook, so a deal opens in the panel from ANYWHERE a deal is named:
 * the row on the Deals place, the "View deal" button on a card in the conversation, a
 * deal listed on a person under Customers.
 *
 * It lived inside Deals.tsx, which meant a card's "View deal" had to leave the
 * conversation, load the Deals place and hope the page opened the panel on arrival. The
 * owner: "it takes me to the deal page rather than that deal; it should just open in
 * the right side since it does show a card". So the panel is here, the Deals place uses
 * it, and the shell intercepts every deal link and opens it in place.
 *
 * Every control runs the same procedure the conversation's door runs (`deals.setStage`,
 * `deals.update`, `deals.fixProperty`, `deals.addParty`, `deals.archive`), so a
 * stage moved here and a stage said out loud are one code path with the same guards.
 */
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { draftOffer, partRow, trackRows, type Track } from "./dealParts";
export type { Track } from "./dealParts";
import { DEAL_KIND_KEYS, dealKindSaid, dealPaper, hasLetterTerms, partyRoleLabel } from "@shared/dealWords";
import { isEndedStage, STAGE_LIST, stageLabel, stageNow } from "@shared/dealStage";
import { namePossessive } from "../../../shared/possessive";
import { wholeLine, wholeRows, type RecordShown } from "@/lib/recordWhole";

export type Row = {
  id: number; title: string; kind: string; stage: string; side: string | null; updatedAt: string | Date;
  /** Rate, size and whose turn (Improvement 8). Absent from an older server. */
  numbers?: { rate: string | null; size: string | null; turn: "yours" | "theirs" | "agreed" | null; turnLabel: string | null };
  /** Who has it, when more than one person signs in to the account (New feature 83). Null otherwise. */
  holder?: { userId: number | null; who: string } | null;
  /** The parts of this row the server could not read just now (dealParts.ts). Empty or absent when all was read. */
  notRead?: string[];
  /** Where it is on its own stage list (server router.ts list): the stage the row and the panel say. Absent from an older server. */
  step?: string | null;
};

/** A deal's kind as the panel says it: the one list (shared/dealWords.ts), its first letter raised. */
export const KIND: Record<string, string> = Object.fromEntries(DEAL_KIND_KEYS.map((k) => [k, dealKindSaid(k) ?? k]));

// parse-only: underscores in a stored key, for display
export const word = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "");

/** The side a kind of deal already names: a tenant rep is for the tenant, a buyer rep for the buyer. A listing names none. */
const KIND_SIDE: Record<string, string> = { tenant_rep: "tenant", buyer_rep: "buyer" };

/**
 * THE LINE UNDER A DEAL'S NAME SAYS HIS SIDE ONCE (the owner's screen, 10-10: "Tenant rep · for the tenant ·
 * Negotiating"). The side is said only when the kind's own name does not say it: "Listing, lease · for the
 * landlord · Negotiating", "Tenant rep · Negotiating". Pure.
 */
export function dealUnderName(kind: string, side: string | null | undefined, stage: string, step?: string | null): string {
  return [KIND[kind] ?? word(kind), side && side !== KIND_SIDE[kind] ? `for the ${side}` : "", stageSaid(stage, step, kind)].filter(Boolean).join(" · ");
}

/** ONE STAGE ON THE SCREEN (L29): the deal's one stage, by the one label map (shared/dealStage.ts), never a step beside it. */
export function stageSaid(stage: string, _step?: string | null, kind?: string | null): string {
  return stageLabel(kind ?? null, stage);
}

/**
 * WHERE A ROUND OF TERMS STANDS, in his words (the owner's screen, 10-10: the other side's counter, waiting on him,
 * was marked "Draft", our stored word for a round nobody has answered). A round with a stored word not known here
 * says nothing at its right, never the stored word.
 */
export function roundSaid(status: string | undefined, authoredBy: string | undefined): string | undefined {
  switch (status) {
    case "draft": return authoredBy === "them" ? "Not yet answered" : "On the table";
    case "sent": return "Sent";
    case "countered": return "Countered";
    case "accepted": return "Agreed";
    case "superseded": return "Replaced by a later round";
    case "declined": return "Declined";
    case "withdrawn": return "Withdrawn";
    default: return undefined;
  }
}

// THE ONE LIST OF STAGES PER KIND (L29): shared/dealStage.ts, the server's own; no hand copy here.
export const STAGES: Record<string, readonly string[]> = STAGE_LIST;
export const KINDS = ["listing_lease", "listing_sale", "tenant_rep", "buyer_rep", "management"] as const;
export const ROLES = ["landlord", "tenant", "buyer", "seller", "co_broker", "vendor", "attorney", "lender", "title", "escrow", "city", "investor", "other"] as const;
/**
 * Whose deal it is, as the role a new person starts with (bug 50). Live: the owner typed
 * Vijay into "Add a person" on a tenant rep deal, left Role empty, got "A name and a role",
 * and nothing was saved. The client's role is the likeliest; any other is one tap away.
 */
export const CLIENT_ROLE: Record<string, string> = {
  tenant_rep: "tenant", buyer_rep: "buyer", listing_lease: "landlord", listing_sale: "seller", management: "landlord",
};

/** How long since anything moved, the one freshness signal `deals.list` carries. */
export const quiet = (at: string | Date): string => {
  const then = new Date(at).getTime();
  if (Number.isNaN(then)) return "";
  const days = Math.floor((Date.now() - then) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "1 day quiet" : `${days} days quiet`;
};

/**
 * A round's own acceptance date, a calendar day kept as YYYY-MM-DD, as "May 15, 2026"; "" when the round has
 * none. Read at noon so no time zone moves the day.
 */
export const acceptedDay = (iso: unknown): string => {
  const d = typeof iso === "string" && iso ? new Date(`${iso.slice(0, 10)}T12:00:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
};

export const when = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};


export function useDealPanel({ onOpenPanel, onAsk }: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void }) {
  const utils = trpc.useUtils();
  const setStage = trpc.deals.setStage.useMutation();
  const setTrackStage = trpc.deals.setTrackStage.useMutation();
  const update = trpc.deals.update.useMutation();
  const archive = trpc.deals.archive.useMutation();
  const site = trpc.deals.site.useMutation();
  const fixProperty = trpc.deals.fixProperty.useMutation();
  const addParty = trpc.deals.addParty.useMutation();
  const assign = trpc.deals.assign.useMutation();

  const show = async (id: number, hint?: Row) => {
    if (hint) {
      onOpenPanel({
        title: hint.title,
        subtitle: dealUnderName(hint.kind, hint.side, hint.stage, hint.step),
        kind: "note", body: "Reading the deal…", onAsk,
        about: { type: "deal", id, label: hint.title },
      });
    }
    // READ FROM THE SERVER EVERY TIME IT IS SHOWN (the owner's own test, 10-09): the screen keeps what it read for
    // fifteen seconds (main.tsx), so a deal shown again inside that time was the picture from before the change.
    // A deal that is not on this account says so; only a load that failed says "just now" (the pictures of 10-10:
    // an address naming no deal read "Could not read that deal just now", as if trying again would find it).
    let gone = false;
    const d = await utils.deals.get.fetch({ id }, { staleTime: 0 }).catch((e: unknown) => { gone = (e as { data?: { code?: string } } | null)?.data?.code === "NOT_FOUND"; return null; });
    if (!d) {
      onOpenPanel({ title: hint?.title ?? "Deal", kind: "note", body: gone ? "That deal is not on this account." : "Could not read that deal just now.", onAsk });
      return;
    }
    const dd = d as unknown as {
      deal: { id: number; title: string; kind: string; stage: string; side: string | null; notes: string | null; updatedAt: string | Date };
      /** A lease listing's available-from day, said ("April 1, 2027"), when one is kept (#3740). */
      available?: string | null;
      /** A listing agreement's days, said ("from October 15, 2026 to October 14, 2027"), when kept (#3741). */
      agreement?: string | null;
      /** A listing's specs as he stated them, said as one line, when kept (#3742). */
      specs?: string | null;
      /** Who has it, when more than one person signs in (New feature 83). */
      holder?: { userId: number | null; who: string } | null;
      /** A listing: what is in from the owner and what is missing (New feature 68). */
      intake?: { id: number; line: string; /** Closed by a signing on the listing (server listingIntake.ts); absent from an older server. */ closedBy?: { dealId: number; on: string; how: string } | null; items: Array<{ name: string; have: boolean; on: string | null; fileName: string | null; note: string | null }> } | null;
      /** A listing let through a company's deal: that deal and its agreed round, each term as shown (server router.ts); absent from an older server. */
      letThrough?: { dealId: number; title: string; agreed: { version: number; name?: string | null; at: string | Date; acceptedOn?: string | null; shown: Record<string, string> } | null } | null;
      lastAgreed?: { version: number; name?: string | null; at: string | Date; acceptedOn?: string | null; terms: Record<string, unknown> } | null;
      /** `shown`: each person whole as the server's display says it (server records/shown.ts). */
      parties?: Array<{ role: string; name: string; side?: string | null; shown?: RecordShown | null }>;
      /** On both sides of this building with another open deal (Improvement 7). */
      bothSides?: { dealId: number; title: string; side: string; consented: string | null; line: string } | null;
      /** `shown`: the building whole as the server's display says it (server displayLinks.ts shownOf): every fact by its label. */
      /** `buildingSf` and `said` (each fact said, by fact; display.ts saidOf): the "fix the building" form's present values. */
      property?: { address: string; city?: string | null; buildingSf?: number | null; said?: Record<string, string>; shown?: RecordShown | null } | null;
      timeline?: Array<{
        version: number; status?: string; authoredBy?: string; at: string | Date; summary?: string;
        /** What the round is called, in the chat's own words: "Your asking rent", "Their opening offer" (Bug 301). */
        name?: string;
        /** Written from his listing agreement; absent from an older server. */
        fromAgreement?: boolean;
        terms?: Record<string, unknown>; shown?: Record<string, string>;
        /** His words for a term, only when they say more than its figure ("a $50,000 deposit" beside $50,000); absent from an older server. */
        shownMore?: Record<string, string>;
        changes?: Array<{ field: string; label?: string; removed?: boolean; fromShown?: string | null; toShown?: string | null }>;
      }>;
      /** Rounds undone, kept and marked withdrawn: shown in the history only, never live; absent from an older server. */
      withdrawn?: Array<{ id: number; version: number; authoredBy?: string; at: string | Date }>;
      labels?: Record<string, string>;
      /** The terms his listing agreement brought, by name (server dealTerms.ts listingAgreementFields); absent from an older server. */
      listingAgreement?: { fields: string[] };
      /** `replaced`: kept, marked replaced by a newer one, with the day it was (absent from an older server). */
      documents?: Array<{ key: string; title: string; kind: string; at: string | Date; url: string | null; behind?: null | { version: number; what: string }; replaced?: { at: string | null } }>;
      /** The deal's own stage list (server dealStages.ts): every step, the current one, the next, the moves. */
      track?: Track | null;
      /** His status for the deal as kept, said beside the stage (server router.ts deals.get statusSaid); absent from an older server. */
      statusSaid?: string | null;
      /** The showings recorded on this deal, held or ahead, as he reads them (server dealShowings.ts); absent from an older server. */
      showings?: Array<{ id: number; held: boolean; when: string; feedback?: string; attending?: string }>;
      /** The parts of this deal the server could not read just now; each says so in its own place (dealParts.ts). */
      notRead?: string[];
      /** The open tasks put on this deal (a new task's dealId); null when they could not be read; absent from an older server. */
      tasks?: Array<{ id: number; title: string; dueAt: string | Date | null }> | null;
    };
    const not = dd.notRead ?? [];
    // parse-only: typed part names the server could not read
    const termsRead = !not.includes("terms");
    const deal = dd.deal;
    const agreed = dd.lastAgreed;
    const parties = dd.parties ?? [];
    const property = dd.property;
    const timeline = dd.timeline ?? [];
    // The people who sign in, for "Who has it". Read only when the deal says there are several.
    const people = dd.holder ? await utils.people.names.fetch().catch(() => []) : [];
    // His contacts, to pick who goes on the deal by who they are (G3.14d: never matched by a typed name). Unreadable is said in the picker.
    const contacts = await utils.retention.listContacts.fetch().then((rows) => rows as Array<{ id: number; name: string; email?: string | null; phone?: string | null }>, () => null);

    const labels = dd.labels ?? {};
    // parse-only: a camelCase key, for display
    const nameOf = (k: string) => labels[k] ?? k.replace(/([A-Z])/g, " $1").toLowerCase();
    const termRows = Object.entries(agreed?.terms ?? {})
      .filter(([, v]) => v != null && String(v).trim() !== "")
      .map(([k, v]) => ({ name: nameOf(k), right: String(v) }));
    /**
     * WHAT IS ON THE TABLE NOW, EVERY TERM, THE LATEST CHANGE MARKED.
     *
     * The panel drew only the AGREED round, so a deal still negotiating showed three round
     * headers and not one term: the owner changed the term to five years and could not see
     * it anywhere. The newest round's full terms lead; a term moved in that round says what
     * it was.
     */
    const latest = timeline[0];
    // HIS LISTING AGREEMENT IS NOT THE ASKING (the open bug #15, 10-13): its terms stand in their own block, and On the
    // table is the asking, named and dated by the newest round that is not the agreement's.
    const agreementFields = new Set(dd.listingAgreement?.fields ?? []);
    const asked = timeline.find((t) => !t.fromAgreement) ?? latest;
    // A round by its number, named as the chat names it (Bug 301): the agreed round read "round 2" when it was a company's first offer.
    const roundName = (version: number) => timeline.find((t) => t.version === version)?.name ?? null;
    const agreedName = agreed ? agreed.name ?? roundName(agreed.version) : null;
    const moved = new Map((latest?.changes ?? []).map((c) => [c.field, c] as const));
    // A DEAL THAT IS CLOSED OR LOST HAS NOTHING ON THE TABLE (the test lane's Flow 2, 10-14: a leased listing read "Nothing
    // agreed yet" with its asking "On the table"): its last round is said as the last one proposed, and where it ended.
    const over = isEndedStage(deal.stage);
    const tableRows = latest
      ? [
          // Named as the chat names it (Bug 301: a listing's asking read "Round 1 · your offer", a company's first offer "Round 2").
          { name: over ? "Last proposed" : "On the table", meta: `${asked.name ?? (asked.authoredBy === "them" ? "Their offer" : "Your offer")} · ${when(asked.at)}`, right: agreed?.version === latest.version ? "agreed" : "proposed" },
          ...Object.entries(latest.shown ?? {}).filter(([k]) => !agreementFields.has(k)).map(([k, v]) => {
            const c = moved.get(k);
            // The figure once (the screen pass, 10-12, #3 to #4); his words under it only when they say more than it.
            const more = latest.shownMore?.[k];
            const meta = [c ? (c.fromShown ? `changed, was ${c.fromShown}` : "new this round") : "", more ? `as said: ${more}` : ""].filter(Boolean).join(" · ");
            return { name: nameOf(k), meta: meta || undefined, right: String(v) };
          }),
          // His listing agreement's own terms, as the agreement's.
          ...(agreementFields.size ? [
            { name: "Listing agreement", meta: when(timeline.find((t) => t.fromAgreement)?.at ?? latest.at) },
            ...Array.from(agreementFields).filter((k) => latest.shown?.[k]).map((k) => ({ name: nameOf(k), right: String(latest.shown![k]) })),
          ] : []),
        ]
      : [];
    // The letters: the newest one on this deal, and whether it is behind the terms above.
    const docs = dd.documents ?? [];
    const letter = docs.find((d) => d.kind === "loi");
    // The deal's own paper, by its stored kind (shared/dealWords.ts dealPaper): a purchase offer on a sale, the LOI on a lease.
    const paper = dealPaper(deal.kind);
    // A draft of the paper is on the table when no letter exists, the documents were read, and the terms are enough.
    // With the documents unreadable it cannot be said that no letter exists, so drafting one is not offered.
    // parse-only: typed part names the server could not read
    const draftDue = !letter && !not.includes("documents") && !!latest && hasLetterTerms(latest.shown as Record<string, unknown> | undefined);
    // Offered only when a form of the kind this deal needs is on file (dealParts.ts draftOffer).
    const draft = draftOffer((dd as { paperForm?: { onFile: boolean | null } | null }).paperForm, paper.name);
    const earlierLetters = docs.filter((d) => d.kind === "loi").length - (letter ? 1 : 0);
    // Every one (bug 5): it stopped at five with no word of more. The deal's documents are already read in full.
    const otherDocs = docs.filter((d) => d.kind !== "loi");

    // After a write: the list re-reads, the panel re-reads. The toast says what moved.
    // A write that also withdrew a message waiting for his yes says so (Improvement 107), as the stage change does.
    const after = async (said: string, r?: unknown) => {
      toast.success([said, ...((r as { also?: string[] } | null | undefined)?.also ?? [])].join(" "));
      await utils.deals.list.invalidate();
      await show(deal.id);
    };

    onOpenPanel({
      title: deal.title,
      subtitle: dealUnderName(deal.kind, deal.side, deal.stage, dd.track?.current?.label),
      // What "it" means while this is open (Improvement 4).
      about: { type: "deal", id: deal.id, label: deal.title },
      kind: "list",
      rows: [
        // Its space leased or taken off the market, first (the owner 10-24), as the board says it.
        ...((dd as { spaceGone?: string | null }).spaceGone ? [{ name: `Flag: ${(dd as { spaceGone?: string | null }).spaceGone}` }] : []),
        // His status for the deal, beside the stage, as kept.
        ...(dd.statusSaid ? [{ name: `Status: ${dd.statusSaid}` }] : []),
        // Its own stage list, in order: where it is, what is next, and why each move was made (hover a stage).
        ...trackRows(dd.track),
        // Both sides of one building: said first, with whether consent is recorded (Improvement 7).
        ...(dd.bothSides ? [{
          name: dd.bothSides.consented ? "Both sides, consented" : "Both sides: consent not recorded",
          meta: dd.bothSides.consented
            ? `You also represent the ${dd.bothSides.side} on ${dd.bothSides.title}. Consent recorded ${dd.bothSides.consented}.`
            : `You also represent the ${dd.bothSides.side} on ${dd.bothSides.title}, the same building. Nothing on either deal is emailed until both parties' written consent is recorded.`,
          right: "dual agency",
        }] : []),
        ...partRow(not, "bothSides"),
        ...(dd.holder ? [{ name: dd.holder.who, meta: "Has this deal", right: "Who has it" }] : []),
        ...partRow(not, "holder"),
        // A listing: what the owner has handed over and what is still missing (New feature 68).
        ...(dd.intake ? [
          // A list the signing closed reads as closed, its items never in, as the chat says it (the test lane's Flow 2, 10-15).
          { name: "From the owner", meta: dd.intake.line, right: dd.intake.closedBy ? "closed" : `${dd.intake.items.filter((x) => x.have).length} of ${dd.intake.items.length}` },
          ...dd.intake.items.map((x) => ({ name: x.name, meta: [x.fileName, x.note].filter(Boolean).join(" · ") || undefined, right: x.have ? `in${x.on ? ` ${when(`${x.on}T12:00:00`)}` : ""}` : dd.intake?.closedBy ? "never in" : "missing" })),
        ] : []),
        ...partRow(not, "intake"),
        ...partRow(not, "building"),
        // A lease listing's available-from day (#3740).
        ...(dd.available ? [{ name: "Available from", meta: dd.available, right: "Listing" }] : []),
        ...(dd.agreement ? [{ name: "Listing agreement", meta: dd.agreement, right: "Listing" }] : []),
        ...(dd.specs ? [{ name: "Specs", meta: dd.specs, right: "Listing" }] : []),
        // The building, then its whole, every fact by its label as the server's display says it (the owner's order, 10-20).
        ...(property ? [{ name: property.address, meta: property.city ?? undefined, right: "Property" }, ...wholeRows(property.shown)] : []),
        // Each person's side, from where the firm sits: "your client" or "the other side".
        // Each person whole, every fact by its label as the server's display says it (the owner's order, 10-20).
        ...parties.map((p) => {
          // A party that is a company says so, with its people (L146): never shown as a person.
          const of = (p as { companyOf?: string[] | null }).companyOf;
          return { name: p.name, meta: [of ? (of.length ? `The company of ${of.join(", ")}` : "A company") : null, p.side ? p.side.charAt(0).toUpperCase() + p.side.slice(1) : null, wholeLine(p.shown)].filter(Boolean).join(" · ") || undefined, right: partyRoleLabel(p.role, deal.kind) };
        }),
        // Each showing on this deal: when (or that its day is not known), what they said, held or ahead (R11).
        ...(dd.showings ?? []).map((sh) => ({ name: "Showing", meta: [sh.when, sh.attending, sh.feedback].filter(Boolean).join(" · "), right: sh.held ? "held" : "ahead" })),
        // The open tasks on this deal, each with its day (a new task's dealId).
        ...(dd.tasks === null ? [{ name: "Tasks", meta: "The tasks on this deal could not be read just now." }] : (dd.tasks ?? []).map((t) => ({ name: t.title, meta: t.dueAt ? `Due ${when(t.dueAt)}` : "No day set", right: "Task" }))),
        // What was last AGREED, never the latest round. After four or five rounds the
        // question is what was last agreed, and a counter nobody accepted is the latest
        // thing that happened while being precisely not the answer.
        ...partRow(not, "people"),
        // The terms unreadable: said once here, and never "Nothing agreed yet" or a round list that is only empty because its read failed.
        ...partRow(not, "terms"),
        ...tableRows,
        // THE DATE IS THE DAY THE ROUND WAS ENTERED, AND THE LINE SAYS SO (Bug 433). It read "Both sides accepted
        // ... on Oct 6" for an agreement effective in May that was typed in on October 6, and the realtor took
        // it for the acceptance date. A round carries no date of the deal: only when it was recorded here.
        ...(!termsRead ? [] : agreed && agreed.version === latest?.version
          ? [{ name: "Agreed", meta: `${agreedName ?? `Round ${agreed.version}`}. ${acceptedDay(agreed.acceptedOn) ? `Accepted ${acceptedDay(agreed.acceptedOn)} (entered ${when(agreed.at)})` : `Entered as agreed on ${when(agreed.at)}`}.` }]
          : agreed
            ? [{ name: "Last agreed", meta: `${agreedName ?? `Round ${agreed.version}`} · ${acceptedDay(agreed.acceptedOn) ? `accepted ${acceptedDay(agreed.acceptedOn)} (entered ${when(agreed.at)})` : `entered as agreed on ${when(agreed.at)}`}`, right: "agreed" }, ...termRows]
            // A LISTING LET THROUGH A COMPANY'S DEAL: that deal's agreed round, named, its terms under it (the test lane's Flow 2, 10-15).
            : dd.letThrough?.agreed
              ? [{ name: "Agreed", meta: `On ${dd.letThrough.title}: ${dd.letThrough.agreed.name ?? `Round ${dd.letThrough.agreed.version}`}. ${acceptedDay(dd.letThrough.agreed.acceptedOn) ? `Accepted ${acceptedDay(dd.letThrough.agreed.acceptedOn)} (entered ${when(dd.letThrough.agreed.at)})` : `Entered as agreed on ${when(dd.letThrough.agreed.at)}`}.`, right: "agreed" },
                ...Object.entries(dd.letThrough.agreed.shown).map(([k, v]) => ({ name: nameOf(k), right: String(v) }))]
            : over
              ? [{ name: stageLabel(deal.kind, deal.stage), meta: latest ? "No round on this deal is marked agreed." : "No terms are recorded on this deal." }]
              : [{ name: "Nothing agreed yet", meta: latest ? "What is on the table is a proposal until one side accepts it." : "No terms recorded. Say them in the conversation and they land here." }]),
        ...(letter
          ? [{
              name: letter.title,
              meta: letter.behind
                // parse-only: first letter's case
                ? `Out of date: drafted ${when(letter.at)}; since then ${letter.behind.what || (roundName(letter.behind.version)?.replace(/^./, (c) => c.toLowerCase()) ?? `round ${letter.behind.version}`)}${earlierLetters ? ` · ${earlierLetters} earlier draft${earlierLetters === 1 ? "" : "s"}` : ""}`
                // parse-only: typed part names the server could not read
                : letter.behind === undefined && (!termsRead || not.includes("people"))
                  // Whether it is behind is read from the rounds and the people: unreadable, it is not said either way.
                  ? `Drafted ${when(letter.at)}; whether it carries the latest terms could not be read just now`
                : `Drafted ${when(letter.at)}, carries the latest terms${earlierLetters ? ` · ${earlierLetters} earlier draft${earlierLetters === 1 ? "" : "s"}` : ""}`,
              right: letter.behind ? "out of date" : paper.tag,
            }]
          : []),
        // In the place of the offer to draft: why it is not offered (no form of that kind on file, or his forms unread).
        ...(draftDue && !draft.offer ? [draft.row] : []),
        // A replaced one is kept and says so, with the day it was replaced (the test lane, 10-15); newest first as read.
        ...otherDocs.map((d) => ({ name: d.title, meta: [`${word(d.kind)} · ${when(d.at)}`, d.replaced ? `Replaced${when(d.replaced.at) ? ` ${when(d.replaced.at)}` : ""} by a newer one` : ""].filter(Boolean).join(" · "), right: d.replaced ? "replaced" : "document" })),
        ...partRow(not, "documents"),
        // Every round, newest first, with what moved in it. All of them (bug 5): it stopped at eight with no word of more.
        // A round undone is kept and said as withdrawn, in its place by number (the owner's rule 5, 10-15).
        ...[
          ...timeline.map((v) => ({ version: v.version, row: {
            name: v.name ?? `Round ${v.version}${v.authoredBy ? ` · ${v.authoredBy === "us" ? "your offer" : "their offer"}` : ""}`,
            meta: [when(v.at), (v.changes ?? []).map((c) => `${(c.label || nameOf(c.field)).toLowerCase()} ${c.removed ? "dropped" : c.toShown ?? ""}`.trim()).join(", ")].filter(Boolean).join(" · "),
            // His listing agreement is no offer: nothing is said at its right (the open bug #15).
            right: v.fromAgreement ? undefined : roundSaid(v.status, v.authoredBy),
          } })),
          ...(dd.withdrawn ?? []).map((w) => ({ version: w.version, row: {
            name: `Round ${w.version}${w.authoredBy ? ` · ${w.authoredBy === "us" ? "your offer" : "their offer"}` : ""}`,
            meta: `${when(w.at)} · undone, no longer on the deal`,
            right: roundSaid("withdrawn", w.authoredBy),
          } })),
        ].sort((a, b) => b.version - a.version).map((x) => x.row),
        // His notes as kept. The listing's days and specs are their own columns now, shown in their own rows (g12).
        ...(deal.notes ? [{ name: "Notes", meta: deal.notes }] : []),
      ],
      body: `Quiet ${quiet(deal.updatedAt).toLowerCase()}.`,
      // THE LETTER IN ONE TAP (the plan 11-02, step 10: "Show the letter? Yes" asked the chat again, which fetched it again): its own
      // address, opened as it is. With no address on file it is asked for in the chat, as before.
      ...(letter?.url ? { links: [{ label: `Open the ${paper.tag}`, url: letter.url, primary: true, icon: "open" as const }] } : {}),
      controls: [
        // The letter first: behind its terms, it is the one thing to do.
        ...(letter?.behind
          // The deal by its #id, so the letter goes on this deal and no other; which form is Claude's
          // to pass, and it is asked in the turn when none is named (the realtor's run, 10-05).
          ? [{ kind: "button" as const, label: `Update the ${paper.name} with these terms?`, onClick: () => onAsk(`Redraft the ${paper.name} for ${deal.title} (deal #${deal.id})`) }]
          : draftDue && draft.offer
            ? [{ kind: "button" as const, label: `Draft the ${paper.name} with these terms?`, onClick: () => onAsk(`Draft the ${paper.name} for ${deal.title} (deal #${deal.id})`) }]
            : []),
        ...(letter && !letter.url ? [{ kind: "button" as const, label: `Show the ${paper.tag}?`, onClick: () => onAsk(`Show me the ${paper.name} for ${deal.title}`) }] : []),
        // Give it to someone else on the account (New feature 83): only when more than one person signs in.
        ...(dd.holder && people.length > 1
          ? [{
              kind: "select" as const, label: "Who has it", value: String(dd.holder.userId ?? ""),
              options: [
                ...(dd.holder.userId == null ? [{ value: "", label: dd.holder.who }] : []),
                ...people.map((p) => ({ value: String(p.userId), label: p.you ? `${p.name} (you)` : p.name })),
              ],
              onChange: async (v: string) => {
                if (!v) return;
                const r = await assign.mutateAsync({ id: deal.id, userId: Number(v) });
                if (!r.ok) throw new Error(r.why);
                await after(`${r.who} has ${deal.title} now.`);
              },
            }]
          : []),
        // Move it on its own list, back or forward: kept as his move.
        ...(dd.track ? [{
          kind: "select" as const, label: `Step in the ${dd.track.label}`, value: dd.track.current?.key ?? "",
          options: [
            ...(dd.track.current ? [] : [{ value: "", label: "Not set yet" }]),
            ...dd.track.steps.map((st) => ({ value: st.key, label: st.label })),
          ],
          onChange: async (stage: string) => {
            if (!stage) return;
            const r = await setTrackStage.mutateAsync({ id: deal.id, stage });
            await after(r.same ? `Already at ${r.stage}.` : `Moved to ${r.stage}.${r.next ? ` Next is ${r.next}.` : ""}`);
          },
        }] : []),
        {
          kind: "select", label: "Stage", value: stageNow(deal.kind, deal.stage),
          options: (STAGES[deal.kind] ?? [deal.stage]).map((st) => ({ value: st, label: stageLabel(deal.kind, st) })),
          // On a listing a signing does more than move the stage (the other deals, the vacancy, the held messages): the page says it too.
          onChange: async (stage) => { const r = await setStage.mutateAsync({ id: deal.id, stage }); await after([`Moved to ${stageLabel(deal.kind, stage)}.`, ...((r as { also?: string[] }).also ?? [])].join(" ")); },
        },
        {
          kind: "text", label: "Rename", value: deal.title, placeholder: "The new name", submit: "Rename",
          onSubmit: async (title) => { const r = await update.mutateAsync({ id: deal.id, title }); await after(`Renamed to ${title}.`, r); },
        },
        {
          kind: "select", label: "Type of deal", value: deal.kind,
          options: KINDS.map((k) => ({ value: k, label: KIND[k] ?? word(k) })),
          onChange: async (kind) => { const r = await update.mutateAsync({ id: deal.id, kind: kind as (typeof KINDS)[number] }); await after(`Now ${KIND[kind] ?? word(kind)}.`, r); },
        },
        {
          kind: "fields", label: property ? "Correct the building" : "Add the building",
          fields: [
            { name: "address", placeholder: property ? `Address, now ${property.address}` : "Street address" },
            { name: "suite", placeholder: "Suite" },
            { name: "city", placeholder: property?.city ? `City, now ${property.city}` : "City" },
            { name: "sf", placeholder: property?.buildingSf != null && property.said?.buildingSf ? `Square feet, now ${property.said.buildingSf}` : "Square feet" },
          ],
          submit: "Save",
          onSubmit: async (v) => {
            const sf = v.sf?.split(",").join("").trim();
            const r = await fixProperty.mutateAsync({
              id: deal.id, address: v.address?.trim() || undefined, suite: v.suite?.trim() || undefined,
              city: v.city?.trim() || undefined, buildingSf: sf ? Number(sf) : undefined,
            });
            await after(r.sharedWith.length ? `Fixed. Also on this building: ${r.sharedWith.join(", ")}.` : "Building fixed.", r);
          },
        },
        {
          kind: "fields", label: "Add a person",
          fields: [
            { name: "who", placeholder: contacts ? "Who" : "Your contacts could not be read just now: someone new only", value: "new",
              options: [{ value: "new", label: "Someone new" }, ...(contacts ?? []).map((c) => ({ value: String(c.id), label: [c.name, c.email ?? c.phone].filter(Boolean).join(" · ") }))] },
            { name: "name", placeholder: "Someone new: their name" },
            { name: "role", placeholder: "Role", value: CLIENT_ROLE[deal.kind] ?? "", options: ROLES.map((r) => ({ value: r, label: word(r) })) },
            // Whether this person is the main one in the role, as he says it; not said stays not set (Rule 4, BUILD-1031).
            { name: "primary", placeholder: "The main one in this role?", value: "", options: [{ value: "", label: "Main one in the role: not said" }, { value: "yes", label: "The main one in this role" }, { value: "no", label: "Not the main one" }] },
            { name: "email", placeholder: "Someone new: email, optional" },
            { name: "phone", placeholder: "Someone new: phone, optional" },
          ],
          submit: "Add",
          onSubmit: async (v) => {
            const picked = v.who && v.who !== "new" ? (contacts ?? []).find((c) => String(c.id) === v.who) : undefined;
            const name = picked ? picked.name : v.name?.trim();
            if (!name) throw new Error("Pick someone from your contacts, or type a new person's name.");
            if (!v.role) throw new Error(`Pick ${namePossessive(name)} role on this deal.`);
            const primary = v.primary === "yes" ? { isPrimary: true } : v.primary === "no" ? { isPrimary: false } : {};
            const r = await addParty.mutateAsync(picked
              ? { dealId: deal.id, role: v.role as never, contactId: picked.id, ...primary }
              : { dealId: deal.id, role: v.role as never, person: { name, email: v.email?.trim() || undefined, phone: v.phone?.trim() || undefined }, ...primary });
            await after(`${name} is on it as the ${word(v.role).toLowerCase()}.`, r);
          },
        },
        {
          kind: "text", label: "Add a note", placeholder: "What to remember about this one", submit: "Add note", multiline: true,
          onSubmit: async (note) => { await update.mutateAsync({ id: deal.id, notes: [deal.notes, note].filter(Boolean).join("\n") }); await after("Noted"); },
        },
        // HIS LISTING ON HIS WEBSITE (website item 1): his press is his yes; the asking shows only on its own switch.
        ...((deal.kind === "listing_lease" || deal.kind === "listing_sale") && !over ? (() => {
          const onSite = !!(dd.deal as { onSiteAt?: unknown }).onSiteAt, rent = !!(dd.deal as { showRentOnSite?: boolean }).showRentOnSite;
          const press = async (input: { on?: boolean; showRent?: boolean }) => {
            const r = await site.mutateAsync({ id: deal.id, ...input }).catch((e: unknown) => { toast.error((e as Error).message); return null; });
            if (r) { toast.success(r.said); await show(deal.id); }
          };
          return [
            onSite
              ? { kind: "button" as const, label: "Take off my website", onClick: () => press({ on: false }) }
              : { kind: "button" as const, label: "Put on my website", confirm: "A public page with this space's facts. The rent stays hidden (Contact for rate) unless you show it.", onClick: () => press({ on: true }) },
            ...(onSite ? [{ kind: "button" as const, label: rent ? "Hide the rent on its page" : "Show the rent on its page", ...(rent ? {} : { confirm: "The asking rent shows on the public page." }), onClick: () => press({ showRent: !rent }) }] : []),
          ];
        })() : []),
        {
          kind: "button", label: "Archive", danger: true, confirm: "Out of the book, nothing deleted. Say \"bring back\" later.",
          onClick: async () => {
            const r = await archive.mutateAsync({ id: deal.id });
            // A listing's signing archived gives the suite back: the page says what else that did.
            toast.success([`${deal.title} is out of the book.`, ...((r as { also?: string[] }).also ?? [])].join(" "));
            await utils.deals.list.invalidate();
            onOpenPanel(null);
          },
        },
      ],
      ask: [
        ...(dd.intake && dd.intake.items.some((x) => !x.have) ? [`Ask the owner of ${deal.title} for what is still missing`] : []),
        `Where does ${deal.title} stand?`,
        `Record the terms on ${deal.title}`,
        // The same offer as the button above, so the same rule: not offered with no form of that kind on file
        // (seen in the picture of the fix, 10-10: the button was gone and this chip still offered the draft).
        ...(draft.offer ? [`Draft the ${paper.name} for ${deal.title}`] : []),
      ],
      onAsk,
    });
  };

  return { show };
}
