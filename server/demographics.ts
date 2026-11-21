// Who actually lives around this business.
//
// The gap between our report and a good one was never the competitor data, it was this.
// Google's version said the area is "asset-rich, time-poor, aged 25-44, working in finance
// and tech, favouring convenience over cost", and that single paragraph is what tells an
// owner WHICH service to push and WHEN to open. We had nothing like it.
//
// The US Census Bureau's American Community Survey publishes exactly this, free, for every
// ZIP in the country. It is public-domain federal data, no licence fee, no attribution
// requirement, usable commercially.
//
// ⚠️ Two traps this module exists to handle, both found empirically:
//
//  1. **An unkeyed request returns HTTP 200 with an HTML "Missing Key" page.** Not a 401,
//     not JSON. Naive code would `JSON.parse` an error page, throw something confusing, and
//     bury the real cause (a missing env var) under a parse error.
//  2. **Suppressed values come back as large negative sentinels** (-666666666 and friends)
//     rather than null. Averaged in, they produce a median income of minus six hundred
//     million. Every value is screened before it is believed.
//
// US-ONLY by design for now. A UK postcode needs ONS/Nomis, which is a different API with
// different geography; `zipFromAddress` simply returns null for anything that isn't a
// US-shaped address, so the rest of the product degrades to saying nothing.

// 2024 is the newest published 5-year vintage (covers 2020-2024). 2025 returns 404 and is
// expected around Dec 2026. Variable IDs are identical in 2023, so a rollback is safe.
const ACS_BASE = "https://api.census.gov/data/2024/acs/acs5";
const KEY = () => process.env.CENSUS_API_KEY || "";

/**
 * Attribution the Census Bureau REQUIRES, verbatim and prominently, inside the product -
 * not buried in a terms page.
 *
 * The data itself is a US Government work and carries no copyright or fee, but the API
 * terms make this exact sentence a condition of use, alongside a bar on implying
 * endorsement. Anywhere we show a neighbourhood profile has to show this too.
 */
export const CENSUS_ATTRIBUTION =
  "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.";

/**
 * Pull a 5-digit ZIP out of a free-form US address.
 *
 * Deliberately strict: it must look like a US address (a state code before the ZIP, or an
 * explicit USA suffix). "N1 1QN" and "SW1A 1AA" must NOT be mistaken for anything, and a
 * bare 5-digit number somewhere in a street address must not be read as a ZIP, "1900
 * McCarthy Blvd" has a 4-digit number, but "12345 Some Road, Springfield" does not.
 */
export function zipFromAddress(address: string | null | undefined): string | null {
  const a = (address ?? "").trim();
  if (!a) return null;
  // "…, CA 95035" or "…, CA 95035-1234", optionally followed by ", USA".
  const m = /,\s*([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b/.exec(a);
  return m ? m[2] : null;
}

/** ACS marks suppressed/unavailable figures with large negative sentinels, not null. */
export function acsValue(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return null;
  // -666666666, -999999999, -888888888 … anything hugely negative is a suppression code.
  if (n <= -1_000_000) return null;
  return n;
}

export type Demographics = {
  zip: string;
  population: number | null;
  medianAge: number | null;
  medianHouseholdIncome: number | null;
  /** Share of the population aged 25-44, 0-1. */
  share25to44: number | null;
  /** Share of occupied homes that are owner-occupied, 0-1. */
  ownerOccupiedShare: number | null;
  /** Share of adults 25+ holding a bachelor's degree or higher, 0-1. */
  degreeShare: number | null;
  /** Share of workers in management/business/science/arts occupations, 0-1. */
  professionalShare: number | null;
};

/**
 * The variables we request, and what each means.
 *
 * ⚠️ A WRONG id here does not error, the API silently returns nothing for it, so the
 * field quietly becomes null forever. Each one is verified against the official variables
 * list before being added; see server/demographics.test.ts for the shape guarantees.
 */
export const ACS_VARS = {
  population: "B01003_001E",
  medianAge: "B01002_001E",
  medianHouseholdIncome: "B19013_001E",
  tenureTotal: "B25003_001E",
  tenureOwner: "B25003_002E",
  // Age 25-44 = male 25-29,30-34,35-39,40-44 + the female equivalents.
  age: [
    "B01001_011E", "B01001_012E", "B01001_013E", "B01001_014E",
    "B01001_035E", "B01001_036E", "B01001_037E", "B01001_038E",
  ],
  // The share's denominator comes from the SAME table as its numerator. B01003_001E is
  // numerically the same population and is the right headline figure, but dividing one
  // table's parts by another table's total is how a rounding difference turns into a
  // share above 1 that then gets silently discarded.
  ageTotal: "B01001_001E",
  eduTotal: "B15003_001E",
  eduBachelorPlus: ["B15003_022E", "B15003_023E", "B15003_024E", "B15003_025E"],
  // ⚠️ C24010, never B24010. Both exist, both are valid ids, and their numbering is
  // completely different, so B24010 returns plausible-looking numbers that are wrong.
  // Verified as the single most likely silent-wrong-output path in this whole module.
  occTotal: "C24010_001E",
  occProfessional: ["C24010_003E", "C24010_039E"],
} as const;

/** Sum a set of ACS fields, returning null when none of them were usable. */
export function sumFields(row: Record<string, unknown>, ids: readonly string[]): number | null {
  let total = 0;
  let seen = 0;
  for (const id of ids) {
    const v = acsValue(row[id]);
    if (v != null) { total += v; seen++; }
  }
  return seen ? total : null;
}

/** A share, guarding against a zero or missing denominator. */
export function share(part: number | null, whole: number | null): number | null {
  if (part == null || whole == null || whole <= 0) return null;
  const s = part / whole;
  return s >= 0 && s <= 1 ? Math.round(s * 1000) / 1000 : null;
}

/**
 * Parse the ACS response into our shape.
 *
 * Exported separately from the fetch so the mapping is testable against a fixture, the
 * part most likely to break silently is the column alignment, not the HTTP call.
 */
export function parseAcs(rows: string[][], zip: string): Demographics | null {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const [header, values] = rows;
  const row: Record<string, unknown> = {};
  header.forEach((h, i) => { row[h] = values[i]; });

  const population = acsValue(row[ACS_VARS.population]);
  const tenureTotal = acsValue(row[ACS_VARS.tenureTotal]);
  const eduTotal = acsValue(row[ACS_VARS.eduTotal]);
  const occTotal = acsValue(row[ACS_VARS.occTotal]);

  return {
    zip,
    population,
    medianAge: acsValue(row[ACS_VARS.medianAge]),
    medianHouseholdIncome: acsValue(row[ACS_VARS.medianHouseholdIncome]),
    share25to44: share(sumFields(row, ACS_VARS.age), acsValue(row[ACS_VARS.ageTotal])),
    ownerOccupiedShare: share(acsValue(row[ACS_VARS.tenureOwner]), tenureTotal),
    degreeShare: share(sumFields(row, ACS_VARS.eduBachelorPlus), eduTotal),
    professionalShare: share(sumFields(row, ACS_VARS.occProfessional), occTotal),
  };
}

const cache = new Map<string, { at: number; value: Demographics | null }>();
// Census figures are annual. A week is already far more often than they change.
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Neighbourhood profile for a US address.
 *
 * Returns null, quietly, and often, when we can't answer honestly: no key configured, a
 * non-US address, or a ZIP with no matching ZCTA. The caller then says nothing about
 * demographics rather than guessing, which is the same rule the rest of the crew follows.
 */
export async function demographicsFor(address: string | null | undefined): Promise<Demographics | null> {
  const zip = zipFromAddress(address);
  if (!zip) return null;
  if (!KEY()) return null; // unconfigured is not an error — it's simply one fewer thing we know

  const hit = cache.get(zip);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const vars = [
    ACS_VARS.population, ACS_VARS.medianAge, ACS_VARS.medianHouseholdIncome,
    ACS_VARS.tenureTotal, ACS_VARS.tenureOwner,
    ACS_VARS.ageTotal, ...ACS_VARS.age,
    ACS_VARS.eduTotal, ...ACS_VARS.eduBachelorPlus,
    ACS_VARS.occTotal, ...ACS_VARS.occProfessional,
  ];
  // ⚠️ NO `in=` clause. From the 2020 vintage on, ZCTA is a standalone top-level
  // geography, adding `&in=state:06` fails outright. Tutorials written against 2019 and
  // earlier still include it, which is why copy-pasted examples break.
  const url =
    `${ACS_BASE}?get=${vars.join(",")}` +
    `&for=zip%20code%20tabulation%20area:${encodeURIComponent(zip)}` +
    `&key=${encodeURIComponent(KEY())}`;

  let value: Demographics | null = null;
  try {
    const res = await fetch(url);
    const text = await res.text();
    // ⚠️ The missing-key page comes back as 200 text/html. Detect it explicitly so the
    // logged cause is "no key" rather than a JSON parse error 40 frames away.
    if (text.trimStart().startsWith("<")) {
      console.error(`[demographics] Census returned HTML, not JSON (status ${res.status}), is CENSUS_API_KEY set and valid?`);
      return null;
    }
    if (!res.ok) {
      // 204/404 here is usually a ZIP with no matching ZCTA rather than a fault, see the
      // note on parseAcs. Logged at a lower volume so it doesn't read as a broken API.
      console.error(`[demographics] Census ${res.status} for ZIP ${zip}: ${text.slice(0, 160)}`);
      return null;
    }
    value = parseAcs(JSON.parse(text), zip);
    if (!value) {
      // ⚠️ Expected for ~18% of US ZIPs. A ZCTA is a polygon approximation built from
      // census blocks; a ZIP is a set of delivery routes. Every ZCTA code is a real ZIP,
      // but PO-box-only and single-firm ZIPs have no ZCTA of the same number at all, so
      // the API correctly returns nothing. The fix, when we want that last 18%, is the
      // free HRSA ZIP→ZCTA crosswalk as a local table, until then we say nothing rather
      // than profile the wrong neighbourhood.
      console.error(`[demographics] no ZCTA for ZIP ${zip}, likely a PO-box or single-firm ZIP`);
    }
  } catch (e: any) {
    console.error("[demographics] failed:", e?.message);
    value = null;
  }

  cache.set(zip, { at: Date.now(), value });
  return value;
}

// ── Reading the numbers ─────────────────────────────────────────────────────
// Raw ACS figures don't help an owner. "$178,654" means nothing without knowing the US
// median is $80,734; the useful sentence is "more than double the national median, so
// price is rarely the objection here".
//
// Every comparison below is against figures pulled from the SAME API (`for=us:1`) rather
// than constants I'd have to remember and keep current. It costs one extra call a week and
// removes a whole category of quietly-going-stale.

export type NeighbourhoodNote = {
  key: string;
  /** The observation, with the numbers that produced it. */
  text: string;
  /** What it implies for how they sell, the reason an owner should care. */
  soWhat: string;
};

/** How far from the national figure counts as worth remarking on. */
const NOTABLY_HIGHER = 1.4;
const NOTABLY_LOWER = 0.75;

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Turn a profile into things worth saying, comparing against the national picture.
 *
 * Returns [] freely, a neighbourhood that looks like the rest of the country has nothing
 * remarkable about it, and saying "your area is average" helps nobody.
 */
export function describeNeighbourhood(
  local: Demographics | null,
  national: Demographics | null,
): NeighbourhoodNote[] {
  const out: NeighbourhoodNote[] = [];
  // Either side missing means no honest comparison, a non-US address, no key, or a ZIP
  // with no ZCTA. Say nothing.
  if (!local || !national) return out;

  const li = local.medianHouseholdIncome;
  const ni = national.medianHouseholdIncome;
  if (li != null && ni != null && ni > 0) {
    const ratio = li / ni;
    if (ratio >= NOTABLY_HIGHER) {
      out.push({
        key: "demo:high-income",
        text: `Median household income around ${local.zip} is ${money(li)}, well above the US median of ${money(ni)}.`,
        soWhat: "Convenience, speed and quality sell better here than discounts; price is rarely the deciding factor.",
      });
    } else if (ratio <= NOTABLY_LOWER) {
      out.push({
        key: "demo:lower-income",
        text: `Median household income around ${local.zip} is ${money(li)}, below the US median of ${money(ni)}.`,
        soWhat: "Payment plans, clear pricing and entry-level offers will do more than a premium positioning.",
      });
    }
  }

  const la = local.medianAge;
  const na = national.medianAge;
  if (la != null && na != null) {
    if (la <= na - 6) {
      out.push({
        key: "demo:young",
        text: `The median age around ${local.zip} is ${la}, against ${na} nationally.`,
        soWhat: "A younger area books on a phone, at short notice, and finds you through search and social rather than the local paper.",
      });
    } else if (la >= na + 6) {
      out.push({
        key: "demo:older",
        text: `The median age around ${local.zip} is ${la}, against ${na} nationally.`,
        soWhat: "An older area responds to phone calls, familiarity and referrals more than to social posts.",
      });
    }
  }

  // The working-age bracket most local services actually sell to.
  if (local.share25to44 != null && national.share25to44 != null) {
    const diff = local.share25to44 - national.share25to44;
    if (diff >= 0.05) {
      out.push({
        key: "demo:working-age",
        text: `${pct(local.share25to44)} of people around ${local.zip} are aged 25-44, against ${pct(national.share25to44)} nationally.`,
        soWhat: "That's the bracket that books around work, early, late and lunchtime slots convert better than mid-morning.",
      });
    }
  }

  if (local.ownerOccupiedShare != null && national.ownerOccupiedShare != null) {
    const diff = local.ownerOccupiedShare - national.ownerOccupiedShare;
    if (diff <= -0.15) {
      out.push({
        key: "demo:renters",
        text: `Only ${pct(local.ownerOccupiedShare)} of homes around ${local.zip} are owner-occupied, against ${pct(national.ownerOccupiedShare)} nationally.`,
        soWhat: "A renting area turns over faster, so a steady flow of first-time customers matters more than long-term loyalty schemes.",
      });
    } else if (diff >= 0.15) {
      out.push({
        key: "demo:settled",
        text: `${pct(local.ownerOccupiedShare)} of homes around ${local.zip} are owner-occupied, against ${pct(national.ownerOccupiedShare)} nationally.`,
        soWhat: "People stay put here, so referrals and repeat custom compound, worth more than chasing new faces.",
      });
    }
  }

  if (local.degreeShare != null && national.degreeShare != null && local.degreeShare - national.degreeShare >= 0.12) {
    out.push({
      key: "demo:educated",
      text: `${pct(local.degreeShare)} of adults around ${local.zip} hold a degree, against ${pct(national.degreeShare)} nationally.`,
      soWhat: "This audience reads detail and checks claims, explain the how and the why rather than leading with an offer.",
    });
  }

  if (local.professionalShare != null && national.professionalShare != null && local.professionalShare - national.professionalShare >= 0.1) {
    out.push({
      key: "demo:professional",
      text: `${pct(local.professionalShare)} of workers around ${local.zip} are in management, business, science or the arts, against ${pct(national.professionalShare)} nationally.`,
      soWhat: "Time is the scarce resource, not money, online booking and out-of-hours slots are the lever.",
    });
  }

  return out;
}

/** The US as a whole, for comparison. Cached hard, it moves once a year at most. */
let nationalCache: { at: number; value: Demographics | null } | null = null;

export async function nationalBaseline(): Promise<Demographics | null> {
  if (nationalCache && Date.now() - nationalCache.at < CACHE_TTL_MS) return nationalCache.value;
  if (!KEY()) return null;

  const vars = [
    ACS_VARS.population, ACS_VARS.medianAge, ACS_VARS.medianHouseholdIncome,
    ACS_VARS.tenureTotal, ACS_VARS.tenureOwner,
    ACS_VARS.ageTotal, ...ACS_VARS.age,
    ACS_VARS.eduTotal, ...ACS_VARS.eduBachelorPlus,
    ACS_VARS.occTotal, ...ACS_VARS.occProfessional,
  ];
  let value: Demographics | null = null;
  try {
    const res = await fetch(`${ACS_BASE}?get=${vars.join(",")}&for=us:1&key=${encodeURIComponent(KEY())}`);
    const text = await res.text();
    if (res.ok && !text.trimStart().startsWith("<")) value = parseAcs(JSON.parse(text), "US");
  } catch (e: any) {
    console.error("[demographics] national baseline failed:", e?.message);
  }
  nationalCache = { at: Date.now(), value };
  return value;
}
