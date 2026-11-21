/**
 * THE OWNER'S LOI TEST OF 10-26, KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what it found.
 *  P0 every value that prints is on the map: the form's own lines with a figure of their own are listed on it, and said with each letter.
 *  1  one confirmation, in the turn: the letter's look passes his yes, so it refuses a map he was not shown as the draft does, in the turn.
 *  2  the letter being made is on the right while it runs (a work card the panel opens before any read).
 *  3  no blanks are given on a fill (2.5, 1aa): a form's links are link_form_blanks' alone; a header or footer place left unfilled is said with the letter.
 *  4  a change to his saved form's links clears his yes, so it is shown to him again; what his letterhead keeps (its words, its picture) is said.
 *  P2 no Approve while a blank remains; a flagged draft says its kept reasons; one open email per deal and recipients; no bare value
 *     under a button; the other broker from the deal's listing when the deal has none.
 * Not covered: which blank Claude places; a letterhead's own words and logo stay as written (Bug 513).
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const gen = src("server/verticals/realestate/generate.ts"), loi = src("server/verticals/realestate/loiWork.ts"), ask = src("server/verticals/realestate/blankAsk.ts");

if (gen.indexOf("export function linesWithOwnFigures(") < 0 || gen.indexOf("...asWritten.map((line) => ({ place: line, fills: null, everyPlace: null, asWritten: true }))") < 0) fails.push("P0: the form's own figure lines are not on the map");
if (ask.indexOf("prints as his form writes it, its own figure, not from this deal") < 0) fails.push("P0: the map does not say a line prints as the form writes it");
if (loi.indexOf("Printed as your form writes it, not from the deal:") < 0) fails.push("P0: a letter does not say the lines it prints as the form writes them");

// His yes to the map is link_form_blanks confirmed (S6, plan 11-02): stamped on the form there, never a flag of the letter's call.
if (src("server/verticals/realestate/formLinks.ts").indexOf("...(input.confirmed ? { mapConfirmedAt: new Date(), mapConfirmedBy: loginColumn() }") < 0) fails.push("1: his yes to the map is not stamped by link_form_blanks");
// The fill takes no yes of its own (plan 11-03, item 2.5, 1aa): a form whose map he has not confirmed shows him the map, look or draft.
if (gen.indexOf("let mapNotConfirmed: string | undefined;") >= 0 || gen.indexOf("throw new MapNotConfirmed(mapToConfirmAsk(`his form`, mapToConfirm, { formId: input.templateId }));") < 0) fails.push("1: the look and the draft do not refuse a map he was not shown the same way");
if (loi.indexOf("if (!tpl.mapConfirmedAt) return stopFor(await mapAsk(biz, order, tpl));") < 0) fails.push("1: a map he was not shown is not asked in the turn");

const routers = src("server/routers.ts"), cards = src("client/src/shell/turnCards.ts");
if (routers.indexOf('addTurnCard({ kind: "work", title: `${cap.label.charAt(0).toUpperCase()}${cap.label.slice(1)}`, state: "started"') < 0) fails.push("2: a letter being made puts no card on the right");
if (cards.indexOf('const started = cards.find((c) => str(c.kind) === "work" && str(c.state) === "started");') < 0) fails.push("2: the panel opens a read ahead of the work being made");

if (/input\.blanks|input\.mapConfirmed/.test(gen)) fails.push("3: a fill still takes blanks on its call (deleted in 2.5: link_form_blanks is the one link path)");
if (loi.indexOf("Not filled in your form's page header or footer, as its map is set:") < 0) fails.push("3: a header or footer place left unfilled is not said");

if (src("server/verticals/realestate/formLinks.ts").indexOf("changed ? { mapConfirmedAt: null, mapConfirmedBy: null }") < 0) fails.push("4: a change to his saved form is saved without his yes");
if (src("server/templates/docx.ts").indexOf("export function letterheadHasPicture(") < 0 || loi.indexOf("const PICTURE_KEPT =") < 0) fails.push("4: a letterhead's picture is not said as kept");

if (loi.indexOf("...(blankNames.size ? {} : { approve: {") < 0) fails.push("P2: Approve and email shows while blanks remain");
if (src("server/entities/horizontal/draftViews.ts").indexOf("export function flaggedSaid(") < 0 || src("server/routers/drafts.ts").indexOf("flaggedSaid(") < 0) fails.push("P2: a flagged draft says \"a figure to check\" whatever its reason");
if (src("server/drafts.ts").indexOf("export async function openEmailsToSame(") < 0) fails.push("P2: a second open email on the same deal to the same people is kept beside the first");
if (src("server/stepReason.ts").indexOf("shown.stated.filter((s) => !s.label).map((s) => s.value)") < 0) fails.push("P2: a button's line shows bare values (\"0 · yes\")");
if (gen.indexOf("const listingBroker = String(onListing?.contact ?? \"\").trim() || undefined;") < 0) fails.push("P2: the other broker is not read from the deal's listing when the deal has none");

if (fails.length) { console.error(`check-loi-1026: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-loi-1026: every printed value on the map; one confirmation, in the turn; the letter shown while made; the map he saw kept; form changes wait for his yes; P2 four");
