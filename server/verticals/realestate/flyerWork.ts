/**
 * A property flyer, made from chat (make_flyer).
 *
 * Until 2026-09-29 "make me a flyer for 3300 Midvale" opened the documents desk, and the
 * desk lives only on the old Deals page, which the new app does not reach: the reply sent the
 * owner to "Deals → Documents → New document → Flyer", a path that is not there, and
 * email_document promised "say 'draft the flyer' and I will make one" with nothing that
 * could. So the flyer is made here, from what the deal already holds: its building, the size
 * and rate on its latest round, and the business's own contact line. It is filed ON the deal
 * (its dealId column, as the letter of intent is), so "email the flyer on 3300 Midvale to …"
 * finds it with email_document and holds it for the owner's send.
 *
 * Nothing is invented: the flyer prints what is on file, and the reply names what is not
 * (photos, features) rather than letting a generator fill the gap.
 */
import type { DiffCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { getBusinessById, getBusinessDocumentOf, getDeliverablesByBusinessId, insertFeedItem, updateDeliverable } from "../../db";
import { fileDocument, readDocumentValues, writeDocumentValues, type FlyerValues } from "./documentValues";
import { ENV } from "../../_core/env";
import { publishDeliverable, readyLine } from "../../deliverables/publish";
import { flattenSections } from "../../recall";
import { indexChunks, splitIntoChunks } from "../../retrieval/index";
import { workerView } from "../../workerView";
import { replyWithCard } from "./cardText";
import { dealOfCall } from "./dealWork";
import { getDeal, getProperty } from "./deals";
import { SALE_KINDS } from "./dealFacts";
import { latestVersion } from "./dealTerms";
import { documentSlug } from "./docSlug";
import { composeFlyer, purposeSaid, type FlyerInputs, type FlyerSections } from "./flyer";
import { dealSpecs, specLines, specsForClaude } from "./listingSpecs";
import { listingFacts, propertyFacts, PROPERTY_KIND_WORDS } from "./entities";
import { askingWordsOf } from "./listingDeals";
import { spaceSizeOf } from "./listingDeals";
import { forClaude } from "../../whichOne";
import { couldNotRead, backgroundWriteFailed } from "../../notRead";
import { DEFAULT_TEMPLATE, type PageTemplate } from "../../pageDesign";
import { flyerDrawn } from "./designedPages";
import { lookNamed, notPhotosLine, ownPagePhotos, templateLine } from "../../pageLook";
import { markStoppedForCorrection } from "../../_core/turnPayload";
/** A stop asking for a corrected call, typed for the loop (turnPayload.ts markStoppedForCorrection): its resend runs again. */
const stopped = (text: string): string => { markStoppedForCorrection(); return text; };

type Biz = { id: number; name: string };
export type MakeFlyerArgs = {
  deal?: string; note?: string; /** The deal by its #id, when a reply named one (item 74, 10-05). */ dealId?: number | string;
  /** His photos by #id, the first on the cover (the owner's word, 10-11 night: photos on every page). */ mediaIds?: Array<number | string>;
  /** The look he named. */ look?: string;
  /** Bullet lines to leave off, each exactly as an earlier result listed it (#3743); [] puts every one back. */ leaveOff?: unknown;
};

const pick = (terms: Record<string, unknown>, ...keys: string[]): string | null => {
  for (const k of keys) {
    const v = terms[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
};

/** The flyer's facts, from the deal, its building and its latest round. Pure, so it is tested. */
const LISTING_KINDS_FOR_FLYER = new Set(["listing_lease", "listing_sale"]);

export function flyerInputsFrom(input: {
  deal: { title: string; kind: string; notes?: string | null; askingWords?: string | null };
  property?: { name?: string | null; address?: string | null; city?: string | null; state?: string | null; propertyType?: string | null; buildingSf?: number | null } | null;
  terms?: Record<string, unknown> | null;
  business?: { name?: string | null; phone?: string | null; email?: string | null } | null;
  note?: string | null;
  /** The size of the space the deal is on, the deal's own spaceSf (listingDeals.ts spaceSizeOf); null when none was given. */
  space?: { sf: number | null } | null;
}): FlyerInputs {
  const { deal, property, business } = input;
  // The listing's and the building's facts, read through their contracts (entity contracts, 10-17).
  const lf = listingFacts(deal as unknown as Record<string, unknown>);
  const pf = property ? propertyFacts(property as unknown as Record<string, unknown>) : null;
  const kindWords = pf?.facts.propertyType ? PROPERTY_KIND_WORDS[pf.facts.propertyType as keyof typeof PROPERTY_KIND_WORDS] : String(pf?.untyped.propertyType ?? "");
  const terms = { ...(input.terms ?? {}) };
  const sale = SALE_KINDS.has(deal.kind);
  const street = (property?.address ?? "").trim();
  const place = [property?.city, property?.state].filter((s) => s && String(s).trim()).join(", ");
  const address = [street, place].filter(Boolean).join(", ") || deal.title;
  // A FLYER SHOWS THE LISTING'S OWN TERMS, NEVER OUR CLIENT'S OFFER (item 75, 10-05: on a tenant-rep
  // deal it printed the client's $1.80 NNN for 4,400 SF as the building's "For Lease" rate). Only a
  // listing's terms are printed; on any other deal the rate and the size come from nothing of the round.
  if (!LISTING_KINDS_FOR_FLYER.has(deal.kind)) for (const k of Object.keys(terms)) delete (terms as Record<string, unknown>)[k];
  // THE SPACE'S OWN SIZE, AND NOTHING ELSE (the owner, 10-16, #3798/#3801: the flyer printed the building's 6,000 for
  // Suite A's 2,400). The deal's spaceSf only; with none, the flyer prints no size. Never the building's row.
  const spaceSf = input.space?.sf ?? null;
  const size = pick(terms, "premises")
    ?? (spaceSf ? `${Number(spaceSf).toLocaleString("en-US")} SF` : null);
  return {
    propertyName: (property?.name ?? "").trim() || deal.title,
    address,
    purpose: sale ? "for_sale" : "for_lease",
    // THE LISTING'S CURRENT ASKING IS ITS OWN COLUMN (g12): on a listing, the deal's asking as kept, and nothing else.
    askingPrice: LISTING_KINDS_FOR_FLYER.has(deal.kind) ? askingWordsOf(deal) : sale ? pick(terms, "purchasePrice", "price") : pick(terms, "baseRate"),
    availableSf: size,
    propertyType: kindWords.trim() || pick(terms, "use"),
    // A LISTING'S SPECS AS HE STATED THEM (listingSpecs.ts; #3742), kept by the deal's update op, printed one to a line.
    features: LISTING_KINDS_FOR_FLYER.has(deal.kind) ? specLines(dealSpecs(lf.facts)) : [],
    highlights: [],
    contactName: business?.name ?? null,
    contactPhone: business?.phone ?? null,
    contactEmail: business?.email ?? null,
    notes: input.note?.trim() || null,
  };
}

/**
 * EVERY LINE THE FLYER PRINTS, said for Claude (the realtor's #3742: Claude said it had not seen whether lines showed and
 * asked him to check). Read from what composeFlyer made and what the layout adds around it, so nothing is guessed. Pure.
 */
/** `reach`: the business's phone and email on file, which the designed page's contact falls back to (designedPages.ts). */
export type FlyerReach = { phone?: string | null; email?: string | null } | null | undefined;
/** What the designed page draws for this flyer, read from its own blocks (designedPages.ts flyerDrawn). Pure. */
const drawnOf = (s: FlyerSections, template: string, businessName: string | null | undefined, reach: FlyerReach, photos: number) =>
  flyerDrawn({ ...s, template }, { name: businessName ?? "", phone: reach?.phone ?? null, email: reach?.email ?? null }, photos);

export function flyerPrintedLines(s: FlyerSections, opts: { businessName?: string | null; template?: string | null; photos: number; reach?: FlyerReach }): string[] {
  const c = s.contact;
  // THE DESIGNED PAGE SAYS ONLY WHAT IT DRAWS (the test lane, 10-15: a "Talk to ..." heading was named that the page,
  // with no phone, email or licence, left off): its contact, headings and foot read from its own blocks.
  const d = opts.template ? drawnOf(s, opts.template, opts.businessName, opts.reach, opts.photos) : null;
  if (d) return [
    purposeSaid(s.purpose) ? `badge "${purposeSaid(s.purpose)}"` : "no badge (lease or sale not on file)",
    `headline "${s.headline}"`,
    s.address ? `address "${s.address}"` : "",
    ...s.facts.map((f) => `${f.label} "${f.value}"`),
    s.blurb ? `blurb "${s.blurb}"` : "",
    ...s.features.map((f) => `bullet "${f}"`),
    d.topCall ? `button at the top "${d.topCall}"` : "",
    `the printed page's headings: ${d.printed.map((x) => `"${x}"`).join(", ") || "none"}${d.webOnly.length ? `; on the web page only: ${d.webOnly.map((x) => `"${x}" (answers from the lines above)`).join(", ")}` : ""}`,
    d.contact.length ? `contact band: ${d.contact.join(", ")}` : "no contact band (no phone, email or licence on file for it)",
    d.footer.length ? `footer ${d.footer.map((x) => `"${x}"`).join(", ")}` : "",
    opts.photos ? `${opts.photos} photo${opts.photos === 1 ? "" : "s"}` : "no photo: the top is words only",
  ].filter(Boolean);
  return [
    purposeSaid(s.purpose) ? `badge "${purposeSaid(s.purpose)}"` : "no badge (lease or sale not on file)",
    `headline "${s.headline}"`,
    s.address ? `address "${s.address}"` : "",
    ...s.facts.map((f) => `${f.label} "${f.value}"`),
    s.blurb ? `blurb "${s.blurb}"` : "",
    ...s.features.map((f) => `bullet "${f}"`),
    `contact "${c.name ?? opts.businessName ?? ""}"`,
    [c.phone, c.email].filter(Boolean).length ? `"${[c.phone, c.email].filter(Boolean).join(" · ")}"` : "",
    c.name && opts.businessName ? `"${opts.businessName}"` : "",
    c.licenseNumber ? `"Licence ${c.licenseNumber}"` : "",
    opts.photos ? `${opts.photos} photo${opts.photos === 1 ? "" : "s"}` : "no photo: a plain band in place of the cover",
  ].filter(Boolean);
}

/**
 * What the flyer could not print, said plainly so the owner can add it. A deal that is no listing has no asking price
 * to print, and its offer figures never go on a flyer (the desk, 10-13): the price is not named as missing there. Pure.
 */
export function flyerGaps(inputs: FlyerInputs, opts: { asking?: boolean } = {}): string[] {
  const gaps: string[] = [];
  if (!inputs.availableSf) gaps.push("the size");
  if (!inputs.askingPrice && opts.asking !== false) gaps.push(inputs.purpose === "for_sale" ? "the price" : "the rate");
  if (!inputs.photoAssetIds?.length) gaps.push("photos");
  return gaps;
}

export async function execMakeFlyer(biz: Biz, args: MakeFlyerArgs, said = ""): Promise<string> {
  const found = await dealOfCall(biz.id, args.deal, undefined, args.dealId as never);
  if ("ask" in found) { markStoppedForCorrection(); return found.ask; }
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that deal on the record.";

  // Read strictly (G8): a failed read makes no flyer, never one without the building, the terms or his name.
  let property: Awaited<ReturnType<typeof getProperty>> | null, round: Awaited<ReturnType<typeof latestVersion>>, business: Awaited<ReturnType<typeof getBusinessById>>;
  try {
    [property, round, business] = await Promise.all([
      deal.propertyId ? getProperty(biz.id, deal.propertyId) : Promise.resolve(null),
      latestVersion(biz.id, deal.id, deal.kind),
      getBusinessById(biz.id),
    ]);
  } catch { return couldNotRead("the deal's building, its latest terms or your business details, so no flyer was made"); }
  // A line for the flyer is the owner's own words or nothing.
  const note = (args.note ?? "").trim();
  const space = spaceSizeOf(deal);
  const inputs = flyerInputsFrom({
    deal, property, business, space,
    terms: (round?.terms ?? {}) as Record<string, unknown>,
    note: note || null,
  });
  return makeAndFile(biz, business, inputs, args, { kind: "deal", id: deal.id, title: deal.title, listing: LISTING_KINDS_FOR_FLYER.has(deal.kind) }, said);
}

/**
 * THE FIGURES OF A FILE ON FILE, AS CLAUDE READ THEM (the tester's #3574, 10-13: "Make me a flyer for 415 Tolliver
 * Court" with its brochure in his files made a flyer with no size, rent or price and a drawn cover, and only then offered
 * to read the brochure). Claude opens the file and passes what it prints, each as printed; no word is read by code. Code
 * checks the shape only: the file's #id, lease or sale, and short strings. Pure.
 */
export type FlyerFacts = { fileId?: unknown; name?: unknown; propertyName?: unknown; address?: unknown; purpose?: unknown; price?: unknown; size?: unknown; type?: unknown; features?: unknown };
export function flyerFactsArg(v: unknown): { fileId: number; facts: Partial<FlyerInputs> } | { bad: string; onlyFileId?: true } {
  const f = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as FlyerFacts;
  // parse-only: an id with its #
  const fileId = Number(String(f.fileId ?? "").trim().replace(/^#/, ""));
  // ONLY THE FILE'S ID MISSING, THE FIGURES READ (the desk, 10-14, from the tester's #3642: told to read the file again,
  // Claude spent two more rounds reading what it had already read): said as that one field.
  const read = [f.name, f.propertyName, f.address, f.price, f.size, f.type].some((x) => typeof x === "string" && x.trim());
  if (!Number.isInteger(fileId) || fileId <= 0) return { bad: `facts.fileId came as "${String(f.fileId ?? "")}": it is the #id of the file the figures were read from`, ...(read ? { onlyFileId: true as const } : {}) };
  // Whole, never cut mid-word (the desk's order 6, the owner's go, 10-14): a page shows the whole of what it says, or leaves the item off.
  const said = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
  const purpose = String(f.purpose ?? "").trim().toLowerCase();
  if (purpose && purpose !== "lease" && purpose !== "sale") return { bad: `facts.purpose came as "${String(f.purpose)}": it is lease or sale` };
  // At most ten, as the flyer itself takes (flyer.ts); each whole.
  const features = (Array.isArray(f.features) ? f.features : []).map((x) => said(x)).filter((x): x is string => !!x);
  return {
    fileId,
    facts: {
      // The building's own name as the file prints it (the desk, 10-13: a flyer without it is the first thing he'd notice).
      ...(said(f.name ?? f.propertyName) ? { propertyName: said(f.name ?? f.propertyName)! } : {}),
      ...(said(f.address) ? { address: said(f.address)! } : {}),
      ...(purpose ? { purpose: purpose === "sale" ? "for_sale" : "for_lease" } : {}),
      askingPrice: said(f.price), availableSf: said(f.size), propertyType: said(f.type), features,
    },
  };
}

/** make_flyer with no deal and the figures of a file on file: the same flyer, printed from what the file says. */
export async function execMakeFlyerFromFile(biz: Biz, args: MakeFlyerArgs & { facts?: unknown }, said = ""): Promise<string> {
  const read = flyerFactsArg(args.facts);
  if ("bad" in read) return stopped(`No flyer was made: the figures from the file did not come through.\n\n${forClaude(read.onlyFileId
    ? `${read.bad}. Call make_flyer again now with the same facts and facts.fileId set to that #id; the file need not be read again.`
    : `${read.bad}. Read the file (open_files) and call make_flyer again with facts as it prints them.`)}`);
  let file: Awaited<ReturnType<typeof getBusinessDocumentOf>>;
  try { file = await getBusinessDocumentOf(biz.id, read.fileId); }
  catch { return "Your files could not be read just now, so no flyer was made. That is a fault on our side. Try again in a moment."; }
  if (!file) return stopped(`There is no file #${read.fileId} on file. No flyer was made.`);
  let business: Awaited<ReturnType<typeof getBusinessById>>;
  try { business = await getBusinessById(biz.id); }
  catch { return couldNotRead("your business details, so no flyer was made"); }
  const fileName = String((file as { fileName?: string | null }).fileName ?? `file #${read.fileId}`);
  // The building's name as the file names it; none named is not on file (Rule 4, the desk's ruling 10-30: never its address or the file's name).
  const name = read.facts.propertyName ?? "";
  const inputs: FlyerInputs = {
    propertyName: name,
    address: read.facts.address ?? "",
    purpose: read.facts.purpose ?? null,
    askingPrice: read.facts.askingPrice ?? null,
    availableSf: read.facts.availableSf ?? null,
    propertyType: read.facts.propertyType ?? null,
    features: read.facts.features ?? [],
    highlights: [],
    contactName: business?.name ?? null,
    contactPhone: business?.phone ?? null,
    contactEmail: business?.email ?? null,
    notes: (args.note ?? "").trim() || null,
  };
  return makeAndFile(biz, business, inputs, args, { kind: "file", id: read.fileId, title: inputs.propertyName, fileName }, said);
}

type FlyerSource = { kind: "deal"; id: number; title: string; /** A listing's own deal: it has an asking price to print. */ listing: boolean } | { kind: "file"; id: number; title: string; fileName: string };

/**
 * THE PAGE FACTS OF A FLYER (the realtor's #3743: "review the flyer" had nothing to read back, so Claude built a file of
 * its own). The page count, the sections in order and the placeholders, read from what was composed and stored and from
 * what the layout does with it (render.ts renderFlyer, designedPages.ts renderFlyerDesigned). Pure.
 */
export function flyerPageFacts(s: FlyerSections & { template?: string | null }, businessName?: string | null, reach?: FlyerReach): string {
  const photos = (s.photoAssetIds ?? []).length;
  if (s.template) {
    // The sections after the top are the blocks the page draws, by their headings (designedPages.ts flyerDrawn).
    const d = drawnOf(s, s.template, businessName, reach, photos);
    const parts = [
      `top: badge, headline and address${photos ? " on his first photo" : ", no photo"}${s.facts.length ? `, with the first ${Math.min(3, s.facts.length)} facts` : ""}`,
      ...d.printed,
      ...d.webOnly.map((x) => `${x} (web page only, left off the print)`),
      d.contact.length ? "contact band" : "",
    ].filter(Boolean);
    return `the ${s.template.split("_").join(" ")} design, a web page that also prints; its printed page count is not measured. Sections in order: ${parts.join("; ")}. Placeholders: none; a section with nothing to show is left off.`;
  }
  const blanks = s.facts.length ? (4 - (s.facts.length % 4)) % 4 : 0;
  const parts = [
    `cover band: badge, headline, address${photos ? ", on his first photo" : ", a plain colour band with no photo"}`,
    s.facts.length ? `facts strip (${s.facts.length})` : "",
    s.blurb ? "blurb" : "",
    s.features.length ? `bullets (${s.features.length})` : "",
    photos > 1 ? `photos beside the bullets (${photos - 1})` : "",
    "contact band",
  ].filter(Boolean);
  return `one Letter page. Sections in order: ${parts.join("; ")}. Placeholders: ${[blanks ? `${blanks} empty cell${blanks === 1 ? "" : "s"} closing the facts strip's row` : "", photos ? "" : "no photo on the cover"].filter(Boolean).join("; ") || "none"}.`;
}

/** For Claude: every line the flyer prints and its page facts, so a review is answered from them, never by opening its link. */
export function flyerReviewForClaude(s: FlyerSections & { template?: string | null }, businessName: string | null, reach?: FlyerReach): string {
  const photos = (s.photoAssetIds ?? []).length;
  return forClaude(`the flyer prints exactly these lines, and nothing else: ${flyerPrintedLines(s, { businessName, template: s.template ?? null, photos, reach }).join("; ")}. Its page: ${flyerPageFacts(s, businessName, reach)} A review of it is answered from these; its link is never opened.`);
}

/** For Claude: how a flyer is changed (#3743). */
export const FLYER_REDO = forClaude(`a flyer is changed by calling make_flyer again (specs fixed first by change_record {"kind":"deal","targetId":<the listing's #id>,"op":"update","patch":{...}}, each spec its own field; leaveOff with a bullet exactly as listed; look for a new look); it makes it again from what is stored and keeps this one marked replaced. Never build a file yourself: a file made in your sandbox is not his flyer.`);

/** The flyer made, filed and said: on a deal (filed on it), or from a file (filed with the file's id). */
async function makeAndFile(biz: Biz, business: Awaited<ReturnType<typeof getBusinessById>> | undefined, inputs: FlyerInputs, args: MakeFlyerArgs, on: FlyerSource, said = ""): Promise<string> {
  // Filed on the deal, or with the file it was read from; said by the deal's title or the file's name.
  const tie = on.kind === "deal" ? { dealId: on.id } : { fromFileId: on.id };
  // The record it is made from, by its own column: the deal, or the upload its figures were read from.
  const fromRecord = on.kind === "deal" ? { dealId: on.id } : { fromUploadId: on.id };
  const sameSource = (d: { dealId: number | null; fromUploadId: number | null }) => on.kind === "deal" ? d.dealId === on.id : d.fromUploadId === on.id;
  // A FLYER MADE AGAIN IS A NEW VERSION, AND THE EARLIER ONE IS KEPT (the desk, 10-13; never wiped): said, by its #id.
  // Read before this one is filed; a failed read makes no flyer (G8): taken as "none earlier", the earlier one was
  // never marked replaced and its photos and line were lost.
  let all: Array<{ id: number; kind: string; status: string; dealId: number | null; fromUploadId: number | null }>;
  // The flyers of this source, each with its own values (what it printed, his line, his photos, its look and copy).
  let flyers: Map<number, FlyerValues>;
  try {
    all = await getDeliverablesByBusinessId(biz.id);
    const mine = all.filter((d) => d.kind === "flyer" && sameSource(d)).map((d) => d.id);
    const values = await readDocumentValues(biz.id, mine, ["flyer"]);
    flyers = new Map(mine.map((id) => [id, (values.get(id)?.flyer ?? {}) as FlyerValues] as const));
  }
  catch { return "I could not read your documents just now, so no flyer was made. That is a fault on our side. Try again in a moment."; }
  const before = all.filter((d) => d.kind === "flyer" && sameSource(d)).sort((a, b) => b.id - a.id);
  const earlier = before[0] ?? null;
  // A CHANGE TO A FLYER IS THE FLYER MADE AGAIN FROM WHAT IT STORED (the realtor's #3743): what this call does not pass
  // (his photos, his line, the bullets left off) is the earlier one's; what the record holds is read fresh.
  const was = (earlier ? flyers.get(earlier.id) ?? {} : {}) as { photoAssetIds?: unknown; notes?: unknown; leaveOff?: unknown };
  if (!inputs.notes && typeof was.notes === "string" && was.notes.trim()) inputs.notes = was.notes.trim();
  const leaveOff = (Array.isArray(args.leaveOff) ? args.leaveOff : args.leaveOff == null && Array.isArray(was.leaveOff) ? was.leaveOff : [])
    .map((x) => String(x ?? "").trim()).filter(Boolean);
  // parse-only: features Claude named to leave off, compared whole
  if (leaveOff.length) inputs.features = (inputs.features ?? []).filter((f) => !leaveOff.includes(f.trim()));
  inputs.leaveOff = leaveOff;
  // His photos by the #ids Claude passed, each read from HIS library; one that is not his photo is left off and said.
  const passed = (args.mediaIds ?? []).filter((x) => String(x ?? "").trim());
  const asked = passed.length ? passed : Array.isArray(was.photoAssetIds) ? (was.photoAssetIds as Array<number | string>) : [];
  // His photos pending or ready, the desk's A (pageLook.ts ownPagePhotos); a failed read of his library makes no flyer.
  let mine: Awaited<ReturnType<typeof ownPagePhotos>>;
  try { mine = asked.length ? await ownPagePhotos(biz.id) : new Map(); }
  catch { return "I could not read your photo library just now, so no flyer was made. That is a fault on our side. Try again in a moment."; }
  // parse-only: an id with its #
  const media = asked.map((id) => mine.get(Number(String(id).trim().replace(/^#/, ""))) ?? null);
  inputs.photoAssetIds = media.filter((m): m is NonNullable<typeof m> => !!m).map((m) => m.id);
  // parse-only: an id with its #
  const notPhotos = asked.filter((_, i) => !media[i]).map((x) => `#${String(x).replace(/^#/, "")}`);
  // The new design (pageDesign.ts): the look he named, else the look of this deal's latest
  // flyer, else the default (the desk's B, 10-11 night: each flyer is its own row, so "make it again" has no page to
  // keep its look; it takes the last one's). His documents are read strictly: a failed read is said, never a default.
  const named = lookNamed(args.look);
  // The look of this source's newest flyer drawn in one (its look column), read with the flyers above.
  const lastLook = !named
    ? before.map((d) => flyers.get(d.id)?.look).find((look) => !!look) ?? undefined
    : undefined;
  const template: PageTemplate = named ?? lookNamed(lastLook) ?? DEFAULT_TEMPLATE;

  const slug = documentSlug("flyer", inputs.propertyName);
  const row = await fileDocument({
    businessId: biz.id, kind: "flyer", title: `Flyer: ${inputs.propertyName}`.slice(0, 240),
    status: "draft", ...fromRecord, slug,
  }, { flyer: inputs });
  if (!row) return "I could not start the flyer just now. Nothing was made; try again in a moment.";

  let gate: Awaited<ReturnType<typeof publishDeliverable>>;
  let composed: FlyerSections;
  try {
    // The one-page flyer carries four photographs (composeFlyer); the brochure in the new design shows his twelve.
    // Made again on his words: the writer gets them and the earlier flyer's copy, and changes only what they ask (FlyerAgain).
    const copyNow = earlier ? flyers.get(earlier.id) ?? null : null;
    const again = said.trim() && typeof copyNow?.headline === "string" && typeof copyNow?.blurb === "string" ? { headline: copyNow.headline, blurb: copyNow.blurb, said: said.trim() } : null;
    composed = await composeFlyer(workerView((business ?? biz) as never), inputs, again);
    const sections = { ...composed, template, photoAssetIds: inputs.photoAssetIds ?? [] };
    // Its look, and the headline and blurb written for it, read back when it is made again (typed, step 6).
    await writeDocumentValues(biz.id, row.id, { flyer: { look: template, headline: composed.headline, blurb: composed.blurb } });
    gate = await publishDeliverable({ outbound: true,
      businessId: biz.id, deliverableId: row.id, sections: sections as never,
      checkText: (sections as { checkText?: string }).checkText ?? "",
    });
    void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
      sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
    }))).catch((e) => backgroundWriteFailed("indexing the flyer for search", e));
  } catch (e: unknown) {
    await updateDeliverable(biz.id, row.id, { status: "failed" } as never).catch((e) => backgroundWriteFailed("marking the flyer as failed", e));
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[flyer] biz=${biz.id} ${on.kind}=${on.id} failed: ${why}`);
    return `I could not make the flyer for **${on.title}**: ${why}. Nothing was made or sent.`;
  }

  // THE EARLIER DRAFTS ARE KEPT AS REPLACED, as letters are (records.ts supersede through change_record), never deleted.
  // Read back: replaced only when the record says so.
  const replaced: number[] = [];
  const notReplaced: number[] = [];
  // Marked, but the read back failed: not said as replaced nor as not (G8).
  const unchecked: number[] = [];
  const open = before.filter((d) => d.status !== "superseded" && d.status !== "withdrawn" && d.status !== "failed");
  if (open.length) {
    const { execChangeRecord } = await import("../../records/change");
    const REAL_ESTATE_KINDS = (await import("../../records/registry")).kindsFor((await import("./index")).REAL_ESTATE_MODULE);
    for (const d of open) {
      await execChangeRecord(biz.id, { kind: "document", targetId: d.id, op: "supersede", patch: { by: row.id }, reason: `the flyer was made again as #${row.id}` }, "the flyer made again", REAL_ESTATE_KINDS)
        // Checked by the read back below and said as not replaced; the fault goes to our log.
        .catch((e: unknown) => console.error(`[flyer] biz=${biz.id} #${d.id} could not be marked replaced: ${(e as Error)?.message ?? String(e)}`));
      let now: { id: number; status: string } | undefined;
      try { now = ((await getDeliverablesByBusinessId(biz.id)) as Array<{ id: number; status: string }>).find((x) => x.id === d.id); }
      catch { unchecked.push(d.id); continue; }
      (now?.status === "superseded" ? replaced : notReplaced).push(d.id);
    }
  }

  const held = !!gate.confidentiality?.needsOwner;
  const gaps = flyerGaps(inputs, { asking: on.kind !== "deal" || on.listing });
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("property_flyer"),
    content: `📄 Made a flyer for ${on.title}.${gate.flags ? ` ${gate.flags} thing(s) to look at before it goes out.` : ""}`,
    metadata: { deliverableId: row.id, ...tie },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

  // parse-only: trailing slash on a URL
  const base = `${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}`;
  // THE WEB LINK AND THE PDF, ALWAYS BOTH (fix round 4, item 4): the PDF link is given only when this server can make PDFs; when
  // it cannot, the reason is said beside the web link.
  const { checkPdfRenderer, pdfDisabled } = await import("../../deliverables/pdf");
  const pdfReady = await checkPdfRenderer();
  const pdfWhyNot = pdfReady ? null : pdfDisabled() ? "PDF export is turned off on this app" : "the PDF maker is not installed on this app";
  const printed = [
    ["Address", inputs.address],
    ["Size", inputs.availableSf],
    [inputs.purpose === "for_sale" ? "Price" : "Rate", inputs.askingPrice],
    ["Use", inputs.propertyType],
    ["Contact", [inputs.contactName, inputs.contactPhone, inputs.contactEmail].filter(Boolean).join(" · ") || null],
  ] as const;
  const card: DiffCard = {
    kind: "diff",
    title: row.title,
    subtitle: on.kind === "deal" ? on.title : `From ${on.fileName}`,
    status: held ? { label: "Worth a look first", tone: "warn" } : { label: "Ready to send", tone: "good" },
    // ONLY WHAT THE FLYER PRINTS (the desk, 10-13, from the night pictures' V25: a flyer goes out to others, so "not on
    // file" never shows on it; a line with nothing is left off). What is missing is said in the reply, to him.
    changes: printed.filter(([, value]) => value).map(([name, value]) => ({ field: name, after: String(value) })),
    approve: { label: "Approve and email it", say: `Email the flyer for ${on.title}`, confirm: "It is held for your send; nothing leaves yet." },
    links: [
      { label: "Web page", url: base, primary: !pdfReady, icon: "open" },
      ...(pdfReady ? [{ label: "Open PDF", url: `${base}.pdf`, primary: true, icon: "open" as const }, { label: "Download PDF", url: `${base}.pdf?download=1`, icon: "download" as const }] : []),
      ...(on.kind === "deal" ? [{ label: "View deal", link: `/deals/${on.id}`, icon: "deal" as const }] : []),
    ],
    note: "Nothing has been sent.",
    agent: agentTypeFor("property_flyer"),
  };
  const lines = [
    // resolver-ok: a flyer line's wording for display
    `**${readyLine(`The flyer for ${on.title}`, gate)}** It prints what ${on.kind === "deal" ? "is on file" : `${on.fileName} says`}: ${printed.filter(([, v]) => v).map(([n]) => n.toLowerCase()).join(", ")}.`,
    ...(gaps.length ? [`${on.kind === "deal" ? "Not on file" : `Not in ${on.fileName}`}, so not on it: ${gaps.join(", ")}.`] : []),
    ...(on.kind === "deal" && !on.listing ? ["The offer figures on this deal are kept off the flyer."] : []),
    ...(notPhotos.length ? [notPhotosLine(notPhotos)] : []),
    templateLine(template),
    ...(replaced.length ? [`This is a new version; the earlier ${replaced.length === 1 ? "one" : "ones"} (${replaced.map((n) => `#${n}`).join(", ")}) ${replaced.length === 1 ? "is" : "are"} kept, marked replaced.`] : earlier && !notReplaced.length && !unchecked.length ? [`This is a new version; the earlier one (#${earlier.id}) is kept.`] : []),
    ...(notReplaced.length ? [`The earlier ${notReplaced.length === 1 ? "flyer" : "flyers"} (${notReplaced.map((n) => `#${n}`).join(", ")}) could not be marked replaced just now; ${notReplaced.length === 1 ? "it is" : "they are"} still listed as ${notReplaced.length === 1 ? "it was" : "they were"}.`] : []),
    ...(unchecked.length ? [`Whether the earlier ${unchecked.length === 1 ? "flyer" : "flyers"} (${unchecked.map((n) => `#${n}`).join(", ")}) ${unchecked.length === 1 ? "was" : "were"} marked replaced could not be checked just now.`] : []),
    `Web page: ${base}`,
    pdfReady ? `PDF: ${base}.pdf` : `No PDF this time: ${pdfWhyNot}.`,
    `Nothing has been sent.`,
    "",
    forClaude(`email_document with ${on.kind === "deal" ? `dealId: ${on.id} and ` : ""}documentId: ${row.id} holds it for his send.${gaps.length ? " make_flyer with what he gives for the missing lines makes it again." : ""}`),
    // What it prints, every line, so Claude says what is on it and never asks him to check (#3742).
    flyerReviewForClaude({ ...composed, template, photoAssetIds: inputs.photoAssetIds ?? [] }, business?.name ?? biz.name, business),
    FLYER_REDO,
    ...(on.kind === "deal" && on.listing ? [specsForClaude(on.id)] : []),
  ];
  return replyWithCard(card, lines) ?? lines.join("\n");
}
