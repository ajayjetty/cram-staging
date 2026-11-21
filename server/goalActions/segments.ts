/**
 * Customer segments refresh, catalog rows 60 (list build + segment) and 141 (record
 * upkeep), the first before/after card.
 *
 * WHAT IT DOES
 *
 * Puts the CRM in order without inventing anything about anyone:
 *   1. the five standard segments exist as saved segments (Regulars, Lapsed, VIPs, New,
 *      Prospects), created if missing, kept if present, never renamed;
 *   2. every segment's current headcount, and how many of them are reachable by email;
 *   3. tag hygiene, "vip", "VIP" and "Vip" on one contact become one tag (the casing
 *      most contacts already use); the only write this step makes to a contact;
 *   4. look-alike contacts, two rows with the same name, REPORTED, never merged: a
 *      merge would rewrite appointment and loyalty history, and that is the owner's call.
 *
 * ⚠️ WHAT IT DOES NOT DO, ON PURPOSE. It does not write `persona`. The Contacts page reads
 * a stored persona as the OWNER'S OVERRIDE (`personaOverride`, routers/retention.ts) and
 * derives everyone else's from visit history on read. Persisting the computed value for
 * every contact would turn the whole list into overrides and quietly disable the rule.
 * The personas the segments count are computed the same way the page computes them.
 *
 * WHAT WE ADOPTED. Mailchimp and Klaviyo both ship pre-built segments (lapsed, VIP, new,
 * regulars) so the owner never has to define "lapsed" themselves; the definitions below
 * are the app's own persona rules, so a segment here and a persona on the Contacts page
 * can never disagree.
 */
import { backgroundWriteFailed } from "../notRead";
import { computePersona, DEFAULT_LAPSE_DAYS, emailReachable, filterBySegment, type SegmentCriteria } from "../segments";
import {
  getCustomersByBusinessId,
  insertActivityLog,
  insertFeedItem,
} from "../db";
import { appointmentRows } from "../appointmentBook";
import { audienceRows, saveAudience } from "../audiences";
import { addTurnCard } from "../_core/turnPayload";
import type { DiffCard } from "../../shared/cards";
import type { Customer } from "../../drizzle/schema";

export type SegmentsBiz = { id: number; name: string; winbackLapseDays?: number | null };

/** The five segments every business gets, on the app's own persona rules. */
export const STANDARD_SEGMENTS: Array<{ name: string; criteria: SegmentCriteria }> = [
  { name: "Regulars", criteria: { personas: ["regular"] } },
  // Past his lapse window with a visit, or marked lapsed by him (night #26: one rule).
  { name: "Lapsed", criteria: { lapsed: true } },
  { name: "VIPs", criteria: { tags: ["VIP"] } },
  { name: "New", criteria: { personas: ["new"] } },
  // Never visited: `notVisitedForDays` matches "older than N days OR never visited", and
  // ten years is older than any record here.
  { name: "Prospects", criteria: { notVisitedForDays: 3650, minVisits: 0 } },
];

/**
 * Collapse case-duplicate tags per contact to the business's dominant casing. Pure:
 * returns the contacts whose tags would change, with their new tags. Exported for tests.
 */
export function cleanTags(customers: Array<Pick<Customer, "id" | "tags">>): Array<{ id: number; tags: string[] }> {
  // Dominant casing per lowercase key, across the whole list.
  const votes = new Map<string, Map<string, number>>();
  for (const c of customers) {
    for (const t of (Array.isArray(c.tags) ? (c.tags as string[]) : [])) {
      const k = t.trim().toLowerCase();
      if (!k) continue;
      const m = votes.get(k) ?? votes.set(k, new Map()).get(k)!;
      m.set(t.trim(), (m.get(t.trim()) ?? 0) + 1);
    }
  }
  const canon = new Map<string, string>();
  // ⚠️ forEach, not [...map.entries()], this project's tsconfig target predates
  // downlevelIteration, so spreading a Map iterator is a compile error here.
  votes.forEach((m, k) => {
    // Prefer the most-used casing; on a tie, the one that is not all-lowercase ("VIP" > "vip").
    const entries: Array<[string, number]> = [];
    m.forEach((n, casing) => entries.push([casing, n]));
    entries.sort((a, b) => b[1] - a[1] || (a[0] === a[0].toLowerCase() ? 1 : -1));
    canon.set(k, entries[0][0]);
  });
  const out: Array<{ id: number; tags: string[] }> = [];
  for (const c of customers) {
    const cur = Array.isArray(c.tags) ? (c.tags as string[]) : [];
    const seen = new Set<string>();
    const next: string[] = [];
    for (const t of cur) {
      const k = t.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      next.push(canon.get(k) ?? t.trim());
    }
    if (next.length !== cur.length || next.some((t, i) => t !== cur[i])) out.push({ id: c.id, tags: next });
  }
  return out;
}

/**
 * Visit history that the calendar knows and the record does not.
 *
 * ⚠️ Found live: the radar named eight lapsed regulars while the segments counted "Lapsed
 * 0 · New 9" for the same list. Both were right about their own source, the radar reads
 * completed appointments, the personas (and the Contacts page) read `lastVisitDate`, and
 * for these contacts the column was empty. "Visit history" is literally this row's job,
 * so the record is brought up to what the calendar already proves: last completed visit
 * and the visit count, only ever moved FORWARD, never invented. Pure; exported for tests.
 */
export function visitBackfill(
  customers: Array<Pick<Customer, "id" | "lastVisitDate" | "totalVisits">>,
  appts: Array<{ customerId?: number | null; startsAt: unknown; status: string }>,
  now = Date.now(),
): Array<{ id: number; lastVisitDate: Date; totalVisits: number }> {
  const last = new Map<number, number>();
  const count = new Map<number, number>();
  for (const a of appts) {
    if (a.customerId == null || a.status === "cancelled" || a.status === "no_show") continue;
    const t = new Date(a.startsAt as string).getTime();
    if (Number.isNaN(t) || t > now) continue;
    last.set(a.customerId, Math.max(last.get(a.customerId) ?? 0, t));
    count.set(a.customerId, (count.get(a.customerId) ?? 0) + 1);
  }
  const out: Array<{ id: number; lastVisitDate: Date; totalVisits: number }> = [];
  for (const c of customers) {
    const calLast = last.get(c.id);
    if (!calLast) continue;
    const colLast = c.lastVisitDate ? new Date(c.lastVisitDate as unknown as string).getTime() : 0;
    // Rule 4: a visit count not on file is unknown, not 0: the calendar's own count stands alone then.
    const colVisits = c.totalVisits ?? null;
    const fromCalendar = count.get(c.id) ?? 0; // rule4-ok: a counter the code computed from the calendar
    const visits = colVisits != null ? Math.max(colVisits, fromCalendar) : fromCalendar;
    if (calLast > (Number.isNaN(colLast) ? 0 : colLast) || colVisits == null || visits > colVisits) {
      out.push({ id: c.id, lastVisitDate: new Date(Math.max(calLast, Number.isNaN(colLast) ? 0 : colLast)), totalVisits: visits });
    }
  }
  return out;
}

/** Contacts that share a name, reported for the owner, never merged. Exported for tests. */
export function lookAlikes(customers: Array<Pick<Customer, "id" | "name">>): Array<{ name: string; count: number }> {
  const by = new Map<string, number>();
  for (const c of customers) {
    const k = c.name.trim().toLowerCase().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
    if (k) by.set(k, (by.get(k) ?? 0) + 1);
  }
  const out: Array<{ name: string; count: number }> = [];
  by.forEach((n, k) => {
    if (n > 1) out.push({ name: k.replace(/\b\w/g, (ch: string) => ch.toUpperCase()), count: n }); // parse-only: capitalising a name for display
  });
  return out;
}

/** Pure: the card and the step result. Exported for tests. */
export function segmentsCard(input: {
  /** His lapse window (Settings); the one rule for lapsed (night #26). */
  lapseDays?: number;
  customers: Customer[];
  existingSegmentNames: string[];
  createdSegmentNames: string[];
  tagFixes: number;
  distinctTagsBefore: number;
  distinctTagsAfter: number;
  dupes: Array<{ name: string; count: number }>;
  /** Contacts whose record was behind their calendar, now brought forward. */
  visitFixes?: number;
}): { card: DiffCard; result: string } {
  const { customers, existingSegmentNames, createdSegmentNames, tagFixes, distinctTagsBefore, distinctTagsAfter, dupes } = input;
  const visitFixes = input.visitFixes ?? 0;
  const counts = STANDARD_SEGMENTS.map((s) => {
    const members = filterBySegment(customers, s.criteria, input.lapseDays);
    return { name: s.name, n: members.length, reachable: emailReachable(members).length };
  });
  const countLine = counts.map((c) => `${c.name} ${c.n}`).join(" · ");
  const reachable = counts.reduce((a, c) => a + c.reachable, 0);
  const changes: DiffCard["changes"] = [
    ...(visitFixes
      ? [{ field: "Visits", before: `${visitFixes} record${visitFixes === 1 ? "" : "s"} behind the calendar`, after: "last visit and visit count match the appointments" }]
      : []),
    {
      field: "Segments",
      before: existingSegmentNames.length ? `${existingSegmentNames.length} saved` : "none saved",
      after: `${existingSegmentNames.length + createdSegmentNames.length} saved: ${countLine}`,
    },
    {
      field: "Tags",
      before: `${distinctTagsBefore} distinct${tagFixes ? `, ${tagFixes} contact${tagFixes === 1 ? "" : "s"} with case-duplicates` : ""}`,
      after: `${distinctTagsAfter} distinct, one spelling each`,
    },
    {
      field: "Look-alikes",
      after: dupes.length
        ? `${dupes.map((d) => `${d.name} ×${d.count}`).join(", ")}, same name twice; review before merging`
        : "none, every contact has one row",
    },
  ];
  const lapsed = counts.find((c) => c.name === "Lapsed")!;
  const card: DiffCard = {
    kind: "diff",
    title: `Your ${customers.length} contact${customers.length === 1 ? "" : "s"}, sorted into five segments`,
    changes,
    links: [{ label: "Open Contacts", link: "/contacts" }],
    actions: lapsed.reachable
      ? [{ label: `Email the ${lapsed.reachable} lapsed you can reach`, prompt: "Write a win-back email campaign for my lapsed customers. No discount in this first touch." }]
      : [],
    agent: "sales",
  };
  const result = [
    `Sorted your ${customers.length} contacts into five segments: ${countLine} (${reachable} reachable by email).`,
    ``,
    ...(visitFixes ? [`• Visits: ${visitFixes} record${visitFixes === 1 ? " was" : "s were"} behind the calendar, last visit and count brought up to date`] : []),
    `• Segments: ${createdSegmentNames.length ? `created ${createdSegmentNames.join(", ")}` : "all five already saved"}`,
    `• Tags: ${tagFixes ? `cleaned case-duplicates on ${tagFixes} contact${tagFixes === 1 ? "" : "s"}` : "no duplicates to clean"}: ${distinctTagsAfter} distinct`,
    `• Look-alikes: ${dupes.length ? dupes.map((d) => `${d.name} ×${d.count}`).join(", ") + ", not merged, that's yours to decide" : "none"}`,
  ].join("\n");
  return { card, result };
}

export async function execRefreshCustomerSegments(biz: SegmentsBiz, userId: number): Promise<string> {
  const [loaded, segments, appts] = await Promise.all([
    getCustomersByBusinessId(biz.id),
    audienceRows(biz.id),
    appointmentRows(biz.id),
  ]);
  // Visit history first, so the personas counted below see the calendar's truth.
  const visitFixes = visitBackfill(loaded, appts as never);
  const { changeContact } = await import("../contacts");
  for (const f of visitFixes) await changeContact(biz.id, f.id, { lastVisitDate: f.lastVisitDate, totalVisits: f.totalVisits }, { op: "visits" });
  const customers = loaded.map((c) => { const f = visitFixes.find((x) => x.id === c.id); return f ? { ...c, lastVisitDate: f.lastVisitDate, totalVisits: f.totalVisits } : c; });
  const existingNames = segments.map((s) => s.name);
  const have = new Set(existingNames.map((n) => n.toLowerCase()));
  const created: string[] = [];
  for (const s of STANDARD_SEGMENTS) {
    if (have.has(s.name.toLowerCase())) continue;
    await saveAudience(biz.id, { name: s.name, criteria: s.criteria as never }, { op: "suggested" });
    created.push(s.name);
  }

  const distinct = (rows: Array<Pick<Customer, "tags">>) =>
    new Set(rows.flatMap((c) => (Array.isArray(c.tags) ? (c.tags as string[]) : [])).map((t) => t.trim()).filter(Boolean)).size;
  const distinctBefore = distinct(customers);
  const fixes = cleanTags(customers);
  for (const f of fixes) await changeContact(biz.id, f.id, { tags: f.tags }, { op: "tags" });
  const after = customers.map((c) => { const f = fixes.find((x) => x.id === c.id); return f ? { ...c, tags: f.tags } : c; });
  const distinctAfter = distinct(after);

  // Personas for the counts are computed the way the page computes them, never written.
  const lapseDays = biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS;
  const counted = after.map((c) => ({ ...c, persona: c.persona ?? computePersona(c, lapseDays) }));
  const { card, result } = segmentsCard({
    lapseDays,
    customers: counted as Customer[],
    existingSegmentNames: existingNames,
    createdSegmentNames: created,
    tagFixes: fixes.length,
    distinctTagsBefore: distinctBefore,
    distinctTagsAfter: distinctAfter,
    dupes: lookAlikes(customers),
    visitFixes: visitFixes.length,
  });

  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "sales" as never,
      content: card.title, metadata: { kind: "crew_answer", cards: [card] },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "segments_refreshed",
    details: `Segments: +${created.length} created; tags cleaned on ${fixes.length}; ${customers.length} contacts`,
  }).catch((e) => backgroundWriteFailed("the activity log line (segments_refreshed)", e));
  return result;
}
