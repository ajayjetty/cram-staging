/**
 * The relationship loop, as an API.
 *
 * Properties, deals, who is on them, and the negotiation as versions. Everything is
 * scoped by the caller's business on every single query, because a deal is the most
 * confidential thing in this product and a leak across tenants would end the company.
 */
import { namedExactly } from "../../resolver";
import { STAGE_LABEL, stageLabel, stageNow } from "../../../shared/dealStage";
import { dealKindSaid } from "../../../shared/dealWords";
import { isWonStage } from "../../../shared/dealStage";
import { backgroundWriteFailed } from "../../notRead";
import { isOwnListingDeal, roundsWithListingAsking } from "./listingDeals";
import { bothSidesFor, bothSidesLine, partySide, type Contact } from "./peopleSides";
import { TRPCError } from "@trpc/server";
import { agentTypeFor } from "../../../shared/workOwners";
import { z } from "zod";
import { protectedProcedure, router } from "../../_core/trpc";
import { DEAL_SOURCES } from "./entities/vocabularies";
import { FIGURES_FORM, LISTING, PROPERTY, TENANCY, TERMS_FORM } from "./entities";

/** A building's own figures, in the order the deal's panel says them (#3736): its size is shown apart. */
const BUILDING_FIGURES = ["askingPrice", "lotSf", "tenantCount", "grossRentYear", "dockHighDoors"];
/** A task still on his list: every status but done and merged. */
const OPEN_TASK_STATUSES = TASK_STATUSES.filter((x) => x !== "done" && x !== "merged" && x !== "cancelled");
import { RefusedWrite, rowsOf } from "../../entities/store";
import { daySaid, factsLine, saidOf } from "../../entities/display";
import { linksOf, shownOf } from "../../entities/displayLinks";
import { shownMany } from "../../records/shown";
import { CONTACT } from "../../entities/horizontal/contact";
import { TASK } from "../../entities/horizontal/task";
import { TASK_STATUSES } from "../../entities/horizontal/taskVocabulary";
import { LISTING_SPEC_FACTS } from "./entities/listing";
import { dealBoard } from "./entities/dealBoard";
import { pickFields } from "../../entities/defineEntity";
import { listPeople } from "../../people";
import { assignDeal, dealHolders, severalPeople } from "./teamHolders";
import { getBusinessByUserId, getCustomersByBusinessId, insertFeedItem } from "../../db";
import { addContact, changeContact } from "../../contacts";
import { deliverableHeadlines } from "./deliverablesRouter";
import { onDeal } from "./deliverablesRead";
import { notesOn } from "../../notes";
import { openReviewsOfKind, reviewsForSubject } from "../../reviewQueue";
import {
  DEAL_KINDS, OneHolderError, PARTY_ROLES, STAGES, addParty, createDeal, fixPropertyOnDeal, oneSizeFix, getDeal, getProperty,
  historyFor, listProperties, partiesFor, partiesWithNames, propertyOfDeal, updateDeal, putBuilding,
  type DealKind,
  dealsForContact,
} from "./deals";
import { offerRepliesStale } from "./listingOffers";
import { addTenancy, propertyDetail, propertyOverview, setManaged, TenancyOnFile } from "./propertyWork";
import { dayIn, leaseState } from "./leaseDay";
import { isoDay } from "./isoDay";
import { tenancyRentShown } from "./rentWords";
import { approvalLimit } from "./repairRules";
import { MAX_LIMIT, readRepairLimit, saveRepairLimit } from "./repairLimit";
import { leasings, vacanciesForScreen } from "./leasingRules";
import { safeZone } from "../../timezone";
import { behindBy, letterKindOf, printedOf } from "./loiWork";
import { figureFirst, type TermFigures } from "./termFigures";
import { readTrack, trackView, trackWithStage } from "./dealStages";
import { showingsShown } from "./dealShowings";
import { dealOpsAtDoor, dealStageOnItsDoor, roundAtDoor, trackOnItsDoor } from "./entities/dealOps";
import { offerRepliesWithdrawn, signingHolds } from "./entities/dealSigning";
import { dealRec } from "./entities/dealWrites";
import {
  LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS, describeChanges, lastAgreed,
  foldRounds, listingAgreementFields, listVersions, setVersionStatus, standing, timelineFrom, TERM_STATUSES, withdrawnVersions,
  dealOfVersion,
} from "./dealTerms";
import { dealInBook } from "./entities/deal";

const kind = z.enum(DEAL_KINDS as unknown as [string, ...string[]]);
const role = z.enum(PARTY_ROLES as unknown as [string, ...string[]]);

/** Labels come from the firm's own template, chosen by what is being negotiated. */
/**
 * A deal op's words as this page shows them: our bold marks taken off, and every note for Claude (whichOne.ts forClaude,
 * "[For you, not the owner: ...]") left out, as the chat's own stored turns leave it out (attachedTurn.ts). Pure.
 */
function shownWords(words: string): string {
  // parse-only: our own markers in our own words
  const mark = "[For you, not the owner:";
  let out = words;
  for (let at = out.indexOf(mark); at >= 0; at = out.indexOf(mark)) {
    let depth = 0, end = at;
    for (; end < out.length; end++) { if (out[end] === "[") depth++; else if (out[end] === "]" && --depth === 0) break; }
    out = `${out.slice(0, at)}${out.slice(end + 1)}`;
  }
  return out.split("**").join("").split("\n\n").map((p) => p.trim()).filter(Boolean).join("\n\n").trim();
}

const labelsFor = (k: string) =>
  k === "listing_sale" || k === "buyer_rep" ? PURCHASE_FIELD_LABELS : LEASE_FIELD_LABELS;

/** The open vacancies, read strictly: the rows, or that they could not be read (with a line in our log), for a route that names the part. */
async function openVacancies(businessId: number, where: string): Promise<{ rows: Awaited<ReturnType<typeof leasings>>; read: boolean }> {
  try { return { rows: await leasings(businessId, true), read: true }; }
  catch (e) {
    console.error(`[properties] biz=${businessId} ${where}: the open vacancies and who is on them could not be read: ${(e as Error)?.message ?? String(e)}`);
    return { rows: [], read: false };
  }
}

/** A part of one deal's page that is read on its own, and named when it could not be read. */
type DealPart = "building" | "people" | "terms" | "documents" | "notes" | "bothSides" | "holder" | "intake" | "between";

/** The one door that puts someone on a deal from a screen (deals.addParty, and the phones' old route): by #id, or someone new. */
async function addPartyDoor(
  businessId: number,
  input: { dealId: number; role: string; contactId?: number; person?: { name: string; email?: string; phone?: string }; isPrimary?: boolean; note?: string | null },
): Promise<{ added: boolean; contactId: number; also: string[] }> {
  const deal = await getDeal(businessId, input.dealId);
  if (!deal) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
  // Read strictly: unreadable contacts stop here, never "nobody of that name" and a second contact made.
  const contacts = (await getCustomersByBusinessId(businessId)) as Contact[];
  let contactId: number;
  if (input.contactId != null) {
    if (!contacts.some((c) => c.id === input.contactId)) throw new TRPCError({ code: "NOT_FOUND", message: "That person is not in your contacts." });
    contactId = input.contactId;
  } else if (input.person) {
    const name = input.person.name.trim();
    // say-ok: an error on his own screen, not a tool result
    const named = namedExactly(contacts, (c) => c.name, name);
    if (named.length) throw new TRPCError({ code: "CONFLICT", message: `${named.length === 1 ? `${named[0].name} is` : `${named.length} people named ${name} are`} in your contacts already. Pick them from your contacts, or give this person a name that tells them apart.` });
    const email = input.person.email?.toLowerCase() ?? "";
    const phone = input.person.phone ?? "";
    const made = await addContact(businessId, { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}) }, { source: "manual" });
    if (!made?.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Could not save that person." });
    contactId = made.id;
  } else throw new TRPCError({ code: "BAD_REQUEST", message: "Pick someone from your contacts, or type a new person's name." });
  // One landlord, tenant, buyer or seller per deal (Bug 121): a second is refused, said plainly.
  try {
    const added = !!(await addParty(businessId, { dealId: deal.id, contactId, role: input.role as never, ...(input.isPrimary != null ? { isPrimary: input.isPrimary } : {}), ...(input.note ? { note: input.note } : {}) }));
    // A message to this listing's companies still waiting is about the deal before this person (Bug 254).
    const also = added ? [await offerRepliesStale(businessId, deal)].filter((x): x is string => !!x) : [];
    return { added, contactId, also };
  } catch (e) {
    if (e instanceof OneHolderError) {
      const named = e.holderContactIds.map((id) => contacts.find((c) => c.id === id)?.name).filter((n): n is string => !!n);
      const who = named.length ? named.join(" and ") : "someone";
      throw new TRPCError({ code: "CONFLICT", message: `This deal already has ${who} as the ${e.role}. Change the ${e.role} instead of adding a second.` });
    }
    throw e;
  }
}

export const dealsRouter = router({
  // ── Properties ──────────────────────────────────────────────────────────────
  listProperties: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    return biz ? listProperties(biz.id) : [];
  }),

  saveProperty: protectedProcedure
    // The building's facts, from its contract (entities/property.ts; entity contracts, 10-17): the same fields, types and
    // the one list of kinds the chat's tools take. The address is needed to make one.
    .input(z.object({
      address: PROPERTY.schemaOf("address"),
      ...pickFields(PROPERTY.createShape, ["name", "city", "state", "postalCode", "apn", "propertyType", "buildingSf", "lotSf", "yearBuilt", "unitCount", "ownerContactId", "dockHighDoors", "notes"]),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Upserts on the normalised address, so the same building entered twice is one row: through the building's store,
      // checked and logged (the listing slice, 10-17). A value it refuses is said, and nothing is written.
      try {
        return await putBuilding(biz.id, input as Record<string, unknown>);
      } catch (e) {
        if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words });
        throw e;
      }
    }),

  // ── Deals ───────────────────────────────────────────────────────────────────
  list: protectedProcedure
    .input(z.object({ stage: z.string().optional(), kind: kind.optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      // The deals board, the same read the chat's view `board` runs (entities/dealBoard.ts): each deal with where it stands.
      return dealBoard(biz.id, { stage: input?.stage, kind: input?.kind as DealKind });
    }),

  /** One deal with everything hanging off it: the property, who is on it, the negotiation. */
  get: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // ⚠️ This page took six seconds on the pooler. It read every contact the business has
      // to name two parties, every document with its full body to match a title, and the
      // rounds twice, one hop after another. Now: the party names in a join, document
      // headlines only, rounds once, and everything keyed by the deal id asked for at once.
      // Each query is still scoped by business, so a wrong id finds nothing.
      // ONE PART UNREADABLE DOES NOT TAKE THE DEAL (the desk, 10-10). The deal itself must be read. Every other
      // part that cannot be read is named in `notRead`, and the panel says so in that part's place: it never
      // shows a deal with no documents, no terms or no people because their read failed, and it never drops the
      // whole deal for one of them either.
      const notRead: DealPart[] = [];
      const part = <T,>(name: DealPart, p: Promise<T>, empty: T): Promise<T> => p.catch((e: unknown) => {
        if (!notRead.includes(name)) notRead.push(name); // parse-only: membership in a typed list, our own keys or ids
        console.error(`[deals] biz=${biz.id} deal ${input.id}: its ${name} could not be read: ${(e as Error)?.message ?? String(e)}`);
        return empty;
      });
      const dealP = getDeal(biz.id, input.id);
      const propertyP = part("building", propertyOfDeal(biz.id, input.id), null as Awaited<ReturnType<typeof propertyOfDeal>>);
      // His own files under the deal's building are the deal's documents too, as the documents shelf names them (#3757).
      const uploadsP = part("documents", import("../../db").then((m) => m.getBusinessDocumentRows(biz.id)), [] as Array<{ id: number; fileName: string; label?: string | null; createdAt: Date; propertyId?: number | null }>);
      const [deal, property, parties, [rows, withdrawnRows], reviews, allDocs, flags, notes] = await Promise.all([
        dealP,
        propertyP,
        part("people", partiesWithNames(biz.id, input.id), [] as Awaited<ReturnType<typeof partiesWithNames>>),
        part("terms", Promise.all([listVersions(biz.id, input.id), withdrawnVersions(biz.id, input.id)]), [[], []] as [Awaited<ReturnType<typeof listVersions>>, Awaited<ReturnType<typeof listVersions>>]),
        part("documents", reviewsForSubject(biz.id, "deal", input.id), [] as Awaited<ReturnType<typeof reviewsForSubject>>),
        part("documents", deliverableHeadlines(biz.id), [] as Awaited<ReturnType<typeof deliverableHeadlines>>),
        part("documents", openReviewsOfKind(biz.id, ["flag_compliance", "flag_confidential"]), [] as Awaited<ReturnType<typeof openReviewsOfKind>>),
        // The notes on this deal by its id only: filed on it (notes.subjectId) or linked to it (the note's op link, #3555).
        // Never a note matched by the deal's title or address words (g6-notes).
        part("notes", (async (): Promise<{ used: Array<{ id: number; body: string }> }> => {
          const [filed, linked] = await Promise.all([
            notesOn(biz.id, "deal", input.id),
            (await import("./noteLinks")).linkedNotes(biz.id, { dealId: input.id }),
          ]);
          return { used: [...filed.map((n) => ({ id: n.id, body: n.body })), ...linked.filter((n) => !filed.some((f) => f.id === n.id))] };
        })(), { used: [] as Array<{ id: number; body: string }> }),
      ]);
      if (!deal) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      // The listing's own asking from its columns first (the listing slice, 10-17); the timeline's shape is unchanged.
      const shownRows = notRead.includes("people") ? rows : roundsWithListingAsking(deal, rows, isOwnListingDeal(deal.kind, parties)); // parse-only: membership in a typed list, our own keys or ids
      const timeline = timelineFrom(shownRows, deal.kind);
      const agreed = standing(foldRounds(shownRows, deal.kind)).agreed;

      // ── Documents for this deal ───────────────────────────────────────────────
      // Contracts filed against the deal (addenda, with their private file), plus every
      // document filed on it by id. Never one matched by the deal's title or address words
      // (the owner's rule 14, 10-16).
      const flagged = new Map<number, number>();
      flags.forEach((f) => { if (f.subjectType === "deliverable" && f.subjectId) flagged.set(f.subjectId, (flagged.get(f.subjectId) ?? 0) + 1); });
      const documents = [
        ...reviews.map((r) => {
          const fileKey = r.fileKey;
          return {
            key: `review-${r.id}`, title: r.title, kind: r.kind, at: r.createdAt,
            url: typeof fileKey === "string" && fileKey ? `/api/review-file/${r.id}` : null,
            status: r.status === "open" || r.status === "read" ? "to read" : null,
            flags: 0,
          };
        }),
        ...allDocs
          // Its own deal, or one it was put on as well, by id (the document op put_on_deal; the realtor's #3757).
          .filter((d) => onDeal(d, deal.id))
          .map((d) => ({
            key: `doc-${d.id}`, title: d.title, kind: d.kind, at: d.createdAt,
            url: `/d/${d.slug}`, status: null as string | null, flags: flagged.get(d.id) ?? 0,
            // A document's headline carries no fields (deliverablesRead.ts), so this was always empty, and is kept so (step 6).
            printed: printedOf(undefined),
            // A REPLACED ONE READS AS REPLACED, kept in its place by date (the test lane, 10-15: replaced flyers, packages
            // and reports read as current on the listing's panel). The status records.ts supersede set; nothing dropped.
            ...(d.status === "superseded" ? { replaced: { at: d.supersededAt ?? null } } : {}),
          })),
        ...(property ? (await uploadsP).filter((u) => Number(u.propertyId) === property.id).map((u) => ({
          key: `upload-${u.id}`, title: (u.label ?? "").trim() || u.fileName, kind: "your upload", at: u.createdAt,
          url: (u as { fileKey?: string | null }).fileKey ? `/api/business-file/${u.id}` : null, status: null as string | null, flags: 0,
          printed: [] as string[],
        })) : []),
      ].sort((a, b) => new Date(b.at as never).getTime() - new Date(a.at as never).getTime());

      /**
       * THE TERMS, AND WHICH LETTERS ARE BEHIND. Each term by the figure Claude read from his words when the
       * round has one ("$1.85/SF/mo", "60 months"), his words beside it only when they carry more (the owner,
       * 10-12, B, over his 10-05 rule); never a figure read from words by code. Every letter of intent says
       * whether a round with a change in it was recorded after it was drafted: the same rule the conversation uses.
       */
      // THE FIGURE FIRST (the owner's word, 10-12, B): with a stored figure, each term's value is the figure, and his
      // words are `more`, a second line, only when they carry more than it (termFigures.ts figureFirst); with none, his
      // words alone. A changed term's "was" is the round before's own figure, when it had one, by the same rule.
      const terms = (t: Record<string, unknown>, figures: TermFigures = {}) => Object.entries(t ?? {}).filter(([, v]) => v != null && String(v).trim() !== "")
        .map(([k, v]) => [k, figureFirst(String(v), figures[k])] as const);
      const timelineShown = timeline.map((v, i) => {
        const before = timeline[i + 1] as { figures?: TermFigures } | undefined;
        const each = terms(v.terms as Record<string, unknown>, v.figures);
        const more = Object.fromEntries(each.filter(([, x]) => x.more).map(([k, x]) => [k, x.more!]));
        return {
          ...v,
          shown: Object.fromEntries(each.map(([k, x]) => [k, x.value])),
          ...(Object.keys(more).length ? { shownMore: more } : {}),
          changes: (v.changes ?? []).map((c) => ({ ...c,
            fromShown: c.from != null ? figureFirst(String(c.from), before?.figures?.[c.field]).value : null,
            toShown: c.to != null ? figureFirst(String(c.to), (v.figures as TermFigures | undefined)?.[c.field]).value : null })),
        };
      });
      const bothSides = await part("bothSides", bothSidesFor(biz.id, deal.id), null);
      // Whether a letter is behind its terms is read from the rounds and the people: with either unreadable it is
      // not said either way (`behind` is left off), never "carries the latest terms".
      const behindKnown = !notRead.includes("terms") && !notRead.includes("people"); // parse-only: membership in a typed list, our own keys or ids
      const documentsShown = documents.map((d) => (d.kind === "loi" && behindKnown ? { ...d, behind: behindBy(timeline as never, new Date(d.at as never), parties as never, "printed" in d ? (d.printed as string[]) : []) } : d));

      // Who has it, when more than one person signs in (New feature 83); the page offers to change it.
      const holder = await part("holder", (async () => ((await severalPeople(biz.id))
        ? (await dealHolders(biz.id, [deal]))?.get(deal.id) ?? null
        : null))(), null);
      // A listing: what is in from the owner and what is missing (New feature 68).
      const intake = deal.kind === "listing_lease" || deal.kind === "listing_sale"
        ? await part("intake", import("./listingIntake").then(async (m) => {
            const r = await m.intakeOfDeal(biz.id, deal.id);
            return r ? { id: r.taskId, line: m.intakeLine(r, await m.factsOf(biz as never, r)), closedBy: r.closedBy ?? null, items: r.items.map((x) => ({ name: x.name, have: x.have, on: x.on ?? null, fileName: x.fileName ?? null, note: x.note ?? null })) } : null;
          }), null)
        : null;
      // What moved between the people on it (New feature 74): sent, owed, come back, and the app's own emails.
      const between = await part("between", (async () => (await import("./exchangeRules")).exchangeForScreen(biz.id, deal.id, safeZone((biz as { timezone?: string | null }).timezone)))(), [] as Awaited<ReturnType<typeof import("./exchangeRules").exchangeForScreen>>);
      // WHETHER A FORM OF THE KIND THIS DEAL'S PAPER NEEDS IS ON FILE (the owner's own test on live, 10-10: with no
      // purchase offer form on file, a buyer deal's panel still offered "Draft the purchase offer with these terms?"
      // under a reply that said he has none; nothing is offered that the app cannot do). From his stored forms and the
      // deal's stored kind; no word is read. A NEW field, only added, so an installed phone reads what it always read;
      // and not a new name in `notRead`: when his forms cannot be read `onFile` is null, and the panel says that.
      const paperKind = letterKindOf(undefined, deal.kind);
      const paperForm = {
        kind: paperKind,
        onFile: await import("./docWork").then((m) => m.templatesOf(biz.id)).then((all) => all.some((t) => t.kind === paperKind)).catch((e: unknown): null => {
          console.error(`[deals] biz=${biz.id} deal ${input.id}: his forms could not be read: ${(e as Error)?.message ?? String(e)}`);
          return null;
        }),
      };
      // His listing agreement's terms, by name, for the panel's own Listing agreement block (the open bug #15). Added only.
      const listingAgreement = { fields: listingAgreementFields(rows as never) };
      /**
       * A LISTING LET THROUGH A COMPANY'S DEAL SHOWS THAT DEAL'S AGREED ROUND (the test lane's Flow 2, 10-15: the leased
       * listing read "Closed: No round on this deal is marked agreed." with the $2.55 agreed on the company's deal). The
       * two are tied by the signing's typed tie on the listing's own deal (stageTrack.letDealId, entities/dealSigning.ts tieSigning), as the deal's status view
       * reads it. Each term the figure first, as the rounds above are. Added only; null when the deal was not let so.
       */
      const letThrough = await part("terms", (async () => {
        if (!isWonStage(deal.stage)) return null;
        // The typed tie (stageTrack.letDealId), written by the signing.
        const letId = readTrack((deal as { stageTrack?: unknown }).stageTrack ?? null).letDealId;
        const signed = letId != null ? await getDeal(biz.id, letId) : null;
        if (!signed) return null;
        const theirs = await listVersions(biz.id, signed.id);
        const won = standing(foldRounds(theirs, signed.kind)).agreed;
        const names = timelineFrom(theirs, signed.kind);
        return {
          dealId: signed.id, title: signed.title,
          agreed: won ? {
            version: won.version, name: names.find((t) => t.version === won.version)?.name ?? null, at: won.createdAt,
            acceptedOn: (won as { acceptedOn?: string | null }).acceptedOn ?? null,
            shown: Object.fromEntries(terms(won.fullTerms as Record<string, unknown>, won.fullFigures).map(([k, x]) => [k, x.value])),
          } : null,
        };
      })(), null);
      // THE BUILDING AND EACH PERSON ON THE DEAL WHOLE, AS THE DISPLAY SAYS THEM (rule 1 display, rule 10): read through their
      // stores with his added fields and links by name; the web and the phone list these lines and pick none.
      const zone = safeZone((biz as { timezone?: string | null }).timezone);
      const propertyShown = property ? await shownOf(biz.id, PROPERTY, property.id, zone) : null;
      const partiesShown = await shownMany(biz.id, CONTACT, parties.map((p) => p.contactId), zone);
      // A party that is a person's company, by the typed tie (L146): said as the company of its people, never as a person.
      const companies = await part("people", (await import("./deals")).companiesAmong(biz.id, parties.map((p) => p.contactId)), new Map<number, string[]>());
      const propertyLinked = property ? (await linksOf(biz.id, PROPERTY, [PROPERTY.project(property as never)]))[0] : null;
      return {
        listingAgreement,
        letThrough,
        // A deal's notes kept before c5a1's fix (10-12) may still carry the chat's files' line and its note for Claude:
        // shown without them; the stored row is not touched.
        // THE ONE STAGE (L29): the stored stage as it is on the one list (a word stored before 0119 read as what it was), and its label.
        deal: { ...deal, kindSaid: dealKindSaid(deal.kind), stage: stageNow(deal.kind, deal.stage), notes: deal.notes == null ? deal.notes : (await import("../../attachedTurn")).hisWordsOf(deal.notes) },
        stageLabel: stageLabel(deal.kind, deal.stage),
        // ITS SPACE LEASED OR TAKEN OFF THE MARKET, SAID BESIDE THE STAGE (the owner 10-24: Copperleaf on 610B, leased to another client,
        // showed only "negotiating"): the typed flag (spaceGone.ts), the board's same sentence; null when none. Web and phone.
        spaceGone: (deal as { spaceGoneAs?: string | null }).spaceGoneAs ? (await import("./spaceGone")).spaceGoneSaid(deal as never) : null,
        stageLabels: STAGE_LABEL,
        // A lease listing's available-from day, said (#3740), from its own column (g12).
        available: deal.availableOn ? daySaid(deal.availableOn) : null,
        // The listing agreement's days, said, for the panel (#3741); and a listing's days as typed (YYYY-MM-DD) for the phone.
        agreement: factsLine(LISTING, LISTING.project(deal as never), ["agreementStart", "agreementEnd"]),
        listingDays: { availableOn: deal.availableOn ?? null, agreementStart: deal.agreementStart ?? null, agreementEnd: deal.agreementEnd ?? null },
        // A listing's specs as he stated them (#3742): said for the panel by the display projection, and as typed fields for the phone.
        specs: factsLine(LISTING, LISTING.project(deal as never), Object.keys(LISTING_SPEC_FACTS)),
        listingSpecs: await import("./listingSpecs").then((m) => m.dealSpecs(deal)),
        // The parts of this deal that could not be read just now; the panel says so in each one's place.
        notRead,
        // Whether a form to draft this deal's paper on is on file (true, false, or null when his forms could not be read).
        paperForm,
        holder,
        intake,
        // The building's own figures as he stated them, said as one line for the panel (#3736), and each of its facts as the
        // screen shows it (`said`, by fact), both by the display projection from the building's contract.
        property: property ? (() => {
          // Its links (its owner, its leasing contact, its source document) by the linked records' names (reg-display).
          const p = propertyLinked!;
          return { ...property, figures: factsLine(PROPERTY, p, BUILDING_FIGURES), said: saidOf(PROPERTY, p), shown: propertyShown };
        })() : property,
        stages: STAGES[deal.kind as DealKind] ?? [],
        // His status for the deal as kept (the deal's stage op, a settled round, a close's own word): said beside the stage
        // on the web page, the panel and the phone. Null with none.
        statusSaid: (await import("./dealStages")).readTrack((deal as { stageTrack?: unknown }).stageTrack ?? null).status?.said ?? null,
        // The deal's own stage list (dealStages.ts): every step in order, the current one, the next,
        // and each move with its reason and who made it. The web page and the phone draw this.
        // With no step set yet, the step its own stage maps to (trackWithStage): one stage on the page.
        track: trackView(deal.kind, trackWithStage(deal.kind, (deal as { stageTrack?: unknown }).stageTrack ?? null, deal.stage).track, (biz as { timezone?: string | null }).timezone, deal.stage === "lost"),
        // The showings recorded on this deal, held or ahead (R11, dealShowings.ts), as he reads them; oldest first.
        showings: showingsShown((deal as { stageTrack?: unknown }).stageTrack ?? null, safeZone((biz as { timezone?: string | null }).timezone)),
        parties: parties.map((p) => ({
          id: p.id, role: p.role, isPrimary: p.isPrimary, contactId: p.contactId,
          name: p.name ?? "Unknown", email: p.email ?? null,
          // "your client" or "the other side", from where the firm sits (Improvement 7).
          side: partySide(deal.side, p.role),
          // The company of these people, when the party is one (L146); null for a person.
          companyOf: companies.get(p.contactId) ?? null,
          // The person whole (their number, their fields), as the display says it.
          shown: partiesShown.get(p.contactId) ?? null,
        })),
        // On both sides of this building with another open deal, and whether consent is recorded.
        bothSides: bothSides ? { dealId: bothSides.other.id, title: bothSides.other.title, side: bothSides.other.side, consented: bothSides.consented, line: bothSidesLine(deal.title, deal.side ?? "", bothSides).split("\n\n")[0] } : null,
        timeline: timelineShown,
        // ROUNDS UNDONE, KEPT AND SAID AS WITHDRAWN (the owner's rule 5, 10-15): in the history only, never live or agreed.
        withdrawn: withdrawnRows.map((w) => ({ id: w.id, version: w.version, authoredBy: w.authoredBy, at: w.createdAt })),
        // The answer to the question that started all of this. Deliberately not "latest":
        // a counter nobody accepted is the latest thing that happened and is precisely
        // not what was agreed.
        // Named as the chat names it (Bug 301): "last agreed · round 2" was a company's first offer.
        lastAgreed: agreed ? { version: agreed.version, name: timeline.find((t) => t.version === agreed.version)?.name ?? null, terms: agreed.fullTerms, at: agreed.createdAt, acceptedOn: (agreed as { acceptedOn?: string | null }).acceptedOn ?? null } : null,
        labels: labelsFor(deal.kind),
        documents: documentsShown,
        notes: notes.used.map((n) => ({ id: n.id, body: n.body })),
        between,
        // The open tasks put on this deal by its #id (a new task's dealId; the retest, 10-15): title and due, added only.
        // Found by the task's typed dealId, in SQL (G3.5); open ones on his list, newest first.
        // Through the task's contract store (the chat's), his list only (none taken off).
        tasks: await rowsOf<{ id: number; title: string; dueAt: Date | null }>(TASK, biz.id, { dealId: [deal.id], status: OPEN_TASK_STATUSES, notStated: ["removedAt"] })
          .then((rows) => rows.map((t) => ({ id: t.id, title: t.title, dueAt: t.dueAt ?? null })))
        // null is the screen's "could not be read just now" (dealPanel), never no tasks.
          .catch((e: unknown) => { console.error(`[deal detail] biz=${biz.id} deal #${deal.id}: its tasks could not be read: ${(e as Error)?.message}`); return null; }),
      };
    }),

  create: protectedProcedure
    .input(z.object({
      kind,
      title: z.string().trim().min(2).max(240),
      propertyId: z.number().int().positive().optional().nullable(),
      // Where it came from: the one list (vocabularies.ts DEAL_SOURCES), never a copy of it (G3.1).
      sourceKind: z.enum(DEAL_SOURCES).optional().nullable(),
      sourceContactId: z.number().int().positive().optional().nullable(),
      notes: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const deal = await createDeal(biz.id, input as never);
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("deal_opened"),
        content: `🤝 Opened "${input.title}".`,
        metadata: { link: `/deals?focus=${deal.id}`, cta: "Open it", dealId: deal.id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return deal;
    }),

  setStage: protectedProcedure
    .input(z.object({ id: z.number(), stage: z.string().trim().min(2).max(20) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      /**
       * THE STAGE FROM THIS PAGE IS THE DEAL'S OWN OPS (entities/dealOps.ts dealStageOnItsDoor), the one way a deal is
       * signed: closed is a signing (on a listing it takes the space, the others lost, the vacancy closed, the messages
       * held for his yes), lost ends its closings, a deal put back in play is reopened first. One change; refused, nothing.
       */
      const r = await dealStageOnItsDoor(biz.id, input.id, input.stage, "Set on the Deals page");
      if (!r.ok) throw new TRPCError({ code: r.words === "That deal is gone." ? "NOT_FOUND" : "BAD_REQUEST", message: shownWords(r.words) });
      const now = await getDeal(biz.id, input.id);
      if (!now) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      return { ...now, also: r.lines.map(shownWords).filter(Boolean) };
    }),

  /**
   * He moves the deal on its own stage list from the deal page (dealStages.ts), back or forward:
   * the same write as Claude's op set_stage on the deal, kept as his. Scoped by his business.
   */
  setTrackStage: protectedProcedure
    .input(z.object({ id: z.number(), stage: z.string().trim().min(1).max(60), reason: z.string().trim().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // The deal's op track, by his hand (entities/dealOps.ts trackOnItsDoor): the same behaviour as the chat's move.
      const r = await trackOnItsDoor(biz.id, input.id, input.stage, input.reason?.trim() || "Moved on the deal page");
      if (!r.ok) throw new TRPCError({ code: r.words === "That deal is gone." ? "NOT_FOUND" : "BAD_REQUEST", message: r.words.split("**").join("") });
      return { stage: r.to, was: r.from, next: r.next, same: r.same };
    }),

  // ── Who is on it ────────────────────────────────────────────────────────────
  /**
   * SOMEONE PUT ON A DEAL FROM THE PANEL (G3.14d; ENTITY-CONTRACT-DESIGN.md 2.6): a contact on file by their #id, or someone
   * new (person: name, email, phone), made a contact. Nobody on file is taken for their name: a new person whose name a
   * contact already has is refused with who it is, to be picked by id; an email or number on file is the contact store's
   * own refusal. One door for web and phone (addPartyDoor).
   */
  addParty: protectedProcedure
    .input(z.object({
      dealId: z.number(), role,
      contactId: z.number().int().positive().optional(),
      person: z.object({ name: z.string().trim().min(1).max(200), email: z.string().trim().max(320).optional(), phone: z.string().trim().max(40).optional() }).optional(),
      isPrimary: z.boolean().optional(), note: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      return addPartyDoor(biz.id, input);
    }),

  // ── Changing a deal from the panel ─────────────────────────────────────────
  // The same writes the conversation's doors make (changeWork.ts), for the Deals place on
  // web and phone. Same helpers underneath, so a rename from the panel and a rename said
  // out loud are one code path.
  update: protectedProcedure
    .input(z.object({
      id: z.number(),
      title: z.string().trim().min(1).max(240).optional(),
      kind: z.enum(DEAL_KINDS).optional(),
      notes: z.string().trim().nullable().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const deal = await getDeal(biz.id, input.id);
      if (!deal) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      /**
       * HIS KIND AND HIS NAME FOR IT ARE THE DEAL'S OWN OPS (entities/dealOps.ts): op set_kind (its client's role and the other
       * deals on its listing follow; a signing holds it) and op update (its closings and their tasks take the new name; what
       * waits for its listing is withdrawn). One change, his tap the yes. His notes stay the deal's own column.
       */
      const steps: Parameters<typeof dealOpsAtDoor>[2] = [];
      if (input.kind && input.kind !== deal.kind) steps.push(["set_kind", { kind: input.kind }]);
      if (input.title !== undefined && input.title !== deal.title) steps.push(["update", { title: input.title }]);
      const r = steps.length ? await dealOpsAtDoor(biz.id, deal.id, steps, "Changed on the Deals page") : null;
      if (r && !r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(r.words) });
      if (input.notes !== undefined) await updateDeal(biz.id, deal.id, { notes: input.notes });
      const also = r?.ok ? r.lines.map(shownWords).filter(Boolean) : [];
      const now = await getDeal(biz.id, deal.id);
      return now ? { ...now, also } : now;
    }),

  /** Give the deal to a person who signs in to the account (New feature 83). */
  assign: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), userId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const { people } = await listPeople(biz.id);
      const to = people.find((p) => p.userId === input.userId);
      if (!to) return { ok: false as const, why: "That person is not on your account any more." };
      const deal = await getDeal(biz.id, input.id);
      if (!deal) return { ok: false as const, why: "That deal is gone." };
      if (!(await assignDeal(biz.id, deal.id, to.userId))) return { ok: false as const, why: "It could not be changed just now. Try again in a moment." };
      console.log(`[deals] biz=${biz.id} deal ${deal.id} given to user ${to.userId} from the deal page`);
      return { ok: true as const, who: to.name };
    }),

  archive: protectedProcedure
    .input(z.object({ id: z.number(), restore: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      /**
       * THE DEAL'S OWN OPS ARCHIVE AND RESTORE (entities/dealOps.ts): a listing deal out of the book gives its suite back and
       * withdraws what was waiting; one brought back that was signed takes the suite again, or comes back lost when another
       * company signed meanwhile. A deal already where he asked is left as it is.
       */
      const d = await dealRec(biz.id, input.id);
      if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      const off = !dealInBook(d);
      if (off === !input.restore) return { ok: true, archived: !input.restore, also: [] as string[] };
      const r = await dealOpsAtDoor(biz.id, d.id, [[input.restore ? "restore" : "archive", {}]], input.restore ? "Brought back on the Deals page" : "Archived on the Deals page");
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(r.words) });
      return { ok: true, archived: !input.restore, also: r.lines.map(shownWords).filter(Boolean) };
    }),

  /**
   * HIS LISTING ON HIS SITE, FROM THE SCREEN (website item 1): his press is his yes. on true puts it there (show_on_site), false
   * takes it off (take_off_site); showRent alone switches the asking on its page (site_rent). The deal's own ops, on its door.
   */
  site: protectedProcedure
    .input(z.object({ id: z.number(), on: z.boolean().optional(), showRent: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const step: [Parameters<typeof dealOpsAtDoor>[2][number][0], Record<string, unknown>] = input.on === true ? ["show_on_site", input.showRent != null ? { showRent: input.showRent } : {}]
        : input.on === false ? ["take_off_site", {}] : ["site_rent", { showRent: input.showRent === true }];
      const r = await dealOpsAtDoor(biz.id, input.id, [step as never], input.on === false ? "Taken off his website on the screen" : "His yes on the screen");
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(r.words) });
      return { ok: true, said: r.lines.map(shownWords).filter(Boolean).join(" ") || shownWords(r.words) };
    }),

  fixProperty: protectedProcedure
    // The same fields the deal's and the building's update ops take in chat, from the building's and the listing's contracts (10-17). Web and phone
    // send these names already; a suite may now be as long as the deal's suite column (60).
    .input(z.object({
      id: z.number(),
      ...pickFields(PROPERTY.updateShape, ["address", "city", "buildingSf"]),
      ...pickFields(LISTING.updateShape, ["suite"]),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const deal = await getDeal(biz.id, input.id);
      if (!deal) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      // A signed listing's deal keeps its building while the signing stands; its size alone may be fixed (Bug 299).
      // rule4-ok: a presence test: any of these given; no value is filled
      if (input.address || input.suite || input.city) {
        // The deal's own signing rule (entities/dealSigning.ts signingHolds), as the deal's op update keeps it.
        const rec = await dealRec(biz.id, deal.id);
        const blocked = rec ? await signingHolds(biz.id, rec, "Its building is not changed") : null;
        if (blocked) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(blocked) });
      }
      // The suite is the deal's own column (g12); on a listing it is never folded into the building's address.
      if (input.suite) await updateDeal(biz.id, deal.id, { suite: input.suite });
      const onListing = (await import("./listingDeals")).isListing(deal.kind);
      const r = await fixPropertyOnDeal(biz.id, input.suite ? { ...deal, suite: input.suite } : deal, {
        address: input.address || null, suite: onListing ? null : input.suite || null, city: input.city || null, ...oneSizeFix(deal, input.buildingSf, input.suite),
      });
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: r.why === "no building" ? "Give the address first; this deal has no building yet." : r.why });
      // What was waiting for its listing names the building as it was (Bug 254).
      const also = [await offerRepliesStale(biz.id, deal)].filter(Boolean);
      // The town corrected: the deal's name follows, and the others on the building (Bug 307).
      const { townFollows } = await import("./changeWork");
      const renamed = r.relinkedTo ? [] : await townFollows(biz.id, [deal, ...r.sharedWith], r.before?.city, r.property.city);
      if (renamed.length) also.unshift(`${renamed.join("; ").replace(/\*\*/g, "")}.`); // parse-only: markdown bold markers
      return { property: r.property, sharedWith: r.sharedWith.map((d) => d.title), relinked: Boolean(r.relinkedTo), also };
    }),

  /** A person by name, found or made, onto a deal with a role. The panel has no contact picker; the owner types a name. */
  /**
   * THE INSTALLED PHONES' OLD ROUTE (until the phone branch g3-14d-add-party is published): the same one door as addParty,
   * with the person always someone new; a name on file is refused with who it is, never taken. Delete with the phone's update.
   */
  addPartyByName: protectedProcedure
    .input(z.object({
      dealId: z.number(), name: z.string().trim().min(1).max(200), role,
      email: z.string().trim().max(320).optional(), phone: z.string().trim().max(40).optional(),
      // The main one in the role, only when he chose it on the phone (BUILD-1031 rule 4): absent is not set.
      isPrimary: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      return addPartyDoor(biz.id, { dealId: input.dealId, role: input.role, person: { name: input.name, email: input.email, phone: input.phone }, ...(input.isPrimary != null ? { isPrimary: input.isPrimary } : {}) });
    }),

  /**
   * Every deal a contact has been on, and as what. This is the loop made visible: the
   * landlord we leased for in 2026 shows up as a buyer in 2028 because the role lives on
   * the relationship and not on the person.
   */
  /** The deals a person is on, for the Customers place and the phone. */
  forContact: protectedProcedure
    .input(z.object({ contactId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      return dealsForContact(biz.id, input.contactId);
    }),

  /** Every building with its counts: the Properties and Property Management places. */
  /** Every client he is finding space for, with where each stands (New feature 89, the Clients tab). Read only. */
  clients: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    // THE LIST IT HAS ALWAYS ANSWERED, AND STRICT (the test lane's stop, 10-10): the installed phones read this
    // route as a list and take anything else as no clients, so its shape never changes. Any part unreadable
    // fails it, and the phone's own screen then says the clients could not be read. The web reads clientsParts.
    return (await import("./clientsScreen")).clientsForScreen(biz.id);
  }),
  /**
   * The Clients screen on the web: the rows, and the parts that could not be read just now (the desk, 10-10: one
   * part unreadable keeps the rest and names the part). Its own route, so `clients` keeps the shape a phone reads.
   */
  clientsParts: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    return (await import("./clientsScreen")).clientsWithParts(biz.id);
  }),

  propertyOverview: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // Each building's open prospects (New feature 47), counted from the vacancies on it.
    // The prospects are a part: with them unreadable the buildings still come, as a phone already installed expects
    // (it takes a failed list as no properties), and each row NAMES the part (`notRead`), never a count of none.
    const open = await openVacancies(biz.id, "the Properties list");
    const vacancies = vacanciesForScreen(open.rows, Date.now(), safeZone(biz.timezone || undefined));
    const rows = await propertyOverview(biz.id);
    // Each building whole, as the display says it (its card's cells too): the web and phone lists say the card, pick nothing.
    const shown = await shownMany(biz.id, PROPERTY, rows.map((r) => r.id), safeZone(biz.timezone || undefined));
    return rows.map((r) => ({ ...r, shown: shown.get(r.id) ?? null, prospects: vacancies.filter((v) => v.propertyId === r.id).reduce((n, v) => n + v.prospects.length, 0), ...(open.read ? {} : { notRead: ["prospects"] }) }));
  }),
  /** One building: facts, tenants, deals, documents. */
  propertyDetail: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Who is looking at its space is a part: unreadable, the building still comes and the part is named.
      const [detail, open] = await Promise.all([propertyDetail(biz.id, input.id), openVacancies(biz.id, `building ${input.id}`)]);
      const vacancies = vacanciesForScreen(open.rows, Date.now(), safeZone(biz.timezone || undefined));
      // The building's open vacancies with who is on each (New features 47 and 48). Read only here.
      // Each tenant's status as it stands TODAY, by date (Bug 175's reader): the panel lists who
      // is "current", and a lease written "future" stayed off it after its start day. And each
      // rent shown one way (Bug 173): the panel printed it as it was typed or imported.
      const today = dayIn((await import("../../zone")).zoneOf(biz));
      if (!detail) return detail;
      // What else is on file for the building (the pictures of 10-10: none of it was on the panel): what a tenant
      // owes and was told, a notice to leave, the repairs still open, the owner. Stored records only (buildingOnFile.ts).
      const onFile = await (await import("./buildingOnFile")).buildingOnFile(biz.id, detail.property as never, detail.tenants as never, today);
      // The building's facts as the screen shows them (`said`, by fact), by the display projection from its contract.
      const shown = await shownOf(biz.id, PROPERTY, detail.property.id, safeZone(biz.timezone || undefined));
      return { ...detail, property: { ...detail.property, said: saidOf(PROPERTY, (await linksOf(biz.id, PROPERTY, [PROPERTY.project(detail.property as never)]))[0]), shown }, tenants: detail.tenants.map((t) => ({ ...t, status: leaseState(t, today), rent: tenancyRentShown(t) || null })), leasing: vacancies.filter((v) => v.propertyId === input.id), onFile,
        // The parts of this building that could not be read just now; the panel says so in each one's place.
        notRead: [...detail.notRead, ...(open.read ? [] : ["leasing"])] };
    }),
  /**
   * Add a tenant from the panel; the same write "add Sam as a tenant at ..." makes (G3.15: by ids, never by the name).
   * Who the tenant is: a contact of his by #id (contactId), or someone new (newContact). A name a contact of his already
   * has, with neither, is said back for him to pick (never written unlinked); a tenant of that name already on file at the
   * building is said back too (never written over for the name; tenancyId writes over that one, newTenancy adds another).
   */
  addTenant: protectedProcedure
    // THE TENANCY'S OWN FIELDS (G3.2): the contract's zod objects, the same ones the tenancy's op add takes, under the names the web and the
    // phone already send. The write goes through the tenancy's store, which refuses a building of another business.
    .input(z.object({
      propertyId: z.number().int().positive(), tenant: TENANCY.schemaOf("tenantName"),
      ...pickFields(TENANCY.createShape, ["unit", "leaseStartOn", "leaseEndOn", "rentMonthly"] as const),
      contactId: z.number().int().positive().optional(), newContact: z.boolean().optional(),
      tenancyId: z.number().int().positive().optional(), newTenancy: z.boolean().optional(),
    // A field the tenancy's form does not have is refused by its name, never dropped (the phone sent leaseEnd and rent; G3.2).
    }).strict())
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Read strictly: unreadable contacts stop here, never "nobody of that name" and a tenant left unlinked.
      const contacts = (await getCustomersByBusinessId(biz.id)) as Array<{ id: number; name: string }>;
      if (input.contactId != null && !contacts.some((c) => c.id === input.contactId)) throw new TRPCError({ code: "NOT_FOUND", message: "That person is not in your contacts." });
      // say-ok: an error on his own screen, not a tool result
      const named = input.contactId == null && !input.newContact ? namedExactly(contacts, (c) => c.name, input.tenant) : [];
      if (named.length) {
        throw new TRPCError({ code: "CONFLICT", message: `${named.length === 1 ? `${named[0].name} is` : `${named.length} people named ${input.tenant.trim()} are`} in your contacts already. Pick them under Who, or choose Another person of that name.` });
      }
      try {
        // One change: the tenancy, its contact and the building's managed mark in one transaction, under one key.
        const { changeKeyFor, inChangeSet } = await import("../../entities/store");
        return await inChangeSet(biz.id, changeKeyFor(null), () => addTenancy(biz.id, input.propertyId, input, { contacts }));
      } catch (e) {
        if (e instanceof TenancyOnFile) {
          throw new TRPCError({ code: "CONFLICT", message: `${e.tenancies.length === 1 ? `${e.tenant} is already a tenant here` : `${e.tenancies.length} tenants named ${e.tenant} are here`}${e.tenancies.some((x) => x.unit?.trim()) ? ` (${e.tenancies.map((x) => x.unit?.trim()).filter(Boolean).join(", ")})` : ""}. Their lease is changed from the conversation; to add another tenant of that name, choose Another tenant of that name.` });
        }
        if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words });
        throw e;
      }
    }),
  /** Mark a building managed or not. */
  setManaged: protectedProcedure
    .input(z.object({ propertyId: z.number().int().positive(), managed: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await setManaged(biz.id, input.propertyId, input.managed);
      return { ok: true };
    }),

  /**
   * The account's own repair approval limit (New feature 50): a quote over it waits for the
   * manager's yes. `own` is null until he sets one; `standard` is what applies meanwhile.
   */
  repairLimit: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    return { own: await readRepairLimit(biz.id), standard: approvalLimit() };
  }),
  setRepairLimit: protectedProcedure
    .input(z.object({ amount: z.number().min(0).max(MAX_LIMIT).nullable() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await saveRepairLimit(biz.id, input.amount == null ? null : Math.round(input.amount * 100) / 100, "settings");
      return { own: await readRepairLimit(biz.id), standard: approvalLimit() };
    }),

  contactHistory: protectedProcedure
    .input(z.object({ contactId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      return (await historyFor(biz.id, input.contactId)).map((h) => ({
        role: h.role, dealId: h.deal.id, title: h.deal.title,
        kind: h.deal.kind, stage: h.deal.stage, openedAt: h.deal.openedAt,
      }));
    }),

  // ── The negotiation ─────────────────────────────────────────────────────────
  terms: protectedProcedure
    .input(z.object({ dealId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      return listVersions(biz.id, input.dealId);
    }),

  /**
   * Append a round, from the phone's deal screen (CramMobile DealDetail: "Record a round"). Never updates in place;
   * that is the entire point of the table. THE ROUND'S OWN TERMS ONLY (G3.10): each term one of the round contract's
   * (TERMS_FORM), his words for it; a term with no field is refused by name, and a listing's own facts are refused with
   * their typed fields named, as at every other door. Recorded by the round's own op (entities/dealOps.ts roundAtDoor).
   */
  addTerms: protectedProcedure
    .input(z.object({
      dealId: z.number(),
      terms: TERMS_FORM,
      /** Each figure typed on the phone: its number (or YYYY-MM-DD with unit date), its unit, a rent's basis (FIGURES_FORM). */
      figures: FIGURES_FORM.optional(),
      authoredBy: z.enum(["us", "them"]).optional(),
      status: z.enum(TERM_STATUSES as unknown as [string, ...string[]]).optional(),
      note: z.string().trim().optional().nullable(),
      /**
       * What the owner actually said, when these terms were read out of a sentence rather
       * than typed into fields.
       *
       * Present only on the conversational path; kept for the record. Nothing checks the figures
       * against it (the audit, 10-05).
       */
      saidBy: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const deal = await getDeal(biz.id, input.dealId);
      if (!deal) throw new TRPCError({ code: "NOT_FOUND", message: "That deal is gone." });
      /**
       * THE ROUND FROM THIS FORM IS THE ROUND'S OWN OP (entities/dealOps.ts roundAtDoor: op propose, or op settle for agreed
       * terms), the same rules as the chat's: a listing a signing stands over takes none, a listing's own facts are no round,
       * terms not given carry from the round before, his terms on a deal marked lost reopen it. Refused: nothing written.
       */
      const status = input.status as string | undefined;
      if (status && ["draft", "sent", "countered", "accepted"].indexOf(status) < 0) throw new TRPCError({ code: "BAD_REQUEST", message: "A round is recorded as a draft, sent, countered or agreed. Nothing was recorded." });
      // Whose terms these are is his to say (BUILD-1031 rule 4, the desk's ruling 10-30): the screen asks; none is never ours.
      if (!input.authoredBy) throw new TRPCError({ code: "BAD_REQUEST", message: "Say whose terms these are: yours or theirs. Nothing was recorded." });
      const r = await roundAtDoor(biz.id, deal.id, input.terms as Record<string, string>, input.figures as never, input.authoredBy, input.note ?? undefined, input.saidBy?.trim() || "Recorded on the deal's screen",
        { reopens: true, settle: status === "accepted", ...(status && status !== "accepted" ? { status: status as "draft" | "sent" | "countered" } : {}) });
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(r.words) });
      const labels = labelsFor(deal.kind) as Record<string, string>;
      const changes = r.changed.map((c) => ({ field: c.field, label: labels[c.field] ?? c.field, from: c.before || null, to: c.after || null }));
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("deal_terms_recorded"),
        content: `📝 ${deal.title}, round ${r.version}: ${describeChanges(changes as never)}`,
        metadata: { link: `/deals?focus=${deal.id}`, cta: "Open the deal", dealId: deal.id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { version: r.version, changes, summary: describeChanges(changes as never), refused: {} as Record<string, string>, also: [shownWords(r.words)].filter(Boolean) };
    }),

  acceptTerms: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      /**
       * AGREEING A ROUND ON A DEAL MARKED LOST REOPENS IT, AND SAYS SO (Bug 306). The Accept
       * button marked the round agreed and left the deal lost, with "Marked as agreed". Agreed
       * terms are the plainest word that a deal is alive, as a settled round reads them (Bug 243).
       * A deal closed because another company took the suite is refused, as there.
       */
      const dealId = await dealOfVersion(biz.id, input.id);
      const deal = dealId != null ? await getDeal(biz.id, dealId) : null;
      let said = "";
      // Lost: reopened by the deal's own op close (a signing that stands over it refuses it, and nothing is marked).
      if (deal?.stage === "lost") {
        const r = await dealOpsAtDoor(biz.id, deal.id, [["close", { outcome: "reopen" }]], "A round was marked agreed on the deal's screen");
        if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: shownWords(r.words) });
        said = shownWords(r.words);
      }
      await setVersionStatus(biz.id, input.id, "accepted");
      // A message to this listing's companies still waiting is no longer the latest once a round is agreed (Bug 254).
      const rec = deal ? await dealRec(biz.id, deal.id) : null;
      const stale = rec ? shownWords(await offerRepliesWithdrawn(biz.id, rec)) : "";
      if (stale) said = [said, stale].filter(Boolean).join(" ");
      return { ok: true, ...(said ? { said } : {}) };
    }),
});
