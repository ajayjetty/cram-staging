/**
 * A CLIENT PAGE THAT KEEPS ITSELF CURRENT (New feature 38; Next Phase - Planning Phase/
 * PLAN-new-feature-38-current-pages.md).
 *
 * CoStar changes daily and he uploads the newer export. Each client page with a property in it
 * is brought up to date from the listings table (New feature 43): a changed asking rent, SF,
 * lease structure, availability or broker is written onto the page, and a property missing from
 * a newer export of its own kind is marked "may have leased", never removed: the broker
 * decides. He is told once per upload, per client. Nothing is sent to any client.
 *
 * A private page stays private and is brought up to date. A PUBLISHED page is his client's and
 * changes only on his yes (rule 6; the five safety fixes, 10-17): it is not written here, he is
 * told what changed on it and that saying so updates it at the same link (fill_document client_page with
 * page "published", the page flow's own in-place update on his word). The survey is a composed
 * document with a written cover note, so it is not rewritten here either: he is told how many of
 * its properties changed.
 *
 * No model call: code compares the rows.
 */
import { backgroundWriteFailed } from "../../notRead";
import { and, or } from "drizzle-orm";
import { inList } from "../../inList";
import { getDb, getDeliverablesByBusinessId, insertFeedItem, updateDeliverable } from "../../db";
import { clientPageValuesOf, readDocumentValues, rewriteDocument } from "./documentValues";
import { sendPush } from "../../push";
import { logDone } from "../../today";
import { agentTypeFor } from "../../../shared/workOwners";
import { propertyKey } from "./exportInventory";
import { exportForUse } from "./understand";
import { rentText, sfText, valueFor, verdictFor, type ClientPageProperty, type ClientPageSections } from "./clientPage";
import type { ReadCriterion } from "./requirement";
import { readingOfFacts } from "./entities/search";
import { goneOfMark, optionOfListing, type ListingFields } from "./listingsTable";
import { listingIdsOf } from "./listingForms";
import { listingsOfIds } from "./listingSearch";
import { namePossessive } from "../../../shared/possessive";

/** One export read into the table just now. */
export type NewUpload = { documentId: number; fileName: string; observedAt: Date; kind: string | null; keys: Set<string> };
/** One listing of a building as the newest export writes it, with its own id when known (query_records' market_listing #ids). */
export type Candidate = { id?: string; fields: ListingFields };
/**
 * A building's current facts, from the listings table: its first listing's fields, and each listing of it in the newest
 * export with its own #id (`listings`).
 */
export type Current = { fields: ListingFields; lastSeenAt: Date; lastFileName: string | null; listings: Candidate[] };
/** The listing a page property was made from, read back by its id: its facts then, and whether its building had more than one listing then. */
export type Origin = { fields: ListingFields; several: boolean };

/** Every listing of a building in its newest export, each with its #id. Pure. */
export function listingsOf(cur: Current): Candidate[] {
  return cur.listings;
}

/**
 * The table's rows as buildings, keyed by the building (the key before "#", listingsTable.SPACE_MARK):
 * a building's spaces in its newest export are its listings together; a space last seen in an older
 * export is not one of them. A building with one row is that row. Pure.
 */
export function buildingsOf(rows: ReadonlyArray<readonly [string, Current]>): Map<string, Current> {
  const out = new Map<string, Current>();
  for (const [key, cur] of rows) {
    const b = key.split("#")[0];
    const had = out.get(b);
    if (!had || cur.lastSeenAt.getTime() > had.lastSeenAt.getTime()) { out.set(b, cur); continue; }
    if (cur.lastSeenAt.getTime() < had.lastSeenAt.getTime()) continue;
    out.set(b, { ...had, listings: [...had.listings, ...cur.listings] });
  }
  return out;
}

/** Two stated facts: equal (true), different (false), or one not stated (null). Pure. */
function sameFact(a: string | null | undefined, b: string | null | undefined): boolean | null {
  const x = String(a ?? "").trim().toLowerCase();
  const y = String(b ?? "").trim().toLowerCase();
  return !x || !y ? null : x === y;
}
const sameMoney = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.abs(a - b) < 0.005;

/**
 * WHICH LISTING IN THE NEWER EXPORT IS THE ONE ON THE PAGE (Bug 47 of the client-data list, 10-05):
 * the refresh took the building's first row, and a published page's sublet ($1.45, 3,900-4,400 SF)
 * was swapped for the same building's other listing ($2.60, 3,900-9,400 SF). The listing is known by
 * what it states of itself: direct or sublet, its floor or suite, its use (as the listing it was made
 * from wrote them when the page has its id, else as the page stored them), and its SF band and rent as
 * the page shows them. A building with one listing, then and now, is that listing. With several, the
 * one that agrees on every stated fact and keeps its SF band or its rent; more than one such, or none,
 * is not told, and the property is left as it was and said. Never the building's first row. Pure.
 */
export function whichListing(
  p: ClientPageProperty,
  cands: Candidate[],
  unit: "month" | "year" | null,
  origin?: Origin | null,
): { pick: Candidate } | { unsure: string } {
  const own = { leaseType: origin?.fields.leaseType ?? p.leaseType, floor: origin?.fields.floor ?? p.floor, spaceUse: origin?.fields.spaceUse ?? p.spaceUse };
  const agrees = (c: Candidate) => [sameFact(c.fields.leaseType, own.leaseType), sameFact(c.fields.floor, own.floor), sameFact(c.fields.spaceUse, own.spaceUse)].every((v) => v !== false);
  const band = (c: Candidate) => (p.sfMin != null || p.sfMax != null) && (c.fields.sfMin ?? null) === (p.sfMin ?? null) && (c.fields.sfMax ?? null) === (p.sfMax ?? null);
  const rent = (c: Candidate) => {
    const lo = inUnit(c.fields.rentMin, c.fields.rentUnit, unit);
    const hi = inUnit(c.fields.rentMax, c.fields.rentUnit, unit) ?? lo;
    // rule4-ok: which listing a page's space is, matched as the page kept its single rent; no value is said or judged
    return sameMoney(lo, p.rentMin) && sameMoney(hi, p.rentMax ?? p.rentMin);
  };
  if (cands.length === 1 && !origin?.several) {
    if (agrees(cands[0])) return { pick: cands[0] };
    return { unsure: "left as it was: its listing in your newest export is not stated as the same space as the one on the page (direct or sublet, floor or use differ), so nothing on it was changed. Check it with the listing broker." };
  }
  const ok = cands.filter(agrees);
  const exact = ok.filter((c) => band(c) && rent(c));
  if (exact.length === 1) return { pick: exact[0] };
  const either = ok.filter((c) => band(c) || rent(c));
  if (either.length === 1) return { pick: either[0] };
  return {
    unsure: `left as it was: the building has ${cands.length === 1 ? "one listing" : `${cands.length} listings`} in your newest export${origin?.several ? ` and had more than one when the page was made` : ""}, and which one is on the page could not be told from what the page holds, so nothing on it was changed. Check it, and make the page again from the listing you mean.`,
  };
}

/** The key a page's property is known by in the table: the same function the table uses. */
export const keyOfProperty = (p: Pick<ClientPageProperty, "address" | "zip">) =>
  propertyKey({ label: p.address, attributes: { postcode: p.zip } });

/** The attributes valueFor and verdictFor read, from a listing's fields: the listing as the comparison engine reads it (optionOfListing, from the contract). */
function attrsOf(f: ListingFields): Record<string, number | string | null> {
  return optionOfListing({ id: "", fileName: "", fields: f }).attributes;
}

/** A rent in the page's unit, from a listing quoted in its own. */
function inUnit(r: number | null, from: "month" | "year" | null, to: "month" | "year" | null): number | null {
  if (r == null) return null;
  if (!from || !to || from === to) return r;
  return Math.round((to === "year" ? r * 12 : r / 12) * 100) / 100;
}

/**
 * One page brought up to date. Pure: the page's sections, the current facts of its properties,
 * the uploads newer than the page, and the client's requirement. Returns the new sections and
 * the lines saying what changed (empty when nothing did).
 */
export function refreshSections(
  s: ClientPageSections,
  current: Map<string, Current>,
  uploads: NewUpload[],
  /** The needs the page was made for, as it kept them (typed); null for a page made before it kept them typed: its checks stay as they are. */
  criteria: ReadCriterion[] | null,
  since: Date,
  /** The listing each property was made from, by its listingId (listingsOfIds). */
  origins: Map<string, Origin> = new Map(),
): { sections: ClientPageSections; lines: string[]; unsure: string[]; relinked: boolean } {
  const newer = uploads.filter((u) => u.observedAt.getTime() > since.getTime());
  if (!newer.length) return { sections: s, lines: [], unsure: [], relinked: false };
  const unit = s.rentUnit;
  const lines: string[] = [];
  /** Properties left as they were because which listing is theirs could not be told: said to him, never on the page. */
  const unsure: string[] = [];
  let relinked = false;
  const properties = s.properties.map((p) => {
    const key = keyOfProperty(p);
    const cur = current.get(key);
    let next: ClientPageProperty = { ...p };
    const said: string[] = [];
    const which = cur && cur.lastSeenAt.getTime() > since.getTime()
      ? whichListing(p, listingsOf(cur), unit, p.listingId ? origins.get(p.listingId) : null)
      : null;
    if (which && "unsure" in which) {
      unsure.push(`${p.address}: ${which.unsure}`);
      return next;
    }
    if (cur && which) {
      const f = which.pick.fields;
      // The listing it is now, by its own id, so the next refresh reads it by id.
      if (which.pick.id && which.pick.id !== p.listingId) {
        next.listingId = which.pick.id;
        if (cur.lastFileName) next.sourceFile = cur.lastFileName;
        relinked = true;
      }
      const rentMin = inUnit(f.rentMin, f.rentUnit, unit);
      const rentMax = inUnit(f.rentMax, f.rentUnit, unit);
      const before = { sf: sfText(p), rent: rentText(p, unit), structure: p.leaseStructure, availability: p.availability, broker: p.leasingCompany };
      next = {
        ...next, sfMin: f.sfMin, sfMax: f.sfMax, rentMin, rentMax, leaseStructure: f.leaseStructure, availability: f.availability,
        leaseType: f.leaseType ?? p.leaseType ?? null, leaseTerm: f.leaseTerm ?? p.leaseTerm ?? null,
        leasingCompany: f.leasingCompany, contact: f.contact, contactPhone: f.contactPhone,
        // The listing broker's own "no longer available" (New feature 64) is newer than any
        // export that still lists it, and exports lag: it stands until he records otherwise.
        dockDoors: f.dockDoors ?? p.dockDoors, clearHeightFt: f.clearHeightFt ?? p.clearHeightFt, gone: p.confirmed?.gone ? p.gone : null,
        // His mark that the space is no longer available (spaceGone.ts) is said on the page and stands as his (10-23).
        ...(goneOfMark(f.offMarketAs, f.offMarketOn) ?? {}),
      };
      const after = { sf: sfText(next), rent: rentText(next, unit), structure: next.leaseStructure, availability: next.availability, broker: next.leasingCompany };
      const was = (v: string | null | undefined) => v ?? "not stated";
      if (before.rent !== after.rent) said.push(`asking rent ${was(before.rent)} to ${was(after.rent)}`);
      if (before.sf !== after.sf) said.push(`available ${was(before.sf)} to ${was(after.sf)}`);
      if (before.structure !== after.structure) said.push(`lease structure ${was(before.structure)} to ${was(after.structure)}`);
      if (before.availability !== after.availability) said.push(`availability ${was(before.availability)} to ${was(after.availability)}`);
      if (before.broker !== after.broker) said.push(`listing broker ${was(before.broker)} to ${was(after.broker)}`);
      if (p.gone && !p.confirmed?.gone) said.push("back in your newest export");
      // A broker's line about a rate the export has since changed is dropped: beside the new
      // figure it would read as current. His answer stays on the listing's own record.
      if (p.confirmed && !p.confirmed.gone && before.rent !== after.rent) { next.confirmed = null; said.push("the listing broker's earlier answer is off the page, since the asking rent changed"); }
      if (said.length && criteria) {
        next.checks = criteria.map((c) => ({ label: c.label, value: valueFor(c, next, attrsOf(f), unit), verdict: verdictFor(c, next, attrsOf(f)) }));
      }
    } else if (!p.gone) {
      // In none of the newer uploads, and one of them is an export of its kind: it may have leased.
      const kind = exportForUse(p.spaceUse ?? cur?.fields.spaceUse ?? "");
      const left = kind ? newer.find((u) => u.kind === kind && !u.keys.has(key)) : undefined;
      if (left) {
        next.gone = `Not in your newest ${kind} export (${left.fileName}); it may have leased. Confirm with the listing broker.`;
        said.push(`no longer in your newest ${kind} export, so it may have leased (marked on the page)`);
      }
    }
    if (said.length) lines.push(`${p.address}: ${said.join("; ")}`);
    return next;
  });
  if (!lines.length) return { sections: relinked ? { ...s, properties } : s, lines, unsure, relinked };
  const latest = newer.reduce((a, b) => (b.observedAt > a.observedAt ? b : a));
  return {
    unsure,
    relinked,
    sections: {
      ...s,
      properties,
      asOf: latest.observedAt.toISOString().slice(0, 10),
      sourceAt: latest.observedAt.toISOString(),
      updates: [...(s.updates ?? []), { at: new Date().toISOString(), file: latest.fileName, lines }],
    },
    lines,
  };
}

type SurveyProp = { address: string; propertyDescription?: string | null; spaces?: Array<{ sfMin?: number | null; sfMax?: number | null; rate?: string | null; serviceType?: string | null; dateAvailable?: string | null }> };

// parse-only: figures in a stored rate value
const moneyIn = (s: string | null | undefined) => (String(s ?? "").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/**
 * How many of a survey's properties changed or left since it was made: a newer upload stating a
 * different SF, rent, structure or availability, or a newer export of its kind without it. Pure.
 */
export function surveyChanges(
  props: SurveyProp[],
  rows: Array<{ propertyKey: string; address: string; fields: ListingFields; lastSeenAt: Date }>,
  uploads: NewUpload[],
  since: Date,
): number {
  const newer = uploads.filter((u) => u.observedAt.getTime() > since.getTime());
  const byAddress = new Map(rows.map((r) => [r.address, r] as const));
  let n = 0;
  for (const p of props) {
    const cur = byAddress.get(p.address);
    const sp = p.spaces?.[0] ?? {};
    if (cur && cur.lastSeenAt.getTime() > since.getTime()) {
      const f = cur.fields;
      const was = moneyIn(sp.rate);
      const now = [f.rentMin, f.rentMax].filter((x): x is number => x != null);
      const rentMoved = was.length > 0 && now.length > 0 && Math.abs(was[0] - now[0]) > 0.001;
      if (rentMoved || (sp.sfMin ?? null) !== f.sfMin || (sp.sfMax ?? null) !== f.sfMax
        || (sp.serviceType ?? null) !== f.leaseStructure || (sp.dateAvailable ?? null) !== f.availability) n++;
      continue;
    }
    // EMPTY MEANS UNKNOWN (build-1031 Rule 4): the space's own use; its description is never read as its use.
    const kind = exportForUse(cur?.fields.spaceUse ?? "");
    if (kind && cur && newer.some((u) => u.kind === kind && !u.keys.has(cur.propertyKey))) n++;
  }
  return n;
}

/** The listing each page property was made from, by its id: read strictly, and none when it cannot be read. */
async function originsOf(businessId: number, props: ClientPageProperty[]): Promise<Map<string, Origin>> {
  const ids = Array.from(new Set(props.flatMap((p) => listingIdsOf(p.listingId ?? ""))));
  const out = new Map<string, Origin>();
  if (!ids.length) return out;
  const { rows } = await listingsOfIds(businessId, ids);
  for (const r of rows) out.set(r.id, { fields: r.fields, several: false });
  return out;
}

/**
 * Every client page of the account against the uploads just read in. Writes the pages that
 * changed, then tells the owner once: the feed, Today's Done, and the phone. Never throws: an
 * upload must not fail for this.
 */
export async function refreshClientPages(businessId: number, uploads: NewUpload[]): Promise<number> {
  try {
    if (!uploads.length) return 0;
    const docs = await getDeliverablesByBusinessId(businessId);
    const pages = docs.filter((d) => d.kind === "client_page" && (d.status === "needs_owner" || d.status === "ready") && d.sections);
    const surveys = docs.filter((d) => d.kind === "availability_survey" && d.status !== "withdrawn" && d.status !== "failed");
    if (!pages.length && !surveys.length) return 0;
    // The needs each page was made for, and each survey's places as shown, from their own typed rows (documentValues.ts).
    const values = await readDocumentValues(businessId, [...pages, ...surveys].map((d) => d.id), ["requirement", "survey", "pageRows", "clientPage"]);
    const db = await getDb();
    if (!db) return 0;

    const said: string[] = [];
    // His listings through their store (G3.14b): for each page and survey only those it shows, by their keys or addresses in the
    // database (fix 4: every listing of the account was read, with its cells, to keep the few each one shows).
    const { marketListings } = await import("./marketStore");
    const { listings } = await import("../../../drizzle/schema");
    const { inArray, sql } = await import("drizzle-orm");
    let changed = 0;
    for (const page of pages) {
      const s = page.sections as ClientPageSections;
      /** His client already has this one: nothing on it changes without his yes. */
      const published = page.status === "ready";
      // The places the page shows, from its own typed rows; the page itself (its sections) is what is brought up to date.
      const keys = (values.get(page.id)?.pageRows ?? []).map(keyOfProperty);
      // A listing's key is "<building>#<its space>" (listingRows.ts): found by its building's key too.
      const wanted = new Set(keys);
      const rows = keys.length ? (await marketListings(businessId, { where: [or(inList(listings.propertyKey, Array.from(wanted)), inList(sql`split_part(${listings.propertyKey}, '#', 1)`, Array.from(wanted)))!] }))
        .filter((l) => wanted.has(l.propertyKey) || wanted.has(l.propertyKey.split("#")[0])) : [];
      // Each listing under its own #id, the one query_records gives and the page keeps.
      const current = buildingsOf(rows.map((r) => [r.propertyKey, { fields: r.fields as ListingFields, lastSeenAt: new Date(r.lastSeenAt), lastFileName: r.lastFileName, listings: [{ id: String(r.id), fields: r.fields as ListingFields }] }] as const));
      // The needs the page was made for, as it kept them, typed (10-16; its own rows since step 6). A page made with none
      // kept: its checks are left as they are.
      const kept = values.get(page.id)?.requirement;
      const requirement = kept ? readingOfFacts(kept) : null;
// rule4-ok: the window news is counted from: a page made before its source time was kept counts from its making (rule 18)
      const since = new Date(values.get(page.id)?.clientPage?.sourceAt ?? page.createdAt);
      const origins = await originsOf(businessId, values.get(page.id)?.pageRows ?? []);
      // The client the page names, from its own typed row.
      const client = values.get(page.id)?.clientPage?.client ?? "";
      const out = refreshSections(s, current, uploads, requirement ? requirement.criteria as ReadCriterion[] : null, since, origins);
      if (out.unsure.length) said.push(`${namePossessive(client)} page, not changed: ${out.unsure.join(". ")}`);
      if (!out.lines.length) {
        // Only the listing ids moved to the newest export's rows: kept, nothing on the page changed, nothing to say.
        if (out.relinked && !published) await rewriteDocument(businessId, page.id, { sections: out.sections }, clientPageValuesOf(out.sections));
        continue;
      }
      if (published) {
        // say-ok: a Today feed item he reads himself, not a tool result for Claude
        said.push(`${namePossessive(client)} published page, not changed (your client has it): ${out.lines.join(". ")}. Say "update ${namePossessive(client)} published page" to put these on it at the same link.`);
        continue;
      }
      await rewriteDocument(businessId, page.id, { sections: out.sections }, clientPageValuesOf(out.sections));
      changed++;
      said.push(`${namePossessive(client)} page: ${out.lines.join(". ")}.`);
      await logDone(businessId, {
        what: `Brought ${namePossessive(client)} page up to date from ${uploads[uploads.length - 1].fileName}: ${out.lines.length} change${out.lines.length === 1 ? "" : "s"}`,
        who: "crew", kind: "client_page_update", refType: "deliverable", refId: page.id, link: `/d/${page.slug}`,
      });
    }

    // A survey is not rewritten; he is told how many of its properties changed or left.
    for (const survey of surveys) {
      const props = ((values.get(survey.id)?.survey?.properties ?? []) as SurveyProp[]).filter((p) => p?.address);
      const since = new Date(survey.createdAt);
      if (!props.length || !uploads.some((u) => u.observedAt.getTime() > since.getTime())) continue;
      const addresses = new Set(props.map((p) => p.address));
      const rows = (await marketListings(businessId, { where: [inList(listings.address, Array.from(addresses))] })).filter((l) => addresses.has(l.address));
      const n = surveyChanges(props, rows.map((r) => ({ ...r, fields: r.fields as ListingFields, lastSeenAt: new Date(r.lastSeenAt) })), uploads, since);
      // say-ok: a Today feed item and push he reads himself, not a tool result for Claude
      if (n) said.push(`${survey.title}: ${n} of its properties changed or left the newest export; say "redo the survey" to bring it up to date.`);
    }

    if (!said.length) return changed;
    const text = `Brought up to date from your newest export:\n${said.map((l) => `- ${l}`).join("\n")}\nNothing was sent to any client.`;
    await insertFeedItem({
      businessId, feedType: "task_update", agentType: agentTypeFor("availability_report"),
      content: text, metadata: { cta: "Open your documents", link: "/app/library" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    if (changed) {
      void sendPush(businessId, {
        title: `${changed} client page${changed === 1 ? "" : "s"} updated`,
        body: said[0].slice(0, 140),
        data: { tab: "today" },
      }).catch((e) => backgroundWriteFailed("the phone notification", e));
    }
    console.log(`[clientPages] biz=${businessId} ${changed} page(s) brought up to date from ${uploads.map((u) => u.fileName).join(", ")}`);
    return changed;
  } catch (e) {
    console.error(`[clientPages] biz=${businessId} refresh failed:`, (e as Error)?.message);
    return 0;
  }
}
