/**
 * THE CONTACT'S NAMED VIEWS, RUN BY query_records (the horizontal record tools rebuilt on the descriptions, 10-18).
 *
 * book (was list_customers): his customer book read as a list or counted: by group (his own label, else worked out from
 * their visits against his lapse window), a tag, a plan still running, who came through a referral, in the order he asked
 * (most visits, most recent, newest, by name). Filtered: query_records' `filters` (the contact contract's whole typed search,
 * every fact by its type, in SQL) narrow it first, and a contact with none of a filtered fact on file is named apart, never
 * dropped unseen. The trade's own days (the day each became a client) stand in for visits where the trade keeps them.
 *
 * Shared code: it names no trade (the trade's days come through its module's hook). A read, nothing moves.
 */
import { z } from "zod";
import type { ListCard } from "../../../shared/cards";
import type { ViewSpec } from "../../records/types";
import { getBusinessById, getCustomersByBusinessId, getReferralsByBusinessId } from "../../db";
import { DEFAULT_LAPSE_DAYS, isLapsed, labelAgainstDates, personaOf } from "../../segments";
import { forClaude } from "../../whichOne";
import { notDone } from "../../_core/notDone";

/** The groups a contact is in (personaOf): his own label, else from their visits against his lapse window. */
const GROUPS = ["new", "regular", "occasional", "lapsed", "lost", "never visited"] as const;

const when = (d: Date | string | null | undefined): string => {
  const x = d ? new Date(d) : null;
  return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};

/**
 * How many a list names when he did not say (the owner, 10-01): a short book whole (at 11 customers ten named sent him elsewhere
 * for the eleventh), past twenty the first ten with the count of the rest. What he asks for is what he gets (rule 1). Pure.
 */
export function customersShown(total: number, asked?: number): number {
  if (asked != null && Number.isFinite(asked) && asked >= 1) return Math.floor(asked);
  return total <= 20 ? Math.max(1, total) : 10;
}

type Row = Awaited<ReturnType<typeof getCustomersByBusinessId>>[number];

const BOOK_FORM = {
  group: z.enum(GROUPS).optional().describe("The group: new, regular, occasional, lapsed, lost or never visited (his label, else from visits)."),
  tag: z.string().trim().min(1).max(80).optional().describe("A tag as he said it."),
  onPlan: z.boolean().optional().describe("true: customers on a current plan or membership."),
  referred: z.boolean().optional().describe("true: customers who came through a referral."),
  sortBy: z.enum(["visits", "recent", "newest", "name"]).optional().describe("visits (most first), recent (last visit), newest (added), name."),
  countOnly: z.boolean().optional().describe("true for HOW MANY."),
  limit: z.number().int().positive().optional().describe("How many to name on one page."),
  page: z.number().int().positive().optional().describe("Which page of a long list, 1 first; the answer says when there is a next."),
};

/** His customer book, as the old list_customers read it (kept whole, every rule). */
const book: ViewSpec = {
  describe: "his customer book: by group (new, regular, occasional, lapsed, lost, never visited), a tag, on a plan, referred, sorted by visits, recency, newest or name, or counted",
  one: false, filtered: true, form: BOOK_FORM,
  example: { say: "who are my regulars, most visits first", args: { group: "regular", sortBy: "visits" } },
  run: async (businessId, _row, args, ctx) => {
    const a = args as { group?: (typeof GROUPS)[number]; tag?: string; onPlan?: boolean; referred?: boolean; sortBy?: string; countOnly?: boolean; limit?: number; page?: number };
    const all = await getCustomersByBusinessId(businessId);
    // Unread: said on the card and in the answer, never shown as nobody referred.
    let refsRead = true;
    const refs = await getReferralsByBusinessId(businessId).catch((e: unknown) => {
      refsRead = false;
      console.error(`[contact book] biz=${businessId}: referrals could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return [] as Awaited<ReturnType<typeof getReferralsByBusinessId>>;
    });
    const nameOf = new Map(all.map((c) => [c.id, c.name] as const));
    const referrerOf = new Map<number, string>();
    for (const r of refs) if (r.refereeCustomerId) referrerOf.set(r.refereeCustomerId, nameOf.get(r.referrerCustomerId) ?? "someone");
    const now = ctx.nowMs;
    const said: string[] = [...(ctx.only?.said ?? [])];
    // One rule for every group (night #26): his own label decides; else the dates, against his lapse window (personaOf).
    const biz = (await getBusinessById(businessId)) as { winbackLapseDays?: number | null } | null;
    const lapseDays = biz?.winbackLapseDays ?? DEFAULT_LAPSE_DAYS;
    const groupOf = (c: Row) => personaOf(c, lapseDays);
    let rows = all.map((c) => ({ ...c, group: groupOf(c), against: labelAgainstDates(c, lapseDays) }));
    // The contact contract's own filters (query_records' filters), in SQL: only those it kept.
    if (ctx.only) { const keep = ctx.only.ids; rows = rows.filter((c) => keep.has(c.id)); }
    // "lapsed" is who counts as lapsed (isLapsed: his label, else past his window, the lost by the dates among them).
    if (a.group) { rows = rows.filter((c) => (a.group === "lapsed" ? isLapsed(all.find((x) => x.id === c.id)!, lapseDays) : c.group === a.group)); said.push(a.group); }
    const tag = (a.tag ?? "").toLowerCase();
    if (tag) { rows = rows.filter((c) => (Array.isArray(c.tags) ? c.tags : []).some((t) => String(t).toLowerCase() === tag)); said.push(`tagged "${a.tag}"`); }
    if (a.onPlan) { rows = rows.filter((c) => c.membershipEndsAt && new Date(c.membershipEndsAt).getTime() > now); said.push("on a current plan"); }
    if (a.referred) { rows = rows.filter((c) => referrerOf.has(c.id)); said.push("who came through a referral"); }
    const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);
    if (a.sortBy === "visits") rows.sort((x, y) => y.totalVisits - x.totalVisits || x.name.localeCompare(y.name));
    else if (a.sortBy === "recent") rows.sort((x, y) => t(y.lastVisitDate) - t(x.lastVisitDate) || x.name.localeCompare(y.name));
    else if (a.sortBy === "newest") rows.sort((x, y) => t(y.createdAt) - t(x.createdAt));
    else rows.sort((x, y) => x.name.localeCompare(y.name));

    const total = rows.length;
    const what = said.length ? `customer${total === 1 ? "" : "s"} ${said.join(", ")}` : `customer${total === 1 ? "" : "s"}`;
    // Who the search could not place, said beside the answer: none of a filtered fact on file (G3.4).
    const missing = (ctx.only?.none ?? []).map((n) => `${n.records.length} with ${n.what}: ${n.records.map((r) => r.label).join(", ")}`);
    const notIn = missing.length ? ` Not counted, with nothing on file to tell: ${missing.join("; ")}.` : "";
    if (a.countOnly) {
      const whole = !said.length && all.length > 0;
      const breakdown = whole ? GROUPS.map((p) => `${p} ${all.filter((c) => groupOf(c) === p).length}`).join(", ") : "";
      const card: ListCard = {
        kind: "list",
        title: `${total} ${what}`,
        rows: whole
          ? GROUPS.map((p) => ({ name: p, right: String(all.filter((c) => groupOf(c) === p).length) }))
          : rows.map((c) => ({ name: c.name, right: `${c.totalVisits} visit${c.totalVisits === 1 ? "" : "s"}` })),
        total,
        rightLabel: whole ? "customers" : "visits",
        links: [{ label: "Customers", link: "/app/customers", primary: true }],
        note: breakdown ? "Each group is read from visits against your lapse window in Settings, unless you set a customer's group by hand." : undefined,
        agent: "system",
      };
      // Who counts as lapsed (his label, else past his window) is said beside the groups: the lost by the dates are among them.
      const pastWindow = breakdown ? all.filter((c) => isLapsed(c, lapseDays)).length : 0;
      return { text: `**${total} ${what}** on file${breakdown ? `: ${breakdown}. Lapsed, past your ${lapseDays}-day lapse window: ${pastWindow}` : ""}.${notIn}`, card };
    }
    if (!total) {
      return { text: said.length
        ? `No ${what}. ${all.length} customer${all.length === 1 ? "" : "s"} on file in all.${notIn}`
        : `No customers on file yet.\n${JSON.stringify({ data: { none: true }, next: [{ job: "new_client" }] })}` };
    }
    // A LONG BOOK IS PAGED, NEVER CUT (rule 1): the model reads one page with the total and how to get the next; the card shows every one.
    const size = customersShown(total, a.limit);
    const page = Math.max(1, Math.floor(a.page ?? 1)); // rule4-ok: the model's page argument for paging, not a record value
    const from = (page - 1) * size;
    const shown = rows.slice(from, from + size);
    // A TRADE THAT KEEPS ITS OWN DAYS SAYS THEM, NOT VISITS (the test lane's Flow 6, 10-15): the day each became a client
    // (the trade's reviewAudience `since`) when there is one, else nothing; no visit count. Unread: said on the card.
    let standingRead = true;
    const tradeDays = await (await import("../../verticalModule")).reviewAudienceFor(businessId).then((x) => x?.since ?? null).catch((e: unknown) => {
      standingRead = false;
      console.error(`[contact book] biz=${businessId}: the trade's days could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    });
    const byVisits = standingRead && !tradeDays;
    // The fields he added on each contact shown (G3.12), figures first (customFields.ts, the one helper).
    const added = await (await import("../customFields")).customLinesOf(businessId, ["contact"], rows.map((c) => c.id));
    const line = (c: (typeof rows)[number]) => [
      ...(added.get(c.id) ?? []),
      ...(byVisits ? [c.lastVisitDate ? `last in ${when(c.lastVisitDate)}` : "no visit on file"] : tradeDays?.get(c.id) != null ? [`deal closed ${when(new Date(tradeDays.get(c.id)!))}`] : []),
      ...(c.against ? [c.against] : []),
      ...(Array.isArray(c.tags) && c.tags.length ? [c.tags.map(String).join(", ")] : []),
      ...(referrerOf.has(c.id) ? [`referred by ${referrerOf.get(c.id)}`] : []),
      ...(c.membershipEndsAt && new Date(c.membershipEndsAt).getTime() > now ? [`on a plan until ${when(c.membershipEndsAt)}`] : []),
    ].join(" · ");
    const card: ListCard = {
      kind: "list",
      title: `${total} ${what}${a.sortBy === "visits" ? ", most visits first" : a.sortBy === "recent" ? ", most recent first" : ""}`,
      rows: rows.map((c) => ({ name: c.name, meta: line(c) || undefined, ...(byVisits ? { right: `${c.totalVisits}` } : {}) })),
      total,
      ...(byVisits ? { rightLabel: "visits" } : {}),
      links: [{ label: "Customers", link: "/app/customers", primary: true }],
      note: [
        ...(!standingRead ? [notDone("Your records could not be read just now, so the day each deal closed is not shown.")] : a.sortBy === "visits" ? ["Spend is not on file for customers; visits are the measure here."] : []),
        ...(!refsRead ? [notDone("Who referred whom could not be read just now, so it is not shown.")] : []),
      ].join(" ") || undefined,
      agent: "system",
    };
    return {
      card, listed: rows.map((c) => c.id),
      text: [
        `**${total} ${what}**${total > shown.length ? `, showing ${shown.length ? `${from + 1}-${from + shown.length}` : "none"} (page ${page})` : ""}:`,
        ...shown.map((c) => `- #${c.id} ${[c.name, line(c), ...(byVisits ? [`${c.totalVisits} visit${c.totalVisits === 1 ? "" : "s"}`] : [])].filter(Boolean).join(" · ")}`),
        ...(from + shown.length < total ? [`${total} in all; showing ${from + 1}-${from + shown.length}.`] : []),
        ...(card.note ? ["", card.note] : []),
        ...(notIn ? ["", notIn.trim()] : []),
      ].join("\n"),
    };
  },
};

/** The contact door's named views (records/horizontal.ts puts them on the contact contract's door). */
/**
 * THEIR COMPANIES OR ENTITIES, OR THE PEOPLE A COMPANY BELONGS TO (the realtor's #3527): the contact's ties, read from their
 * own rows (step 6, contactTies; they were a list on the contact's row, shown with its facts), each with its role, number
 * and email. A read, nothing moves.
 */
const ties: ViewSpec = {
  describe: "their companies or entities, or the people a company belongs to, each with its role, number and email",
  one: true,
  example: { say: "which companies does Dana have" },
  run: async (businessId, row) => {
    if (!row) return { text: "Name the contact." };
    const [all, list] = await Promise.all([getCustomersByBusinessId(businessId), (await import("../../contactEntities")).tiesOf(businessId, [row.id])]);
    const line = (l: { contactId: number; role: string }) => {
      const c = all.find((x) => x.id === l.contactId);
      return c ? `- ${c.name} (#${c.id})${l.role ? `, ${l.role}` : ""}${c.phone ? ` · ${c.phone}` : ""}${c.email ? ` · ${c.email}` : ""}` : null;
    };
    const mine = (list.get(row.id) ?? []).filter((l) => !l.of).map(line).filter(Boolean);
    const whose = (list.get(row.id) ?? []).filter((l) => l.of).map(line).filter(Boolean);
    if (!mine.length && !whose.length) return { text: `${row.label} has no company, entity or person tied.` };
    return { text: [
      ...(mine.length ? [`${row.label}'s companies and entities:`, ...mine] : []),
      ...(whose.length ? [`${row.label} belongs to:`, ...whose] : []),
    ].join("\n") };
  },
};

export const CONTACT_VIEWS: Record<string, ViewSpec> = { book, ties };
