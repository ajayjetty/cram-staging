// Find a contact email for a local business, and say WHERE it came from.
//
// Google Places never returns an email, only a phone and a website. So "send the pitch
// to this partner" has nothing to send to unless we look. This module fetches the
// partner's own website and pulls a contact address out of it.
//
// Two rules shape everything here:
//
//  1. **Provenance is part of the result.** An address we found by scraping is a guess
//     until the owner can see where it came from. Every hit records the page it was on
//     and how it was written (a mailto: link is stronger evidence than loose text), so
//     the card can say "found on their contact page" and the owner can judge it. An
//     unexplained email address next to a Send button is not something to trust.
//
//  2. **Prefer a real inbox over a role we shouldn't spam.** `hello@`/`info@`/`contact@`
//     are what a business publishes FOR being contacted. Addresses that clearly aren't
//     (noreply@, an image filename that parsed as an email, a privacy@ legal contact)
//     are rejected outright rather than ranked low.
//
// This never sends anything. It only finds candidates; the send stays behind the owner's
// explicit per-partner approval.

const FETCH_TIMEOUT_MS = 8000;

/** Where an address was found, shown to the owner so a scraped email is auditable. */
export type EmailSource = {
  /** The page it appeared on. */
  url: string;
  /** Human label for the card: "their contact page", "their homepage". */
  label: string;
  /** A mailto: link is deliberate publication; loose text might be an accident. */
  via: "mailto" | "text";
};

export type PartnerEmailResult = {
  email: string | null;
  source: EmailSource | null;
  /** Everything we saw, best first, useful when the owner wants to pick a different one. */
  candidates: Array<{ email: string; source: EmailSource }>;
  /** Set when we looked and genuinely found nothing, so the UI can offer the phone or contact form. */
  reason?: "no_website" | "unreachable" | "none_found";
};

/** Addresses that exist on a page but must never receive a partnership pitch. */
const REJECT_LOCAL = /^(noreply|no-reply|donotreply|do-not-reply|postmaster|mailer-daemon|abuse|privacy|dpo|legal|unsubscribe|bounce)/i;
/** Files that look like emails once you strip the markup (logo@2x.png, icon@3x.jpg). */
const LOOKS_LIKE_FILE = /\.(png|jpe?g|gif|svg|webp|css|js|woff2?|ttf|ico|pdf)$/i;
/**
 * Placeholder addresses in template markup, never a real inbox.
 *
 * The second group is the one that bites: site templates ship with filler like
 * `office@companyaddress.co.uk` or `hi@yourcompany.com`, which look completely real on a
 * card and bounce (or worse, reach a stranger) when sent. Caught on a live listing.
 */
const REJECT_DOMAIN =
  /@(example|test|domain|yourdomain|email|sentry|wixpress|godaddy|squarespace)\.|@(company ?address|your ?company|company ?name|business ?name|your ?business|your ?site|your ?website|mysite|website ?name|domain ?name)\./i;


const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function isUsableEmail(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return false;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false; // parse-only: email syntax
  if (LOOKS_LIKE_FILE.test(email)) return false; // parse-only: file extension
  if (REJECT_DOMAIN.test(email)) return false; // parse-only: placeholder domains in site templates (machine junk)
  const local = email.split("@")[0];
  if (REJECT_LOCAL.test(local)) return false; // parse-only: no-reply/postmaster machine mailboxes
  // A local part that's a long hex blob is almost always a tracking/bundler artefact.
  if (/^[0-9a-f]{16,}$/i.test(local)) return false; // parse-only: hex blob
  return true;
}

/**
 * Rank candidates so the owner is offered the address most likely to be read by a human
 * who can say yes to a partnership.
 *
 * Order: same-domain beats off-domain (a gmail on their site may be a third party's);
 * a published mailto: beats text. The address's own words (info@, hello@) are never ranked
 * (the owner's rule 14, 10-16); every candidate stays in the result.
 */
export function scoreEmail(email: string, source: EmailSource, siteHost: string): number {
  let score = 0;
  const domain = email.toLowerCase().split("@")[1];
  if (siteHost && domain && (domain === siteHost || domain.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${domain}`))) score += 40;
  if (source.via === "mailto") score += 20;
  return score;
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, ""); } catch { return ""; } // parse-only: URL syntax
}

/** Block anything that isn't a public http(s) host, these URLs come from Google, but a
 *  fetcher that will hit localhost/169.254.x is a hazard regardless of the source. */
function isPublicHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0") return false;
    if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return false; // parse-only: private IP ranges
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false; // parse-only: private IP ranges
    if (/^169\.254\./.test(h)) return false; // parse-only: link-local IP range
    if (h === "[::1]" || h === "::1") return false;
    return true;
  } catch { return false; } // parse-only: text that is not a web address
}

async function fetchHtml(url: string): Promise<string | null> {
  if (!isPublicHttpUrl(url)) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "user-agent": "CramBot/1.0 (+https://example.com)" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml/i.test(type)) return null; // parse-only: MIME type
    return await res.text();
  } catch {
    return null;
  }
}

/** Pull every plausible address out of one page, tagged with how it was written. */
export function extractEmailsFromHtml(html: string, pageUrl: string, label: string): Array<{ email: string; source: EmailSource }> {
  const out: Array<{ email: string; source: EmailSource }> = [];
  const seen = new Set<string>();

  const push = (raw: string, via: EmailSource["via"]) => {
    const email = raw.trim().toLowerCase();
    if (!isUsableEmail(email) || seen.has(email)) return;
    seen.add(email);
    out.push({ email, source: { url: pageUrl, label, via } });
  };

  // mailto: first, an address someone deliberately linked.
  for (const m of Array.from(html.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi))) push(m[1], "mailto"); // parse-only: HTML mailto href syntax

  // Decode the format only: JSON state escapes markup as \u003e and HTML as &gt;, and left in
  // place those glue onto the local part (one bank's homepage gave "u003ehelp@bank.example").
  // Spelled-out addresses ("hello (at) luma.com") are not read by word (10-05): only a
  // literal address is found.
  const decoded = html
    .replace(/\\u[0-9a-f]{4}/gi, " ") // parse-only: HTML entity decoding
    .replace(/&(?:amp|lt|gt|quot|apos|#\d+);/gi, " "); // parse-only: HTML entity decoding
  // then anything email-shaped in the visible text.
  for (const m of Array.from(decoded.matchAll(EMAIL_RE))) push(m[0], "text"); // parse-only: email syntax

  return out;
}

/** Contact-ish paths worth trying when the homepage doesn't publish an address. */
const CONTACT_PATHS = ["/contact", "/contact-us", "/contactus", "/about", "/about-us", "/get-in-touch"];

/**
 * Find the best contact email for a partner, with provenance.
 *
 * Fetches the homepage, then (only if needed) a couple of likely contact pages, capped
 * deliberately: this runs while an owner waits, and a partner without a published address
 * should fail fast so we can offer the phone or contact form instead of hanging.
 */
export async function discoverPartnerEmail(website: string | null | undefined): Promise<PartnerEmailResult> {
  const raw = (website ?? "").trim();
  if (!raw) return { email: null, source: null, candidates: [], reason: "no_website" };

  const home = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`; // parse-only: URL syntax
  const siteHost = hostOf(home);
  if (!siteHost) return { email: null, source: null, candidates: [], reason: "no_website" };

  const found: Array<{ email: string; source: EmailSource }> = [];

  const homeHtml = await fetchHtml(home);
  if (!homeHtml) return { email: null, source: null, candidates: [], reason: "unreachable" };
  found.push(...extractEmailsFromHtml(homeHtml, home, "their homepage"));

  // Follow a contact link the homepage actually has, before guessing paths.
  const linked = Array.from(homeHtml.matchAll(/href\s*=\s*["']([^"']*(?:contact|get-in-touch)[^"']*)["']/gi)) // parse-only: HTML href to a contact page URL
    .map((m) => m[1])
    .filter((h) => !h.startsWith("mailto:") && !h.startsWith("tel:"))
    .slice(0, 2);

  const tried = new Set<string>([home]);
  const candidatePages = [
    ...linked.map((h) => { try { return new URL(h, home).toString(); } catch { return ""; } }).filter(Boolean),
    ...CONTACT_PATHS.map((p) => { try { return new URL(p, home).toString(); } catch { return ""; } }).filter(Boolean),
  ];

  for (const page of candidatePages) {
    // Stop as soon as we have something good, every extra fetch is latency the owner feels.
    if (found.length > 0) break;
    if (tried.has(page) || tried.size > 4) continue;
    tried.add(page);
    if (hostOf(page) !== siteHost) continue; // never wander off their domain
    const html = await fetchHtml(page);
    if (!html) continue;
    found.push(...extractEmailsFromHtml(html, page, "their contact page"));
  }

  if (found.length === 0) return { email: null, source: null, candidates: [], reason: "none_found" };

  const ranked = found
    .map((f) => ({ ...f, _score: scoreEmail(f.email, f.source, siteHost) }))
    .sort((a, b) => b._score - a._score)
    .map(({ _score, ...rest }) => rest);

  return { email: ranked[0].email, source: ranked[0].source, candidates: ranked };
}
