/**
 * The rent-link chat handler: one sentence in, one held text out.
 *
 * "Text the tenant a payment link for the October rent." "Send Unit 4 a link for
 * $2,400." The reading is in rentLink.ts; this file is the part that has to touch the
 * account, which property, which tenant, which number, and where the link came from -
 * and every one of those four is either FOUND or NAMED AS MISSING. Nothing here guesses
 * a phone number.
 *
 * WHO THE TEXT GOES TO, in order, because the honest source is not always the same one:
 *   1. a number the owner put in the sentence;
 *   2. a contact on the account whose name the owner said, that has a phone;
 *   3. the tenant who already texted this property's line about this unit, their number
 *      is on the repair request they sent, which is a fact we hold because they gave it
 *      to us.
 * With none of the three, the draft is not composed and the reply says exactly which
 * piece is missing.
 *
 * The hold goes on its own row in the tasks table, the list the design partner wants
 * things to appear on, in the same held shape a dispatch uses, so the same "send it"
 * fires it (approveSend.ts) and no second approval path exists to drift.
 */
import { namedExactly } from "../../resolver";
import { dayIn, inPlace } from "./leaseDay";
import { zoneOf } from "./zone";
import { contactOf } from "./repairTenant";
import { and, eq, inArray } from "drizzle-orm";
import { tasks } from "../../../drizzle/schema";
import { getCustomersByBusinessId, getDb, insertFeedItem } from "../../db";
import { completeTask, createTask, onList } from "../../taskStore";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { agentTypeFor } from "../../../shared/workOwners";
import { listProperties, propertyKey } from "./deals";
import { digits10, listRepairRequests, propertyForWrite, type RepairRecord } from "./tenantOps";
import { heldDraftsBlock } from "./heldSend";
import { insertHeldTask } from "./heldSendStore";
import { forClaude } from "../../whichOne";
import { sayUnit } from "./units";
import {
  buildRentLinkDraft, fmtRent, readRentAsk,
} from "./rentLink";
import { namePossessive } from "../../../shared/possessive";
import { backgroundWriteFailed } from "../../notRead";

type Biz = { id: number; name: string };

/**
 * The numbers that TEXTED this building's line about a repair (the unit said narrows them). Pure.
 *
 * A repair the owner logged from his own words (New feature 62) carries the tenant's number
 * from their contact card, and nobody texted anything: it was listed here as a number that
 * had texted the line (found by that feature's reader). Its row says how it came in (via):
 * only a texted one is "tenant_text"; that tenant is in the tenants' list above this one.
 */
export function numbersThatTexted(repairs: Array<Pick<RepairRecord, "propertyId" | "from" | "unit" | "via">>, propertyId: number, unit?: string | null): string[] {
  return Array.from(new Set(repairs
    .filter((r) => r.propertyId === propertyId && r.via === "tenant_text" && !!r.from && digits10(r.from).length >= 10)
    .filter((r) => (unit ? r.unit === unit : true))
    .map((r) => r.from)));
}

// ── The recorded payment link (its own typed row, rentPayLinks; g10c) ───────────

type Building = { id: number; address: string; city?: string | null };
/** A building as he reads it: its address, and its town when one is on file. */
// resolver-ok: a building's address said for display
const buildingSaid = (b: Building): string => `${b.address}${(b.city ?? "").trim() && !b.address.toLowerCase().includes((b.city ?? "").trim().toLowerCase()) ? `, ${(b.city ?? "").trim()}` : ""}`; // parse-only: display only: the stored town already in the address is not said twice
type PayLink = { propertyId: number; url: string };

/**
 * WHICH RECORDED LINK IS THIS BUILDING'S (the owner's number one, 10-10; g10c): the current link kept against this
 * building's own id, and no other. With none, `elsewhere` names a building whose street is the same (the buildings'
 * own key for a street, deals.ts) that has a link, so he is told a link exists and was NOT used, and is asked for
 * this building's. `buildings`: every building on file. Pure.
 */
export function linkOfBuilding(links: PayLink[], building: Building, buildings: Building[] = [building]): { url: string; forLabel: string } | { url: null; elsewhere: string | null } {
  const own = links.find((p) => p.propertyId === building.id);
  if (own) return { url: own.url, forLabel: building.address };
  const street = propertyKey(building.address, null);
  const likeBuilding = buildings.find((b) => b.id !== building.id && propertyKey(b.address, null) === street && links.some((p) => p.propertyId === b.id));
  return { url: null, elsewhere: likeBuilding ? buildingSaid(likeBuilding) : null };
}

/** The current pay links on file, by building, read through the link's store (G3.2). A read that fails is thrown: the caller says so, never "none on file". */
async function payLinksOf(businessId: number): Promise<PayLink[]> {
  const { RENT_PAY_LINK_STORE } = await import("./entities");
  const found = await RENT_PAY_LINK_STORE.find(businessId, { current: true });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map((p) => ({ propertyId: Number(p.facts.propertyId), url: String(p.facts.url ?? "") }));
}

/** The link the owner recorded for this building. */
export async function recordedPaymentLink(businessId: number, building: Building, buildings: Building[] = [building]): Promise<ReturnType<typeof linkOfBuilding>> {
  return linkOfBuilding(await payLinksOf(businessId), building, buildings);
}

/** One link per building: recording a new one marks that building's old one replaced (never deleted), and no other building's. */
export async function rememberPaymentLink(businessId: number, building: Building, url: string): Promise<{ id: number }> {
  // THROUGH THE LINK'S STORE (G3.2), in one transaction: the old one marked not current, the new one kept, the old pointing at it.
  const { RENT_PAY_LINK_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const sure = <W extends { ok: boolean; refused?: string }>(w: W): W => { if (!w.ok) throw new RefusedWrite(String(w.refused)); return w; };
  return inOneTransaction(businessId, async () => {
    const found = await RENT_PAY_LINK_STORE.find(businessId, { propertyId: [building.id], current: true });
    if (!Array.isArray(found)) throw new Error(found.refused);
    for (const o of found) sure(await RENT_PAY_LINK_STORE.update(businessId, o.id, { current: false }, { domain: true, op: "replace" }));
    const made = sure(await RENT_PAY_LINK_STORE.create(businessId, { propertyId: building.id, url: url.trim(), current: true }, { op: "record" }));
    const id = made.ok ? made.id : 0;
    for (const o of found) sure(await RENT_PAY_LINK_STORE.update(businessId, o.id, { replacedBy: id }, { domain: true, op: "replace" }));
    return { id };
  });
}

// ── Who the text goes to ────────────────────────────────────────────────────────

export type Recipient = { to: string; label: string; how: string };

type Contact = { id: number; name: string; phone: string | null };


// ── The handler ─────────────────────────────────────────────────────────────────

export async function execDraftRentLink(biz: Biz, _args: Record<string, unknown>, said: string): Promise<string> {
  const ask = readRentAsk(_args ?? {});
  void said;
  // A MONTH HE GAVE THAT IS NOT UNDERSTOOD DRAFTS NOTHING (the desk, 10-10): the text was drafted as "your rent"
  // with no month, and no word that the month he named was left off.
  const monthSaid = String(_args?.month ?? "").trim();
  if (monthSaid && !ask.periodLabel) {
    return `Nothing was drafted: the month the rent is for could not be understood.\n\n`
      + forClaude(`month came as "${monthSaid.slice(0, 40)}". Pass the month as its year and month, like 2026-11 (worked out by you from what he said and the NOW you are told); when what he said is not one month, ask him. Then call draft_rent_link again now with the same arguments and that month; leave month out only when he named none.`);
  }

  const properties = await listProperties(biz.id);
  if (!properties.length) {
    return `I don't have a property on this account yet, so there's nothing to bill rent for. Nothing was drafted.\n\n${forClaude('change_record {"kind":"tenancy","op":"add","patch":{"address":"<the address he gives>","tenantName":"<the tenant>"}} puts the building and its tenant on file.')}`;
  }
  const picked = propertyForWrite(properties, _args?.propertyId, typeof _args?.property === "string" ? _args.property : "");
  if ("ask" in picked) return picked.ask;
  const property = picked.found;

  // THE FIGURE IS HIS: said now, else the one his records hold for that tenant (the test lane's night #29, 10-12: the
  // tenancy held rent $3,100 and a $3,100 balance, and the link was refused as "no monthly rent figure", with a deal's rate
  // per square foot blamed). With no amount said: what the tenant owes on file, else their rent on file, said as which.
  // Read for the one tenant in place there (the unit said narrows them); several, or none with a figure, is asked.
  let fromFile = "";
  if (ask.amount === null) {
    const { tenanciesOf } = await import("./propertyWork");
    const today0 = dayIn(await zoneOf(biz.id));
    let leases: Array<{ id: number; tenantName: string; unit: string | null; status: string; rentMonthly?: number | null; balanceAmount?: number | null; leaseStartOn?: string | null }>;
    try { leases = await tenanciesOf(biz.id, property.id) as typeof leases; }
    catch { return `The tenants at ${property.address} could not be read just now, so no figure on file could be used. Nothing was drafted.`; }
    const here = leases.filter((t) => inPlace(t as never, today0) && (!ask.unit || namedExactly([t], (x) => x.unit, String(ask.unit)).length > 0));
    if (here.length > 1) {
      return `Which tenant at ${property.address}? ${here.map((t) => `${t.tenantName}${t.unit ? ` (${sayUnit(t.unit)})` : ""}`).join(", ")}. Nothing was drafted.\n\n${forClaude(`draft_rent_link with propertyId ${property.id} and unit (or amount) drafts it for one of them.`)}`;
    }
    const t = here[0];
    const owed = t?.balanceAmount;
    // The rent on file is its typed monthly figure (g5-rent); his words for it are never read for one.
    const rent = t?.rentMonthly != null ? Number(t.rentMonthly) : null;
    if (t && owed != null && owed > 0) { ask.amount = owed; fromFile = `the ${fmtRent(owed)} ${t.tenantName} owes on file`; }
    else if (t && rent) { ask.amount = rent; fromFile = `${t.tenantName}${t.tenantName.endsWith("s") ? "'" : "'s"} rent on file, ${fmtRent(rent)}`; }
    else {
      return `${t ? `No rent or amount owed is on file for ${t.tenantName}${t.unit ? ` (${sayUnit(t.unit)})` : ""}` : `No tenant is in place at ${property.address}${ask.unit ? `, ${sayUnit(ask.unit)}` : ""}`}, and no amount was said, so nothing was drafted.\n\n${forClaude(`draft_rent_link with propertyId ${property.id} and amount (the rent he says, in dollars) drafts it; if he did not say, ask him.`)}`;
    }
    if (!ask.unit && t.unit) ask.unit = t.unit;
  }

  /**
   * NO NUMBER TO TEXT IS A DRAFT KEPT, NOT NOTHING (the test lane on night #29, 10-12; the letters rule, #3551): the text
   * is kept on Today, said, and waits for a number on their contact. Nothing is sent and nothing is held to send.
   */
  const keepWithoutNumber = async (name: string): Promise<string> => {
    const amount = ask.amount as number; // set above: said, or read from file, before anyone is asked who
    const draft = buildRentLinkDraft({ bizName: biz.name, propertyLabel: property.address, unit: ask.unit, tenantLabel: name, to: "", amount: amount, periodLabel: ask.periodLabel, url: ask.url ?? null, linkSource: ask.url ? "the link you just gave me" : null });
    const kept = await createTask(biz.id, {
      title: `Rent link for ${name}: add a phone number`.slice(0, 512),
      description: [`Property: ${property.address} (property #${property.id})`, ...(ask.unit ? [`Unit: ${ask.unit}`] : []), `Amount: ${fmtRent(amount)}`, "", `The text, kept until a number is on ${namePossessive(name)} contact:`, draft.body].join("\n"),
      // Tied by the building's id and the unit, so the link drafted once a number is on file closes it (keptFor).
      status: "pending", propertyId: property.id,
      recordKind: "keptRentLink", unit: ask.unit ?? null,
    }).catch((e: unknown) => { console.error(`[rent_link] biz=${biz.id} the draft for ${name} could not be kept: ${(e as Error)?.message ?? e}`); return null; });
    if (!kept) return `${name} has no phone number on file, and the draft could not be kept just now. Nothing was sent.`;
    return `${name} has no phone number on file, so the ${fmtRent(amount)} rent link for ${property.address}${ask.unit ? `, ${sayUnit(ask.unit)}` : ""}${fromFile ? `, from ${fromFile}` : ""} is kept as a draft on Today as #${kept.id}. It can go once a number is on ${namePossessive(name)} contact. Nothing was sent.`;
  };

  // Who it goes to.
  let recipient: Recipient | null = null;
  if (ask.phone) {
    recipient = { to: ask.phone, label: "the number you gave me", how: "the number in your message" };
  }
  /**
   * WHO IT GOES TO IS NAMED, NEVER MATCHED (Improvement 33): a number the owner said, or the
   * contact Claude names by #id. A contact whose name shared a word with the sentence, or the
   * first number that texted the property's line, was taken; now they are listed and nothing is
   * drafted until one is named.
   */
  // Unreadable: not "there is no contact #N" (the build lane's sweep, 10-10); nothing is drafted, and that is said.
  let contacts: Contact[];
  try { contacts = await contactsRead<Contact>(biz.id); } catch (e) {
    logContactsNotRead("draft_rent_link", biz.id, e);
    return `${contactsNotRead("who gets the link could not be found")} Nothing was drafted.`;
  }
  if (!recipient && _args?.contactId != null && String(_args.contactId).trim()) {
    const c = contacts.find((x) => x.id === Number(String(_args.contactId).trim().replace(/^#/, ""))); // parse-only: the # in front of an id
    if (!c) return `There is no contact #${String(_args.contactId).replace(/^#/, "").trim()}. Nothing was drafted.`; // parse-only: the # in front of an id
    if (!c.phone) return keepWithoutNumber(c.name);
    recipient = { to: c.phone, label: c.name, how: `${c.name} in your contacts` };
  }
  if (!recipient) {
    const repairs = await listRepairRequests(biz.id);
    const texted = numbersThatTexted(repairs, property.id, ask.unit);
    // THAT BUILDING'S TENANTS FIRST (the review of 09-30). It listed the account's first eight
    // contacts with a phone, whoever they were, so the tenant was often not among them. The
    // current tenants on file there (the unit said narrows them) lead, as text_tenant lists
    // them; other contacts follow only when no tenant there has a number.
    const { tenanciesOf } = await import("./propertyWork");
    const today = dayIn(await zoneOf(biz.id));
    const tenants = ((await tenanciesOf(biz.id, property.id)) as Array<{ tenantName: string; unit: string | null; status: string; customerId: number | null; leaseStartOn?: string | null }>)
      // In place by date (Bug 175): a tenant whose lease has not started owes no rent yet.
      .filter((t) => inPlace(t, today) && (!ask.unit || namedExactly([t], (x) => x.unit, String(ask.unit)).length > 0));
    const there = tenants.map((t) => {
      // The linked contact, else the one contact with the tenant's exact name (Bug 174).
      const c = contactOf(t, contacts as never);
      return c ? `- #${c.id} ${c.name}${t.unit ? `, ${sayUnit(t.unit)}` : ""}${c.phone ? ` (${c.phone})` : ", no number on file"}` : `- ${t.tenantName}${t.unit ? `, ${sayUnit(t.unit)}` : ""}: no single contact with that exact name, so no number`;
    });
    // THE ONE TENANT THERE IS WHO IT GOES TO (the test lane on night #29, 10-12: with the one tenant in unit B on file it
    // still asked who). Their contact by the tenancy's own tie or exact name (contactOf), never a word match; with no
    // number the draft is kept on Today until one is added (the letters rule, #3551).
    const only = tenants.length === 1 ? contactOf(tenants[0], contacts as never) as Contact | null : null;
    if (only && !only.phone) return keepWithoutNumber(only.name);
    if (only?.phone) recipient = { to: only.phone, label: only.name, how: `${only.name}, the tenant on file there` };
    else {
      const reachable = tenants.some((t) => !!contactOf(t, contacts as never)?.phone);
      const others = reachable ? [] : contacts.filter((c) => !!c.phone);
      return [
        `Who gets the ${fmtRent(ask.amount)} link for ${ask.unit ? `${sayUnit(ask.unit)} at ` : ""}${property.address}? Nothing is drafted yet; name the contact by #, or say the number.`,
        ...(there.length ? ["The tenants on file there:", ...there] : ["No current tenant is on file there."]),
        ...(others.length ? ["Other contacts with a number:", ...others.map((c) => `- #${c.id} ${c.name} (${c.phone})`)] : []),
        ...(texted.length ? [`Numbers that texted ${namePossessive(property.address)} line: ${texted.join(", ")}.`] : []),
      ].join("\n");
    }
  }

  // Where the link comes from.
  let url = ask.url;
  let linkSource: string | null = null;
  // A building with a like address that has a link, when this one has none: said, and not used.
  let linkElsewhere: string | null = null;
  // The link he gave, kept for this building, or said that it was not (G8b).
  let linkNotKept = false;
  if (url) {
    linkSource = "the link you just gave me";
    linkNotKept = await rememberPaymentLink(biz.id, { id: property.id, address: property.address }, url).then(() => false, (e: unknown) => {
      console.error(`[tenant-ops] biz=${biz.id}: the pay link for property #${property.id} was not kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return true;
    });
  } else {
    let remembered: Awaited<ReturnType<typeof recordedPaymentLink>>;
    // A read of his recorded links that FAILS is said, never taken as none on file (his rule of 10-08).
    try { remembered = await recordedPaymentLink(biz.id, { id: property.id, address: property.address }, properties.map((p) => ({ id: p.id, address: p.address, city: (p as { city?: string | null }).city ?? null }))); }
    catch (e) {
      console.error(`[tenant-ops] biz=${biz.id}: the recorded pay links could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return `Whether a pay link is on file for ${property.address} could not be read just now, so nothing was drafted. Try again in a moment.`;
    }
    if ("forLabel" in remembered) {
      url = remembered.url;
      linkSource = `the link you recorded for ${remembered.forLabel}`;
    } else linkElsewhere = remembered.elsewhere;
  }

  const draft = buildRentLinkDraft({
    bizName: biz.name,
    propertyLabel: property.address,
    unit: ask.unit,
    tenantLabel: recipient!.label,
    to: recipient!.to,
    amount: ask.amount,
    periodLabel: ask.periodLabel,
    url,
    linkSource,
  });

  const madeId = await insertHeldTask(biz.id, {
    title: draft.title,
    description: [
      `Property: ${property.address} (property #${property.id})`,
      ...(ask.unit ? [`Unit: ${ask.unit}`] : []),
      `To: ${recipient!.label} (${recipient!.to}): ${recipient!.how}`,
      `Amount: ${fmtRent(ask.amount)}`,
      ...(ask.periodLabel ? [`Period: ${ask.periodLabel}`] : []),
      `Link: ${url ?? "not generated, no payment provider is connected"}`,
      "",
      heldDraftsBlock([draft], "Rent link drafted", await zoneOf(biz.id)),
    ].join("\n"),
    recordKind: "rentLink", rentAmount: ask.amount, rentPeriodLabel: ask.periodLabel ?? null, propertyLabel: property.address, unit: ask.unit ?? null,
  }, [draft]).catch((e) => {
    console.error("[tenant-ops] rent link insert failed:", (e as Error)?.message);
    return null;
  });
  const task = madeId == null ? null : { id: madeId };

  // THE KEPT DRAFT IS DONE ONCE THE LINK IS DRAFTED (the test lane, 10-13: "Rent link for ...: add a phone number" stayed
  // on Today beside the link drafted after the number was added). Its tie (building id and unit) closes it; it is
  // marked done with where the link went, never deleted. A failed read closes nothing.
  const closedKept = task ? await closeKeptRentLinks(biz.id, property.id, ask.unit ?? null, task.id) : [];
  await insertFeedItem({
    businessId: biz.id,
    feedType: "task_update",
    agentType: agentTypeFor("task_captured"),
    content: `💳 Drafted a ${fmtRent(ask.amount)} payment link text for ${recipient!.label} at ${property.address}${ask.unit ? `, ${sayUnit(ask.unit)}` : ""}, held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", ...(task ? { taskId: task.id } : {}) },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

  return [
    `Drafted the ${fmtRent(ask.amount)}${ask.periodLabel ? ` ${ask.periodLabel}` : ""} rent link for ${property.address}${ask.unit ? `, ${sayUnit(ask.unit)}` : ""}${fromFile ? `, from ${fromFile}` : ""}.`,
    "",
    `**To ${recipient!.label}** (text ${recipient!.to}: ${recipient!.how}):`,
    `"${draft.body}"`,
    "",
    linkSource
      ? `The link is ${linkSource}.${linkNotKept ? ` It could not be kept on file for ${property.address} just now, so give it to me again next time.` : ""}`
      : `No pay link is on file for ${property.address}.${linkElsewhere ? ` One is on file for ${linkElsewhere}, a different building, and was not used.` : ""} The link in the text is a PLACEHOLDER: there is no payment provider connected to this account, so there is nothing real to put there and this will not be sent as it stands.\n\n${forClaude(`draft_rent_link with propertyId: ${property.id} and url: his own payment link (a Stripe payment link, or whatever he already uses) puts it in and holds the text again.`)}`,
    "",
    // WITH NO LINK IT WAITS FOR THE LINK (the desk, 10-10): the line above says it will not be sent as it stands,
    // and this one told him to say "send it". It says what it waits for; no phrase is put in his mouth.
    linkSource
      // say-ok: held send waiting for his yes (outbound protection)
      ? `Nothing has been sent. It's on your list${task ? ` as #${task.id}` : ""}${` at ${fmtRent(ask.amount)}`}. Say "send it" when you want it to go.`
      : `Nothing has been sent. It's on your list${task ? ` as #${task.id}` : ""}${` at ${fmtRent(ask.amount)}`}, waiting for the pay link.`,
    ...(closedKept.length ? [`The draft kept while there was no number (#${closedKept.join(", #")}) is done; this one takes its place.`] : []),
  ].join("\n");
}

/** Closes the pending kept drafts tied to this building and unit; returns the ids it closed. A failed read or write
 *  closes none, is logged by name, and the reply then says none was replaced (the old draft stays on Today). */
async function closeKeptRentLinks(businessId: number, propertyId: number, unit: string | null, byTask: number): Promise<number[]> {
  let rows: Array<{ id: number; propertyId: number | null; unit: string | null }>;
  try {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    // The building and the unit on the task's typed columns (step 6, 10-19).
    rows = await db.select({ id: tasks.id, propertyId: tasks.propertyId, unit: tasks.unit }).from(tasks)
      .where(and(eq(tasks.businessId, businessId), eq(tasks.status, "pending"), eq(tasks.recordKind, "keptRentLink"), onList()));
  } catch (e) {
    backgroundWriteFailed(`closing the kept rent-link drafts for building #${propertyId}`, e);
    return [];
  }
  const sameUnit = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  const tied = rows.filter((r) => r.propertyId === propertyId && sameUnit(r.unit, unit));
  const closed: number[] = [];
  for (const r of tied) {
    const done = await completeTask(businessId, r.id, "crew", { trade: true, facts: { outcomeStatus: "done", outcomeDetail: `The rent link was drafted with a number as #${byTask}.`, outcomeAt: new Date() } })
      .catch((e) => { backgroundWriteFailed(`closing kept rent-link draft #${r.id}`, e); return null; });
    if (done) closed.push(r.id);
  }
  return closed;
}
