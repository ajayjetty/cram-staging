/**
 * APOLLO: COMPANIES, A NAMED PERSON AT EACH, AND THEIR CHECKED WORK EMAIL (New feature 91).
 *
 * Called only when the owner asks for outreach, never in the background. Two requests:
 *
 *   people search   POST /api/v1/mixed_people/search: people by role, kind of company and place;
 *                   each with name, title, LinkedIn and the company (name, website, industry,
 *                   size, town). No emails here.
 *   people match    POST /api/v1/people/match: one person's work email and whether Apollo has
 *                   checked it (email_status "verified"). Each one revealed uses an Apollo credit,
 *                   so it is asked for at most `count` people.
 *
 * APOLLO_API_KEY is ours (the owner's Apollo plan), sent as X-Api-Key. Unset, outreach says it is
 * not set up yet. Tests stand in for the service with setApolloForTests: Apollo is never called
 * from a test. Personal emails are never asked for.
 */

export type ApolloCompany = { name: string; website: string | null; industry: string | null; size: number | null; town: string | null };
export type ApolloPerson = { id: string; name: string; firstName: string; title: string | null; linkedin: string | null; company: ApolloCompany };
export type ApolloEmail = { email: string | null; checked: boolean };

export type ApolloService = {
  searchPeople(q: { titles: string[]; keywords: string; places: string[]; perPage: number }): Promise<ApolloPerson[]>;
  workEmail(personId: string): Promise<ApolloEmail>;
};

const BASE = "https://api.apollo.io/api/v1";
export const apolloKey = (): string => (process.env.APOLLO_API_KEY ?? "").trim();

let stand: ApolloService | null = null;

async function post(path: string, body: unknown): Promise<unknown> {
  const r = await fetch(`${BASE}${path}`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", "cache-control": "no-cache", "x-api-key": apolloKey() },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Apollo ${path} answered ${r.status}`);
  return r.json();
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** One person from Apollo's answer, in our shape. Pure. */
export function personOf(p: Record<string, unknown>): ApolloPerson | null {
  const id = str(p.id);
  const name = str(p.name) ?? [str(p.first_name), str(p.last_name)].filter(Boolean).join(" ");
  const org = (p.organization ?? {}) as Record<string, unknown>;
  const company = str(org.name);
  if (!id || !name || !company) return null;
  return {
    id, name, firstName: str(p.first_name) ?? name.split(" ")[0], title: str(p.title), linkedin: str(p.linkedin_url),
    company: {
      name: company, website: str(org.website_url) ?? (str(org.primary_domain) ? `https://${str(org.primary_domain)}` : null),
      industry: str(org.industry), size: typeof org.estimated_num_employees === "number" ? org.estimated_num_employees : null,
      town: [str(org.city), str(org.state)].filter(Boolean).join(", ") || null,
    },
  };
}

const real: ApolloService = {
  async searchPeople(q) {
    const out = (await post("/mixed_people/search", {
      person_titles: q.titles, q_keywords: q.keywords, ...(q.places.length ? { organization_locations: q.places } : {}),
      page: 1, per_page: Math.max(1, q.perPage), // as many as asked; over Apollo's own page size its error is said
    })) as { people?: unknown[] };
    return (out.people ?? []).map((p) => personOf(p as Record<string, unknown>)).filter((p): p is ApolloPerson => !!p);
  },
  async workEmail(personId) {
    const out = (await post("/people/match", { id: personId, reveal_personal_emails: false })) as { person?: { email?: unknown; email_status?: unknown } };
    const email = str(out.person?.email);
    // parse-only: the API's placeholder email values
    return { email: email && !/not_unlocked|domain\.com$/i.test(email) ? email.toLowerCase() : null, checked: out.person?.email_status === "verified" };
  },
};

export function apollo(): ApolloService | null {
  if (stand) return stand;
  return apolloKey() ? real : null;
}
