# GEO / SEO + Website analysis

Back to [index](README.md). Related: [web-assistant.md](web-assistant.md).

Measures whether the business actually shows up in **AI search engines** (ChatGPT, Perplexity, Google AI) via live probes, plus a free website AI-readiness baseline. Keys are **platform-level** (founder-set); owners never see key UI.

---

## Multi-engine live GEO analysis (authenticated)
- **What it does:** Real per-engine probes (ChatGPT/OpenAI web search, Perplexity Sonar, Google-AI/Gemini + Google Search grounding), measures whether the business is named in each engine's answers, blends with a free website readiness baseline into a 0–100 score, persists a report + updates `businesses.geoScore`.
- **UI entry:** `client/src/pages/GeoSeo.tsx`, "Run GEO Analysis" (`:62`), score card + per-engine visibility badges, Top Issues / Quick Wins, Streamdown report.
- **tRPC:** `geo.runAnalysis` (`:3072`), `geo.getScore` (`:3060`), `geo.getReports` (`:3066`). Router `server/routers.ts:3059`.
- **Server files:** `server/geoEngines.ts:398` `runGeoEngines`; `:280` `probeEngine`; `:269` `ENGINES`; `:223` askGemini / `:238` askOpenAI / `:257` askPerplexity; `:159` `composeGeoQueries`; `:341` `buildReport`. Baseline: `server/website.ts:69` `analyzeWebsite`, `:120` `seoReadiness`.
- **Flow:**
  1. `analyzeWebsite(website)` scrapes the site first to ground query generation.
  2. `composeGeoQueries` (LLM) → 4 buyer-intent discovery queries that never name the business + 1 brand query.
  3. `probeEngine` runs each configured engine over all queries in parallel; a mention needs the name AND no "no-knowledge" phrase; list rank extracted.
  4. Visibility ratio over **discovery** queries only (brand query excluded so it can't inflate); brand query only sets `brandKnown`.
  5. Score blend: any engine ran → `0.6*engineScore + 0.4*readiness`; none ran → `0.6*readiness` (caps ~60).
  6. `insertGeoAuditReport` + `updateBusiness({geoScore})` + feed (`geo_report`) + activity.
- **External APIs:** `OPENAI_API_KEY` (`GEO_OPENAI_MODEL` default gpt-4o-mini, tool `web_search_preview`); `PERPLEXITY_API_KEY` (`GEO_PERPLEXITY_MODEL` default sonar); `GEMINI_API_KEY` (`GEO_GEMINI_MODEL` default gemini-2.5-flash, `google_search` tool). Query gen + report use `invokeLLM`.
- **Gotchas:**
  - Missing key → engine `not_configured`, neutral label **"Not analyzed yet"**, never surfaces API-key talk to owners.
  - Present-but-broken key (401/quota) → `status:"error"` (distinct from "not set").
  - Name inside an "I couldn't find…" answer does NOT count (brand-echo suppression).
  - Duplicate persistence logic in `execRunGeoAnalysis` (`routers.ts:1250`) and `geo.runAnalysis` (`:3072`), keep both in sync.

## Public free GEO audit (no auth, lead-gen)
- **What it does:** `example.com/geo-audit` visitor tool, **NOT** a live probe; a single `invokeLLM` JSON-schema estimate that stores a report with `leadEmail`.
- **tRPC:** `geo.publicAudit` (`server/routers.ts:3122`, public).
- **Gotcha:** This is the ONLY GEO path that **invents** scores via the LLM ("most businesses score 10-40"). Don't confuse it with the authenticated real-probe path.

## Website AI-readiness analysis (free, no key)
- **What it does:** Fetches a URL, strips comments/scripts, extracts title/meta/schema.org/OG/sitemap/headings/text sample; scores 0–100 (weights: reachable 20, title 10, meta 15, schema.org 25, OG 10, sitemap 10, headings 10).
- **Files:** `server/website.ts:69` `analyzeWebsite`, `:120` `seoReadiness`, `:35` fetchText (10s timeout). Consumed by GEO + enrich (not a standalone page).
- **APIs:** none, plain `fetch`, UA `CramBot/1.0 (+https://example.com)`.
- **Gotchas:** HTML comments stripped FIRST (avoids leaking commented-out "temporarily closed" text). JS-only/bot-blocked sites degrade to `reachable:false`.

## "Enrich from website", grounded description
- **What it does:** On owner command, composes a strictly-factual description grounded ONLY in owner sources (website scrape + uploaded docs + current description + contact facts). No hallucination; excludes temporary/time-sensitive status. Returned for review, **never auto-saved**.
- **UI:** Settings → "Enrich from website" button (`Settings.tsx:297`), fills "About Your Business", shows "Enriched {timestamp}" badge (PT).
- **tRPC:** `business.enrichDescription` (`routers.ts:1500`); `composeEnrichedDescription` (`website.ts:141`).
- **Gotchas:** Industry dropdown value is deliberately NOT fed as a fact (stale categories caused "Amazon is a law firm"). Throws `BAD_REQUEST "Nothing to enrich…"` with no sources. `descriptionEnrichedAt` persists only when the owner clicks Save. The business "description" is the `knowledgeBase` column.
