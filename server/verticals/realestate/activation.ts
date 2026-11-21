/**
 * A BROKERAGE'S THREE QUICK WINS (New feature 88): his market export ranked for a sample client, a
 * survey for that client, and a page for that client. Each is ticked from the records: a ranking
 * kept for any client, a survey made, a client page made.
 */
import { namedExactly } from "../../resolver";
import { isWonStage } from "../../../shared/dealStage";
import { and, eq, inArray } from "drizzle-orm";
import { deliverables } from "../../../drizzle/schema";
import type { ActivationStep } from "../../../shared/activation";
import { getDb } from "../../db";
import { readKept } from "./rankingKept";
import { listSearches } from "./scoreWork";

export async function realEstateWins(businessId: number): Promise<ActivationStep[]> {
  const db = await getDb();
  const made = db ? await db.select({ kind: deliverables.kind }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), inArray(deliverables.kind, ["availability_survey", "client_page"]))) : [];
  const searches = await listSearches(businessId);
  let ranked = false;
  for (const s of searches.slice(0, 20)) if (await readKept(businessId, s.id)) { ranked = true; break; }
  return [
    { key: "rank", label: "Rank your listings for a client", why: "Drop your market export in the chat first; then a client's needs, and the best matches come back ranked.", say: "New sample client: 8,000 to 12,000 feet of flex, under $2 a foot. Rank the listings for them", done: ranked },
    { key: "survey", label: "A survey for that client", why: "The top matches as one document you could send.", say: "Make a survey of the top five for one of my clients", done: made.some((m) => m.kind === "availability_survey") },
    // say-ok: onboarding checklist he reads on his own screen
    { key: "page", label: "A page for that client", why: "A private page of their options, ready to share when you say so.", say: "Make a client page for one of my clients", done: made.some((m) => m.kind === "client_page") },
  ];
}

// ── The core flows, finished (New feature 93) ───────────────────────────────────

/** One flow as a step: done when every piece is; `why` lists the pieces, `say` begins the first one not done. Pure. */
export function flowStep(key: string, label: string, pieces: Array<{ label: string; done: boolean; say: string }>): ActivationStep {
  const next = pieces.find((p) => !p.done);
  return {
    key, label,
    why: pieces.map((p) => `${p.done ? "done" : "to do"}: ${p.label}`).join("; "),
    ...(next ? { say: next.say } : {}),
    done: !next,
  };
}

/**
 * THE REALTOR'S CORE FLOWS (the owner, 10-04): a tenant client to a tour and a deal; a landlord
 * listing to a signing; a building's rent and repairs. Read from the records, never a press.
 */
export async function realEstateCoreFlows(businessId: number): Promise<ActivationStep[]> {
  const { nameOfSearch } = await import("./clientSearch");
  const { listDeals, partiesByDeal } = await import("./deals");
  const { getTasksByBusiness } = await import("../../db");
  const { currentTenancies } = await import("./tenancyStore");
  const { tenancyFacts } = await import("./tenancyFacts");
  const { listRepairRequests } = await import("./tenantOps");
  const searches = await listSearches(businessId);
  const deals = (await listDeals(businessId)) as Array<{ id: number; title: string; kind: string; stage: string; outcome?: string | null }>;
  const people = await partiesByDeal(businessId, deals.map((d) => d.id));
  // A tour's task carries its client search by #id, typed (G3.5: tasks.searchId).
  const toured = new Set<number>((await getTasksByBusiness(businessId)).flatMap((t) => (t.searchId != null ? [t.searchId] : [])));
  // 1. A tenant client to a tour and a deal: one client's search, a tour for it, and a deal with that client on it.
  const onDeal = (name: string) => deals.some((d) => ((people.get(d.id) ?? []) as Array<{ name: string | null }>).some((p) => namedExactly([p], (x) => x.name, name).length > 0));
  // Read over every client: no one search is chosen to stand for the flow, and no sentence names
  // one (the audit, 10-05: "toured and on a deal, else toured, else the newest" picked who).
  const touredSearches = searches.filter((s) => toured.has(s.id));
  const tenantFlow = flowStep("tenant_client", "A tenant client, from needs to a tour and a deal", [
    { label: "a client's needs on file", done: searches.length > 0, say: "I have a new client looking for space" },
    { label: "a tour planned", done: touredSearches.length > 0, say: "Plan a tour for one of my clients" },
    { label: "a deal for the client", done: touredSearches.some((s) => onDeal(nameOfSearch(s))), say: "Start a deal for a client I toured" },
  ]);
  // 2. A landlord listing to a signing: a listing taken on, an offer on it, a signing.
  const listings = deals.filter((d) => d.kind === "listing_lease" || d.kind === "listing_sale");
  const signed = listings.some((d) => isWonStage(d.stage) && d.outcome !== "lost" && d.outcome !== "withdrawn");
  const { versionsByDeal } = await import("./dealTerms");
  const rounds = await versionsByDeal(businessId);
  const offered = listings.some((d) => ((rounds.get(d.id) ?? []) as Array<{ authoredBy?: string }>).some((r) => r.authoredBy === "them"));
  const listingFlow = flowStep("landlord_listing", "A landlord's listing, from taking it on to a signing", [
    { label: "a listing taken on", done: listings.length > 0, say: "I'm taking on a new listing" },
    { label: "an offer recorded on it", done: offered, say: "Record an offer on my listing" },
    { label: "signed", done: signed, say: "Mark the signed listing as won" },
  ]);
  // 3. A building's rent and repairs: a building with its tenant, rent tracked, a repair handled.
  const tenancies = await currentTenancies(businessId);
  const facts = await tenancyFacts(businessId, tenancies);
  const rentTracked = tenancies.some((t) => { const f = facts.get(t.id) ?? {}; return !!f.balance || !!f.promises?.length || !!f.told?.length; });
  const repairs = await listRepairRequests(businessId);
  const buildingFlow = flowStep("building", "A building you manage, its rent and its repairs", [
    { label: "a building with its tenant", done: tenancies.length > 0, say: "Add a building I manage and its tenant" },
    { label: "rent tracked", done: rentTracked, say: "Who is behind on rent?" },
    { label: "a repair handled", done: repairs.some((r) => r.status === "dispatched" || r.status === "done"), say: "What repairs are open?" },
  ]);
  return [tenantFlow, listingFlow, buildingFlow];
}
