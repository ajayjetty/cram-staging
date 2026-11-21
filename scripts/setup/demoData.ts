/**
 * THE DEMO DATA. EVERY NAME, COMPANY, ADDRESS, PHONE NUMBER AND EMAIL HERE IS MADE UP.
 *
 * Two accounts, so the wall between accounts can be seen as well as tested:
 *  - "Juniper Street Commercial (demo)": a made-up brokerage with contacts, buildings, spaces for lease and client searches.
 *  - "Second Account (demo)": one contact of its own. Sign in to it and none of the first account's records are there.
 *
 * The records are made through the app's own tools (the same ones a chat turn calls), inside each account's scope, so what
 * the demo shows is what the app really stores. Phone numbers are 555-01xx numbers and emails are example.com.
 */
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import postgres from "postgres";

export type DemoLogin = { email: string; password: string; account: string };

const CONTACTS: Array<{ name: string; email: string; phone: string }> = [
  { name: "Dahlia Ferrante", email: "dahlia.ferrante@example.com", phone: "650-555-0101" },
  { name: "Tomas Reed", email: "tomas.reed@example.com", phone: "650-555-0102" },
  { name: "Odile Fairbairn", email: "odile.fairbairn@example.com", phone: "650-555-0103" },
  { name: "Garrick Lund", email: "garrick.lund@example.com", phone: "650-555-0104" },
  { name: "Bram Kettlewell", email: "bram.kettlewell@example.com", phone: "650-555-0105" },
  { name: "Ines Halloway", email: "ines.halloway@example.com", phone: "650-555-0106" },
];

const SEARCHES: Array<{ client: string; said: string; sizeMinSf: number; sizeMaxSf: number; areas: string[]; uses: string[] }> = [
  { client: "Wrenfield Coffee", said: "Wrenfield Coffee needs 2,500 to 3,500 square feet of retail in San Carlos", sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"], uses: ["retail"] },
  { client: "Kestrel Robotics", said: "Kestrel Robotics needs 6,000 to 10,000 square feet of flex in Redwood City", sizeMinSf: 6000, sizeMaxSf: 10000, areas: ["Redwood City"], uses: ["flex"] },
  { client: "Larch Bakery", said: "Larch Bakery needs 1,800 to 2,500 square feet of retail in Belmont", sizeMinSf: 1800, sizeMaxSf: 2500, areas: ["Belmont"], uses: ["retail"] },
];

const LISTINGS: Array<{ address: string; space?: string; town: string; sf: number; kind: string; rent: number }> = [
  { address: "88 Kestrel Way", space: "A", town: "San Carlos", sf: 2800, kind: "retail", rent: 3.25 },
  { address: "88 Kestrel Way", space: "B", town: "San Carlos", sf: 3400, kind: "retail", rent: 3.25 },
  { address: "410 Quarry Rd", town: "San Carlos", sf: 5200, kind: "flex", rent: 2.1 },
  { address: "42 Wren Court", space: "110", town: "San Carlos", sf: 2600, kind: "retail", rent: 3.6 },
  { address: "560 Quarry Lane", town: "Redwood City", sf: 7400, kind: "flex", rent: 1.95 },
  { address: "2200 Alder Way", space: "200", town: "Redwood City", sf: 9100, kind: "flex", rent: 2.25 },
  { address: "1450 Harrow Road", town: "Redwood City", sf: 6200, kind: "industrial", rent: 1.75 },
  { address: "200 Birch Ave", town: "Belmont", sf: 2100, kind: "retail", rent: 3.1 },
  { address: "40 Carrow Lane", space: "3", town: "Belmont", sf: 1900, kind: "retail", rent: 2.9 },
  { address: "310 Pelham Row", town: "Belmont", sf: 2400, kind: "retail", rent: 3.4 },
];

export async function demoDataLoaded(databaseUrl: string): Promise<boolean> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try { return (await sql`select 1 from users where email = 'demo@example.com'`).length > 0; }
  finally { await sql.end({ timeout: 2 }); }
}

/** Loads the demo data into the database DATABASE_URL names. Run it on a new, empty Cram database of your own only. */
export async function loadDemoData(say: (line: string) => void = () => {}): Promise<DemoLogin[]> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");
  const password = (process.env.DEMO_PASSWORD ?? "").trim() || randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 12);
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  const account = async (email: string, owner: string, name: string) => {
    const [u] = await sql<Array<{ id: number }>>`insert into users (email, "passwordHash", name, role, "subscriptionStatus", "lastSignedIn")
      values (${email}, ${passwordHash}, ${owner}, 'user', 'active', now()) returning id`;
    const [b] = await sql<Array<{ id: number }>>`insert into businesses ("userId", name, industry, timezone, address, email, "onboardingStep", "onboardingCompletedAt")
      values (${u.id}, ${name}, 'realestate', 'America/Los_Angeles', '100 Example Way, San Carlos, CA', ${email}, 9, now()) returning id`;
    return { userId: u.id, bizId: b.id };
  };
  let first: { userId: number; bizId: number }, second: { userId: number; bizId: number };
  try {
    first = await account("demo@example.com", "Demo Owner", "Juniper Street Commercial (demo)");
    second = await account("second@example.com", "Second Owner", "Second Account (demo)");
  } finally { await sql.end({ timeout: 2 }); }

  const { withBusinessScope } = await import("../../server/tenant");
  const { recordsFor } = await import("../../server/verticalModule");
  const { execChangeRecord } = await import("../../server/records/change");
  const { getBusinessById } = await import("../../server/db");
  const { executeGoalActionHeadless } = await import("../../server/routers");

  /** One tool call, made the way a chat turn makes it, inside the account's own scope. A refusal stops the load. */
  const tool = (bizId: number, name: string, args: Record<string, unknown>, said: string): Promise<string> => withBusinessScope(bizId, async () => {
    let text: string, refused = false;
    if (name === "change_record") {
      const out = await execChangeRecord(bizId, args as never, said, await recordsFor(bizId));
      text = "text" in out ? out.text : `(passed on to ${out.via})`;
      refused = !!(out as { refused?: boolean }).refused;
    } else {
      const biz = await getBusinessById(bizId);
      const out = await executeGoalActionHeadless(biz as never, (biz as { userId: number }).userId, { action: name, args, note: "" },
        { brief: said, tz: "America/Los_Angeles", said, approved: false, claudeCall: true });
      refused = "blockedToOwner" in out;
      text = "blockedToOwner" in out ? (out.forModel ?? out.blockedToOwner) : out.note;
    }
    if (process.env.SETUP_DEBUG) say(`  ${name}: ${text.split("\n")[0].slice(0, 260)}`);
    if (refused) throw new Error(`"${said}" was refused: ${text.slice(0, 400)}`);
    return text;
  });
  const change = (bizId: number, args: Record<string, unknown>, said: string) => tool(bizId, "change_record", args, said);
  /** The record number a tool's answer names; the load stops when it names none (nothing was made). */
  const idIn = (text: string, what: string): number => {
    const m = text.match(/#(\d+)/);
    if (!m) throw new Error(`no record number came back for ${what}: ${text.slice(0, 300)}`);
    return Number(m[1]);
  };
  /** A new contact, then its email and number: the same two steps a chat turn takes. */
  const addContact = async (bizId: number, c: { name: string; email?: string; phone?: string; kind?: "person" | "company" }): Promise<number> => {
    const id = idIn(await tool(bizId, "new_client", { name: c.name, kind: c.kind ?? "person", company: [], samePerson: [false] }, `add ${c.name}`), c.name);
    const facts: Record<string, string> = { ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}) };
    if (Object.keys(facts).length) await change(bizId, { kind: "contact", targetId: id, op: "update", patch: { ...facts, stated: Object.keys(facts) } }, `${c.name}: ${Object.values(facts).join(", ")}`);
    return id;
  };

  for (const c of CONTACTS) await addContact(first.bizId, c);
  say(`contacts: ${CONTACTS.length}`);

  // Buildings first, then each space for lease in one, saved by the listing tool with every part typed.
  const { LISTING_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/saveListing");
  const noFacts = Object.fromEntries(LISTING_FACT_NAMES.map((k) => [k, []]));
  const buildings = new Map<string, number>();
  for (const l of LISTINGS) {
    const key = `${l.address}, ${l.town}`;
    if (!buildings.has(key)) {
      buildings.set(key, idIn(await change(first.bizId, { kind: "property", op: "add", patch: { address: l.address, city: l.town, stated: ["address", "city"] } }, `a building at ${key}`), key));
    }
    const where = `${l.address}${l.space ? ` Suite ${l.space}` : ""}, ${l.town}`;
    await tool(first.bizId, "save_listing", {
      listingIds: [], buildingIds: [buildings.get(key)], suite: l.space ? [l.space] : [], kinds: [l.kind], sizes: [{ measure: "size", figure: l.sf }],
      rent: [{ figure: l.rent, unit: "usd_per_sf_per_month", basis: ["NNN"] }], available: [], availableNow: true, source: [], relayedBy: [], facts: noFacts,
    }, `${l.sf} SF of ${l.kind} at ${where}, $${l.rent} NNN, available now`);
  }
  say(`buildings: ${buildings.size}, spaces for lease: ${LISTINGS.length}`);

  for (const s of SEARCHES) {
    const clientId = await addContact(first.bizId, { name: s.client, kind: "company" });
    await tool(first.bizId, "save_search", {
      searchIds: [], clientId: [clientId], clientSaid: [], dealIds: [], newSearch: true, useWords: s.uses, kinds: s.uses, towns: s.areas, downtownTowns: [], between: [],
      bounds: [
        { need: "size", bound: "at_least", figure: s.sizeMinSf, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: `${s.sizeMinSf} square feet or more` },
        { need: "size", bound: "at_most", figure: s.sizeMaxSf, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: `up to ${s.sizeMaxSf} square feet` },
      ],
      moveIn: [], namedNeeds: [], featureNeeds: [], exclusions: [], placeRules: [], representatives: [], dropped: [],
    }, s.said);
  }
  say(`client searches: ${SEARCHES.length}`);

  await addContact(second.bizId, { name: "Wen Ashby", email: "wen.ashby@example.com" });
  say("second account: 1 contact of its own");

  return [
    { email: "demo@example.com", password, account: "Juniper Street Commercial (demo)" },
    { email: "second@example.com", password, account: "Second Account (demo)" },
  ];
}
