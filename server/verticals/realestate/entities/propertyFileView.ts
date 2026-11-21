/**
 * EVERYTHING WE KNOW ABOUT ONE PROPERTY, WITH WHERE EACH FACT CAME FROM, AS A VIEW OF THE BUILDING (New feature 46; the old
 * property_file rebuilt on the descriptions, 10-18: query_records kind property view file, by the building's #id or by the
 * address he said). Code supplies every source (each export it is in with that export's own figures and date, the building
 * on the books with its tenants and documents, every deal on it, the letters, surveys and pages made on it, the notes kept on
 * it, what a listing broker said, his uploads the search of his files returns) and the three facts that need no judgement
 * (which fields the sources state differently, which none states, how old the newest is); what is reliable and what to verify
 * is Claude's to say (propertyFile.ts describePropertyFile). Read only. No model call, no paid lookup.
 */
import { z } from "zod";
import type { ViewSpec } from "../../../records/types";
import { and, eq, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { inList } from "../../../inList";
import { rowsOf } from "../../../entities/store";
import { NOTE, NOTE_LINK } from "../../../entities/horizontal/note";
import { deliverables, noteLinks as noteLinkRows, notes } from "../../../../drizzle/schema";
import { getDb } from "../../../db";
import { forClaude } from "../../../whichOne";
import { partsNotRead } from "../../../notRead";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import { dayIn, leaseState } from "../leaseDay";
import { allAnswers, answerForOwner, type ListingAnswers } from "../brokerAnswers";
import { listDeals, listProperties, propertyKey } from "../deals";
import { dealName } from "../dealStanding";
import { addressCanMatch, addressMatches, addressWords, isMissingTable, type ListingFields } from "../listingsTable";
import { tenancyRentShown } from "../rentWords";
import { describePropertyFile, uploadsOn, type Seen } from "../propertyFile";
import { safeZone } from "../../../timezone";
import { dealOpen } from "./deal";

type Biz = { id: number; name?: string; timezone?: string | null };
/**
 * THE BUILDING ON HIS BOOKS, ITS TENANTS AND THE FILES FILED UNDER IT, for its file: the building by its #id (deals.ts), its
 * tenancies through the tenancy's store (by unit), his uploads under it through the upload's store. Null when it is not on
 * his books. A failed read throws (the caller says it could not be read).
 */
async function buildingRead(businessId: number, propertyId: number) {
  const p = (await listProperties(businessId)).find((x) => x.id === propertyId);
  if (!p) return null;
  const { tenancyRows } = await import("../tenancyStore");
  const { UPLOAD_STORE } = await import("../../../entities/horizontal/upload");
  // rule4-ok: a sort key: one with none sorts at the end; not a record's value
  const tenants = (await tenancyRows(businessId, { propertyId: [propertyId] })).sort((a, b) => (a.unit ?? "\uffff").localeCompare(b.unit ?? "\uffff"));
  const files = await UPLOAD_STORE.find(businessId, { propertyId: [propertyId] });
  if (!Array.isArray(files)) throw new Error(files.refused);
  const documents = files.map((f) => ({ fileName: String(f.facts.fileName ?? ""), label: (f.facts.label as string | null) ?? null, createdAt: f.bookkeeping.createdAt as Date }));
  return { property: p, tenants, documents };
}

const commas = (n: number) => Math.round(n).toLocaleString("en-US");
const day = (d: Date | string, tz: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz });

/** Every source on one property, gathered, compared and handed to Claude: by its building's #id, or by the address he said. Read only. */
async function propertyFile(biz: Biz, args: { address?: string; town?: string; files?: number[]; propertyId?: number }): Promise<string> {
  const byId = typeof args.propertyId === "number" ? args.propertyId : null;
  // A building named by its #id is looked up by its own address, as written on it.
  const onBooks = byId != null ? (await listProperties(biz.id)).find((p) => p.id === byId) : undefined;
  if (byId != null && !onBooks) return `There is no building #${byId} on your books, so nothing was gathered for it. Nothing was changed.`;
  const street = String(args.address ?? onBooks?.address ?? "").trim();
  const town = String(args.town ?? (args.address ? "" : onBooks?.city ?? "")).trim();
  if (addressWords(street).length < 2) return "Which property? Give me its street address and I will pull together everything on file about it.";
  const asked = town ? `${street}, ${town}` : street;
  const tz = safeZone(biz.timezone);

  // Its listings in the table, and each export's own reading of them.
  const seen: Seen[] = [];
  const listingKeys: string[] = [];
  let firstSeen: Date | null = null, lastSeen: Date | null = null, tableReady = true;
  try {
    const lead = addressWords(street)[0];
    // The town, when given, tells two streets of one name apart; a listing with no town stated stays in.
    // Through the stores (G3.14b): his listings at this address, and each file's reading of them.
    // Only the listings whose address can be this one, and only their readings, are read (fix 4: every listing and every reading of
    // the account was read, with their cells, to keep the few at one address).
    const { marketListings, marketReadings } = await import("../marketStore");
    const { listings, listingHistory } = await import("../../../../drizzle/schema");
    const { inArray } = await import("drizzle-orm");
    const rows = lead ? (await marketListings(biz.id, { where: addressCanMatch(listings.address, street) }))
      // resolver-ok: an address tied record to record (a listing, a building, a reading), not his words; the listing area's item 2.L (1aj), desk 1cf
      .filter((r) => addressMatches(r.address, street) && (!town || !r.town || r.town.trim().toLowerCase() === town.toLowerCase())) : [];
    listingKeys.push(...rows.map((r) => r.propertyKey));
    if (rows.length) {
      firstSeen = rows.map((r) => new Date(r.firstSeenAt)).sort((a, b) => a.getTime() - b.getTime())[0];
      lastSeen = rows.map((r) => new Date(r.lastSeenAt)).sort((a, b) => b.getTime() - a.getTime())[0];
      const keys = new Set(rows.map((r) => r.propertyKey));
      const hist = await marketReadings(biz.id, undefined, { where: [inList(listingHistory.propertyKey, Array.from(keys))] });
      for (const h of hist) {
        const fields = h.fields as ListingFields;
        // Each listing is its own reading.
        // rule4-ok: a reading with no file is what he said in chat, its own source; not a record's value
        seen.push({ file: h.fileName ?? "what you said", at: new Date(h.observedAt), address: fields.address, fields });
      }
    }
  } catch (e) {
    if (isMissingTable(e)) tableReady = false; else throw e;
  }

  // The building on the books, with its tenants and documents: by its id only (g9b-propertyid; G3.13: a read takes a name
  // only to list candidates). The address said lists the buildings on his books at that street, each with its id.
  const read = partsNotRead("the property file", biz.id);
  let several: string | null = null;
  const buildingId: number | null = byId;
  if (byId == null) {
    const all = (await read.part("your buildings", listProperties(biz.id), [] as Array<{ id: number; address: string; city?: string | null }>))
      .filter((p) => propertyKey(p.address, null) === propertyKey(street, null));
    if (all.length) several = `On your books at this street: ${all.map((p) => `${p.address}${p.city ? `, ${p.city}` : ""}`).join("; ")}. Its tenants, documents and notes are read by the building itself.`;
  }
  const detail = buildingId != null ? await read.part("the building on your books", buildingRead(biz.id, buildingId), null) : null;
  if (byId != null && !detail && !read.missed("the building on your books")) return `There is no building #${byId} on your books, so nothing was gathered for it. Nothing was changed.`;
  const building = detail ? {
    id: detail.property.id,
    line: `${detail.property.address}${detail.property.city ? `, ${detail.property.city}` : ""}${[detail.property.propertyType, detail.property.buildingSf ? `${commas(detail.property.buildingSf)} SF` : "", detail.property.yearBuilt ? `built ${detail.property.yearBuilt}` : "", detail.property.dockHighDoors != null ? `${detail.property.dockHighDoors} dock-high door${detail.property.dockHighDoors === 1 ? "" : "s"} in the building` : "", (detail.property as { managed?: boolean }).managed ? "managed by you" : ""].filter(Boolean).map((x) => `, ${x}`).join("")} (building id ${detail.property.id}).`,
    // In place by date; a lease still to start is on the file too, said as not in place yet (Bug 175).
    tenants: detail.tenants.filter((t) => t.status !== "past").map((t) => `${t.unit ? `${t.unit} ` : ""}${t.tenantName}${leaseState(t, dayIn(tz)) === "future" ? `, not in place yet${t.leaseStartOn ? `: lease starts ${leaseDaySaid(t.leaseStartOn)}` : ""}` : ""}${t.leaseEndOn ? `, lease to ${leaseDaySaid(t.leaseEndOn)}` : ""}${tenancyRentShown(t) ? `, rent ${tenancyRentShown(t)}` : ""}`),
    documents: detail.documents.map((d) => `${d.label ?? d.fileName} (${day(d.createdAt as never, tz)})`),
  } : null;
  // The fields he added on the building (G3.12), said with its line, figures first (customFields.ts, the one helper).
  if (building) {
    const { customLinesOf, customSentence } = await import("../../../entities/customFields");
    const added = await read.part("the fields you added to the building", customLinesOf(biz.id, ["property"], [building.id]), null);
    const sentence = customSentence(added?.get(building.id));
    if (sentence) building.line = `${building.line} ${sentence}`;
  }

  // Every deal on it: by the building's typed id on the deal (rule 14, 10-16: never by the address in a deal's title).
  const allDeals = (await read.part("the deals", listDeals(biz.id), [])) as Array<{ id: number; title: string; kind: string; stage: string; outcome?: string | null; stageTrack?: unknown; propertyId?: number | null; updatedAt?: Date | string | null; askingWords?: string | null }>;
  const { dealClientName } = await import("../activeClient");
  const { askingWordsOf } = await import("../listingDeals");
  const deals = await Promise.all(allDeals.filter((d) => !!building && d.propertyId === building.id)
    .map(async (d) => ({
      id: d.id, title: dealName(d.title, { id: d.id, address: building && d.propertyId === building.id ? detail?.property.address : null }),
      kind: String(d.kind), stage: String(d.stage), outcome: d.outcome ?? null, stageTrack: d.stageTrack ?? null, changed: d.updatedAt ? new Date(d.updatedAt) : null,
      client: await read.part("the clients on its deals", dealClientName(biz.id, d.id, d.kind), ""), asking: askingWordsOf(d),
    })));

  // THE BUILDING'S OWN DEALS IN PLAY ARE WHAT THIS TURN WORKED ON (the test lane's Flow 5, 10-15: its file pulled together,
  // then "fill my listing agreement for" it was turned back as "the last turn was not about" its listing). By the
  // building's typed id on the deal; a deal matched only by its title is not counted.
  const { workedOnDeal } = await import("../lastList");
  if (building) for (const d of allDeals) if (d.propertyId === building.id && dealOpen(d as never)) workedOnDeal(biz.id, d.id);

  // THE LETTERS, SURVEYS AND PAGES MADE ON IT, AND THE NOTES KEPT ON IT, BY ID (g9b-propertyid; rule 14): a document
  // filed on the building or on one of its deals, a note kept on the building or one of its deals, or linked to either.
  // Never by the address in their words: two "100 Main St" in two towns are two buildings, and neither's records show
  // on the other's file. With no building on the books, none is read as its.
  const db2 = await getDb();
  const dealIds = deals.map((d) => d.id);
  const bid = building?.id ?? null;
  // Put on one of its deals as well (a put_on link, a real foreign key).
  const docLinks = bid == null || !dealIds.length ? [] : [sql`exists (select 1 from "deliverableLinks" l where l."deliverableId" = ${deliverables.id} and l."role" = 'put_on' and l."removedAt" is null and ${inList(sql`l."dealId"`, dealIds)})`];
  const papers = bid == null || !db2 ? [] : (await read.part("the documents made on it", db2.select({ kind: deliverables.kind, title: deliverables.title, status: deliverables.status, createdAt: deliverables.createdAt })
    .from(deliverables).where(and(eq(deliverables.businessId, biz.id), notInArray(deliverables.status, ["failed", "withdrawn"]),
      or(eq(deliverables.propertyId, bid), ...(dealIds.length ? [inList(deliverables.dealId, dealIds)] : []), ...docLinks)))
    .orderBy(sql`${deliverables.id} desc`), []))
    .map((d) => ({ kind: d.kind, title: d.title, status: d.status, at: new Date(d.createdAt) }));

  // A note tied to the building or one of its deals (noteLinks, step 6): its tie rows through the tie's contract (none
  // taken off), by their typed ids; the notes through the note's contract, newest first.
  const notesOn = bid == null ? [] : (await read.part("the notes kept on it", (async () => {
    const ties = [...await rowsOf<typeof noteLinkRows.$inferSelect>(NOTE_LINK, biz.id, { propertyId: [bid] }),
      ...(dealIds.length ? await rowsOf<typeof noteLinkRows.$inferSelect>(NOTE_LINK, biz.id, { dealId: dealIds }) : [])];
    const tiedIds = Array.from(new Set(ties.map((t) => t.noteId)));
    return rowsOf<typeof notes.$inferSelect>(NOTE, biz.id, { status: ["active"] }, { where: [or(and(eq(notes.subjectType, "property"), eq(notes.subjectId, bid)),
      ...(dealIds.length ? [and(eq(notes.subjectType, "deal"), inList(notes.subjectId, dealIds))] : []), ...(tiedIds.length ? [inList(notes.id, tiedIds)] : [])) as SQL] });
  })(), []))
    // parse-only: whitespace
    .map((n) => ({ body: String(n.body ?? "").replace(/\s+/g, " ").trim(), at: new Date((n.updatedAt ?? n.createdAt) as never) }));

  // Kept before ids were: a document on no building and no deal, a note filed under a building by its name and no id.
  const untied = db2 ? {
    papers: (await read.part("the documents tied to no building", db2.select({ n: sql<number>`count(*)::int` }).from(deliverables)
      .where(and(eq(deliverables.businessId, biz.id), notInArray(deliverables.status, ["failed", "withdrawn"]), isNull(deliverables.propertyId), isNull(deliverables.dealId))), [{ n: 0 }]))[0]?.n ?? 0,
    notes: await read.part("the notes tied to no building",
      rowsOf(NOTE, biz.id, { status: ["active"] }, { where: [eq(notes.subjectType, "property"), isNull(notes.subjectId)] }).then((r) => r.length), 0),
  } : undefined;

  // What a listing broker said about its listings (brokerAnswers.ts), each answer with its date: by the listing's own
  // key, the export listings found above, never by the address in the answer.
  const keys = new Set(listingKeys.map((k) => k.slice(0, 200)));
  const brokerSaid = Array.from((await read.part("what the listing brokers said", allAnswers(biz.id), new Map<string, ListingAnswers>())).entries())
    .filter(([k]) => keys.has(k)).flatMap(([, a]) => a.answers.map((x) => answerForOwner(x, tz)));

  // His uploads that the search of his files returns for the address, and any Claude named.
  const leftOut: string[] = [];
  const meaning = { failed: false };
  const uploads = await uploadsOn(biz.id, asked, args.files, leftOut, meaning).catch((e) => { console.error(`[property file] biz=${biz.id} his files could not be searched:`, (e as Error)?.message); return null; });

  const said = `${describePropertyFile({ asked, seen, firstSeen, lastSeen, building, deals, papers, notes: notesOn, tableReady, brokerSaid, uploads, untied, several }, tz)}${read.parts.length ? `\n\n${read.note()}` : ""}`;
  // The fact for Claude: which reports' pages were not searched, and where what they hold is.
  return leftOut.length
    ? `${said}\n\nNot quoted from ${leftOut.length === 1 ? "its" : "their"} own pages: ${leftOut.map((n) => JSON.stringify(n)).join(", ")}.`
    : said;
}


export const PROPERTY_FILE_VIEWS: Record<string, ViewSpec> = {
  file: {
    one: false,
    form: {
      propertyId: z.number().int().positive().optional().describe("The building on his books, by #id."),
      address: z.string().trim().min(1).max(200).optional().describe("The street address he said, as he said it (a building not on his books too)."),
      town: z.string().trim().min(1).max(120).optional().describe("Its town, when he said one."),
      files: z.array(z.number().int().positive()).optional().describe("His uploads you know are about it, by #id."),
    },
    describe: "everything on file about one property (his exports, the building, its tenants, deals, documents, notes, a listing broker's answers, his uploads), each fact with where it came from and its date, what the sources disagree on and what none states",
    example: { say: "tell me everything we know about 3583 Venture Blvd in Hayward", args: { address: "3583 Venture Blvd", town: "Hayward" } },
    run: async (biz, _row, args, ctx) => ({ text: await propertyFile({ id: biz, timezone: ctx.tz }, args as never) }),
  },
};
