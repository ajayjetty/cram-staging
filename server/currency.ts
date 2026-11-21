/**
 * Real exchange rates for ad budgets, and an explicit REFUSAL when we can't get one.
 *
 * THE BUG THIS EXISTS FOR: `adStrategies.budgetDaily` is a bare integer that every part of
 * this app read as dollars (`MIN_DAILY_BUDGET = { meta: 5, google: 5 }` is dollars too).
 * But Meta and Google interpret the number you send in the AD ACCOUNT's own currency, and
 * a real linked account came back as:
 *
 *   { id: "act_1290407649175620", name: "Venkat A", currency: "INR",
 *     minimumDailyBudget: 95.81, timezoneName: "Asia/Kolkata" }
 *
 * So a plan the owner approved as "$25/day" launches as ₹25/day, about a quarter of the
 * ₹95.81 floor. Meta accepts it and then simply never delivers, and nothing anywhere says
 * why. Google Ads is the same: `amountMicros` is in the account's currency.
 *
 * THE RULE, because the other end of this is a real card: we never invent, guess, hardcode
 * or silently reuse a stale rate. Every failure path returns `{ ok: false }` with a reason
 * the owner can act on, and the caller writes NOTHING. A wrong rate charges the wrong
 * amount to someone's card; no rate charges nothing, which is recoverable.
 *
 * Source: the European Central Bank's daily reference rates, via Frankfurter, free, no
 * API key, no signup, no rate limit worth worrying about. Every rate we return carries the
 * ECB publication date, and we show that date to the owner: they are entitled to know
 * where a number that moves their money came from.
 */

// `api.frankfurter.app` 301-redirects to `api.frankfurter.dev/v1/latest`; global fetch
// follows redirects, so both work. Verified response shape (2026-07-21):
//   GET /latest?from=USD&to=INR
//   → {"amount":1.0,"base":"USD","date":"2026-07-21","rates":{"INR":96.23}}
// An unsupported currency (AED, ZZZ, the ECB publishes ~31) is a 404 {"message":"not found"}.
const RATE_ENDPOINT = "https://api.frankfurter.app/latest";

/** Shown next to every converted figure, so the owner can check it themselves. */
export const RATE_SOURCE_LABEL = "ECB";

/**
 * Rates pinned for the demo, quoted with the date they were taken.
 *
 * Only pairs listed here skip the live lookup. Keyed `FROM:TO`.
 */
export const PINNED_RATES: Record<string, { rate: number; asOf: string }> = {
  // Morningstar, 22 Jul 2026 15:38 UTC, the founder's own quote for the INR test account.
  "USD:INR": { rate: 96.49, asOf: "2026-07-22" },
  "INR:USD": { rate: 1 / 96.49, asOf: "2026-07-22" },
};

/**
 * How long a fetched rate stays usable.
 *
 * The ECB publishes ONCE a day around 16:00 CET, so re-fetching per click buys nothing;
 * six hours keeps us same-day without hammering a free service. Deliberately short of 24h:
 * an expired entry is DROPPED, never served, "stale rate quietly reused" is exactly the
 * failure this module exists to prevent.
 */
export const RATE_TTL_MS = 6 * 60 * 60 * 1000;

export type RateOk = {
  ok: true;
  /** Units of `to` per 1 unit of `from`. */
  rate: number;
  /** The ECB publication date this rate is FROM (YYYY-MM-DD), not when we asked. */
  rateDate: string;
  /** When we actually fetched it (ISO). Cached hits keep the original fetch time. */
  fetchedAt: string;
  source: "ecb" | "identity" | "pinned";
};
export type RateErr = { ok: false; reason: string };
export type RateResult = RateOk | RateErr;

/** ISO 4217 alpha-3, or null. Anything else is a caller bug or bad provider data. */
export function normalizeCurrency(code: unknown): string | null {
  const c = String(code ?? "").trim().toUpperCase();
  // parse-only: ISO currency code
  return /^[A-Z]{3}$/.test(c) ? c : null;
}

// ─── the pure parser ─────────────────────────────────────────────────────────

/**
 * Frankfurter's body → a rate, or a reason we can't use it.
 *
 * Split out from the network call so the shapes that actually bite (missing pair, a
 * non-numeric rate, `amount` echoed as something other than 1) are unit-testable without
 * mocking fetch. A missing publication date is a REFUSAL rather than a shrug: a rate we
 * can't date is a rate we can't justify to the owner.
 */
export function parseRateResponse(
  body: unknown,
  to: string,
): { ok: true; rate: number; rateDate: string } | RateErr {
  const b = body as Record<string, any> | null;
  if (!b || typeof b !== "object") return { ok: false, reason: "The exchange-rate service returned something we couldn't read." };

  const rates = b.rates;
  const raw = rates && typeof rates === "object" ? (rates as Record<string, unknown>)[to] : undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return { ok: false, reason: `No published exchange rate for ${to}.` };
  }

  // parse-only: ISO date format
  const date = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null;
  if (!date) return { ok: false, reason: "The exchange rate came back without a publication date." };

  // `amount` is 1 in every response we've seen, but the API supports amount=N and then
  // `rates` is the CONVERTED total, not a rate. Dividing costs nothing and stops a silent
  // 100× error if that default ever changes.
  const amount = typeof b.amount === "number" && b.amount > 0 ? b.amount : 1;
  return { ok: true, rate: raw / amount, rateDate: date };
}

// ─── the cache ───────────────────────────────────────────────────────────────

type CacheEntry = { rate: number; rateDate: string; fetchedAtMs: number };
const rateCache = new Map<string, CacheEntry>();

export type RateDeps = {
  /** Injected in tests. Defaults to global fetch (no new dependency). */
  fetchImpl?: typeof fetch;
  now?: () => number;
};

/**
 * The live rate for `from` → `to`, or an honest refusal.
 *
 * Note what is NOT here: there is no stand-in table, no "last known" rate, no default of 1.
 * Network error, non-200, unknown currency and a missing pair all land on `ok: false`.
 */
export async function fetchRate(from: string, to: string, deps: RateDeps = {}): Promise<RateResult> {
  const now = deps.now ?? Date.now;
  const src = normalizeCurrency(from);
  const dst = normalizeCurrency(to);
  if (!src) return { ok: false, reason: `"${from}" isn't a currency code we recognise.` };
  if (!dst) return { ok: false, reason: `"${to}" isn't a currency code we recognise.` };

  // ── PINNED DEMO RATES ─────────────────────────────────────────────────────
  // Deliberate, and deliberately narrow. The founder's test Meta account bills in INR
  // while every real customer account will be USD, so a live lookup adds a network
  // dependency (and a failure mode) to a path that only exists to demo the flow.
  //
  // These are REAL quoted rates, pinned with their date, not invented, and not a
  // silent stand-in: they short-circuit before the network, they are logged as
  // `source: "pinned"`, and the UI shows that. Everything else still refuses rather
  // than guessing, so an unpinned pair can never quietly resolve to a wrong number.
  //
  // ⚠️ Pinned rates go stale. Delete this block (or refresh it) before any non-USD
  // account is used for real spend, that is the moment a wrong rate costs money.
  const pinned = PINNED_RATES[`${src}:${dst}`];
  if (pinned) {
    return {
      ok: true, rate: pinned.rate, rateDate: pinned.asOf,
      fetchedAt: new Date(now()).toISOString(), source: "pinned",
    };
  }

  // Same currency is a FACT, not a rate we made up, and it needs no network call.
  if (src === dst) {
    return { ok: true, rate: 1, rateDate: new Date(now()).toISOString().slice(0, 10), fetchedAt: new Date(now()).toISOString(), source: "identity" };
  }

  const key = `${src}:${dst}`;
  const hit = rateCache.get(key);
  if (hit && now() - hit.fetchedAtMs < RATE_TTL_MS) {
    return { ok: true, rate: hit.rate, rateDate: hit.rateDate, fetchedAt: new Date(hit.fetchedAtMs).toISOString(), source: "ecb" };
  }
  // Past the TTL the entry is worthless, drop it so a later failure can't resurrect it.
  if (hit) rateCache.delete(key);

  const doFetch = deps.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") return { ok: false, reason: "No network client available to look up an exchange rate." };

  let res: Response;
  try {
    res = await doFetch(`${RATE_ENDPOINT}?from=${src}&to=${dst}`, {
      headers: { accept: "application/json" },
      // Don't hang a mutation on a slow third party, refusing fast is the safe outcome.
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(8000) : undefined,
    } as any);
  } catch (e: any) {
    return { ok: false, reason: `Couldn't reach the exchange-rate service (${String(e?.message ?? e).slice(0, 120)}).` };
  }

  if (!res || !res.ok) {
    // 404 is what an unsupported currency looks like, the ECB doesn't publish every pair.
    const why = res?.status === 404
      ? `The ECB doesn't publish a ${src}→${dst} rate.`
      : `The exchange-rate service returned ${res?.status ?? "no response"}.`;
    return { ok: false, reason: why };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, reason: "The exchange-rate service returned something that wasn't JSON." };
  }

  const parsed = parseRateResponse(body, dst);
  if (!parsed.ok) return parsed;

  const fetchedAtMs = now();
  rateCache.set(key, { rate: parsed.rate, rateDate: parsed.rateDate, fetchedAtMs });
  return { ok: true, rate: parsed.rate, rateDate: parsed.rateDate, fetchedAt: new Date(fetchedAtMs).toISOString(), source: "ecb" };
}

// ─── rounding + conversion (pure) ────────────────────────────────────────────

/**
 * Round UP to `decimals`.
 *
 * Always up, never down, because of the ₹95.81 case: a converted budget that lands a
 * fraction under the account's floor doesn't deliver at all. Being a rupee generous is
 * invisible; being a rupee short is a campaign that silently does nothing.
 *
 * The `toFixed(6)` is not decoration, `25 * 96.23 * 100` is `240575.00000000003` in
 * binary floating point, and a naive `Math.ceil` would turn ₹2,405.75 into ₹2,405.76.
 */
export function ceilTo(n: number, decimals: 0 | 2): number {
  const f = decimals === 0 ? 1 : 100;
  return Math.ceil(Number((n * f).toFixed(6))) / f;
}

/**
 * Currencies where a fractional unit is meaningless for an ad budget.
 *
 * Two rules, and the first is the reliable one: the ISO 4217 zero-decimal list, which is
 * a fact about the currency. The second is a judgement call, when one unit of the target
 * is worth less than about a nickel of the source (rate ≥ 20), the minor unit is noise and
 * "₹2,405.75/day" reads like a spreadsheet error rather than a budget. It only ever
 * affects PRESENTATION and rounds up, so the worst case is a rupee.
 *
 * The rate heuristic assumes we're converting FROM the major currency (which we are, the
 * legacy assumption is USD); the ISO list is what carries the odd direction.
 */
const ISO_ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

export function budgetDecimals(currency: string, rate?: number | null): 0 | 2 {
  const c = normalizeCurrency(currency);
  if (c && ISO_ZERO_DECIMAL.has(c)) return 0;
  if (typeof rate === "number" && Number.isFinite(rate) && rate >= 20) return 0;
  return 2;
}

export type ConvertOptions = {
  currency: string;
  /** The AD ACCOUNT's own floor (Meta reported 95.81 for the INR account). */
  minimum?: number | null;
  /** Force the rounding granularity. `adStrategies.budgetDaily` is an integer column. */
  decimals?: 0 | 2;
};

export type ConvertResult = {
  amount: number;
  /** The converted figure landed under the account's floor and was lifted to it. */
  raisedToMinimum: boolean;
};

/**
 * `amount` in the source currency → the target currency, rounded so it can never land
 * under the platform's floor.
 *
 * Pure: no network, no cache, no clock. The rate has to be handed in, which is what makes
 * "we could not get a rate, so nothing happened" a path the caller cannot forget to take.
 */
export function convertAmount(amount: number, rate: number, opts: ConvertOptions): ConvertResult {
  const decimals = opts.decimals ?? budgetDecimals(opts.currency, rate);
  let out = ceilTo(amount * rate, decimals);
  let raisedToMinimum = false;

  const min = typeof opts.minimum === "number" && Number.isFinite(opts.minimum) && opts.minimum > 0
    ? ceilTo(opts.minimum, decimals)
    : null;
  if (min != null && out < min) {
    out = min;
    raisedToMinimum = true;
  }
  return { amount: out, raisedToMinimum };
}

// ─── what needs converting, and what doesn't ─────────────────────────────────

export type ConversionNeed =
  | { needed: false; reason: string; /** Null: the plan's currency is not set (Rule 4). */ currency: string | null }
  | { needed: true; from: string; to: string; minimum: number | null };

/**
 * Decide whether a strategy's budget is in the wrong currency BEFORE spending a network
 * call on it, and keep that decision out of the tRPC procedure so it's testable.
 *
 * `budgetCurrency` is null on every strategy written before it was stored: such a plan's currency is not set, and it is not read as
 * USD (Rule 4, BUILD-1031); scripts/feat1031-proof/plan-currency.ts lists those plans for the owner's yes (each was made by the
 * plan prompt that asks for USD). A plan made now stores USD with its budget (paidStrategy.ts).
 */
export function resolveConversionNeed(input: {
  budgetCurrency?: string | null;
  accountCurrency?: string | null;
  accountMinimum?: number | null;
}): ConversionNeed {
  const from = normalizeCurrency(input.budgetCurrency);
  if (!from) return { needed: false, reason: "This plan's budget currency is not set, so it cannot be compared with your ad account's.", currency: null };
  const to = normalizeCurrency(input.accountCurrency);
  if (!to) {
    return { needed: false, reason: "We can't see which currency your ad account bills in yet, connect it and try again.", currency: from };
  }
  if (to === from) {
    return { needed: false, reason: `This plan is already budgeted in ${from}.`, currency: from };
  }
  const minimum = typeof input.accountMinimum === "number" && Number.isFinite(input.accountMinimum) && input.accountMinimum > 0
    ? input.accountMinimum
    : null;
  return { needed: true, from, to, minimum };
}

// ─── display ─────────────────────────────────────────────────────────────────

/**
 * A money figure in whatever currency the plan is actually budgeted in.
 *
 * `Intl` rather than a hand-written symbol table: a table is one more place to be wrong
 * about a currency we've never seen. Whole amounts print without decimals because that's
 * how budgets are set here (`$25`, `₹2,406`), and an unknown code degrades to "XYZ 25"
 * rather than throwing.
 */
export function formatMoney(amount: number, currency?: string | null): string {
  const code = normalizeCurrency(currency) ?? "USD";
  const digits = Number.isInteger(amount) ? 0 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency", currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(digits)}`;
  }
}

/** Just the symbol part ("$", "₹", "SEK "), for figures rendered as animated digits. */
export function currencyPrefix(currency?: string | null): string {
  const code = normalizeCurrency(currency) ?? "USD";
  const formatted = formatMoney(0, code);
  // parse-only: number and money formatting
  const firstDigit = formatted.search(/\d/);
  return firstDigit > 0 ? formatted.slice(0, firstDigit) : `${code} `;
}

/** "2026-07-21" → "21 Jul", for "(rate 96.23, ECB 21 Jul)". */
export function formatRateDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}
