/**
 * THE PEOPLE ON THE BOOK, ONE ROW PER PERSON (rebuilt on the descriptions, 10-18; was list_clients): the deal list is one row
 * per deal, and "which clients have more than one deal going", "who have I not spoken to in a while" and "the number for the
 * tenant on Veterans" are a person's. A view of who is on deals (query_records kind deal_party view clients): each person on
 * an open deal with their deals under them and when they were last spoken to (the newest of a round on one of their deals
 * and a message to them). It only reads.
 */

import { z } from "zod";
import { inList } from "../../../inList";
import { customers, dealParties, deals } from "../../../../drizzle/schema";
import { rowsOf } from "../../../entities/store";
import { CONTACT } from "../../../entities/horizontal/contact";
import { DEAL_PARTY } from "./dealParty";
import type { ViewSpec } from "../../../records/types";
import type { ListCard } from "../../../../shared/cards";
import { agentTypeFor } from "../../../../shared/workOwners";
import { forClaude } from "../../../whichOne";
import { handOffCard } from "../cardText";
import { contactByDealRead, dealRowsOf, listDeals, listProperties } from "../deals";
import { lastSpokenRoundMs, versionsByDeal } from "../dealTerms";
import { couldNotRead, notReadWords } from "../notRead";
import { PARTY_ROLES } from "./vocabularies";
import { dealInBook, dealOpen } from "./deal";

const kindWord = (k: string) => k.split("_").join(" ");
const daysAgo = (ms: number | null, now = Date.now()) => (ms === null ? null : Math.max(0, Math.floor((now - ms) / 86_400_000)));
const agoWord = (d: number | null) => (d === null ? "never" : d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`);
// Open by the deal record's one definition (entities/deal.ts dealOpen; item 2.8 section 10).
const OPEN = (d: Parameters<typeof dealOpen>[0]) => dealOpen(d);
const MESSAGES_NOT_READ = "The messages to each person could not be read just now, so \"last spoken to\" here counts only the rounds on their deals.";

async function clientsOfBook(businessId: number) {
  // Who is on each deal through the party contract (none taken off), the deals through the deals' contracts (archived ones
  // out), the people through the contact's; joined here, in the order they were put on.
  const parties = (await rowsOf<typeof dealParties.$inferSelect>(DEAL_PARTY, businessId)).sort((a, b) => a.id - b.id);
  const dealIds = Array.from(new Set(parties.map((p) => p.dealId)));
  const onDeals = dealIds.length ? new Map((await dealRowsOf(businessId, {}, [inList(deals.id, dealIds)])).filter((d) => dealInBook(d)).map((d) => [d.id, d])) : new Map<number, never>();
  const kept = parties.filter((p) => onDeals.has(p.dealId));
  const contactIds = Array.from(new Set(kept.map((p) => p.contactId)));
  const people = contactIds.length ? new Map((await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inList(customers.id, contactIds)] })).map((c) => [c.id, c])) : new Map<number, never>();
  const links = kept.map((p) => {
    const d = onDeals.get(p.dealId)!;
    const c = people.get(p.contactId);
    return { contactId: p.contactId, role: p.role, dealId: d.id, title: d.title, stage: d.stage, kind: d.kind, outcome: d.outcome ?? null, archivedAt: d.archivedAt ?? null, deletedAt: d.deletedAt ?? null, name: c?.name ?? null, email: c?.email ?? null, phone: c?.phone ?? null, updatedAt: d.updatedAt };
  });
  if (!links.length) return { people: [], messagesRead: true };
  const [rounds, contactWas, properties] = await Promise.all([
    versionsByDeal(businessId),
    contactByDealRead(businessId),
    listProperties(businessId),
  ]);
  const contact = contactWas.by;
  const props = new Map(properties.map((p) => [p.id, p.address] as const));
  const dealsAll = await listDeals(businessId);
  const propertyOf = new Map(dealsAll.map((d) => [d.id, d.propertyId ? props.get(d.propertyId) ?? null : null] as const));
  const byContact = new Map<number, {
    id: number; name: string; email: string | null; phone: string | null;
    deals: Array<{ id: number; title: string; stage: string; kind: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; role: string; address: string | null; lastMs: number | null }>;
  }>();
  for (const l of links) {
    const row = byContact.get(l.contactId) ?? { id: l.contactId, name: l.name ?? "unnamed", email: l.email ?? null, phone: l.phone ?? null, deals: [] };
    const versions = rounds.get(l.dealId) ?? [];
    // LAST SPOKEN TO IS A ROUND SOMEBODY PUT OR A MESSAGE (the test lane's night questions on stable-38, 10-12, #43): the
    // deal's last change stood in when there was neither ("last spoken to 6 days ago" of a deal the list called nobody
    // spoken to), and a listing's own asking counted as speaking. Neither, and it is never.
    const lastRound = lastSpokenRoundMs(versions as never);
    const lastMessage = contact.get(l.dealId)?.lastMessageMs ?? null;
    const lastMs = Math.max(lastRound ?? 0, lastMessage ?? 0) || null;
    row.deals.push({ id: l.dealId, title: l.title, stage: l.stage, kind: l.kind, outcome: l.outcome, archivedAt: l.archivedAt, deletedAt: l.deletedAt, role: l.role, address: propertyOf.get(l.dealId) ?? null, lastMs });
    byContact.set(l.contactId, row);
  }
  return { people: Array.from(byContact.values()), messagesRead: contactWas.contactRead };
}

async function clients(businessId: number, args: { minDeals?: number; quietForDays?: number; role?: string; dealIds?: number[] }): Promise<{ text: string }> {
  const minDeals = args.minDeals ?? null;
  const quietForDays = args.quietForDays ?? null;
  const role = args.role ?? null;
  // Only these deals, by #id (item 2.8: resolve_entity finds a deal he names; no word of a title or address is read here).
  const only = args.dealIds?.length ? new Set(args.dealIds) : null;
  const { people, messagesRead } = await clientsOfBook(businessId);
  // "Not spoken to for N days" is not answered from the rounds alone.
  if (!messagesRead && quietForDays !== null) return { text: couldNotRead("when each person was last messaged") };
  if (!people.length) return { text: `Nobody is on any deal's record yet.` };
  const now = Date.now();
  const rows = people
    .map((p) => {
      const kept = p.deals.filter(OPEN).filter((d) => (!role || d.role === role)
        && (!only || only.has(d.id)));
      const spokeAt = kept.map((d) => d.lastMs).filter((x): x is number => x !== null);
      const lastMs = spokeAt.length ? Math.max(...spokeAt) : null;
      return { ...p, kept, lastMs, quiet: daysAgo(lastMs, now) };
    })
    .filter((p) => p.kept.length)
    .filter((p) => minDeals === null || p.kept.length >= minDeals)
    .filter((p) => quietForDays === null || p.quiet === null || p.quiet >= quietForDays)
    // Never spoken to is the quietest of all.
    .sort((a, b) => (b.quiet ?? 1e9) - (a.quiet ?? 1e9));
  const asked = [
    role ? `as the ${kindWord(role)}` : "", only ? `on ${only.size === 1 ? "that deal" : `those ${only.size} deals`}` : "",
    minDeals !== null ? `with ${minDeals} or more deals going` : "", quietForDays !== null ? `not spoken to for ${quietForDays} days or more` : "",
  ].filter(Boolean).join(", ");
  if (!rows.length) return { text: `Nobody ${asked || "on an open deal"}. ${people.length} ${people.length === 1 ? "person is" : "people are"} on the book in all.` };
  const card: ListCard = {
    kind: "list",
    title: `${rows.length} ${rows.length === 1 ? "person" : "people"}${asked ? ` ${asked}` : " on your deals"}`,
    rows: rows.map((p) => ({
      name: p.name,
      meta: [[p.email, p.phone].filter(Boolean).join(" · ") || "no email or phone on file", p.kept.map((d) => `${d.title} (${kindWord(d.role)}, ${kindWord(d.stage)})`).join("; ")].join(" · "),
      right: `last ${agoWord(p.quiet)}`,
      tone: p.quiet !== null && p.quiet >= 14 ? ("gap" as const) : undefined,
    })),
    total: rows.length, rightLabel: "spoken to",
    ...(messagesRead ? {} : { note: MESSAGES_NOT_READ }),
    agent: agentTypeFor("deal_opened"),
  };
  handOffCard(card);
  return { text: [
    `**${card.title}:**`, "",
    ...rows.map((p) => `- **${p.name}** (contact #${p.id}) · ${[p.email, p.phone].filter(Boolean).join(" · ") || "no email or phone on file"} · ${p.kept.map((d) => `${d.title} #${d.id} (${kindWord(d.role)}, ${kindWord(d.stage)})`).join("; ")} · last spoken to ${agoWord(p.quiet)}`),
    ...(messagesRead ? [] : ["", MESSAGES_NOT_READ]),
  ].join("\n") };
}

export const CLIENT_BOOK_VIEWS: Record<string, ViewSpec> = {
  clients: {
    describe: "the people on his open deals, one row per person with their deals and when they were last spoken to, quietest first",
    one: false,
    form: {
      minDeals: z.number().int().positive().optional().describe("Only people with at least this many open deals."),
      quietForDays: z.number().int().nonnegative().optional().describe("Only people not spoken to for at least this many days (two weeks is 14)."),
      role: z.enum(PARTY_ROLES).optional().describe("Only people in this role on a deal."),
      dealIds: z.array(z.number().int().positive()).optional().describe("Only these deals, by #id."),
    },
    example: { say: "who have I not spoken to in two weeks", args: { quietForDays: 14 } },
    run: (biz, _row, args) => clients(biz, args as never),
  },
};
