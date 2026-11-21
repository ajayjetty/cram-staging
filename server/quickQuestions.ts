/**
 * QUICK QUESTIONS, ANSWERED WITH NO AI (1fy item 2; the owner's spec, claude-notes notes/quick-questions-spec.md). Each button is a
 * question declared here once, as typed reads of his record kinds through the registry's own query engine (records/queryRecords.ts
 * execQueryRecordsTyped, the same one query_records runs), and each answer is drawn by the kind's own card (records/listCard.ts
 * listCardOf, with what the kind says beside each row). No model call, $0, the same answer every time. A value not on file is said by the
 * card as not on file; nothing is guessed. A read the engine turns back is said, never answered as none.
 *
 * 1 my open deals, 2 what needs me today (tasks due, emails waiting for his yes, offers expiring this week, tours today), 3 emails
 * waiting for my yes, 4 tours this week, 5 my listings, 9 what does this client need, 10 spaces that fit this client, 11 latest letter for
 * this deal, 12 what changed this week. The questions that read a relationship (6-8) wait for the link kinds on the registry (1fz).
 */
import type { QueryArgsTyped } from "./records/queryRecords";
import type { RecordKind } from "./records/types";
import { REASON_BUTTONS, SEARCH_BUTTONS } from "./quickReasons";

/** One part of an answer: a typed read of one kind, under its heading; or the record of changes of the last seven days (button 12). */
/** `subject`: the record he picks from a list of his own (never typed); its #id is passed to the part's read. */
type Days = { today: string; weekEnd: string; tomorrow: string; weekAgo: string; monthStart: string; monthEnd: string; in2: string; in30: string; in90: string; ago14: string; ago5: string;
  subject?: number; letterKinds?: string[]; /** A fill-in question's values, each picked or typed by him (never guessed). */ fill?: Record<string, string | number | string[]> };
/** A read through another record first (a client's deals by its contact's deal parties): the typed read it resolves to, or why none. */
type Resolve = (businessId: number, subject: number, read: (args: QueryArgsTyped) => Promise<Array<{ id: number; fields: Record<string, unknown> }>>) => Promise<QueryArgsTyped | { none: string }>;
type Part = { heading: string; args: (days: Days) => QueryArgsTyped; /** One row per value of this typed field, newest first; the older ones folded under it as earlier versions (11-05). */ foldBy?: string } | { heading: string; changes: "week" } | { heading: string; ranking: "kept" } | { heading: string; resolve: Resolve } | { heading: string; matched: (days: Days) => QueryArgsTyped }
  /** A typed count of one kind's records by one field, most first (v6 26: brokers by spaces listed): each value with its count. */
  | { heading: string; count: { kind: string; groupBy: string; noun: string; where?: QueryArgsTyped["where"] } };
/**
 * THE CATALOG'S SHAPE (claude-notes quick-questions-spec v6, the owner's yes 11-04): each question's workflow group and kind.
 * instant: a read, nothing to pick. fill: he picks or types its values first (fields), or picks its record (subject). context: about the
 * record open now (on). date: a dated read shown in Coming up, with the one action that moves it on (held for his yes). search, reason:
 * slots for the feature lane (R3), no parts here.
 */
export type QuickGroup = "deals" | "clients" | "listings" | "documents" | "tours" | "contacts" | "website" | "notes" | "pm";
export type QuickKind = "instant" | "fill" | "context" | "date" | "search" | "reason";
/** A fill-in field: a number or a month he types, or a choice picked from the values his records carry (a kind's field). */
export type FillField = { name: string; label: string; type: "number" | "month" | "pick"; unit?: string; from?: { kind: string; field: string } };
export type QuickQuestion = { id: string; label: string; title: string; parts: Part[]; subject?: "client" | "deal" | "space" | "document";
  group?: QuickGroup; kind?: QuickKind; on?: "deal" | "client" | "space"; fields?: FillField[]; /** date: the action's words. */ action?: string };
/** What a subject is picked from: a client by the search kept for them, a deal by itself; the open ones, by name. */
const SUBJECT_KIND: Record<"client" | "deal" | "document", { kind: string; name: string }> = { client: { kind: "client_search", name: "label" }, deal: { kind: "deal", name: "title" }, document: { kind: "document", name: "title" } };
/** A typed value as the engine gives it ({ value }), its number; none: undefined. Pure. */
const numOf = (v: unknown): number | undefined => { const n = Number(typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v); return Number.isInteger(n) && n > 0 ? n : undefined; };

/** A deal that is a listing of his (the deal kind holds both; DEAL_KINDS). */
const LISTING_KINDS = ["listing_lease", "listing_sale"];
/** A held send waiting for his yes (HELD_SEND status). */
const HELD = "held";

const OPEN_DEALS: Part = { heading: "Open deals", args: () => ({ kind: "deal", select: ["stage", "propertyId", "suite", "nextStep", "nextStepAt"], sort: [{ field: "nextStepAt", dir: "asc" }], limit: 500 }) };
const EMAILS_WAITING: Part = { heading: "Emails waiting for your yes", args: () => ({ kind: "heldSend", where: [{ field: "status", op: "eq", value: HELD }], select: ["recipient", "subject", "attachmentFilename", "heldAt"], sort: [{ field: "heldAt", dir: "asc" }], limit: 500 }) };
const TOURS = (heading: string, until: "today" | "weekEnd"): Part => ({ heading, args: (d) => ({ kind: "appointment", where: [{ field: "startsAt", op: "between", value: [d.today, d[until]] }], select: ["startsAt", "customerName", "dealId", "service", "status"], sort: [{ field: "startsAt", dir: "asc" }], limit: 500 }) });
/** Rounds of terms whose offer expires from today through six days on (the round's typed offerExpiresOn), soonest first. */
const OFFERS_EXPIRING: Part = { heading: "Offers expiring this week", args: (d) => ({ kind: "termsRound", where: [{ field: "offerExpiresOn", op: "between", value: [d.today, d.weekEnd] }], select: ["offerExpiresOn", "status", "dealId"], sort: [{ field: "offerExpiresOn", dir: "asc" }], limit: 500 }) };
const TASKS_DUE: Part = { heading: "Tasks due", args: (d) => ({ kind: "task", where: [{ field: "dueDay", op: "lte", value: d.today }], select: ["title", "dueDay", "dealTitle", "contactName"], sort: [{ field: "dueDay", dir: "asc" }], limit: 500 }) };

/** THE QUESTIONS, IN THE PANEL'S ORDER (the spec's table). */
export const QUICK_QUESTIONS: QuickQuestion[] = [
  { id: "open_deals", label: "My open deals", title: "My open deals", parts: [OPEN_DEALS] },
  { id: "needs_me_today", label: "What needs me today", title: "What needs me today", parts: [TASKS_DUE, EMAILS_WAITING, OFFERS_EXPIRING, TOURS("Tours today", "today")] },
  { id: "emails_waiting", label: "Emails waiting for my yes", title: "Emails waiting for my yes", parts: [EMAILS_WAITING] },
  { id: "tours_week", label: "Tours this week", title: "Tours this week", parts: [TOURS("Tours this week", "weekEnd")] },
  { id: "changed_week", label: "What changed this week", title: "What changed this week", parts: [{ heading: "What changed this week", changes: "week" }] },
  { id: "deal_people", label: "Who's on this deal", title: "Who's on this deal", subject: "deal",
    parts: [{ heading: "On this deal", args: (d) => ({ kind: "deal_party", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["role", "name", "isPrimary"], sort: [{ field: "role", dir: "asc" }], limit: 500 }) }] },
  { id: "client_deals", label: "Deals for this client", title: "Deals for this client", subject: "client",
    parts: [{ heading: "Deals", resolve: async (_b, searchId, read) => {
      // The client is the search's own client contact; their deals, by that contact's deal parties (deal_party, a kind).
      const contact = numOf((await read({ kind: "client_search", ids: [searchId], select: ["clientContactId"], limit: 1 }))[0]?.fields.clientContactId);
      if (!contact) return { none: "this client's search names no client contact" };
      const deals = Array.from(new Set((await read({ kind: "deal_party", where: [{ field: "contactId", op: "eq", value: contact }], select: ["dealId"], limit: 500 })).map((r) => numOf(r.fields.dealId)).filter((x): x is number => !!x)));
      if (!deals.length) return { none: "no deal on file for this client" };
      return { kind: "deal", ids: deals, select: ["stage", "propertyId", "suite", "nextStep"], includeClosed: true, limit: 500 };
    } }] },
  { id: "space_deals", label: "Deals on this space", title: "Deals on this space", subject: "space",
    parts: [{ heading: "Deals on this space", args: (d) => ({ kind: "deal", where: [{ field: "marketListingId", op: "eq", value: d.subject! }], select: ["stage", "suite", "nextStep"], includeClosed: true, limit: 500 }) }] },
  { id: "client_needs", label: "What does this client need", title: "What this client needs", subject: "client",
    parts: [{ heading: "Needs", args: (d) => ({ kind: "client_search", ids: [d.subject!], select: ["sizeMinSf", "sizeMaxSf", "uses", "areas", "rent", "budget", "moveInBy", "kinds", "clearHeightFt", "dockDoors", "parkingSpaces", "exclusions"], limit: 1 }) }] },
  { id: "spaces_fit", label: "Spaces that fit this client", title: "Spaces that fit this client", subject: "client", parts: [{ heading: "Spaces that fit", ranking: "kept" }] },
  { id: "latest_letter", label: "Latest letter for this deal", title: "Latest letter for this deal", subject: "deal",
    parts: [{ heading: "Letter", args: (d) => ({ kind: "document", where: [{ field: "dealId", op: "eq", value: d.subject! }, { field: "kind", op: "in", value: d.letterKinds ?? [] }], select: ["title", "kind", "status", "blanksLeft", "pdfUrl", "createdAt"], sort: [{ field: "createdAt", dir: "desc" }], limit: 1 }) }] },
  { id: "my_listings", label: "My listings", title: "My listings", parts: [{ heading: "My listings", args: () => ({ kind: "deal", where: [{ field: "kind", op: "in", value: LISTING_KINDS }], select: ["propertyId", "suite", "spaceSf", "asking", "stage"], limit: 500 }) }] },
  // ── v6, the no-AI kinds (the owner's yes, 11-04). Each read is a typed read of his records; check-quick-catalog-1105 proves every kind,
  // field and choice exists in the registry.
  // Deals, negotiation, closing
  { id: "deals_by_stage", label: "Deals by stage", title: "Deals by stage", parts: [{ heading: "Deals by stage", args: () => ({ kind: "deal", select: ["stage", "propertyId", "suite", "nextStep"], sort: [{ field: "stage", dir: "asc" }], limit: 500 }) }] },
  { id: "deals_no_next", label: "Deals with no next step", title: "Deals with no next step", parts: [{ heading: "No next step", args: () => ({ kind: "deal", where: [{ field: "nextStep", op: "is_empty" }], select: ["stage", "propertyId", "suite"], limit: 500 }) }] },
  { id: "waiting_other_side", label: "Waiting on the other side", title: "Waiting on the other side", parts: [{ heading: "Our latest offer, sent", args: () => ({ kind: "termsRound", where: [{ field: "authoredBy", op: "eq", value: "us" }, { field: "status", op: "eq", value: "sent" }], select: ["dealId", "version", "status", "createdAt"], sort: [{ field: "createdAt", dir: "asc" }], limit: 500 }) }] },
  { id: "closing_left", label: "In closing, what's left", title: "Closing steps still open", parts: [{ heading: "Open closing steps", args: () => ({ kind: "closingStep", where: [{ field: "done", op: "eq", value: false }], select: ["name", "dueOn", "who"], sort: [{ field: "dueOn", dir: "asc" }], limit: 500 }) }] },
  { id: "closing_due_week", label: "Closing steps due this week", title: "Closing steps due this week", parts: [{ heading: "Due this week", args: (d) => ({ kind: "closingStep", where: [{ field: "dueOn", op: "between", value: [d.today, d.weekEnd] }], select: ["name", "dueOn", "who", "done"], sort: [{ field: "dueOn", dir: "asc" }], limit: 500 }) }] },
  { id: "deal_terms", label: "Terms history", title: "Terms history", subject: "deal", parts: [{ heading: "Rounds", args: (d) => ({ kind: "termsRound", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["version", "authoredBy", "status", "baseRate", "term", "freeRent", "securityDeposit", "annualIncrease"], sort: [{ field: "version", dir: "asc" }], includeClosed: true, limit: 500 }) }] },
  { id: "deal_documents", label: "Documents", title: "Documents on this deal", subject: "deal", parts: [{ heading: "Documents", foldBy: "kind", args: (d) => ({ kind: "document", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["title", "kind", "status", "blanksLeft", "createdAt"], sort: [{ field: "createdAt", dir: "desc" }], limit: 500 }) }] },
  { id: "deal_emails", label: "Emails", title: "Emails on this deal", subject: "deal", parts: [{ heading: "Emails", args: (d) => ({ kind: "heldSend", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["recipient", "subject", "status", "sentAt"], sort: [{ field: "heldAt", dir: "desc" }], limit: 500 }) }] },
  { id: "deal_tours", label: "Tours", title: "Tours on this deal", subject: "deal", parts: [{ heading: "Tours", args: (d) => ({ kind: "appointment", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["startsAt", "customerName", "status"], sort: [{ field: "startsAt", dir: "asc" }], limit: 500 }) }] },
  { id: "deals_at_stage", label: "Deals at a stage", title: "Deals at a stage", fields: [{ name: "stage", label: "Stage", type: "pick", from: { kind: "deal", field: "stage" } }],
    parts: [{ heading: "Deals", args: (d) => ({ kind: "deal", where: [{ field: "stage", op: "in", value: [String(d.fill?.stage ?? "")].flat() }], select: ["stage", "propertyId", "suite", "nextStep"], limit: 500 }) }] },
  // Clients and matching
  { id: "clients_all", label: "All my clients and what they need", title: "Clients and what they need", parts: [{ heading: "Clients", args: () => ({ kind: "client_search", select: ["sizeMinSf", "sizeMaxSf", "uses", "areas", "rent", "moveInBy"], limit: 500 }) }] },
  { id: "clients_no_deal", label: "Clients with no deal yet", title: "Clients with no deal yet", parts: [{ heading: "No deal yet", args: () => ({ kind: "client_search", where: [{ field: "dealId", op: "is_empty" }], select: ["sizeMinSf", "sizeMaxSf", "areas", "moveInBy"], limit: 500 }) }] },
  // Listings and reports
  { id: "my_uploads", label: "My uploaded reports", title: "My uploaded reports", parts: [{ heading: "Reports", args: () => ({ kind: "upload", select: ["fileName", "reportDate", "rowsInFile"], sort: [{ field: "createdAt", dir: "desc" }], limit: 500 }) }] },
  { id: "spaces_by_town", label: "Available spaces by town", title: "Available spaces by town", parts: [{ heading: "Spaces", args: () => ({ kind: "market_listing", select: ["town", "size", "rent", "availableBy"], sort: [{ field: "town", dir: "asc" }], limit: 500 }) }] },
  { id: "largest_blocks", label: "Largest blocks available", title: "Largest blocks available", parts: [{ heading: "Largest first", args: () => ({ kind: "market_listing", where: [{ field: "sfMax", op: "is_set" }], select: ["size", "town", "rent", "availableBy"], sort: [{ field: "sfMax", dir: "desc" }], limit: 500 }) }] },
  { id: "lowest_rents", label: "Lowest rents", title: "Lowest asking rents", parts: [{ heading: "Lowest first", args: () => ({ kind: "market_listing", where: [{ field: "rentMin", op: "is_set" }], select: ["rent", "town", "size", "availableBy"], sort: [{ field: "rentMin", dir: "asc" }], limit: 500 }) }] },
  { id: "spaces_search", label: "Spaces in … under $… by …", title: "Spaces that match", fields: [
      { name: "towns", label: "Towns", type: "pick", from: { kind: "market_listing", field: "town" } },
      { name: "minSf", label: "From", type: "number", unit: "SF" }, { name: "maxSf", label: "To", type: "number", unit: "SF" },
      { name: "maxRent", label: "Rent under", type: "number", unit: "$/SF/mo" }, { name: "by", label: "Available by", type: "month" }],
    parts: [{ heading: "Spaces", args: (d) => { const f = d.fill ?? {}; const w: NonNullable<QueryArgsTyped["where"]> = [];
      const towns = [f.towns].flat().filter((x): x is string => typeof x === "string" && !!x);
      if (towns.length) w.push({ field: "town", op: "in", value: towns });
      if (typeof f.minSf === "number") w.push({ field: "sfMax", op: "gte", value: f.minSf });
      if (typeof f.maxSf === "number") w.push({ field: "sfMin", op: "lte", value: f.maxSf });
      if (typeof f.maxRent === "number") w.push({ field: "rentMin", op: "lte", value: f.maxRent });
      if (typeof f.by === "string" && f.by) w.push({ field: "availableBy", op: "lte", value: f.by });
      return { kind: "market_listing", where: w, select: ["town", "size", "rent", "availableBy"], sort: [{ field: "rentMin", dir: "asc" }], limit: 500 }; } }] },
  // Letters and email
  { id: "letters_blanks", label: "Letters with blanks to fill", title: "Letters with blanks to fill", parts: [{ heading: "Blanks left", args: () => ({ kind: "document", where: [{ field: "blanksLeft", op: "gt", value: 0 }], select: ["title", "kind", "blanksLeft", "dealId"], limit: 500 }) }] },
  { id: "sent_week", label: "Sent this week", title: "Sent this week", parts: [{ heading: "Sent", args: (d) => ({ kind: "heldSend", where: [{ field: "sentAt", op: "between", value: [d.weekAgo, d.today] }], select: ["recipient", "subject", "sentAt"], sort: [{ field: "sentAt", dir: "desc" }], limit: 500 }) }] },
  { id: "forms_on_file", label: "Forms on file", title: "Forms on file", parts: [{ heading: "Forms", args: () => ({ kind: "template", select: ["name", "kind", "mapConfirmedAt"], limit: 500 }) }] },
  // Tours and tasks
  { id: "tasks_overdue", label: "Overdue tasks", title: "Overdue tasks", parts: [{ heading: "Overdue", args: (d) => ({ kind: "task", where: [{ field: "dueDay", op: "lt", value: d.today }], select: ["title", "dueDay", "dealTitle", "contactName"], sort: [{ field: "dueDay", dir: "asc" }], limit: 500 }) }] },
  { id: "tasks_today", label: "Today's tasks", title: "Today's tasks", parts: [{ heading: "Today", args: (d) => ({ kind: "task", where: [{ field: "dueDay", op: "eq", value: d.today }], select: ["title", "dealTitle", "contactName"], limit: 500 }) }] },
  // Contacts
  { id: "contacts_by_company", label: "Everyone by company", title: "Everyone by company", parts: [{ heading: "Contacts", args: () => ({ kind: "contact", where: [{ field: "company", op: "is_set" }], select: ["company", "email", "phone"], sort: [{ field: "company", dir: "asc" }], limit: 500 }) }] },
  { id: "contacts_missing", label: "Contacts with no email or phone", title: "Contacts with no email or phone", parts: [
      { heading: "No email", args: () => ({ kind: "contact", where: [{ field: "email", op: "is_empty" }], select: ["company", "phone"], limit: 500 }) },
      { heading: "No phone", args: () => ({ kind: "contact", where: [{ field: "phone", op: "is_empty" }], select: ["company", "email"], limit: 500 }) }] },
  // Website and posts
  { id: "site_live", label: "What's live on my site", title: "What's live on my site", parts: [{ heading: "Live pages", args: () => ({ kind: "page", where: [{ field: "status", op: "eq", value: "published" }], select: ["templateType", "publishedAt"], sort: [{ field: "publishedAt", dir: "desc" }], limit: 500 }) }] },
  { id: "site_drafts", label: "Drafts waiting", title: "Drafts waiting", parts: [{ heading: "Drafts", args: () => ({ kind: "page", where: [{ field: "status", op: "eq", value: "draft" }], select: ["templateType", "createdAt"], limit: 500 }) }] },
  { id: "posts_month", label: "Posts this month", title: "Posts this month", parts: [{ heading: "Posts", args: (d) => ({ kind: "social_post", where: [{ field: "postedAt", op: "between", value: [d.monthStart, d.today] }], select: ["platform", "postedAt"], sort: [{ field: "postedAt", dir: "desc" }], limit: 500 }) }] },
  // Notes
  { id: "notes_week", label: "Notes added this week", title: "Notes added this week", parts: [{ heading: "Notes", args: (d) => ({ kind: "note", where: [{ field: "createdAt", op: "between", value: [d.weekAgo, d.today] }], select: ["subjectLabel", "kind", "createdAt"], sort: [{ field: "createdAt", dir: "desc" }], limit: 500 }) }] },
  { id: "notes_unlinked", label: "Notes not on a record", title: "Notes not on a record", parts: [{ heading: "Notes", args: () => ({ kind: "note", where: [{ field: "subjectType", op: "is_empty" }], select: ["kind", "createdAt"], limit: 500 }) }] },
  // Property management (shown only on accounts that keep tenancies)
  { id: "pm_repairs", label: "Open repairs", title: "Open repairs", parts: [{ heading: "Repairs", args: () => ({ kind: "repair", select: ["issue", "propertyLabel", "urgency", "vendorName", "reportedWhen"], limit: 500 }) }] },
  { id: "pm_leases_ending", label: "Leases ending soon", title: "Leases ending in 90 days", parts: [{ heading: "Ending", args: (d) => ({ kind: "tenancy", where: [{ field: "leaseEndOn", op: "between", value: [d.today, d.in90] }], select: ["tenantName", "unit", "leaseEndOn", "rentMonthly"], sort: [{ field: "leaseEndOn", dir: "asc" }], limit: 500 }) }] },
  // v6 13-30 gaps filled overnight 11-05: 14, 15, 25, 26, 28.
  { id: "new_since_upload", label: "What's new since my last upload", title: "What's new since my last upload", parts: [
      { heading: "Added in the latest report", resolve: async (_b, _s, read) => {
        // The newest day a space was first seen is the latest report's; the spaces first seen that day are what it added.
        const v = (await read({ kind: "market_listing", where: [{ field: "firstSeenAt", op: "is_set" }], select: ["firstSeenAt"], sort: [{ field: "firstSeenAt", dir: "desc" }], limit: 1 }))[0]?.fields.firstSeenAt;
        const day = String((typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v) ?? "").slice(0, 10);
        if (!day) return { none: "no report read yet" };
        return { kind: "market_listing", where: [{ field: "firstSeenAt", op: "gte", value: day }], select: ["town", "size", "rent", "availableBy"], limit: 500 };
      } },
      { heading: "No longer in the latest report", args: () => ({ kind: "market_listing", where: [{ field: "notInLatestSince", op: "is_set" }], select: ["town", "size", "notInLatestSince"], sort: [{ field: "notInLatestSince", dir: "desc" }], limit: 500 }) }] },
  { id: "space_lister", label: "Who lists this space", title: "Who lists this space", subject: "space", parts: [{ heading: "Listed by", args: (d) => ({ kind: "market_listing", ids: [d.subject!], select: ["leasingCompany", "contact", "contactPhone", "contactEmail", "sourcePage"], limit: 1 }) }] },
  { id: "client_company", label: "Everyone at this company", title: "Everyone at this company", subject: "client", parts: [{ heading: "People", resolve: async (_b, searchId, read) => {
      // The client is the search's own client contact; their company is that contact's typed company; everyone with that company.
      const contact = numOf((await read({ kind: "client_search", ids: [searchId], select: ["clientContactId"], limit: 1 }))[0]?.fields.clientContactId);
      if (!contact) return { none: "this client's search names no client contact" };
      const c = (await read({ kind: "contact", ids: [contact], select: ["company"], limit: 1 }))[0]?.fields.company;
      const company = String((typeof c === "object" && c != null && "value" in c ? (c as { value: unknown }).value : c) ?? "").trim();
      if (!company) return { none: "no company on file for this client" };
      return { kind: "contact", where: [{ field: "company", op: "eq", value: company }], select: ["company", "email", "phone"], limit: 500 };
    } }] },
  { id: "brokers_most", label: "Brokers I work with most", title: "Brokers by spaces listed", parts: [{ heading: "Brokers", count: { kind: "market_listing", groupBy: "leasingCompany", noun: "space" } }] },
  // Catalog v5, v6, v7 gaps (overnight 11-05): no AI, typed reads.
  { id: "spaces_missing", label: "Spaces with missing rent, size or use", title: "Spaces with something missing", parts: [
      { heading: "No rent", args: () => ({ kind: "market_listing", where: [{ field: "rentMin", op: "is_empty" }], select: ["town", "size", "leasingCompany"], limit: 500 }) },
      { heading: "No size", args: () => ({ kind: "market_listing", where: [{ field: "sfMax", op: "is_empty" }], select: ["town", "rent", "leasingCompany"], limit: 500 }) },
      { heading: "No use", args: () => ({ kind: "market_listing", where: [{ field: "spaceUse", op: "is_empty" }], select: ["town", "size", "rent"], limit: 500 }) }] },
  { id: "space_building", label: "Other spaces in the building", title: "Other spaces in the building", subject: "space", parts: [{ heading: "In the building", resolve: async (_b, spaceId, read) => {
      const v = (await read({ kind: "market_listing", ids: [spaceId], select: ["propertyKey"], limit: 1 }))[0]?.fields.propertyKey;
      const key = String((typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v) ?? "").trim();
      if (!key) return { none: "no building on file for this space" };
      return { kind: "market_listing", where: [{ field: "propertyKey", op: "eq", value: key }], select: ["size", "rent", "availableBy", "floor"], limit: 500 };
    } }] },
  { id: "spaces_features", label: "Spaces with docks, clear height or power", title: "Spaces with what you need", fields: [
      { name: "docks", label: "Dock doors, at least", type: "number" }, { name: "clear", label: "Clear height, at least", type: "number", unit: "ft" }, { name: "power", label: "Power, at least", type: "number", unit: "amps" }],
    parts: [{ heading: "Spaces", args: (d) => { const f = d.fill ?? {}; const w: NonNullable<QueryArgsTyped["where"]> = [];
      if (typeof f.docks === "number") w.push({ field: "dockDoors", op: "gte", value: f.docks });
      if (typeof f.clear === "number") w.push({ field: "clearHeightFt", op: "gte", value: f.clear });
      if (typeof f.power === "number") w.push({ field: "powerAmps", op: "gte", value: f.power });
      return { kind: "market_listing", where: w, select: ["town", "size", "rent", "dockDoors", "clearHeightFt", "powerAmps"], sort: [{ field: "rentMin", dir: "asc" }], limit: 500 }; } }] },
  { id: "spaces_cheapest", label: "Cheapest spaces of a kind over a size", title: "Cheapest spaces", fields: [
      { name: "use", label: "Kind of space", type: "pick", from: { kind: "market_listing", field: "spaceUse" } }, { name: "minSf", label: "At least", type: "number", unit: "SF" }],
    parts: [{ heading: "Cheapest first", args: (d) => { const f = d.fill ?? {}; const w: NonNullable<QueryArgsTyped["where"]> = [{ field: "rentMin", op: "is_set" }];
      if (typeof f.use === "string" && f.use) w.push({ field: "spaceUse", op: "eq", value: f.use });
      if (typeof f.minSf === "number") w.push({ field: "sfMax", op: "gte", value: f.minSf });
      return { kind: "market_listing", where: w, select: ["rent", "size", "town", "availableBy"], sort: [{ field: "rentMin", dir: "asc" }], limit: 500 }; } }] },
  { id: "client_documents", label: "Their documents", title: "This client's documents", subject: "client", parts: [{ heading: "Documents", resolve: async (_b, searchId, read) => {
      const contact = numOf((await read({ kind: "client_search", ids: [searchId], select: ["clientContactId"], limit: 1 }))[0]?.fields.clientContactId);
      if (!contact) return { none: "this client's search names no client contact" };
      return { kind: "document", where: [{ field: "contactId", op: "eq", value: contact }], select: ["kind", "status", "createdAt"], sort: [{ field: "createdAt", dir: "desc" }], limit: 500 };
    } }] },
  { id: "pm_rent_late", label: "Rent late", title: "Rent late", parts: [{ heading: "Late", args: (d) => ({ kind: "tenancyCharge", where: [{ field: "kind", op: "eq", value: "rent" }, { field: "status", op: "eq", value: "open" }, { field: "dueOn", op: "lt", value: d.today }], select: ["amount", "dueOn", "tenancyId"], sort: [{ field: "dueOn", dir: "asc" }], limit: 500 }) }] },
  // Top N (v7): he types how many; the first N in the order named.
  { id: "top_clients_movein", label: "Top clients by soonest move-in", title: "Clients moving in soonest", fields: [{ name: "n", label: "How many", type: "number" }],
    parts: [{ heading: "Soonest first", args: () => ({ kind: "client_search", where: [{ field: "moveInBy", op: "is_set" }], select: ["moveInBy", "sizeMinSf", "sizeMaxSf", "areas"], sort: [{ field: "moveInBy", dir: "asc" }], limit: 500 }) }] },
  { id: "top_largest", label: "Top largest spaces", title: "Largest spaces", fields: [{ name: "n", label: "How many", type: "number" }],
    parts: [{ heading: "Largest first", args: () => ({ kind: "market_listing", where: [{ field: "sfMax", op: "is_set" }], select: ["size", "town", "rent"], sort: [{ field: "sfMax", dir: "desc" }], limit: 500 }) }] },
  // Outreach tracking (v7): who he has emailed, and when.
  { id: "emailed_people", label: "Who I've emailed", title: "Everyone you've emailed", parts: [{ heading: "Emailed", count: { kind: "heldSend", groupBy: "recipient", noun: "email", where: [{ field: "status", op: "eq", value: "sent" }] } }] },
  { id: "emails_sent_all", label: "Every email sent", title: "Every email sent", parts: [{ heading: "Sent", args: () => ({ kind: "heldSend", where: [{ field: "status", op: "eq", value: "sent" }], select: ["recipient", "subject", "sentAt"], sort: [{ field: "sentAt", dir: "desc" }], limit: 500 }) }] },
  // WHO TO CALL TODAY (the morning list, spec v5: the dated reads feed it): each person by the dated record that makes the call due.
  { id: "call_today", label: "Who to call today", title: "Who to call today", parts: [
      { heading: "Tours today", args: (d) => ({ kind: "appointment", where: [{ field: "startsAt", op: "between", value: [d.today, d.today] }, { field: "status", op: "in", value: ["scheduled", "confirmed", "requested"] }], select: ["startsAt", "customerName", "customerPhone"], sort: [{ field: "startsAt", dir: "asc" }], limit: 500 }) },
      { heading: "Tasks due, with a person", args: (d) => ({ kind: "task", where: [{ field: "dueDay", op: "lte", value: d.today }, { field: "contactName", op: "is_set" }], select: ["contactName", "dueDay", "dealTitle"], sort: [{ field: "dueDay", dir: "asc" }], limit: 500 }) },
      { heading: "Offers expiring in 2 days", args: (d) => ({ kind: "termsRound", where: [{ field: "offerExpiresOn", op: "between", value: [d.today, d.in2] }], select: ["offerExpiresOn", "dealId"], sort: [{ field: "offerExpiresOn", dir: "asc" }], limit: 500 }) },
      { heading: "Moving in within 90 days, no deal", args: (d) => ({ kind: "client_search", where: [{ field: "moveInBy", op: "between", value: [d.today, d.in90] }, { field: "dealId", op: "is_empty" }], select: ["moveInBy", "sizeMinSf"], sort: [{ field: "moveInBy", dir: "asc" }], limit: 500 }) },
      { heading: "Closing steps due today", args: (d) => ({ kind: "closingStep", where: [{ field: "dueOn", op: "lte", value: d.today }, { field: "done", op: "eq", value: false }], select: ["who", "name", "dueOn"], limit: 500 }) }] },
  { id: "pm_rent_month", label: "Rent due and late this month", title: "Rent due this month", parts: [{ heading: "Rent due", args: (d) => ({ kind: "tenancyCharge", where: [{ field: "dueOn", op: "between", value: [d.monthStart, d.monthEnd] }], select: ["amount", "dueOn", "status", "tenancyId"], sort: [{ field: "dueOn", dir: "asc" }], limit: 500 }) }] },
];

/** Each question's group and kind (the spec v6's table), by id: one place. A subject question is fill-in, or in-context while its record is open. */
const PLACE: Record<string, { group: QuickGroup; kind: QuickKind; on?: "deal" | "client" | "space" }> = {
  open_deals: { group: "deals", kind: "instant" }, deals_by_stage: { group: "deals", kind: "instant" }, deals_no_next: { group: "deals", kind: "instant" },
  changed_week: { group: "deals", kind: "instant" }, waiting_other_side: { group: "deals", kind: "instant" }, closing_left: { group: "deals", kind: "instant" },
  closing_due_week: { group: "deals", kind: "instant" }, deals_at_stage: { group: "deals", kind: "fill" }, space_deals: { group: "listings", kind: "fill", on: "space" },
  deal_people: { group: "deals", kind: "context", on: "deal" }, deal_terms: { group: "deals", kind: "context", on: "deal" }, latest_letter: { group: "documents", kind: "context", on: "deal" },
  deal_documents: { group: "documents", kind: "context", on: "deal" }, deal_emails: { group: "documents", kind: "context", on: "deal" }, deal_tours: { group: "tours", kind: "context", on: "deal" },
  clients_all: { group: "clients", kind: "instant" }, clients_no_deal: { group: "clients", kind: "instant" },
  client_needs: { group: "clients", kind: "fill", on: "client" }, client_deals: { group: "clients", kind: "fill", on: "client" }, spaces_fit: { group: "clients", kind: "fill", on: "client" },
  my_listings: { group: "listings", kind: "instant" }, my_uploads: { group: "listings", kind: "instant" }, spaces_by_town: { group: "listings", kind: "instant" },
  largest_blocks: { group: "listings", kind: "instant" }, lowest_rents: { group: "listings", kind: "instant" }, spaces_search: { group: "listings", kind: "fill" },
  emails_waiting: { group: "documents", kind: "instant" }, letters_blanks: { group: "documents", kind: "instant" }, sent_week: { group: "documents", kind: "instant" }, forms_on_file: { group: "documents", kind: "instant" },
  needs_me_today: { group: "tours", kind: "instant" }, tours_week: { group: "tours", kind: "instant" }, tasks_overdue: { group: "tours", kind: "instant" }, tasks_today: { group: "tours", kind: "instant" },
  contacts_by_company: { group: "contacts", kind: "instant" }, contacts_missing: { group: "contacts", kind: "instant" },
  site_live: { group: "website", kind: "instant" }, site_drafts: { group: "website", kind: "instant" }, posts_month: { group: "website", kind: "instant" },
  notes_week: { group: "notes", kind: "instant" }, notes_unlinked: { group: "notes", kind: "instant" },
  pm_repairs: { group: "pm", kind: "instant" }, call_today: { group: "tours", kind: "instant" }, pm_rent_month: { group: "pm", kind: "instant" }, pm_rent_late: { group: "pm", kind: "instant" },
  spaces_missing: { group: "listings", kind: "instant" }, space_building: { group: "listings", kind: "fill", on: "space" }, spaces_features: { group: "listings", kind: "fill" },
  spaces_cheapest: { group: "listings", kind: "fill" }, client_documents: { group: "clients", kind: "fill", on: "client" },
  top_clients_movein: { group: "clients", kind: "fill" }, top_largest: { group: "listings", kind: "fill" },
  emailed_people: { group: "documents", kind: "instant" }, emails_sent_all: { group: "documents", kind: "instant" },
  new_since_upload: { group: "listings", kind: "instant" }, space_lister: { group: "listings", kind: "fill", on: "space" },
  client_company: { group: "contacts", kind: "fill", on: "client" }, brokers_most: { group: "contacts", kind: "instant" }, pm_leases_ending: { group: "pm", kind: "instant" },
};
for (const q of QUICK_QUESTIONS) { const p = PLACE[q.id]; if (p) { q.group ??= p.group; q.kind ??= p.kind; if (p.on) q.on ??= p.on; } }

/**
 * THE SEARCH AND REASON SLOTS, FROM THE FEATURE LANE'S OWN LIST (server/quickReasons.ts, declared once there): every search and reason
 * button it answers has its slot here, in its workflow's group, picked about the same subject. None is written twice.
 */
const GROUP_OF_WORKFLOW: Record<number, QuickGroup> = { 1: "listings", 2: "listings", 3: "clients", 4: "clients", 5: "deals", 6: "deals", 7: "documents", 8: "documents", 9: "tours", 10: "deals", 11: "contacts", 12: "pm", 13: "website", 14: "notes" };
{
  // parse-only: the blank markers [..] in the feature lane's labels, shown as an ellipsis on the button
  const said = (label: string) => label.replace(/\s*\[[^\]]*\]/g, " …").replace(/\s+…/g, " …").trim();
  for (const b of [...SEARCH_BUTTONS, ...REASON_BUTTONS]) {
    if (QUICK_QUESTIONS.some((q) => q.id === b.id)) continue;
    const subject = "subject" in b ? b.subject : undefined;
    QUICK_QUESTIONS.push({ id: b.id, label: said(b.label), title: said(b.label), parts: [], kind: b.type, group: GROUP_OF_WORKFLOW[b.workflow], ...(subject ? { subject } : {}) });
  }
}

/** THE GROUPS, IN THE PANEL'S ORDER, each with what unlocks it (Get started): a kind he must have at least one record of. */
export const QUICK_GROUPS: Array<{ id: QuickGroup; label: string; needs: Array<{ kind: string; label: string }>; onlyWhenKept?: string }> = [
  { id: "deals", label: "Deals", needs: [{ kind: "deal", label: "Open a deal" }] },
  { id: "clients", label: "Clients", needs: [{ kind: "client_search", label: "Add a client and what they need" }] },
  { id: "listings", label: "Listings", needs: [{ kind: "upload", label: "Upload a market report" }, { kind: "market_listing", label: "Spaces read from a report" }] },
  { id: "documents", label: "Documents", needs: [{ kind: "template", label: "Add a form" }, { kind: "document", label: "Draft a letter" }] },
  { id: "tours", label: "Tours & tasks", needs: [{ kind: "appointment", label: "Book a tour" }, { kind: "task", label: "Add a task" }] },
  { id: "contacts", label: "Contacts", needs: [{ kind: "contact", label: "Add a contact" }] },
  { id: "website", label: "Website", needs: [{ kind: "page", label: "Make your website" }] },
  { id: "notes", label: "Notes", needs: [{ kind: "note", label: "Tell me something to keep" }] },
  { id: "pm", label: "Property management", needs: [{ kind: "tenancy", label: "Add a tenancy" }], onlyWhenKept: "tenancy" },
];

/**
 * DATE-DRIVEN (v6 D): dated reads shown in Coming up, each row with the one action that moves it on. The action sends its sentence into
 * the chat, where every send and change is held for his yes (rule 6); a click here changes nothing.
 */
export const DATE_READS: Array<{ id: string; heading: string; action: string; /** Narrowed to each active client search (openingForClients). */ matched?: true; args: (d: Days) => QueryArgsTyped }> = [
  { id: "d_offers", heading: "Offer expires this week", action: "Remind", args: (d) => ({ kind: "termsRound", where: [{ field: "offerExpiresOn", op: "between", value: [d.today, d.weekEnd] }], select: ["offerExpiresOn", "dealId"], sort: [{ field: "offerExpiresOn", dir: "asc" }], limit: 500 }) },
  { id: "d_tour_confirm", heading: "Tour tomorrow, no confirmation sent", action: "Send the confirmation", args: (d) => ({ kind: "appointment", where: [{ field: "startsAt", op: "between", value: [d.tomorrow, d.tomorrow] }, { field: "confirmationSentAt", op: "is_empty" }], select: ["startsAt", "customerName", "dealId"], limit: 500 }) },
  { id: "d_move_in", heading: "Moving in within 90 days, no deal", action: "Run their match", args: (d) => ({ kind: "client_search", where: [{ field: "moveInBy", op: "between", value: [d.today, d.in90] }, { field: "dealId", op: "is_empty" }], select: ["moveInBy", "sizeMinSf", "areas"], limit: 500 }) },
  // ONLY SPACES THAT FIT A CLIENT (the owner 11-05: it listed the whole market): read per active search by its typed fields (openingForClients);
  // these args are the market read each search narrows, never shown alone.
  { id: "d_spaces_opening", heading: "Spaces opening in 30 days", action: "Show me", matched: true, args: (d) => ({ kind: "market_listing", where: [{ field: "availableBy", op: "between", value: [d.today, d.in30] }], select: ["availableBy", "town", "size", "rent"], sort: [{ field: "availableBy", dir: "asc" }], limit: 500 }) },
  { id: "d_closing_due", heading: "Closing step due this week", action: "Follow up", args: (d) => ({ kind: "closingStep", where: [{ field: "dueOn", op: "between", value: [d.today, d.weekEnd] }, { field: "done", op: "eq", value: false }], select: ["name", "dueOn", "who"], limit: 500 }) },
  { id: "d_lease_start", heading: "Lease starts within 30 days", action: "Send the move-in checklist", args: (d) => ({ kind: "deal", where: [{ field: "agreementStart", op: "between", value: [d.today, d.in30] }], select: ["agreementStart", "stage"], limit: 500 }) },
  { id: "d_rent_late", heading: "Rent late 5 days", action: "Send the reminder", args: (d) => ({ kind: "tenancyCharge", where: [{ field: "kind", op: "eq", value: "rent" }, { field: "status", op: "eq", value: "open" }, { field: "dueOn", op: "lte", value: d.ago5 }], select: ["amount", "dueOn", "tenancyId"], limit: 500 }) },
  { id: "d_tour_done", heading: "Tour done, no feedback logged", action: "Log feedback", args: (d) => ({ kind: "appointment", where: [{ field: "status", op: "eq", value: "completed" }, { field: "startsAt", op: "between", value: [d.weekAgo, d.today] }, { field: "notes", op: "is_empty" }], select: ["startsAt", "customerName"], limit: 500 }) },
  { id: "d_leases_ending", heading: "Lease ending in 90 days", action: "Send a renewal offer", args: (d) => ({ kind: "tenancy", where: [{ field: "leaseEndOn", op: "between", value: [d.today, d.in90] }], select: ["tenantName", "unit", "leaseEndOn"], limit: 500 }) },
];

/**
 * THE PANEL'S OWN READS (R2 panel, design spec A3/B3): not buttons, declared here beside them so every panel answer runs through the
 * same registry engine and card. "now_deal": the chat's current deal live (stage, next step, its latest round's terms). "coming_up":
 * tours, follow-ups due (overdue included) and offers expiring, today through six days on, soonest first.
 */
export const PANEL_READS: QuickQuestion[] = [
  { id: "now_deal", label: "Now", title: "Now", subject: "deal",
    parts: [
      { heading: "Deal", args: (d) => ({ kind: "deal", ids: [d.subject!], select: ["stage", "propertyId", "suite", "nextStep", "nextStepAt"], includeClosed: true, limit: 1 }) },
      { heading: "Latest terms", args: (d) => ({ kind: "termsRound", where: [{ field: "dealId", op: "eq", value: d.subject! }], select: ["version", "status", "baseRate", "term", "freeRent", "tiAllowance", "offerExpires"], sort: [{ field: "version", dir: "desc" }], limit: 1 }) },
    ] },
  { id: "coming_up", label: "Coming up", title: "Coming up",
    parts: [
      TOURS("Tours", "weekEnd"),
      { heading: "Follow-ups", args: (d) => ({ kind: "task", where: [{ field: "dueDay", op: "lte", value: d.weekEnd }], select: ["title", "dueDay", "dealTitle", "contactName"], sort: [{ field: "dueDay", dir: "asc" }], limit: 500 }) },
      { ...OFFERS_EXPIRING, heading: "Offers expiring" },
    ] },
];

/** `deal`: the deal the row opens (the deal itself, or the deal its record refers to by its typed dealId); none when it has none. */
export type QuickRow = { name: string; meta?: string; right?: string; heading?: boolean;
  /** The earlier versions folded under this row (a part's foldBy): every one kept and reachable. */ earlier?: QuickRow[]; deal?: number; /** A document's own address (its kind's documents): the row opens it. */ open?: string;
  /** A date-driven row's one action: its words and the sentence it sends into the chat (held there for his yes). */ act?: { label: string; say: string };
  /** The record a search hit is a passage of. */ record?: { kind: string; id: number } };
/** A record's deal by #id: the deal itself, else its typed dealId. Pure. */
function dealOf(kind: string, f: Record<string, unknown>): number | undefined {
  const v = kind === "deal" ? f.id : f.dealId;
  const n = Number(typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
export type QuickAnswer = { title: string; rows: QuickRow[] };

/** Today and six days on, in his zone (YYYY-MM-DD). Pure. */
export function daysOf(tz: string, now: Date = new Date()): Omit<Days, "subject" | "letterKinds" | "fill"> {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const on = (n: number) => day(new Date(now.getTime() + n * 86_400_000));
  const today = day(now);
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const monthEnd = `${today.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  return { today, weekEnd: on(6), tomorrow: on(1), weekAgo: on(-6), monthStart: `${today.slice(0, 8)}01`, monthEnd, in2: on(2), in30: on(30), in90: on(90), ago14: on(-14), ago5: on(-5) };
}

/**
 * THE ANSWER TO ONE QUICK QUESTION: each part read through the registry's engine, every row it finds (page by page, nothing cut), drawn by
 * its kind's card, under its heading. A part with none found says so in one row; a read turned back is said, and the rest still answer.
 */
/** The date-driven reads as one answer (Coming up's "Needs you"): each part with its action. */
const DATES_AS_QUESTION: QuickQuestion = { id: "needs_you", label: "Needs you", title: "Needs you", parts: DATE_READS.map((d) => (d.matched ? { heading: d.heading, matched: d.args } : { heading: d.heading, args: d.args })) };

export async function answerQuick(businessId: number, id: string, kinds: RecordKind[], tz: string, subject?: number, fill?: Days["fill"]): Promise<QuickAnswer | null> {
  const q = QUICK_QUESTIONS.find((x) => x.id === id) ?? PANEL_READS.find((x) => x.id === id) ?? (id === DATES_AS_QUESTION.id ? DATES_AS_QUESTION : undefined);
  if (!q) return null;
  // A slot of the feature lane's (search, reason) has no read here.
  if (!q.parts.length) throw new Error("not built yet");
  if (q.subject && !(Number.isInteger(subject) && subject! > 0)) throw new Error(`pick a ${q.subject} first`);
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const { listCardOf, besideOf } = await import("./records/listCard");
  const days: Days = { ...daysOf(tz), ...(q.subject ? { subject } : {}), ...(fill ? { fill } : {}), letterKinds: Array.from((await import("./verticals/realestate/documentKinds")).LETTER_KINDS) };
  const rows: QuickRow[] = [];
  const top = q.fields?.some((f) => f.name === "n") && typeof fill?.n === "number" && fill.n > 0 ? Math.floor(fill.n) : null;
  for (let pi = 0; pi < q.parts.length; pi++) {
    const part = q.parts[pi];
    // A date-driven row carries its one action (DATE_READS): its words, and the sentence it sends into the chat.
    const action = q === DATES_AS_QUESTION ? DATE_READS[pi]?.action : undefined;
    if ("changes" in part) { rows.push(...await changedThisWeek(businessId, kinds, tz)); continue; }
    if ("ranking" in part) { rows.push(...await keptRanking(businessId, subject!, kinds, tz)); continue; }
    if ("matched" in part) { const m = await openingForClients(businessId, part.matched(days), kinds, tz, action); if (m.length) rows.push({ name: part.heading, heading: true }, ...m); continue; }
    if ("count" in part) {
      const out = await execQueryRecordsTyped(businessId, { kind: part.count.kind, ...(part.count.where ? { where: part.count.where } : {}), aggregate: { measure: "count", groupBy: part.count.groupBy } }, kinds, tz);
      if (!("groups" in out)) { rows.push({ name: `${part.heading}: could not be read just now` }); continue; }
      const g = out.groups.filter((x) => x.group != null && String(x.group).trim()).sort((a, b) => b.records - a.records);
      if (!g.length) { rows.push({ name: `${part.heading}: none on file` }); continue; }
      for (const x of g) rows.push({ name: String(x.group), right: `${x.records.toLocaleString("en-US")} ${x.records === 1 ? part.count.noun : `${part.count.noun}s`}` });
      continue;
    }
    let args: QueryArgsTyped;
    if ("resolve" in part) {
      const read = async (a: QueryArgsTyped) => { const o = await execQueryRecordsTyped(businessId, a, kinds, tz); if (!("rows" in o)) throw new Error("refused" in o ? o.refused.join("; ") : "not read"); return o.rows as Array<{ id: number; fields: Record<string, unknown> }>; };
      const got = await part.resolve(businessId, subject!, read);
      if ("none" in got) { rows.push({ name: `${part.heading}: ${got.none}` }); continue; }
      args = got;
    } else args = part.args(days);
    const kind = kinds.find((k) => k.kind === args.kind);
    if (q.parts.length > 1) rows.push({ name: part.heading, heading: true });
    if (!kind?.query) { rows.push({ name: `${part.heading}: not read (this account has no ${args.kind} records)` }); continue; }
    const ids: number[] = [];
    let refused: string | null = null;
    for (;;) {
      const out = await execQueryRecordsTyped(businessId, { ...args, offset: ids.length }, kinds, tz);
      // A part read to its limit (one letter, one client's needs) is the one asked for: not paged on.
      if ("rows" in out && args.limit === 1) { ids.push(...out.rows.map((r) => r.id)); break; }
      if (!("rows" in out)) { refused = "refused" in out ? out.refused.join("; ") : "not read"; break; }
      ids.push(...out.rows.map((r) => r.id));
      // TOP N (v7): a question he asked for the first N of (its fill n) stops at N, in the order asked.
      if (top != null && ids.length >= top) { ids.length = top; break; }
      if (!out.hasMore || !out.rows.length) break;
    }
    if (refused != null) { rows.push({ name: `${part.heading}: could not be read just now (${refused})` }); continue; }
    // AN EMPTY PART OF A MANY-PART ANSWER IS NOT SHOWN, its heading with it (screen-rules M1); a one-part answer says none on file.
    if (!ids.length) { if (q.parts.length > 1) rows.pop(); else rows.push({ name: `${part.heading}: none on file` }); continue; }
    const byId = new Map((await kind.query.facts(businessId, ids)).filter((f): f is typeof f & { id: number } => typeof f.id === "number").map((f) => [f.id, f] as const));
    const ordered = ids.map((x) => byId.get(x)).filter((f): f is NonNullable<typeof f> => !!f);
    const beside = await besideOf(kind, businessId, ordered.map((f) => f.id));
    const card = listCardOf(kind, ordered, { fields: args.select, sortField: args.sort?.[0]?.field, tz, nowMs: Date.now(), beside });
    const facts = new Map(ordered.map((f) => [f.id, f as unknown as Record<string, unknown>] as const));
    // A document opens itself (its kind's openOf: the address that opens it), before its deal.
    const docs = kind.openOf ? await kind.openOf(businessId, ordered.map((f) => f.id)) : null;
    const folded = new Map<string, QuickRow>();
    for (const r of (card as { rows?: Array<QuickRow & { id?: number }> }).rows ?? []) {
      const deal = r.id != null ? dealOf(args.kind, facts.get(r.id) ?? {}) : undefined;
      const open = r.id != null ? docs?.get(r.id)?.open : undefined;
      // A person on a deal is named by their own typed name, with their role and whether they are the main one (the card leads with the role).
      const f = r.id != null ? facts.get(r.id) : undefined;
      const val = (k: string) => { const v = f?.[k]; return typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v; };
      if (args.kind === "deal_party" && f) {
        // The person is their contact (contactId), named by the contact's own record; else the party's own typed name; else not on file.
        const cid = numOf(val("contactId"));
        const contact = cid ? String((await (await import("./entities/store")).storeFor("contact")?.get(businessId, cid))?.label ?? "").trim() : "";
        const who = contact || String(val("name") ?? "").trim() || "name not on file";
        const main = val("isPrimary") === true || val("isPrimary") === "yes";
        rows.push({ name: `${who}, ${String(val("role") ?? "role not on file")}${main ? " (main)" : ""}`, ...(deal ? { deal } : {}) });
        continue;
      }
      const act = action ? { label: action, say: `${action}: ${part.heading.toLowerCase()}, ${r.name}${r.meta ? ` (${r.meta})` : ""}` } : undefined;
      const row: QuickRow = { name: r.name, ...(r.meta ? { meta: r.meta } : {}), ...(r.right ? { right: r.right } : {}), ...(deal ? { deal } : {}), ...(open ? { open } : {}), ...(act ? { act } : {}) };
      // ONE ROW PER LETTER (the owner 11-05): by the part's typed field (a document's kind on this deal), the newest leads and each older one is
      // folded under it; never matched by title. Rows come newest first (the part's sort).
      const key = "foldBy" in part && part.foldBy ? String(val(part.foldBy) ?? "") : "";
      const lead = key ? folded.get(key) : undefined;
      if (lead) {
        // Each earlier version by when it was made, so one is told from another.
        const made = val("createdAt"); const ms = made != null ? new Date(made as string).getTime() : NaN;
        const when = Number.isFinite(ms) ? new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }) : "";
        (lead.earlier ??= []).push({ ...row, ...(when ? { meta: [`made ${when}`, row.meta].filter(Boolean).join(" · ") } : {}) });
        continue;
      }
      if (key) folded.set(key, row);
      rows.push(row);
    }
  }
  return { title: q.title, rows };
}

/** The op every write of a file's read carries (server/workspace.ts FROM_A_FILE): a file's saved rows are counted, not listed one by one. */
const FROM_A_FILE = "import";

/**
 * WHAT CHANGED IN THE LAST SEVEN DAYS (button 12), from the record of changes: each record once, grouped under the deal it opens (by its
 * kind's own opens), else under "Not on a deal"; each with what happened, who (the login whose turn made it; none kept: not on file) and
 * when, in his zone. A file's saved rows are one counted line per kind. Read through each record's own store; nothing is guessed.
 */
async function changedThisWeek(businessId: number, kinds: RecordKind[], tz: string): Promise<QuickRow[]> {
  const { getDb, getUserById } = await import("./db");
  const { recordChanges } = await import("../drizzle/schema");
  const { and, desc, eq, gte } = await import("drizzle-orm");
  const { contractOfChangeKind, storeFor } = await import("./entities/store");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const since = new Date(Date.now() - 7 * 86_400_000);
  const lines = await db.select({ kind: recordChanges.kind, recordId: recordChanges.recordId, op: recordChanges.op, before: recordChanges.before, userId: recordChanges.userId, createdAt: recordChanges.createdAt })
    .from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "applied"), gte(recordChanges.createdAt, since))).orderBy(desc(recordChanges.id));
  const doors = new Set(kinds.flatMap((k) => k.entities ?? []));
  const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" });
  const who = new Map<number, string>();
  const nameOf = async (id: number | null): Promise<string> => {
    if (id == null) return "not on file";
    if (!who.has(id)) who.set(id, String(((await getUserById(id)) as { name?: string | null } | undefined)?.name ?? "").trim() || "not on file");
    return who.get(id)!;
  };
  type Rec = { c: NonNullable<ReturnType<typeof contractOfChangeKind>>; id: number; made: boolean; at: Date; userId: number | null };
  const recs = new Map<string, Rec>();
  const fromFiles = new Map<string, { label: string; plural: string; n: Set<number> }>();
  for (const l of lines) {
    const c = contractOfChangeKind(l.kind);
    if (!c || !doors.has(c.name)) continue;
    if (l.op === FROM_A_FILE) {
      const f = fromFiles.get(c.name) ?? { label: c.label, plural: c.plural ?? `${c.label}s`, n: new Set<number>() };
      f.n.add(l.recordId); fromFiles.set(c.name, f);
      continue;
    }
    const key = `${c.name}:${l.recordId}`;
    const r = recs.get(key) ?? { c, id: l.recordId, made: false, at: new Date(l.createdAt), userId: l.userId ?? null };
    if (l.op !== "update" && !Object.keys((l.before ?? {}) as object).length) r.made = true;
    recs.set(key, r);
  }
  const groups = new Map<string, QuickRow[]>();
  const dealNames = new Map<number, string>();
  for (const r of Array.from(recs.values())) {
    const p = await storeFor(r.c.name)?.get(businessId, r.id);
    if (!p) continue;
    const kind = kinds.find((k) => (k.entities ?? []).includes(r.c.name)); // parse-only: membership of a contract's name in a kind's typed list of contracts
    // Its deal: the deal its kind opens, else the deal its own typed fact refers to (a ref fact to the deal contract: a letter's deal).
    const toDeal = Object.entries(r.c.facts as Record<string, { kind?: string; to?: string }>).find(([, f]) => f?.kind === "ref" && f.to === "deal")?.[0];
    const refDeal = toDeal ? Number((p.facts as Record<string, unknown>)[toDeal]) : NaN;
    const deal = kind?.opens?.({ id: p.id, label: p.label, fields: p.facts as Record<string, unknown> })?.deal ?? (Number.isInteger(refDeal) && refDeal > 0 ? refDeal : undefined);
    let heading = "Not on a deal";
    if (deal != null) {
      if (!dealNames.has(deal)) dealNames.set(deal, String((await storeFor("deal")?.get(businessId, deal))?.label ?? "").trim() || `deal #${deal}`);
      heading = dealNames.get(deal)!;
    }
    const named = String(p.label ?? "").trim();
    // THE RECORD BY ITS NAME, WHAT HAPPENED AND WHEN UNDER IT (screen-rules, the owner 11-04: no "Document saved:" prefix, no "who: not on
    // file"): its kind's word only when it has no name of its own; who did it only when it is on file.
    const who = await nameOf(r.userId);
    const row: QuickRow = { name: named || `${r.c.label.charAt(0).toUpperCase()}${r.c.label.slice(1)}`, meta: `${r.made ? "Made" : "Changed"}${who === "not on file" ? "" : ` by ${who}`}, ${day(r.at)}` };
    if (deal != null) row.deal = deal;
    groups.set(heading, [...(groups.get(heading) ?? []), row]);
  }
  const out: QuickRow[] = [];
  const order = Array.from(groups.keys()).sort((a, b) => Number(a === "Not on a deal") - Number(b === "Not on a deal"));
  for (const h of order) out.push({ name: h, heading: true }, ...groups.get(h)!);
  for (const f of Array.from(fromFiles.values())) out.push({ name: `Saved from files: ${f.n.size.toLocaleString("en-US")} ${f.n.size === 1 ? f.label : f.plural}` });
  return out.length ? out : [{ name: "What changed this week: none on file" }];
}

/** WHAT HE PICKS A SUBJECT FROM (the spec: by click, from his own records, never typed): his open clients' searches or his open deals, by name. */
export async function quickSubjects(businessId: number, of: "client" | "deal" | "space" | "document", kinds: RecordKind[], tz: string): Promise<Array<{ id: number; name: string }>> {
  if (of === "space") return spaceSubjects(businessId, kinds, tz);
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const out: Array<{ id: number; name: string }> = [];
  for (;;) {
    const k = SUBJECT_KIND[of];
    const o = await execQueryRecordsTyped(businessId, { kind: k.kind, select: [k.name], sort: [{ field: k.name, dir: "asc" }], limit: 500, offset: out.length }, kinds, tz);
    if (!("rows" in o)) throw new Error("refused" in o ? o.refused.join("; ") : "not read");
    out.push(...o.rows.map((r) => ({ id: r.id, name: String(r.label ?? "").trim() || `#${r.id}` })));
    if (!o.hasMore || !o.rows.length) return out;
  }
}

/**
 * SPACES OPENING THAT FIT A CLIENT (the owner 11-05): for each active client search, the market read narrowed by that search's own typed
 * fields (its size range against the space's sfMin and sfMax, its areas against the space's town), each row named for the client. A
 * search with no size and no area matches nothing (never the whole market). Typed reads only; no word is matched.
 */
async function openingForClients(businessId: number, base: QueryArgsTyped, kinds: RecordKind[], tz: string, action?: string): Promise<QuickRow[]> {
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const { listCardOf } = await import("./records/listCard");
  const kind = kinds.find((k) => k.kind === base.kind);
  if (!kind?.query) return [];
  const val = (v: unknown) => (typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v);
  const s = await execQueryRecordsTyped(businessId, { kind: "client_search", where: [{ field: "status", op: "eq", value: "active" }], select: ["sizeMinSf", "sizeMaxSf", "areas", "clientContactId"], limit: 200 }, kinds, tz);
  if (!("rows" in s)) return [{ name: "Spaces opening in 30 days: could not be read just now" }];
  const out: QuickRow[] = [];
  const store = (await import("./entities/store")).storeFor("contact");
  for (const r of s.rows) {
    const f = r.fields as Record<string, unknown>;
    const lo = numOf(val(f.sizeMinSf)), hi = numOf(val(f.sizeMaxSf));
    const areas = ([] as unknown[]).concat(val(f.areas) ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
    const where = [...(base.where ?? [])];
    if (lo) where.push({ field: "sfMax", op: "gte", value: lo });
    if (hi) where.push({ field: "sfMin", op: "lte", value: hi });
    if (areas.length) where.push({ field: "town", op: "in", value: areas });
    if (!lo && !hi && !areas.length) continue;
    const got = await execQueryRecordsTyped(businessId, { ...base, where, limit: 50 }, kinds, tz);
    if (!("rows" in got) || !got.rows.length) continue;
    const cid = numOf(val(f.clientContactId));
    const client = (cid && store ? String((await store.get(businessId, cid))?.label ?? "").trim() : "") || String(r.label ?? "").trim() || "a client";
    const ids = got.rows.map((x) => x.id);
    const byId = new Map((await kind.query.facts(businessId, ids)).filter((x): x is typeof x & { id: number } => typeof x.id === "number").map((x) => [x.id, x] as const));
    const ordered = ids.map((x) => byId.get(x)).filter((x): x is NonNullable<typeof x> => !!x);
    const card = listCardOf(kind, ordered, { fields: base.select, sortField: base.sort?.[0]?.field, tz, nowMs: Date.now() });
    for (const c of (card as { rows?: QuickRow[] }).rows ?? []) {
      const meta = [`for ${client}`, c.meta].filter(Boolean).join(" · ");
      out.push({ name: c.name, meta, ...(c.right ? { right: c.right } : {}), ...(action ? { act: { label: action, say: `${action}: space opening for ${client}, ${c.name}` } } : {}) });
    }
  }
  return out;
}

/**
 * SPACES THAT FIT THIS CLIENT (button 10): the ranking kept for the client's search, the newest not replaced (match keeps it, every
 * group: fit, rent not on file, near miss with its gap), read through the registry's engine and its rows as the ranking's own parts
 * (childRecords.ts partsOf), in the order shown. Each row: the space, how it was shown, its facts as shown, and when on file that it
 * is gone or the client's reaction. None kept: said so.
 */
async function keptRanking(businessId: number, searchId: number, kinds: RecordKind[], tz: string): Promise<QuickRow[]> {
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const { partsOf } = await import("./records/childRecords");
  const { allContracts } = await import("./entities/registry");
  const o = await execQueryRecordsTyped(businessId, { kind: "search_ranking", where: [{ field: "searchId", op: "eq", value: searchId }, { field: "supersededAt", op: "is_empty" }],
    sort: [{ field: "rankedAt", dir: "desc" }], limit: 1, select: ["rankedAt"] }, kinds, tz);
  if (!("rows" in o)) return [{ name: `Spaces that fit: could not be read just now (${"refused" in o ? o.refused.join("; ") : "not read"})` }];
  const ranking = o.rows[0];
  if (!ranking) return [{ name: "Spaces that fit: no match kept for this client yet" }];
  const c = (await allContracts()).find((x) => x.name === "search_ranking");
  const parts = c ? (await partsOf(businessId, c, [ranking.id])).get(ranking.id) ?? [] : [];
  const shown = parts.flatMap((p) => p.kind === "search_ranking_row" ? p.records : []);
  type F = { position?: number; label?: string; address?: string; facts?: string; goneAs?: string; reaction?: string; reactionNote?: string };
  const val = (v: unknown) => (typeof v === "object" && v != null && "value" in v ? (v as { value: unknown }).value : v);
  const rows = shown.map((r) => { const f = Object.fromEntries(Object.entries(r.fields as Record<string, unknown>).map(([k, v]) => [k, val(v)])) as F; return f; })
    .sort((a, b) => Number(a.position ?? 0 /* rule4-ok: a sort key: each kept row has its place in the order shown; not a record's value */) - Number(b.position ?? 0 /* rule4-ok: a sort key, as above */));
  if (!rows.length) return [{ name: "Spaces that fit: the match kept for this client shows none" }];
  return rows.map((f) => ({
    name: String(f.address ?? f.label ?? "").trim() || "not on file",
    meta: [f.label && f.label !== f.address ? `shown as: ${f.label}` : "", f.facts ?? "", f.goneAs ? `no longer available (${f.goneAs.replace("_", " ")})` : "",
      f.reaction ? `client: ${f.reaction}${f.reactionNote ? `, "${f.reactionNote}"` : ""}` : ""].filter(Boolean).join(" · "),
  }));
}

/** THE SPACES HE CAN PICK FOR "DEALS ON THIS SPACE": the listings his deals are on (a listing is read by its #id only, outside match), by name. */
export async function spaceSubjects(businessId: number, kinds: RecordKind[], tz: string): Promise<Array<{ id: number; name: string }>> {
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const { storeFor } = await import("./entities/store");
  const ids = new Set<number>();
  for (let offset = 0; ; ) {
    const o = await execQueryRecordsTyped(businessId, { kind: "deal", select: ["marketListingId"], includeClosed: true, limit: 500, offset }, kinds, tz);
    if (!("rows" in o)) throw new Error("refused" in o ? o.refused.join("; ") : "not read");
    for (const r of o.rows) { const n = numOf((r.fields as Record<string, unknown>).marketListingId); if (n) ids.add(n); }
    offset += o.rows.length;
    if (!o.hasMore || !o.rows.length) break;
  }
  const out: Array<{ id: number; name: string }> = [];
  for (const id of Array.from(ids)) { const p = await storeFor("market_listing")?.get(businessId, id); if (p) out.push({ id, name: String(p.label ?? "").trim() || `space ${id}` }); }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}


/** How many records of one kind he has (count, a typed read); 0 when the kind is not his trade's or the read is turned back. */
async function countOf(businessId: number, kind: string, kinds: RecordKind[], tz: string): Promise<number> {
  if (!kinds.some((k) => k.kind === kind && k.query)) return 0;
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const out = await execQueryRecordsTyped(businessId, { kind, aggregate: { measure: "count" }, includeClosed: true }, kinds, tz);
  return "groups" in out ? out.total : 0;
}

/**
 * THE GROUPS AS HIS ACCOUNT STANDS (v6, Get started): each group with its questions, and the checklist of what unlocks it, each item done
 * when he has at least one record of its kind. A group kept only by accounts that use it (property management) is left out when he has none.
 */
export async function quickGroups(businessId: number, kinds: RecordKind[], tz: string) {
  const counts = new Map<string, number>();
  const need = Array.from(new Set(QUICK_GROUPS.flatMap((g) => [...g.needs.map((n) => n.kind), ...(g.onlyWhenKept ? [g.onlyWhenKept] : [])])));
  await Promise.all(need.map(async (k) => counts.set(k, await countOf(businessId, k, kinds, tz).catch(() => 0))));
  return QUICK_GROUPS.filter((g) => !g.onlyWhenKept || (counts.get(g.onlyWhenKept) ?? 0) > 0).map((g) => ({
    id: g.id, label: g.label,
    start: g.needs.map((n) => ({ label: n.label, done: (counts.get(n.kind) ?? 0) > 0 })),
  }));
}

/** A fill-in field's choices: the values his records of that kind carry in that field, most used first (a typed count by the field). */
export async function quickPick(businessId: number, id: string, field: string, kinds: RecordKind[], tz: string): Promise<string[]> {
  const f = QUICK_QUESTIONS.find((q) => q.id === id)?.fields?.find((x) => x.name === field);
  if (!f?.from) return [];
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const out = await execQueryRecordsTyped(businessId, { kind: f.from.kind, aggregate: { measure: "count", groupBy: f.from.field } }, kinds, tz);
  if (!("groups" in out)) throw new Error("refused" in out ? out.refused.join("; ") : "not read");
  return out.groups.filter((g) => g.group != null && String(g.group).trim()).sort((a, b) => b.records - a.records).map((g) => String(g.group));
}
