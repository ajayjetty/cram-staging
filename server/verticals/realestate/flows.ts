/**
 * A BROKERAGE'S FLOWS (Improvements 110 and 112): tenant side, landlord side, office admin,
 * property management, documents. Each with one sentence to try and the tool it runs. Every
 * business's front of house flows are added to these (server/featureTips.ts). A sentence never says
 * "my newest client": which client is Claude's to ask, by name and id (the audit, 10-05).
 */
import type { FlowTip } from "../types";

export const REAL_ESTATE_FLOWS: FlowTip[] = [
  { flow: "Tenant side: a client's search", say: "Which listings fit one of my clients?", tool: "match" },
  { flow: "Tenant side: the survey", say: "Make a survey of the top five for one of my clients", tool: "fill_document" },
  { flow: "Tenant side: the brokers", say: "Check with the listing brokers on a client's shortlist", tool: "check_listings" },
  { flow: "Tenant side: the tour", say: "Plan a tour for one of my clients next Thursday at 10", tool: "plan_tour" },
  { flow: "Landlord side: enquiries", say: "Who has enquired about my vacancies?", tool: "query_records" },
  { flow: "Landlord side: offers", say: "Compare the offers on my listing", tool: "compare_offers" },
  { flow: "Landlord side: the owner's report", say: "Make the activity report for my listing", tool: "listing_report" },
  { flow: "Office admin: leads", say: "Which leads have gone quiet?", tool: "query_records" },
  { flow: "Office admin: closings", say: "Who am I waiting on?", tool: "query_records" },
  { flow: "Property management: rent", say: "Who is behind on rent?", tool: "query_records" },
  { flow: "Property management: renewals", say: "Which leases end in the next 90 days?", tool: "query_records" },
  { flow: "Property management: repairs", say: "What repairs are open?", tool: "query_records" },
  { flow: "Documents: your forms", say: "What forms do I have?", tool: "query_records" },
  { flow: "Documents: your uploads", say: "Group the documents I uploaded by what is inside them", tool: "query_records" },
];
