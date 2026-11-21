/**
 * HIS BUSINESS PROFILE'S DOOR (was update_business_profile and account_status; the horizontal record tools rebuilt, 10-18).
 * The business contract's kind (entities/horizontal/business.ts), one record per business, with its own ops, run by
 * change_record, each at once (his own word changes his own profile, as before):
 *  - update: its name, phone, email (where replies land), address, website and what it is about;
 *  - hours: the days that change, each typed ({open, close} as HH:MM, or {closed: true}), or a whole week only in the exact
 *    seven-line shape; a week on file that cannot be read is never written over with days he did not say;
 *  - closure: a closure on the ISO days Claude typed (closedOn, and closedUntil for the last day of a run), kept beside the
 *    seven day lines so every reader of the hours quotes it; a last day not understood adds no closure;
 *  - colours: the primary and secondary colour as said, hex or a colour word from the lookup, never the nearest guess;
 *  - recall: how long between visits, by default or for one service, as a number and a unit.
 * His team is its own door (teamOps.ts). query_records views: account (what is on file, and where his email goes out from),
 * sent, week, changed (businessViews.ts).
 *
 * Every write through BUSINESS_STORE: one line on the record of changes, undone like any change. Shared code: it names no trade.
 */
import { z } from "zod";
import type { DoorOverlay } from "../../records/doors";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import type { DiffCard } from "../../../shared/cards";
import { RefusedWrite } from "../store";
import { BUSINESS, BUSINESS_STORE } from "./business";
import { BUSINESS_VIEWS } from "./businessViews";
import { addTurnCard } from "../../_core/turnPayload";
import { ENV } from "../../_core/env";
import { insertFeedItem } from "../../db";
import { applyHoursSet, compactHours, DAYS, noteLines, validWeekdayText } from "../../hoursEdit";
import { describeIntervals, intervalFrom, intervalsOf, setRecallInterval } from "../../goalActions/recall";
import { hoursOf, saveHours } from "../../hoursSave";
import { closureDayRead, closureLine, COLOUR_WORDS, readColour, withClosure } from "../../profileWords";
import { periodRange } from "../datePrecision";
import { HOW_TO_TYPE_A_DAY } from "../../timezone";
import { forClaude } from "../../whichOne";
import { backgroundWriteFailed } from "../../notRead";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

/** The profile as the doors hand it out, read through its store (one record: the business's own row). */
async function profileOf(businessId: number) {
  const p = await BUSINESS_STORE.get(businessId, businessId);
  if (!p) return refuse("Your business profile could not be read just now. Nothing was changed.");
  return p!;
}

const rowOf = (p: { id: number; label: string; facts: Record<string, unknown> }): RecordRow => ({ id: p.id, label: p.label, fields: { ...p.facts } });

/**
 * A CHANGE TO HIS PROFILE, SAID AND SHOWN (the old update_business_profile's card and Today line): the fields that moved,
 * each before → after on a card linking his Live Page and Settings, and where the change shows (hours: the Live Page and
 * his published pages, and the receptionist's next call; email: where replies now land).
 */
async function profileChanged(businessId: number, before: RecordRow, after: RecordRow, changes: Array<{ field: string; before?: string; after: string }>, what: string[], _ctx: ApplyCtx, extra = "", hoursNow: string[] = []): Promise<Applied> {
  if (!changes.length) return { before, after, wrote: false, changed: [], said: `Nothing changed: your ${what.join(", ")} already ${what.length === 1 ? "reads" : "read"} that.` };
  const hoursMoved = what.indexOf("opening hours") >= 0;
  const sites = hoursMoved ? await (await import("../../pages")).pageRows(businessId).then((rows) => rows.filter((m) => m.status === "published").length).catch((e) => { backgroundWriteFailed("reading his published pages for the hours line", e); return null; }) : 0;
  const card: DiffCard = {
    kind: "diff",
    title: `Profile updated: ${what.join(", ")}`,
    changes,
    links: [{ label: "Your Live Page", url: await (await import("../../sitePublic")).siteHomeUrlOf(businessId) }, { label: "Settings", link: "/settings" }],
    agent: "web_assistant",
  };
  addTurnCard(card);
  const shownOn = hoursMoved
    ? ` Now showing on your Live Page${sites ? ` and ${sites} published page${sites === 1 ? "" : "s"}` : sites === null ? " (whether your other pages show it could not be read just now)" : ""}; the receptionist quotes ${compactHours(hoursNow)} on the next call.`
    : "";
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "web_assistant",
    content: `⚙️ Updated your business profile (${what.join(", ")}).${shownOn}`,
    metadata: { link: "/settings", cta: "View profile", cards: [card] },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const readBack = changes.map((c) => `${c.field}: ${c.after}`).join("; ");
  return {
    before, after, changed: changes,
    said: `Done, updated your business profile (${what.join(", ")}): ${readBack}.${shownOn}${extra}`,
  };
}


async function updateProfile(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  // His site's address changes one way only (site_address): the one before kept, answering with a redirect.
  if ("siteSlug" in patch || "sitePriorSlugs" in patch) return refuse(`Your site's address was not changed here. ${forClaude(`his site's address is op site_address with patch {"siteSlug":"<words>"}: it keeps the one before answering with a redirect.`)}`);
  const w = await BUSINESS_STORE.update(businessId, businessId, patch, { said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  const after = rowOf(w.after);
  // Each fact changed by its contract's own label (rule 1: one authority for a fact's name in his words).
  const changes = w.changed.map((f) => ({ field: BUSINESS.fieldLabel(f), before: String(before.fields[f] ?? "") || undefined, after: String(after.fields[f] ?? "") }));
  // A NEW NAME AND HIS SITE'S ADDRESS (the owner, 10-25): the address stays as it is until he says; the words the new name makes
  // are offered, and the old address would keep answering.
  let nameSaid = "";
  if (w.changed.indexOf("name") >= 0) {
    const { siteSlugOf, slugWords, freeSlug } = await import("../../sitePublic");
    const now = await siteSlugOf(businessId), words = slugWords(String(after.fields.name ?? ""));
    const offer = words && words !== now ? await freeSlug(words, businessId) : null;
    if (offer && offer !== now) nameSaid = ` Your site's address is still /${now}. Say "change my site address to ${offer}" to match the new name; /${now} would keep working and send visitors to the new one.`;
  }
  return profileChanged(businessId, before, after, changes, w.changed.map((f) => BUSINESS.fieldLabel(f)), ctx,
    (w.changed.indexOf("email") >= 0 ? ` Replies to anything sent for you now land at ${String(after.fields.email)}.` : "") + nameSaid);
}

/** His site's address (sitePublic.ts changeSiteSlug): the one before kept, answering with a redirect. */
async function setSiteAddress(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  const { changeSiteSlug } = await import("../../sitePublic");
  const r = await changeSiteSlug(businessId, String(patch.siteSlug ?? ""), ctx.reason);
  if ("refused" in r) return refuse(r.refused);
  const [now] = await BUSINESS_STORE.find(businessId, {}) as never as Array<{ id: number; facts: Record<string, unknown> }>;
  const after = now ? rowOf(now as never) : before;
  return profileChanged(businessId, before, after, r.slug === r.before ? [] : [{ field: "site address", before: `/${r.before}`, after: `/${r.slug}` }], ["site address"], ctx,
    r.slug === r.before ? "" : ` /${r.before} keeps working and sends visitors to /${r.slug}.`);
}

/** One day as he gave it: open and close as HH:MM, or closed. */
const TYPED_DAY = z.union([
  z.object({ open: z.string().trim().min(1).optional(), close: z.string().trim().min(1).optional() }).strict(),
  z.object({ closed: z.literal(true) }).strict(),
]);

/**
 * WHAT THE HOURS ON FILE NOW SAY THAT THEY DID NOT BEFORE (rule 5): each line of the hours read back after the save that is
 * not as it was, by its day (our own "Day: hours" lines), with what it read before. Pure.
 */
function hoursMoved(was: string[], now: string[]): Array<{ field: string; before?: string; after: string }> {
  // parse-only: the day name before its colon in our own day lines
  const dayOf = (l: string) => (l.indexOf(":") > 0 ? l.slice(0, l.indexOf(":")).trim() : l.trim());
  const rest = (l: string) => (l.indexOf(":") > 0 ? l.slice(l.indexOf(":") + 1).trim() : l.trim());
  const before = new Map(was.map((l) => [dayOf(l), rest(l)] as const));
  return now.filter((l) => before.get(dayOf(l)) !== rest(l)).map((l) => ({ field: dayOf(l), before: before.get(dayOf(l)) ?? "not on file", after: rest(l) }));
}

async function setHours(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  const current = await hoursOf(businessId);
  // A WHOLE WEEK, ONLY IN THE EXACT SEVEN-LINE SHAPE every reader reads (validWeekdayText); his closure lines stay beside it.
  if (Array.isArray(patch.week)) {
    const week = validWeekdayText(patch.week);
    if (!week) return refuse(`The hours were not changed: what came for them could not be used. ${forClaude(`week came in a shape that is not stored. Pass the days that change in days, each {"open":"HH:MM","close":"HH:MM"} or {"closed":true}, then call again now.`)}`);
    const now = await saveHours(businessId, [...week, ...noteLines(current)], { op: "hours", said: ctx.reason });
    // The hours as read back after the save, against those before (rule 5).
    return profileChanged(businessId, before, rowOf(await profileOf(businessId)), hoursMoved(current, await hoursOf(businessId)), ["opening hours"], ctx, "", now);
  }
  // The days that change, typed by Claude; no code reads his phrase. A week on file that cannot be read is never written over.
  const applied = applyHoursSet(current, patch.days);
  if (!applied) return refuse(`The hours were not changed: what came for them could not be used. ${forClaude(`nothing in days could be used, or the hours on file are not a week that can be read. Pass each day that changes as {"open":"HH:MM","close":"HH:MM"} or {"closed":true}, then call again now.`)}`);
  const now = await saveHours(businessId, applied.next, { op: "hours", said: ctx.reason });
  const after = rowOf(await profileOf(businessId));
  // The hours as read back after the save, against those before (rule 5).
  return profileChanged(businessId, before, after, hoursMoved(current, await hoursOf(businessId)), ["opening hours"], ctx,
    applied.unread.length ? ` Not changed: ${applied.unread.join("; ")}.` : "", now);
}

async function addClosure(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  // A MONTH CLOSED WHOLE (FIX3, the owner 10-31: every date the model can pass takes a month): its first day to its last; a run that
  // ends with a month ends on its last day. A day stays the day.
  const span = (v: unknown) => { const r = typeof v === "string" && !closureDayRead(v) ? periodRange(v.trim()) : null; return r && r.precision !== "day" ? r : null; };
  const onSpan = span(patch.closedOn), untilSpan = span(patch.closedUntil);
  // A month given alone is the run itself: both its days are that one value's own (its first and its last), nothing taken in another's place.
  if (onSpan && patch.closedUntil === undefined) patch = { ...patch, closedOn: onSpan.from, closedUntil: onSpan.to };
  else if (onSpan || untilSpan) patch = { ...patch, ...(onSpan ? { closedOn: onSpan.from } : {}), ...(untilSpan ? { closedUntil: untilSpan.to } : {}) };
  const line = closureLine(patch.closedOn, patch.closedUntil);
  const untilSaid = typeof patch.closedUntil === "string" ? patch.closedUntil.trim() : "";
  // A LAST DAY HE GAVE THAT IS NOT UNDERSTOOD ADDS NO CLOSURE (the desk, 10-10): never its first day alone, with no word.
  if (line && untilSaid && !closureDayRead(untilSaid)) return refuse(`No closure was added: its last day could not be understood.\n\n${forClaude(`closedUntil came as "${untilSaid.slice(0, 80)}". Pass closedOn and closedUntil each like 2026-12-24 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call again now with both.`)}`);
  if (!line) return refuse(`No closure was added: the day could not be understood.\n\n${forClaude(`closedOn came as "${String(patch.closedOn ?? "").slice(0, 80)}". Pass closedOn like 2026-12-24 (${HOW_TO_TYPE_A_DAY}), and closedUntil for the last day of a run; when what he said is not one day, ask him.`)}`);
  const had = await hoursOf(businessId);
  const now = await saveHours(businessId, withClosure(had, line), { op: "closure", said: ctx.reason });
  // The closure lines read back after the save that were not on file before (rule 5).
  const kept = (await hoursOf(businessId)).filter((l) => had.indexOf(l) < 0);
  // parse-only: our own "Closed " prefix written by closureLine
  return profileChanged(businessId, before, rowOf(await profileOf(businessId)), kept.map((l) => ({ field: "Closed on", after: l.replace(/^Closed\s+/, "") })), ["opening hours"], ctx, "", now);
}

async function setColours(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  const set: Record<string, string> = {};
  const changes: Array<{ field: string; before?: string; after: string }> = [];
  for (const [k, key, word] of [["primary", "brandColorPrimary", "Primary colour"], ["secondary", "brandColorSecondary", "Secondary colour"]] as const) {
    const said = patch[k];
    if (typeof said !== "string" || !said.trim()) continue;
    // A lookup, never the nearest guess: a word not in it is refused with the list.
    const hex = readColour(said);
    if (!hex) return refuse(`I do not have a colour called "${said}". Nothing was changed. ${forClaude(`op colours takes a hex like #1e4bff, or one of: ${COLOUR_WORDS}.`)}`);
    if (hex !== String(before.fields[key] ?? "").toLowerCase()) { set[key] = hex; changes.push({ field: word, before: String(before.fields[key] ?? "") || undefined, after: `${hex} (${said.trim()})` }); }
  }
  if (!Object.keys(set).length) return { before, after: before, wrote: false, changed: [], said: "Nothing changed: your colours already read that." };
  const w = await BUSINESS_STORE.update(businessId, businessId, set, { domain: true, op: "colours", said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  // Each colour as the store holds it now (rule 5).
  const kept = w.changed.map((f) => ({ field: BUSINESS.fieldLabel(f), before: String(before.fields[f] ?? "") || undefined, after: String(w.after.facts[f] ?? "") }));
  return profileChanged(businessId, before, rowOf(w.after), kept, kept.map((c) => c.field.toLowerCase()), ctx);
}

async function setRecall(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  // The cadence and the service Claude typed, never a cadence code read out of his sentence (the hardcoding audit, 10-05).
  const change = intervalFrom({ every: patch.every, unit: patch.unit, service: patch.service });
  if (!change) return refuse(`The recall interval was not changed: every ${String(patch.every)} ${String(patch.unit)} is not a cadence I can use.`);
  const was = await intervalsOf(businessId);
  const w = await setRecallInterval(businessId, change, { said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  const next = await intervalsOf(businessId);
  return profileChanged(businessId, before, rowOf(await profileOf(businessId)), [{ field: change.service ? `Recall - ${change.service}` : "Recall interval", before: describeIntervals(was), after: describeIntervals(next) }], ["recall interval"], ctx, ` Recall is now ${describeIntervals(next)}.`);
}

const BUSINESS_OPS: Record<string, OpSpec> = {
  update: {
    effect: "internal", describe: "change any fact of his business's profile he states (its name, phone, email where replies land, address, website, what it is about)",
    correction: true,
    run: updateProfile,
    example: { say: "our new number is 510 555 0133", patch: { phone: "510 555 0133" } },
  },
  site_address: {
    effect: "internal", describe: "change his site's address, /<words>/ (lower case letters, digits, single hyphens), as he says it; the one before keeps working as a redirect",
    fields: ["siteSlug"],
    form: { siteSlug: z.string().trim().min(1).max(80).describe("The words of the new address, as he said them, made lower case with hyphens between words.") },
    run: setSiteAddress,
    example: { say: "change my site address to cypress-commercial", patch: { siteSlug: "cypress-commercial" } },
  },
  hours: {
    effect: "internal", describe: "change the opening hours, only the days he named",
    fields: ["days", "week"],
    form: {
      days: z.partialRecord(z.enum(DAYS), TYPED_DAY).describe("Each day that changes, by its name: {\"open\":\"HH:MM\",\"close\":\"HH:MM\"} (either alone keeps the other) or {\"closed\":true}."),
      week: z.array(z.string().trim().min(1)).length(7).describe("A whole new week only: seven lines Monday to Sunday, \"Monday: 9:00 AM – 5:00 PM\" or \"Monday: Closed\"."),
    },
    run: setHours,
    example: { say: "we're closed Mondays now and open till 9 on Fridays", patch: { days: { Monday: { closed: true }, Friday: { close: "21:00" } } } },
  },
  closure: {
    effect: "internal", describe: "close on a day or a run of days (closedOn, closedUntil), kept beside the hours",
    fields: ["closedOn", "closedUntil"],
    form: { closedOn: z.string().trim().min(1).describe("The first day closed, YYYY-MM-DD; a month he said closed whole, YYYY-MM (its first day to its last)."), closedUntil: z.string().trim().min(1).describe("The last day of a run, YYYY-MM-DD; a month YYYY-MM when the run ends with that month.") },
    run: addClosure,
    example: { say: "we're closed Christmas Eve through the 26th", patch: { closedOn: "2026-12-24", closedUntil: "2026-12-26" } },
  },
  colours: {
    effect: "internal", describe: "set his brand colours as he said them (hex or a colour word)",
    fields: ["primary", "secondary"],
    form: { primary: z.string().trim().min(1).max(40).describe("The main colour as he said it: a hex or a colour word."), secondary: z.string().trim().min(1).max(40).describe("The accent colour as he said it.") },
    run: setColours,
    example: { say: "make our colours navy and gold", patch: { primary: "navy", secondary: "gold" } },
  },
  recall: {
    effect: "internal", describe: "set how long between visits, by default or for one service",
    fields: ["every", "unit", "service"],
    form: {
      every: z.number().positive().describe("How many units."),
      unit: z.enum(["day", "week", "month", "year"]).describe("day, week, month or year."),
      service: z.string().trim().min(1).max(80).describe("The service it is for, as he named it; leave out for the default."),
    },
    run: setRecall,
    example: { say: "cleanings every 6 months", patch: { every: 6, unit: "month", service: "Cleaning" } },
  },
};

/** The business profile contract's door entry (records/horizontal.ts registers it). */
export const businessDoor: DoorOverlay = {
  entities: [BUSINESS.name], madeBy: { by: "none", why: "made at sign-up (onboarding saveProfile)" },
  synonyms: ["profile", "account", "my business", "settings"],
  display: ["name"],
  ops: BUSINESS_OPS,
  views: BUSINESS_VIEWS,
};
