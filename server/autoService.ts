// ─── Auto: predictive service engine ─────────────────────────────────────────
// Given a vehicle's mileage + last-service point, predict what it needs next from
// a factory-style maintenance schedule (miles AND time based). This is the money
// engine for auto shops, it turns a static customer list into a recurring-revenue
// reminder machine. Deterministic (no LLM) so it's fast and trustworthy.

export type ServicePrediction = {
  service: string;
  status: "overdue" | "due_soon" | "upcoming";
  detail: string; // human explanation ("~1,200 mi overdue", "due in 3 weeks")
  sortKey: number; // lower = more urgent
};

type Vehicle = {
  mileage?: number | null;
  mileageUpdatedAt?: Date | string | null;
  lastServiceAt?: Date | string | null;
  lastServiceMileage?: number | null;
};

// Generic maintenance schedule (manufacturer-agnostic baseline).
const SCHEDULE: Array<{ service: string; miles?: number; months?: number }> = [
  { service: "Oil & filter change", miles: 5000, months: 6 },
  { service: "Tire rotation", miles: 6000, months: 6 },
  { service: "Brake inspection", miles: 12000, months: 12 },
  { service: "Cabin air filter", miles: 18000 },
  { service: "Engine air filter", miles: 20000 },
  { service: "Brake fluid flush", miles: 30000, months: 36 },
  { service: "Coolant flush", miles: 40000, months: 48 },
  { service: "Spark plugs", miles: 60000 },
  { service: "Transmission fluid", miles: 60000, months: 60 },
];

const MONTH_MS = 30 * 86400000;
const DEFAULT_ANNUAL_MILES = 12000;

/** Predict services that are overdue / due soon / upcoming for a vehicle. */
export function predictNextService(v: Vehicle, now: number = Date.now()): ServicePrediction[] {
  // Rule 4: a mileage not on file is unknown, not 0: no mileage-based prediction is made from it.
  const mileage = v.mileage ?? null;
  const lastMi = v.lastServiceMileage ?? null;
  const lastAt = v.lastServiceAt ? new Date(v.lastServiceAt).getTime() : null;
  // Estimate how fast this car accrues miles (to convert a mileage gap into weeks).
  const milesPerDay = (() => {
    if (lastAt && lastMi && mileage != null && mileage > lastMi) {
      const days = Math.max(30, (now - lastAt) / 86400000);
      return Math.max(10, (mileage - lastMi) / days);
    }
    return DEFAULT_ANNUAL_MILES / 365;
  })();

  const out: ServicePrediction[] = [];
  for (const item of SCHEDULE) {
    let milesUntil = Infinity, monthsOver = -Infinity;
    if (item.miles && mileage != null) {
      const base = lastMi != null && lastMi > 0 ? lastMi : Math.floor(mileage / item.miles) * item.miles;
      const nextDue = base + item.miles;
      milesUntil = nextDue - mileage; // negative = overdue
    }
    if (item.months && lastAt) {
      const monthsSince = (now - lastAt) / MONTH_MS;
      monthsOver = monthsSince - item.months; // positive = overdue
    }
    const overdueByMiles = item.miles ? milesUntil <= 0 : false;
    const overdueByTime = item.months && lastAt ? monthsOver >= 0 : false;
    const dueSoonMiles = item.miles ? milesUntil > 0 && milesUntil <= 1000 : false;
    const dueSoonTime = item.months && lastAt ? monthsOver >= -1 && monthsOver < 0 : false;

    if (overdueByMiles || overdueByTime) {
      const detail = overdueByMiles && milesUntil < 0
        ? `~${Math.abs(Math.round(milesUntil)).toLocaleString("en-US")} mi overdue`
        : `${Math.round(monthsOver)} mo overdue`;
      out.push({ service: item.service, status: "overdue", detail, sortKey: overdueByMiles ? milesUntil : -monthsOver * 1000 });
    } else if (dueSoonMiles || dueSoonTime) {
      const weeks = item.miles && milesUntil !== Infinity ? Math.max(1, Math.round(milesUntil / (milesPerDay * 7))) : 3;
      out.push({ service: item.service, status: "due_soon", detail: dueSoonMiles ? `in ~${Math.round(milesUntil).toLocaleString("en-US")} mi (~${weeks} wk)` : "due within a month", sortKey: 5000 + (milesUntil === Infinity ? 500 : milesUntil) });
    } else if (item.miles && milesUntil <= 3000) {
      out.push({ service: item.service, status: "upcoming", detail: `in ~${Math.round(milesUntil).toLocaleString("en-US")} mi`, sortKey: 10000 + milesUntil });
    }
  }
  return out.sort((a, b) => a.sortKey - b.sortKey);
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()); // parse-only: title case

/** Decode a VIN via NHTSA's free public vPIC API (no key). Returns the vehicle
 *  basics so the shop can add a car by scanning/typing the VIN. */
export async function decodeVin(vin: string): Promise<{ year?: number; make?: string; model?: string; trim?: string }> {
  const clean = vin.trim().toUpperCase();
  const r = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevin/${encodeURIComponent(clean)}?format=json`);
  if (!r.ok) throw new Error(`VIN lookup failed (${r.status})`);
  const data: any = await r.json();
  const get = (name: string) => (data.Results?.find((x: any) => x.Variable === name)?.Value || "").trim();
  const make = get("Make"), model = get("Model"), trim = get("Trim");
  const year = Number(get("Model Year")) || undefined;
  if (!make && !model && !year) throw new Error("Couldn't decode that VIN. Check the 17 characters.");
  return { year, make: make ? titleCase(make) : undefined, model: model ? titleCase(model) : undefined, trim: trim || undefined };
}

/** A short, warm reminder text for the owner to send (template, fast + free). */
export function draftServiceReminder(opts: { customerName?: string | null; year?: number | null; make?: string | null; model?: string | null; businessName: string; predictions: ServicePrediction[] }): string {
  const name = opts.customerName ? opts.customerName.split(" ")[0] : null; // Rule 4: no name on file greets with no name
  const car = [opts.year, opts.make, opts.model].filter(Boolean).join(" ") || "your vehicle";
  const due = opts.predictions.filter((p) => p.status !== "upcoming").map((p) => p.service);
  const list = due.length ? due.join(", ") : "routine maintenance";
  return `Hi${name ? ` ${name}` : ""}, it's ${opts.businessName}. Your ${car} is due for ${list}. Reply here or call and we'll get you in quick, keeping it running smooth. 🔧`;
}
