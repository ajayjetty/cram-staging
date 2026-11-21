/**
 * THE OWNER'S LOI RETEST OF 10-26 (a test account, his own form), KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what
 * it found, then checks the pure rule on a case.
 *  L174 each place on a form's map is typed deal, by_hand or signing (0180, additive; a map from before reads as before); a place left for
 *       signing is never filled, never counted blank, never refused for standing twice.
 *  L172 a letter is never addressed to his own client's side (typed parties and ties); the listing broker stands for the other side; a draft
 *       to his own client may go with blanks, stamped DRAFT, on his yes; to anyone else it is held with its blanks named and goes as shown on
 *       his yes (the desk's ruling 11-02 (2); before it, it waited for every blank).
 *  L171 one suite field ($suite) for every blank that means the suite; the street and the suite each said once.
 *  L175 a new form of a kind he already has (the typed kind, or the same bytes as a form's upload) is always asked "replace or keep both",
 *       decided in code, never by Claude or a name; replace marks the old form, naming the new one (0180 replacedById); keep both marks
 *       nothing. The repair pass's form_replaced applies only to a pair he named. The case: his forms #51 and #52.
 *  SPEED a refused map check names each line that failed, one to a line, and holds the rest for the turn; the next check carries only the
 *       lines put right. A line named with other spacing than the form's (his tabs) is the form's line; a line quoted back has no "…".
 *  L173 several words his form prints standing alone are not offered as a place to fill.
 *  L170 look-alike places are one question to him, never a re-upload (guidance; the model's choice is not proved).
 * Not covered: which kind Claude types for a place; a place he wants filled that his form prints as plain words he asks for by name.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const mapping = src("server/templates/mapping.ts"), gen = src("server/verticals/realestate/generate.ts"), schema = src("drizzle/schema.ts");

// L174
if (src("drizzle/migrations/0180_blank_fill_kind.sql").indexOf('ALTER TABLE "templatePlaceholders" ADD COLUMN IF NOT EXISTS "fillKind" varchar(12);') < 0) fails.push("L174: migration 0180 does not add fillKind");
if ((schema.match(/fillKind: varchar\("fillKind", \{ length: 12 \}\),/g) ?? []).length !== 2) fails.push("L174: both blank tables do not carry fillKind");
if (src("drizzle/migrations/meta/_journal.json").indexOf('"tag": "0180_blank_fill_kind"') < 0) fails.push("L174: 0180 is not in the journal");
if (gen.indexOf("const signingPlaces = placeholders.filter(forSigning);") < 0 || gen.indexOf("...signingPlaces.map((p) => p.token)]") < 0) fails.push("L174: a place left for signing is filled or counted blank");
if (src("server/verticals/realestate/entities/template.ts").indexOf("fillKind: p.fillKind ?? null") < 0) fails.push("L174: a form's map does not keep each place's kind");
const { fillKindOf, applyBlankMap } = await import("../server/templates/mapping");
if (fillKindOf({ field: "term" }) !== "deal" || fillKindOf({ field: null }) !== "by_hand" || fillKindOf({ field: "optional" }) !== "by_hand") fails.push("L174: a map from before 0180 does not read as before");
const got = applyBlankMap([{ token: "Signature: ____", label: "Signature", field: null }], { "Signature: ____": { name: "Signature", fill: "signing" } }, ["term"]);
if (got.placeholders[0].fillKind !== "signing" || got.placeholders[0].field !== null || got.placeholders[0].everyPlace !== true) fails.push("L174: a place typed signing is not kept as signing, with no field, the same in every place");
const hand = applyBlankMap([{ token: "Company: ____", label: "Company", field: null }], { "Company: ____": { name: "Landlord's company", fill: "by_hand", blank: "____" } }, ["term"]);
if (hand.placeholders[0].fillKind !== "by_hand" || hand.placeholders[0].part !== "____") fails.push("L174: a place typed by hand loses the part it stands in, so its mark reads as a place no line names");
if (src("server/verticals/realestate/formCheck.ts").indexOf('placeholders.filter((p) => p.part || (p.fillKind && p.fillKind !== "deal")).map((p) => p.token)') < 0) fails.push("L174: a place left by hand or for signing is counted as a place no line names");

// L172
if (gen.indexOf('if (k === "$recipientName" && typeof v === "string" && ownSide.has(v.trim().toLowerCase())) { notAddressedTo = v.trim(); continue; }') < 0) fails.push("L172: a letter can be addressed to his own client's side");
if (gen.indexOf("if (!context.$recipientName && !forOwner && listingBroker) context.$recipientName = listingBroker;") < 0) fails.push("L172: the listing broker does not stand for the other side");
const act = src("server/draftAct.ts"), work = src("server/verticals/realestate/docWork.ts");
// The stamp at his yes is documentSendChecks.ts carriedAtYes's, for both send paths (item 2.6).
if (act.indexOf("if (empty.length) return null;") < 0 || src("server/documentSendChecks.ts").indexOf("asDraft ? { draft: true } : undefined") < 0) fails.push("L172: a draft to his own client with blanks is held back, or goes unstamped");
if (work.indexOf("export async function ownSideOnly(") < 0 || work.indexOf("export async function stampedDraft(") < 0) fails.push("L172: his client's side is not read from typed parties, or nothing stamps DRAFT");

// L171
if (gen.indexOf('$suite: String((deal as { suite?: string | null }).suite ?? "").trim() || undefined,') < 0) fails.push("L171: there is no suite field from the deal");
if (gen.indexOf('if (p.field === "$suite" && lead && v.toLowerCase().startsWith(`${lead.toLowerCase()} `)) values[p.token] = v.slice(lead.length + 1).trim();') < 0) fails.push("L171: the suite is said twice beside the form's own word");
if (gen.indexOf('if (p.field === "$propertyStreet" && values[p.token] && unitElsewhere') < 0) fails.push("L171: the street carries the suite beside a suite blank");

// L175
const ops = src("server/verticals/realestate/entities/templateOps.ts");
if (ops.indexOf("if (like.length && patch.sameForm == null) {") < 0 || ops.indexOf("await replaceTemplate(businessId, replaced, tpl.id);") < 0) fails.push("L175: a form of a kind he has is not asked replace or keep both, or the old one is not kept marked");
if (ops.indexOf(".name.trim().toLowerCase() ===") >= 0 || ops.indexOf("replaceConfirmed") >= 0) fails.push("L175: a name or Claude's judgment decides whether two forms are the same (rule 4)");
if (src("drizzle/migrations/0180_blank_fill_kind.sql").indexOf('ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "replacedById" integer;') < 0) fails.push("L175: a replaced form does not name the form that replaced it");
const repairs = src("scripts/rc1/repairs.ts");
if (repairs.indexOf('"client_one_primary", "party_for_company", "form_replaced"] as const;') < 0 || repairs.indexOf("formReplacements.some(([o, w]) => o === old.id && w === n.id)") < 0) fails.push("L175: the repair pass has no form_replaced class, or it applies without his named pair");
// THE CASE: his forms #51 (upload #481) and #52 (upload #482) on 10-26, two different files of the one form (sha256 as on his laptop).
const { formsLikeUpload } = await import("../server/verticals/realestate/entities/templateOps");
const uploads = [{ id: 481, fileKey: "docs/36/a.docx", contentHash: "0af85303718ebfd06918d7b577cd9f2376c7b2e0b4adf957f2b593f95d609086" }, { id: 482, fileKey: "docs/36/b.docx", contentHash: "643f3f8533a9d153887f0890d3426dd926e1f9c1fa955175000bad36f288a1f3" }];
const forms51 = [{ id: 51, fileKey: "docs/36/a.docx", kind: "loi_lease" }];
if (JSON.stringify(formsLikeUpload(482, "loi_lease", uploads, forms51)) !== JSON.stringify([{ formId: 51, by: "kind" }])) fails.push("L175: his #52, a lease LOI like his #51, is not asked replace or keep both");
if (JSON.stringify(formsLikeUpload(482, "loi", uploads, forms51)) !== JSON.stringify([{ formId: 51, by: "kind" }])) fails.push("L175: a letter of intent of no side is not asked against his lease LOI");
if (formsLikeUpload(482, "estoppel", uploads, forms51).length !== 0) fails.push("L175: a form of another kind and other bytes is asked as the same form");
if (formsLikeUpload(481, "loi_lease", uploads, forms51).length !== 0) fails.push("L175: the file already a form's own is asked against that form");
const again = [...uploads, { id: 483, fileKey: "docs/36/c.docx", contentHash: uploads[0].contentHash }];
if (JSON.stringify(formsLikeUpload(483, "other", again, forms51)) !== JSON.stringify([{ formId: 51, by: "bytes" }])) fails.push("L175: the same bytes filed again as another kind are not found as form #51");

// SPEED
const fc = src("server/verticals/realestate/formCheck.ts");
if (fc.indexOf("const blanks = withHeldLines(tpl.id, blanksNow);") < 0 || fc.indexOf("holdMapLines(tpl.id, kept);") < 0 || fc.indexOf("never the whole map again") < 0) fails.push("SPEED: a refused check does not hold the lines that passed, so Claude writes the whole map again");
// 1dw (5ef7d94a8): the lines that failed go to Claude as the typed list `failed`, one entry to a line, in the one result line.
if (fc.indexOf("failed: says,") < 0) fails.push("SPEED: a refused check does not name each line that failed, one to a line");
const { linesThatPassed } = await import("../server/verticals/realestate/formCheck");
const held = linesThatPassed({ "Term:\t____": "term", "Use:  ____": "permittedUse", "Nope ____": "use", "Rent ____": "rent" }, { blanks: ["Nope ____"], fields: ["permittedUse"], tokens: [] });
if (JSON.stringify(Object.keys(held)) !== JSON.stringify(["Term:\t____", "Rent ____"])) fails.push("SPEED: the lines held after a refused check are not exactly those that passed");
const { asTheFormSpacesIt } = await import("../server/verticals/realestate/generate");
if (Object.keys(asTheFormSpacesIt("Use:\t____\nTerm:\t____", { "Use: ____": "use" }))[0] !== "Use:\t____") fails.push("SPEED: a line named with a space where his form has a tab is refused as not on the form");
if (Object.keys(asTheFormSpacesIt("A: ____\nA:\t____", { "A: ____": "use" }))[0] !== "A: ____") fails.push("SPEED: a key the form holds as given is moved to another line");

// L173, L170
if (src("server/templates/docx.ts").indexOf('if (BARE_WORD.test(line) && !line.includes(" ") && letterhead.some(') < 0) fails.push("L173: several words his form prints are offered as a place to fill");
const ask = src("server/verticals/realestate/blankAsk.ts");
if (ask.indexOf("never ask him to change, rename or upload the form again (L170)") < 0) fails.push("L170: look-alike places are not one question to him");
// A place left for signing is typed on link_form_blanks (fill signing; plan 11-03, item 2.5: the one link path), never on a fill's call.
if (src("server/verticals/realestate/formLinks.ts").indexOf('fill: "deal" | "by_hand" | "signing"') < 0) fails.push("L174: Claude is not told how to type a place left for signing");

if (fails.length) { console.error(`check-loi-1027: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-loi-1027: places typed deal, by hand or signing; letters to the other side, drafts to his client stamped; one suite; a form of a kind he has asked replace or keep both, in code; a refused map corrected line by line; his form's text kept; one question for look-alikes");
process.exit(0);
