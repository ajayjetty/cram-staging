/**
 * THE DEAL DESCRIPTIONS' DOORS (deals rebuilt on the descriptions, 10-18): a deal row (a listing's contract or another
 * deal's), a round of terms, and who is on a deal, each the general tools' kind with its own ops (dealOps.ts) and views
 * (dealViews.ts) declared on it. query_records lists and filters them by their contracts' typed search forms and runs their
 * views; query_records counts them from their contracts' facts; change_record makes, changes and acts on them by their ops.
 * Nothing here routes to a hand-built tool.
 */
import { sql } from "drizzle-orm";
import { and, desc, eq } from "drizzle-orm";
import { deals, deliverables } from "../../../../drizzle/schema";
import type { DoorOverlay } from "../../../records/doors";
import { turnActedOnDeal } from "../lastList";
import { LISTING } from "./listing";
import { DEAL, dealOpenSql, type DealColumns } from "./deal";
import { DEAL_PARTY } from "./dealParty";
import { TERMS_ROUND } from "./termsRound";
import { LISTING_KINDS, roundParty } from "./vocabularies";
import { DEAL_OPS, PARTY_OPS, ROUND_OPS, kindHeldNote } from "./dealOps";
import { DEAL_VIEWS } from "./dealViews";
import { CLIENT_BOOK_VIEWS } from "./clientBook";
import { fromFileHeldNote } from "./dealCounter";
import { DEAL_SHOWING_OPS } from "./dealShowingOps";
import { db, dealRec, roundsOf } from "./dealWrites";

/** The documents made from a deal (newest first): a change to the deal leaves them stating the old values. */
async function madeFrom(businessId: number, dealId: number) {
  const rows = await (await db()).select({ title: deliverables.title, at: deliverables.createdAt }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.dealId, dealId))).orderBy(desc(deliverables.createdAt));
  return rows.map((r) => ({ title: r.title, at: r.at ?? null }));
}

/** The kinds of paper a deal can have on file (documentKinds.ts), by the id the model is shown. */
export const DEAL_DOOR: DoorOverlay = {
  kind: "deal", entities: [LISTING.name, DEAL.name],
  contractOf: (row) => ((LISTING_KINDS as readonly string[]).indexOf(String(row.fields.kind)) >= 0 ? LISTING.name : DEAL.name),
  label: "deal", plural: "deals",
  synonyms: ["listing", "engagement", "file", "pipeline"],
  display: ["title"],
  ops: { ...DEAL_OPS, ...DEAL_SHOWING_OPS },
  views: DEAL_VIEWS,
  // Closed, lost and archived deals are listed only when asked for (includeClosed, or a filter on their stage or outcome).
  // Every deal that is not open, by the deal record's one definition (entities/deal.ts dealOpenSql; item 2.8 section 10): won, lost,
  // ended (the stage as it is, stageNow), archived (its mark, or "withdrawn" before 0119) or deleted.
  hiddenUnlessAsked: { hide: [{ where: (col) => sql`not ${dealOpenSql(col as DealColumns)}` }], unless: ["stage", "outcome", "closedWithinDays", "archivedAt"], said: "won, lost, ended or archived" },
  heldNote: async (businessId, row, op, patch) => (op === "set_kind" ? kindHeldNote(businessId, row, op, patch) : null),
  invalidates: async (businessId, row, op) => (["update", "set_kind"].indexOf(op) >= 0 ? madeFrom(businessId, row.id) : []),
  // A change to a deal by this door is the turn's work on that deal (lastList.ts turnActedOnDeal).
  worked: (businessId, row, how) => turnActedOnDeal(businessId, row.id, how === "changed"),
  // A deal made or changed opens on the right with its fields and its papers (the owner, 10-21).
  opens: (row) => (row.id > 0 ? { deal: row.id } : null),
  // ITS CLIENT BESIDE IT IN A PRINTED LIST (plan 11-03, reg-display): the deal's client by the one rule of a deal's client (deals.ts
  // clientRecordOf, which documentRecords.ts clientOfDeal reads), the company when there is one; a deal with none has none beside it.
  beside: {
    label: "client",
    of: async (businessId, ids) => {
      const { getDeal, clientRecordOf } = await import("../deals");
      const out = new Map<number, string>();
      for (const id of ids) {
        const d = await getDeal(businessId, id);
        const client = d ? await clientRecordOf(businessId, d as never) : null;
        if (client?.name) out.set(id, client.name);
      }
      return out;
    },
  },
  storeKinds: [LISTING.changeKind, DEAL.changeKind],
};

export const TERMS_ROUND_DOOR: DoorOverlay = {
  entities: [TERMS_ROUND.name], was: ["terms_round"],
  label: "round of terms", plural: "rounds of terms",
  synonyms: ["counter", "offer", "proposal", "the terms"],
  display: ["version"],
  withhold: { update: "a round is recorded by save_round or op settle; a term recorded wrong on the latest round is fixed by op correct, whose round it is by op set_side" },
  ops: ROUND_OPS,
  // A round read from a file: each term beside the file's words, and the check, said before his yes.
  heldNote: async (businessId, _row, op, patch) => (op === "from_file" ? fromFileHeldNote(businessId, patch) : null),
  // A deal's #id passed for one of its rounds: said, with the deal's rounds and their own ids.
  notFound: async (businessId, id) => {
    const d = await dealRec(businessId, id);
    if (!d) return null;
    const rounds = (await roundsOf(businessId, id)).reverse();
    return `[For you, not the owner: #${id} is his deal ${d.title}, not a round of terms. ${rounds.length ? `Its rounds, newest first, each by its own id: ${rounds.map((r) => `#${r.id} (round ${String(r.facts.version)}, ${r.facts.authoredBy === "them" ? "theirs" : "ours"}, ${roundParty(d.kind, String(r.facts.authoredBy ?? "")) ?? "party not on file"}, ${String(r.facts.status)})`).join("; ")}. Pass the round's id as targetId.` : "It has no round of terms yet."}]`;
  },
  invalidates: async (businessId, row, op) => (op === "correct" ? madeFrom(businessId, Number(row.fields.dealId)) : []),
  worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
  // A round recorded opens its deal on the right, the new round's terms on it.
  opens: (row) => { const id = Number(row.fields.dealId); return Number.isInteger(id) && id > 0 ? { deal: id } : null; },
  storeKinds: [TERMS_ROUND.changeKind],
};

export const DEAL_PARTY_DOOR: DoorOverlay = {
  entities: [DEAL_PARTY.name], was: ["party"],
  synonyms: ["landlord", "tenant", "buyer", "seller", "co-broker", "the other side"],
  display: ["role"],
  ops: PARTY_OPS,
  // A PERSON ON A DEAL IS PRINTED BY THEIR NAME (R1 P1 4, the owner 11-04: "tenant · Oct 23" with no name): their contact's name, by
  // contactId, leads the line; the role is said after it.
  beside: {
    label: "person", asName: true,
    of: async (businessId, ids) => {
      const { rowsOf } = await import("../../../entities/store");
      const { CONTACT } = await import("../../../entities/horizontal/contact");
      const { dealParties, customers } = await import("../../../../drizzle/schema");
      const { inArray } = await import("drizzle-orm");
      const parties = await rowsOf<{ id: number; contactId: number | null }>(DEAL_PARTY as never, businessId, {}, { where: [inArray(dealParties.id, ids)] });
      const contactIds = Array.from(new Set(parties.map((p) => p.contactId).filter((x): x is number => x != null)));
      const people = contactIds.length ? await rowsOf<{ id: number; name: string | null }>(CONTACT as never, businessId, {}, { where: [inArray(customers.id, contactIds)] }) : [];
      const nameOf = new Map(people.map((c) => [c.id, String(c.name ?? "").trim()] as const));
      const out = new Map<number, string>();
      for (const p of parties) { const n = p.contactId != null ? nameOf.get(p.contactId) : undefined; if (n) out.set(p.id, n); }
      return out;
    },
    // ITS DEAL AND THEIR PHONE (R1 round 3 item 2, the owner 11-04: "<a co-broker> · co broker · Nov 4" four times, no deal): one row per
    // person per deal, the deal by its own title, the phone as their contact keeps it.
    more: async (businessId, ids) => {
      const { rowsOf } = await import("../../../entities/store");
      const { CONTACT } = await import("../../../entities/horizontal/contact");
      const { dealParties, customers, deals } = await import("../../../../drizzle/schema");
      const { inArray } = await import("drizzle-orm");
      const parties = await rowsOf<{ id: number; contactId: number | null; dealId: number }>(DEAL_PARTY as never, businessId, {}, { where: [inArray(dealParties.id, ids)] });
      const dealIds = Array.from(new Set(parties.map((p) => p.dealId)));
      const contactIds = Array.from(new Set(parties.map((p) => p.contactId).filter((x): x is number => x != null)));
      const dealRows = dealIds.length ? await rowsOf<{ id: number; title: string | null }>(DEAL as never, businessId, {}, { where: [inArray(deals.id, dealIds)] }) : [];
      const people = contactIds.length ? await rowsOf<{ id: number; phone: string | null }>(CONTACT as never, businessId, {}, { where: [inArray(customers.id, contactIds)] }) : [];
      const titleOf = new Map(dealRows.map((d) => [d.id, String(d.title ?? "").trim()] as const));
      const phoneOf = new Map(people.map((c) => [c.id, String(c.phone ?? "").trim()] as const));
      const out = new Map<number, string>();
      for (const p of parties) {
        const t = titleOf.get(p.dealId), ph = p.contactId != null ? phoneOf.get(p.contactId) : undefined;
        const s = [t ? `deal: ${t}` : "", ph ? `phone: ${ph}` : ""].filter(Boolean).join(" · ");
        if (s) out.set(p.id, s);
      }
      return out;
    },
  },
  // ONE HOLDER COUNTED ONCE (roles-1027): a company's person on its deal as its contact (forContactId) holds no role of their own, so a
  // count leaves them out unless a condition on forContactId asks for them; every list shows them, and how many a count left out is said.
  hiddenUnlessAsked: { hide: [{ fact: "forContactId", set: true }], unless: ["forContactId"], said: "on the deal as their company's contact (the company holds the role)", countsOnly: true },
  // The people on the book, one row per person (clientBook.ts; was list_clients).
  views: CLIENT_BOOK_VIEWS,
  worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
  // A person put on a deal opens that deal on the right.
  opens: (row) => { const id = Number(row.fields.dealId); return Number.isInteger(id) && id > 0 ? { deal: id } : null; },
};
