/**
 * THE DIRECTORIES THAT MATTER (New feature 26).
 *
 * Where a business should be listed besides Google: the maps and review sites every business
 * needs, and the ones its trade's customers search. A table of our own, by trade, not a reading
 * of anyone's words. Each has a # in this business's list, and what we know about it: Google
 * from the connected profile or the place found at set-up; any other site is not checked (a web
 * search is one ask away, web_research, and says so rather than guessing).
 *
 * Listing needs the owner's details on a public page under their name, so it is held for their
 * yes (band 3), and then each listing is our team's task (an account manager's, New feature 33):
 * claim the page if one exists, create it if not. Nothing is posted by code.
 */
import { listingBrief, briefValues } from "./managerWork";
import { createTask } from "./taskStore";
import { resolveVertical } from "./verticals";
import { forClaude } from "./whichOne";

export type Directory = { name: string; why: string };

const EVERY: Directory[] = [
  { name: "Google Business Profile", why: "the map and the reviews most people read first" },
  { name: "Apple Business Connect", why: "Apple Maps and Siri on every iPhone" },
  { name: "Bing Places", why: "Bing, and the answers that draw on it" },
  { name: "Yelp", why: "reviews many people check before they visit" },
  { name: "Facebook page", why: "hours, posts and recommendations" },
  { name: "Nextdoor", why: "neighbours recommending local businesses" },
];

/** The trade's own directories, by the vertical key (server/verticals.ts). */
const BY_TRADE: Record<string, Directory[]> = {
  dental: [
    { name: "Healthgrades", why: "patients comparing dentists" },
    { name: "Zocdoc", why: "patients booking online" },
    { name: "WebMD Care", why: "patients searching for a provider" },
  ],
  medical: [
    { name: "Healthgrades", why: "patients comparing doctors" },
    { name: "Zocdoc", why: "patients booking online" },
    { name: "WebMD Care", why: "patients searching for a provider" },
    { name: "Vitals", why: "doctor ratings" },
  ],
  legal: [
    { name: "Avvo", why: "people comparing lawyers and their ratings" },
    { name: "Justia", why: "lawyer profiles people find in search" },
    { name: "FindLaw", why: "people looking for a lawyer by area of law" },
    { name: "Martindale-Hubbell", why: "peer and client ratings" },
  ],
  realestate: [
    { name: "Zillow", why: "agent profiles and reviews buyers and sellers read" },
    { name: "Realtor.com", why: "agent profiles next to the listings" },
    { name: "Homes.com", why: "agent profiles next to the listings" },
    { name: "LoopNet", why: "commercial space people search" },
  ],
  restaurant: [
    { name: "Tripadvisor", why: "visitors choosing where to eat" },
    { name: "OpenTable", why: "people booking a table" },
    { name: "DoorDash", why: "people ordering in" },
  ],
  fitness: [
    { name: "ClassPass", why: "people trying classes nearby" },
    { name: "Mindbody", why: "people booking classes" },
  ],
  venue: [
    { name: "The Knot", why: "couples choosing a venue" },
    { name: "WeddingWire", why: "couples comparing venues" },
    { name: "Peerspace", why: "people renting a space by the hour" },
    { name: "Eventbrite", why: "people finding events" },
  ],
  coworking: [
    { name: "Coworker", why: "people comparing coworking spaces" },
    { name: "LiquidSpace", why: "people booking desks and offices" },
  ],
  music: [
    { name: "Bandsintown", why: "fans following shows" },
    { name: "Eventbrite", why: "people finding events" },
  ],
  dispensary: [
    { name: "Weedmaps", why: "customers finding dispensaries and menus" },
    { name: "Leafly", why: "customers comparing dispensaries" },
  ],
};

type Biz = {
  id: number; name: string; industry?: string | null; address?: string | null; phone?: string | null; email?: string | null;
  website?: string | null; knowledgeBase?: string | null; openingHours?: string[]; googlePlaceId?: string | null; gmbConnectedAt?: Date | string | null;
};

/** This business's list, in a fixed order: its # is its place here. */
export function directoriesFor(biz: Biz): Directory[] {
  const key = resolveVertical(biz as never).key;
  return [...EVERY, ...(BY_TRADE[key] ?? [])];
}

/** What we know about one directory for this business. */
export function knownState(biz: Biz, d: Directory): string {
  if (d.name !== "Google Business Profile") return "not checked";
  if (biz.gmbConnectedAt) return "on it, and connected";
  if (biz.googlePlaceId) return "on it (found at set-up), not connected";
  return "not found at set-up";
}

export function execDirectories(biz: Biz): string {
  const list = directoriesFor(biz);
  return [
    `The directories that matter for ${biz.name}:`,
    ...list.map((d, i) => `- #${i + 1} ${d.name}: ${d.why}. ${knownState(biz, d)}.`),
    "",
    "To check whether it is already on any of them, ask and I'll look it up on the web. To get it listed, name them by # and our team claims or creates each listing with your details.",
  ].join("\n");
}

/** Held for the owner's yes (band 3). Each named directory becomes our team's task. */
export async function execListOnDirectories(biz: Biz, args: { directories?: unknown }): Promise<string> {
  const list = directoriesFor(biz);
  const picked = (Array.isArray(args.directories) ? args.directories : [])
    // parse-only: our own #id format
    .map((v) => Number(String(v).trim().replace(/^#/, "")))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= list.length);
  const unique = Array.from(new Set(picked));
  if (!unique.length) {
    return `No directory was named. Nothing is listed yet.\n${list.map((d, i) => `- #${i + 1} ${d.name}`).join("\n")}\n\n${forClaude("list_on_directories takes directories, the # of each he picks.")}`;
  }
  const hours = (biz.openingHours ?? []).join("; ");
  const details = [
    `Name: ${biz.name}`,
    biz.address ? `Address: ${biz.address}` : null,
    biz.phone ? `Phone: ${biz.phone}` : null,
    biz.website ? `Website: ${biz.website}` : null,
    biz.email ? `Email: ${biz.email}` : null,
    hours ? `Hours: ${hours}` : null,
    biz.knowledgeBase ? `About: ${biz.knowledgeBase.split(/\n\s*\n/)[0].trim()}` : null,
  ].filter(Boolean).join("\n");
  const names: string[] = [];
  for (const n of unique) {
    const d = list[n - 1];
    names.push(d.name);
    await createTask(biz.id, {
      title: `List the business on ${d.name}`,
      description: `The owner asked for a listing on ${d.name} (${d.why}). If a page for the business is already there, claim it; do not make a second. Use exactly these details:\n${details}`,
      // The brief our team works from (New feature 61).
      ...briefValues(listingBrief(d.name)),
      kind: "manager_only",
      priority: "medium",
      status: "pending",
    });
  }
  return `Handed to our team: ${names.join(", ")}. Each is a task for your account manager, who claims the page if one exists or creates it with your details. They stay on your Today until they're done.`;
}
