/**
 * WHAT A LISTING BROKER SAID ABOUT A LISTING, ON ITS DESCRIPTION (broker answers rebuilt on the descriptions, 10-18): the
 * listing broker's answer contract's door (teamWork.ts LISTING_CHECK) with its own ops, run by change_record. An answer is
 * kept against THE LISTING (what the broker says of it is true for every client it is shown to), with its day; earlier ones
 * stay as history; one taken back is marked, never deleted. Every client page that shows the listing is brought up to it.
 *
 * Written fresh on the contract and its store composer (brokerAnswers.ts). The listing is named by its #id only. ONLY WHAT HE
 * SAID IS KEPT: a fact passed and not named in `stated`, or given as `inferred`, is taken out and asked back (provenance).
 * A client reads the rate and the day, so each comes in its own typed form: the rate its figure with at most its lease
 * structure, the day a date, "now", or a count of days; anything longer is his note, which no client sees.
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection, type DoorOverlay } from "../../../records/doors";
import { heldSaid, RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract, type HeldFact } from "../../../entities/defineEntity";
import { saidFields } from "../../../entities/saidFields";
import { factValueSaid } from "../../../entities/display";
import { getDeliverablesByBusinessId, updateDeliverable } from "../../../db";
import { clientPageValuesOf, readDocumentValues, rewriteDocument } from "../documentValues";
import { LISTING_CHECK, LISTING_CHECK_STORE, AVAILABLE, RATE_BASES } from "./teamWork";
import {
  addAnswer, addToAnswer, allAnswers, answerForOwner, answerIdOf, answerOfRow, availabilityAnswered, availableSaid, clientView, confirmedFacts, goneLine,
  latestAnswer, sayRate, type BrokerAnswer,
} from "../brokerAnswers";
import { ANSWER_ON_A_PUBLISHED_PAGE } from "../brokerCheckChoices";
import type { ClientPageProperty, ClientPageSections } from "../clientPage";
import { keyOfProperty } from "../clientPageRefresh";
import { namePossessive } from "../../../../shared/possessive";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const C = LISTING_CHECK as unknown as EntityContract;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const sayDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz });
async function zoneOf(businessId: number): Promise<string> {
  return (await import("../zone")).zoneOf(businessId);
}

// ── Client pages ─────────────────────────────────────────────────────────────────

type Page = { id: number; client: string; sections: ClientPageSections; published: boolean; places: ClientPageProperty[] };
/** His client pages with the client each names and the places each shows (their typed rows), and the page itself (its sections). */
async function clientPages(businessId: number): Promise<Page[]> {
  const docs = (await getDeliverablesByBusinessId(businessId)).filter((d) => d.kind === "client_page" && d.status !== "withdrawn" && !!d.sections);
  const values = await readDocumentValues(businessId, docs.map((d) => d.id), ["clientPage", "pageRows"]);
  return docs.filter((d) => values.get(d.id)?.pageRows)
    .map((d) => ({ id: d.id, client: values.get(d.id)?.clientPage?.client ?? "", sections: d.sections as ClientPageSections, published: d.status !== "needs_owner", places: values.get(d.id)?.pageRows ?? [] }));
}

/**
 * EVERY CLIENT PAGE THAT SHOWS THE LISTING, BROUGHT UP TO THE ANSWERS ON FILE: "no longer available" marks it gone there (not
 * where the building has more than one listing on file: which space is gone is not known), "still available" clears a "may
 * have leased"; with no answer left, the line comes off with the "gone" an answer put there. A published page changes only
 * on his word when that is the pick (showClient).
 */
async function putOnPages(businessId: number, pages: Page[], key: string, several: boolean, tz: string, showClient: boolean) {
  const view = clientView((await allAnswers(businessId)).get(key), tz);
  const line = view?.line ?? null;
  const markGone = !!view?.gone && !several;
  const goneSaid = view?.said ? goneLine(view.said, tz) : null;
  const touched: string[] = [];
  const waiting: string[] = [];
  const notWritten: string[] = [];
  const show = ANSWER_ON_A_PUBLISHED_PAGE === "at_once" || showClient;
  for (const pg of pages) {
    if (!pg.places.some((x) => keyOfProperty(x) === key)) continue;
    if (pg.published && !show) { waiting.push(pg.client); continue; }
    const properties = pg.sections.properties.map((x) => {
      if (keyOfProperty(x) !== key) return x;
      if (!view) {
        const { confirmed, ...rest } = x;
        return confirmed?.gone ? { ...rest, gone: null } : rest;
      }
      return {
        ...x, confirmed: { at: view.at, line: view.line, ...(markGone ? { gone: true } : {}), ...(view.confirmed ? {} : { unsaid: true }) },
        ...(markGone ? { gone: goneSaid } : view.said?.available === "yes" && x.gone ? { gone: null } : x.confirmed?.gone ? { gone: null } : {}),
      };
    });
    // The page as it renders, brought up to the answers, with its typed values written beside it.
    const next = { ...pg.sections, properties };
    try { await rewriteDocument(businessId, pg.id, { sections: next }, clientPageValuesOf(next)); touched.push(pg.client); }
    catch (e) { console.error(`[listing check] biz=${businessId} page #${pg.id}: not brought up to date: ${(e as Error)?.message ?? e}`); notWritten.push(pg.client); }
  }
  const u = (xs: string[]) => Array.from(new Set(xs));
  const lines = [
    ...(u(touched).length ? [`The client page${u(touched).length === 1 ? "" : "s"} for ${list(u(touched))} ${line ? `now read${u(touched).length === 1 ? "s" : ""}: "${markGone ? goneSaid : line}". Your note and who said it are not shown to a client.` : "no longer carr" + (u(touched).length === 1 ? "ies" : "y") + " it."}`] : []),
    ...(u(waiting).length ? [`The published client page${u(waiting).length === 1 ? "" : "s"} for ${list(u(waiting))} ${line || !view ? "stay" + (u(waiting).length === 1 ? "s" : "") + " as it was" : ""}: a page a client can open changes only on your word.`, resultLine({ notShownToClient: u(waiting) }, [{ job: "change_a_record", kind: "listing_check", args: { showClient: true } }])] : []),
    ...(u(notWritten).length ? [`The client page${u(notWritten).length === 1 ? "" : "s"} for ${list(u(notWritten))} could not be brought up to date just now.`] : []),
  ];
  return { lines, shown: touched.length + waiting.length > 0, markGone };
}

// ── The listing an answer is about ───────────────────────────────────────────────

/** The listing by its #id (query_records kind market_listing), its key (the one a page and a survey use), and whether its building has others. */
async function listingOf(businessId: number, listingId: number): Promise<{ key: string; address: string; town: string | null; several: boolean }> {
  const all = await addressesOnFile(businessId);
  const l = all.find((r) => r.id === String(listingId)) ?? refuse(`There is no listing #${listingId} among your listings now. Nothing was recorded.`);
  const key = keyOfProperty({ address: l!.address, zip: l!.zip });
  const several = all.filter((r) => keyOfProperty({ address: r.address, zip: r.zip }) === key).length > 1;
  return { key, address: l!.address, town: l!.town, several };
}

/** Whether the building under this key has more than one listing on file (which space an answer is about is then not known). */
async function severalAt(businessId: number, key: string): Promise<boolean> {
  return (await addressesOnFile(businessId)).filter((r) => keyOfProperty({ address: r.address, zip: r.zip }) === key).length > 1;
}

/** Every listing on file, its address, ZIP and town only (fix 4: each was read whole, with its cells, for these three). */
async function addressesOnFile(businessId: number): Promise<Array<{ id: string; address: string; zip: string | null; town: string | null }>> {
  const { onFileFactsOnly } = await import("../listingSearch");
  return (await onFileFactsOnly(businessId, ["address", "zip", "town"])).map((p) => ({ id: String(p.id), address: String(p.facts.address ?? ""), zip: (p.facts.zip as string | null) ?? null, town: (p.facts.town as string | null) ?? null }));
}

/**
 * A broker's rate for a listing, written as that listing's asking (a chat reading through writeListingRows); the line said. The rate
 * is per SF a month, so its quote is too (L98): the unit is written with the rents, never left as a file's per year or flat a month.
 */
async function askingFromAnswer(businessId: number, listingId: number, perSfMonth: number, basis: string | null, ctx: ApplyCtx): Promise<string> {
  const { MARKET_LISTING_STORE } = await import("./index");
  const { writeListingRows } = await import("../listingsTable");
  const was = await MARKET_LISTING_STORE.get(businessId, listingId);
  if (!was) return "";
  const f = was.facts as Record<string, unknown>;
  const fields = { address: String(f.address ?? ""), rentMonthMin: perSfMonth, rentMonthMax: perSfMonth, rentMin: perSfMonth, rentMax: perSfMonth, rentUnit: "month", rentQuoteUnit: "usd_per_sf_per_month",
    ...(basis ? { leaseBasis: basis, leaseStructure: basis } : {}) } as never;
  await writeListingRows(businessId, { kind: "chat", said: ctx.reason, changeKey: ctx.idempotencyKey }, new Date(), [{ key: String(f.propertyKey ?? ""), fields, listingId }]);
  const usd = (n: unknown) => `$${Number(n).toFixed(2)}/SF/mo`;
  const before = f.rentMonthMin != null ? `, was ${usd(f.rentMonthMin)}${f.leaseBasis ? ` ${String(f.leaseBasis)}` : ""}, kept in its history` : "";
  return `The listing${f.space ? ` (${String(f.space)})` : ""} asks ${usd(perSfMonth)}${basis ? ` ${basis}` : ""} now${before}.`;
}

// ── The ops ──────────────────────────────────────────────────────────────────────

/** A day a client may read: a date, now, or a count of days. The form's own shape only. */
const AVAILABLE_ON = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a day, YYYY-MM-DD"), // parse-only: the form's own day shape
  z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "a month, YYYY-MM"), // parse-only: the form's own month shape (FIX3: a month he said)
  z.literal("now"),
  z.string().regex(/^\d{1,3} days$/, "a count of days, as \"30 days\""), // parse-only: the form's own count-of-days shape
]);
const RECORD_OWN = {
  listingId: z.number().int().positive().describe("The listing's #id."),
  available: z.enum(AVAILABLE).optional().describe("yes, no, or pending, as the broker said."),
  goneAs: z.enum(["leased", "not_available"]).optional().describe("With available no: leased when he says it leased, else not_available. The space itself is then marked so: out of available searches, marked on its shortlists, flagged on its open deals."),
  rateAmount: z.number().positive().optional().describe("The asking rate's figure he said, dollars per SF a month."),
  rateBasis: z.enum(RATE_BASES).optional().describe("Its lease structure, when he said one."),
  availableOn: AVAILABLE_ON.optional().describe("When it can be occupied: YYYY-MM-DD when he said the day, YYYY-MM when he said a month, now, or \"30 days\". Anything longer goes in the note."),
  note: z.string().trim().min(1).optional().describe("Anything else the broker said, his words; never shown to a client."),
  fromName: z.string().trim().min(1).max(120).optional().describe("Who said it, as he named them."),
  dockDoors: z.number().int().positive().optional(), clearHeightFt: z.number().positive().optional(), parkingSpaces: z.number().int().positive().optional(), sizeSf: z.number().positive().optional(),
  showClient: z.boolean().optional().describe("Only on his word: true puts it on a client page he has published too."),
};
/** What the broker said, fact by fact (provenance): every fact of the answer the form takes (saidFields, from the contract). */
const ANSWER_FACTS = saidFields(C, Object.keys(RECORD_OWN), {
  // The owner's call (10-20): the gate covers what it always covered; who said it, the basis and the note are not held.
  fromName: "who said it; never asked back", goneAs: "how it went, with available no; never asked back", rateBasis: "the rate's basis, kept with the rate; never asked back", note: "the broker's own words; never asked back",
});
const ANSWER_PROVENANCE = provenanceForm([[C, ANSWER_FACTS]]);
const RECORD_FORM = { ...RECORD_OWN, ...ANSWER_PROVENANCE.shape };
/** The listing's own figures in an answer: every figure of the answer's contract but its rate (a door count, a height, a size). */
const LISTING_FIGURES = ANSWER_FACTS.filter((n) => n !== "rateAmount" && (C.fields[n].kind === "number" || C.fields[n].kind === "integer"));

async function recordAnswer(businessId: number, _row: RecordRow | null, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const gate = ANSWER_PROVENANCE.gate(rawPatch);
  const p = gate.args as Patch;
  const held = gate.held as HeldFact[];
  const tz = await zoneOf(businessId);
  const l = await listingOf(businessId, inputId(p.listingId, "listingId"));
  const facts: BrokerAnswer["facts"] = {};
  for (const k of LISTING_FIGURES) if (typeof p[k] === "number") (facts as Record<string, number>)[k] = p[k] as number;
  const hasFacts = Object.keys(facts).length > 0;
  const showClient = p.showClient === true;
  const nothingNew = !p.available && p.rateAmount == null && !p.availableOn && !p.note && !hasFacts;
  const pages = await clientPages(businessId);
  // "Show it on the page", said later with nothing new: the answer already on file goes on.
  if (nothingNew) {
    const earlier = showClient ? latestAnswer((await allAnswers(businessId)).get(l.key)) : null;
    if (!earlier) refuse(`Nothing was recorded for ${l.address}: no availability, rate, day, note or fact was given.${held.length ? `\n\n${heldSaid(held, [], "the same op with that fact, named in stated, keeps it.")}` : ""}`);
    const put = await putOnPages(businessId, pages, l.key, l.several, tz, true);
    const none: RecordRow = { id: 0, label: l.address, fields: {} };
    return { before: none, after: none, wrote: false, changed: [], said: [`For **${l.address}**, the answer on file: ${answerForOwner(earlier!, tz)}.`, ...put.lines].join("\n") };
  }
  const answer: BrokerAnswer = {
    id: randomUUID().slice(0, 8), at: new Date().toISOString(),
    ...(p.fromName ? { from: String(p.fromName) } : {}), ...(p.available ? { available: p.available as BrokerAnswer["available"] } : {}),
    ...(typeof p.rateAmount === "number" ? { rate: sayRate(p.rateAmount, (p.rateBasis as string | undefined) ?? null) } : {}),
    ...(p.availableOn ? { availableOn: String(p.availableOn) } : {}), ...(p.note ? { note: String(p.note) } : {}), ...(hasFacts ? { facts } : {}),
  };
  if (!(await addAnswer(businessId, l.key, l.address, answer, inputId(p.listingId, "listingId")))) refuse("The answer could not be saved just now. Nothing was recorded.");
  // THE RATE THE BROKER GAVE IS THE LISTING'S ASKING NOW (RC1, Flow 11: "the Kestrel space is now $2.95 NNN" stayed on the answer, and
  // the listing kept asking $3.12): a reading of that listing by its #id, through the listing's one write path, his chat its source; its
  // earlier readings stay its history. The basis he gave goes with it.
  const askingLine = typeof p.rateAmount === "number" ? await askingFromAnswer(businessId, inputId(p.listingId, "listingId"), p.rateAmount, (p.rateBasis as string | undefined) ?? null, ctx) : "";
  const rows = await LISTING_CHECK_STORE.find(businessId, {});
  const made = Array.isArray(rows) ? rows.find((r) => r.facts.answerKey === answer.id) : undefined;
  const after: RecordRow = made ? rowOfProjection(C, made) : { id: 0, label: l.address, fields: {} };
  const put = await putOnPages(businessId, pages, l.key, l.several, tz, showClient);
  // NO LONGER AVAILABLE MOVES THE SPACE ITSELF (L52): the one writer marks the listing, its shortlists and its open deals.
  const gone = answer.available === "no"
    ? await (await import("../spaceGone")).markSpaceGone(businessId, inputId(p.listingId, "listingId"), /* rule4-ok: the answer said no; leased is used only when it is said */ (p.goneAs as "leased" | "not_available" | undefined) ?? "not_available",
      await (await import("./dealWrites")).todayFor(businessId), { checkId: after.id || null, said: ctx.reason })
    // AVAILABLE AGAIN BRINGS IT BACK (the owner's decision 10-22): every mark the one writer set, cleared and logged.
    : answer.available === "yes" ? await (await import("../spaceGone")).bringSpaceBack(businessId, inputId(p.listingId, "listingId"), { said: ctx.reason }) : null;
  const onListing = (await allAnswers(businessId)).get(l.key);
  const view = clientView(onListing, tz);
  // WHAT IS ON FILE (rule 5): the answer as its store read it back, never the one built from what was sent.
  const keptAnswer = onListing?.answers.find((a) => a.id === answer.id) ?? null;
  if (!keptAnswer) refuse(`The answer for ${l.address} could not be read back after it was saved, so it is not said as kept.`);
  const kept = keptAnswer!;
  const lines = [
    ...(kept.facts && Object.keys(kept.facts).length ? [`Kept as ${namePossessive(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ kept.from || "the listing broker")} figures for ${l.address}: ${Object.entries(kept.facts).flatMap(([k, v]) => { const w = factValueSaid(C, k, v, undefined, undefined, kept.facts as Record<string, unknown>); return w == null ? [] : [`${C.fieldLabel(k)} ${w}`]; }).join(", ")}. A ranking or survey reads them where the export leaves them blank, and says they are the broker's.`] : []),
    `Recorded for **${l.address}**: ${answerForOwner(kept, tz)}.`,
    ...(askingLine ? [askingLine] : []),
    ...(availabilityAnswered(kept) ? []
      : view?.said ? [`${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ kept.from || "The broker"} did not say this time whether it is still available. The last word on that is from ${sayDay(view.said.at, tz)}: ${confirmedFacts({ ...view.said, rate: undefined })}.`]
        : [`${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ kept.from || "The broker"} did not say whether it is still available, so it is not marked confirmed.`]),
    ...(l.several ? [`Your files list more than one space at ${l.address}, and this is kept on the address as a whole.${kept.available === "no" ? (gone ? " A client page shows the address as a whole, so it is not marked gone there; the space itself is marked below." : " It is not marked gone on a client page, because which space leased is not known.") : ""}`] : []),
    ...(gone ? gone.lines : []),
    ...put.lines,
    ...(!put.shown ? ["No client page shows this listing; a page or a survey made from now on will carry it."] : []),
    ...(held.length ? [heldSaid(held, [], `the same op on listing #${p.listingId} with that fact, named in stated, keeps it.`)] : []),
    // As data (2.10): the answer kept, by its id; adding to it or taking it back, each a next step.
    resultLine({ kept: { answerId: after.id, answer: answerIdOf(answer) } }, [{ job: "change_a_record", kind: "listing_check", ids: { targetId: after.id }, args: { op: "add_to" } }, { job: "change_a_record", kind: "listing_check", ids: { targetId: after.id }, args: { op: "withdraw" } }]),
  ];
  return { before: { id: 0, label: l.address, fields: {} }, after, changed: Object.keys(after.fields).filter((k) => after.fields[k] != null && ANSWER_FACTS.indexOf(k) >= 0).map((field) => ({ field, after: String(after.fields[field]) })), said: lines.join("\n") };
}

/** A RATE OR A DAY ADDED TO AN ANSWER ON FILE: only a part it does not have; one it has is never written over. */
async function addTo(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  if (!row) return refuse("Which answer? Nothing was added.");
  const tz = await zoneOf(businessId);
  if (patch.rateAmount == null && !patch.availableOn) refuse("Nothing was added: no rate or day came with it. Anything else the broker said is a new answer: op record on the listing.");
  const key = String(row.fields.listingKey), answerKey = String(row.fields.answerKey);
  const out = await addToAnswer(businessId, key, answerKey, {
    ...(typeof patch.rateAmount === "number" ? { rate: sayRate(patch.rateAmount, (patch.rateBasis as string | undefined) ?? null) } : {}),
    ...(patch.availableOn ? { availableOn: String(patch.availableOn) } : {}),
  });
  if (out === false) refuse("The answer could not be changed just now. Nothing was added.");
  if (out === null) refuse(`That answer is not on file for ${String(row.fields.address)}, or it was taken back. Nothing was added.`);
  const done = out as Exclude<typeof out, null | false>;
  const now = await LISTING_CHECK_STORE.get(businessId, row.id);
  const after = now ? rowOfProjection(C, now) : row;
  const put = await putOnPages(businessId, await clientPages(businessId), key, await severalAt(businessId, key), tz, false);
  const part = { rate: "the rate", availableOn: "the day it is available" } as const;
  return {
    before: row, after, wrote: done.set.length > 0, changed: done.set.map((k) => ({ field: k === "rate" ? "rateAmount" : "availableOn", before: "", after: String(after.fields[k === "rate" ? "rateAmount" : "availableOn"] ?? "") })),
    said: [
      done.set.length ? `Added to the answer on file for **${String(row.fields.address)}**. It now reads: ${answerForOwner(done.answer, tz)}.` : `Nothing was added to the answer on file for **${String(row.fields.address)}**: ${answerForOwner(done.answer, tz)}.`,
      ...done.had.map((k) => `${part[k]} is already on that answer (${k === "rate" ? done.answer.rate : availableSaid(done.answer.availableOn)}) and was not changed. If he is correcting it, take the answer back (op withdraw) and record it again whole.`),
      ...put.lines,
    ].join("\n"),
  };
}

/** ONE ANSWER TAKEN BACK (on the wrong building, a wrong figure): kept, marked, read by nothing; the pages follow. */
async function withdraw(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  if (!row) return refuse("Which answer? Nothing was taken back.");
  const tz = await zoneOf(businessId);
  const p = await LISTING_CHECK_STORE.get(businessId, row.id);
  if (!p) refuse("That answer is not on file, or it was taken back already. Nothing was changed.");
  const w = await LISTING_CHECK_STORE.remove(businessId, row.id, { op: "withdraw" });
  if (!w.ok) refuse(w.refused);
  const key = String(row.fields.listingKey);
  const was = answerOfRow(p!);
  const put = await putOnPages(businessId, await clientPages(businessId), key, await severalAt(businessId, key), tz, patch.showClient === true);
  const left = latestAnswer((await allAnswers(businessId)).get(key));
  return {
    before: row, after: row, changed: [{ field: "withdrawn", before: "", after: "taken back" }],
    said: [
      `Taken back on **${String(row.fields.address)}**: ${answerForOwner(was, tz)}. It is kept as taken back and no page, survey or check reads it.`,
      left ? `The answer on file for it now: ${answerForOwner(left, tz)}.` : "No answer is on file for it now.",
      ...put.lines,
    ].join("\n"),
  };
}

export const LISTING_CHECK_OPS: Record<string, OpSpec> = {
  record: {
    effect: "internal", creates: true, fields: [], form: RECORD_FORM, notOnCard: ["stated", "inferred", "showClient", "listingId"],
    describe: "keep what a listing broker (or he) said about one of his listings (listingId): still available, the rate (it becomes the listing's asking, its earlier asking kept as history), the day, the listing's facts, his note; every client page showing it follows. available no (goneAs leased when it leased) marks the space itself no longer available: out of available searches, marked on its shortlists, flagged on its open deals, each named",
    example: { say: "Pat says 100 Test Way is still available at 1.85 NNN, open now", patch: { listingId: 812, available: "yes", rateAmount: 1.85, rateBasis: "NNN", availableOn: "now", fromName: "Pat", stated: ["available", "rateAmount", "availableOn"] } },
    run: recordAnswer,
  },
  add_to: {
    effect: "internal", form: { rateAmount: RECORD_FORM.rateAmount, rateBasis: RECORD_FORM.rateBasis, availableOn: RECORD_FORM.availableOn },
    describe: "add a rate or a day to an answer on file that lacks it (never written over)",
    example: { say: "he also said it's open in 30 days", patch: { availableOn: "30 days" } },
    run: addTo,
  },
  withdraw: {
    effect: "internal", soft: true, form: { showClient: RECORD_FORM.showClient }, patchOptional: true,
    describe: "take back an answer kept on the wrong listing or wrong: kept as taken back, read by nothing",
    example: { say: "that rate went on the wrong building, take it back" },
    run: withdraw,
  },
};

/** The listing broker's answer's door (the contract was store-only until its ops were declared here). */
export const LISTING_CHECK_DOOR: DoorOverlay = {
  entities: [LISTING_CHECK.name],
  label: "listing broker's answer", plural: "listing brokers' answers",
  synonyms: ["broker said", "availability check", "still available"],
  display: ["address"],
  withhold: {
    update: "an answer is as the broker said it: a rate or a day it lacks is op add_to; a wrong one is taken back and recorded again",
    remove: "an answer is taken back by op withdraw, which brings every client page up to date",
  },
  ops: LISTING_CHECK_OPS,
};
