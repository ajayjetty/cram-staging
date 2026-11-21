# State of the art: the AI CRM you talk to

Written 2026-11-21 from web research. Every fact below has a source link. Where something could not be checked against a first-party source, it says so. Star counts move daily and are given only as the source stated them. Nothing here was measured by us.

The area: a CRM where files go in, records are typed and linked, you search and ask in plain language, answers come from stored facts, and actions wait for approval.

## 1. Open-source projects

| Project | What it is | Licence | AI features found | Source |
|---|---|---|---|---|
| **Twenty** | "The open alternative to Salesforce, designed for AI." Contacts, companies, deals, notes, tasks, workflows | Mostly AGPL-3.0. Files marked Enterprise are under a commercial licence. The SDKs and UI library are MIT. An added exception says apps built on its APIs do not become AGPL | Its cloud product is reported to ship an MCP server for outside AI assistants. Built-in agent features: not confirmed from a first-party page | [LICENSE](https://github.com/twentyhq/twenty/blob/main/LICENSE), [org page](https://github.com/twentyhq), [twenty.com](https://twenty.com/), [2026 benchmark](https://marmelab.com/blog/2026/01/09/open-source-crm-benchmark-2026) |
| **Comp AI CRM** | "An open source CRM designed for AI agents. Agentic-first." Built with Bun, Postgres and a durable-agent framework | MIT | A research agent that runs as its own deployment with a schedule, a work queue and a research budget. 18 tools listed, including person research, company enrichment and scheduled rechecks. Each contact, company and deal has an Agent tab showing the agent's steps, what it discarded and why, and its questions. Web search with citations needs a third-party key. Telemetry is on unless switched off | [repo](https://github.com/trycompai/crm), [README](https://github.com/trycompai/crm/blob/main/README.md) |
| **Relaticle** | Self-hosted CRM on Laravel and Filament | AGPL-3.0 (per a directory listing; not checked in the repo) | Built for AI agents through MCP, 30 tools | [listing](https://dev.co/crm/open-source/relaticle) |
| **NextCRM** | Self-hosted CRM | MIT (per a directory listing; not checked in the repo) | AI enrichment through sandboxed agents, vector search, an MCP server | [listing](https://dev.co/crm/open-source/nextcrm-app) |
| **AgenticCRM** | Self-hosted AI CRM that runs on WhatsApp | MIT (per its repo page) | Unknown beyond the description | [repo](https://github.com/Sapheron/AgenticCRM) |
| **NocoBase** | No-code platform for building business systems, used to build CRMs | Unknown from our sources | Its own comparison claims the deepest AI integration of the three it compares. That claim is the vendor's | [vendor comparison](https://www.nocobase.com/en/blog/best-ai-crm-open-source-nocobase-twenty-krayin) |
| **EspoCRM, SuiteCRM, Krayin, Atomic CRM** | Established traditional open-source CRMs | Not confirmed from our sources | Traditional CRMs; AI is an add-on where present | [2026 benchmark](https://marmelab.com/blog/2026/01/09/open-source-crm-benchmark-2026), [guide](https://www.nutshell.com/blog/best-open-source-crms) |

What we could not find in any open-source project above: reading messy files into typed fields with unit, basis and source page; a typed approval gate with a send-once ledger; a database-enforced account wall for many accounts in one install. Not finding it is not proof it does not exist. Comp AI CRM's README describes a single install; whether it supports many walled accounts is unknown.

## 2. Closed products that set the bar

| Product | What it does that matters here | Source |
|---|---|---|
| **Attio** | "AI attributes": a field that runs a research agent to refresh company data, classify a record, summarize the interaction history, or answer a custom prompt. The answer is stored in the record. A 2026 web research agent returns confidence ratings, its reasoning and full citations. An MCP server is reported by a third-party review | [AI attributes](https://attio.com/blog/introducing-ai-attributes), [research agent](https://attio.com/blog/introducing-attio-ai-research-agent), [2026 changelog](https://attio.com/changelog/2026/web-research-agent), [help](https://attio.com/help/reference/attio-ai) |
| **HubSpot Breeze** | An in-app assistant that reads the CRM and the knowledge base, plus agents for customer service, prospecting, research and data work. Reported to have moved to outcome-based pricing in 2026; check HubSpot's own pricing page | [review](https://awesomeagents.ai/tools/best-ai-crm-tools-2026/), [guide](https://wetheflywheel.com/en/guides/best-ai-native-crm-2026) |
| **Salesforce Agentforce** | Agents on top of the existing platform and its data layer. Revenue figures seen in reviews are not from a first-party source and are not repeated here | [analysis](https://sacra.com/research/attio), [guide](https://wetheflywheel.com/en/guides/best-ai-native-crm-2026) |

## 3. File reading libraries

Cram reads files by having a model write a small parser per layout and checking that every value arrives with unit, basis, raw words and page. These are the libraries a builder would compare that with.

| Library | What it does | Licence | Source |
|---|---|---|---|
| **Docling** | Converts PDFs and office documents into a structured form, with layout and table understanding. Hosted at the LF AI & Data Foundation | MIT | [paper](https://arxiv.org/abs/2501.17887), [Thoughtworks Radar](https://www.thoughtworks.com/radar/tools/docling) |
| **LangExtract** | Extracts structured data from text with a model, tied back to the source text | Apache-2.0 (per third-party pages; not checked in the repo) | [Thoughtworks Radar](https://www.thoughtworks.com/en-us/radar/languages-and-frameworks/langextract) |
| **Unstructured** | Ingests and pre-processes documents from many sources for model use | Apache-2.0 (per a downstream licence notice; not checked in the repo) | [notice](https://docs.oracle.com/en/cloud/paas/ai-data-platform/aidli/LangChainInc_langchaincommunity.html) |
| **LlamaParse** | Hosted parsing and extraction service | A hosted service; licence terms unknown | [vendor page](https://www.llamaindex.ai/insights/document-parser-evaluation-guide) |

## 4. Libraries behind real enterprise analysis

The owner asked for the AI and data libraries behind real enterprise work, tied to use cases, with correlational analysis over longitudinal data as the example. A CRM holds exactly that kind of data: the same customer or deal observed many times over months. Each row names the library, the use case in Cram's terms, and what would count as proof.

| Use case in a CRM | Method | Library | Licence | Proof we would accept | Source |
|---|---|---|---|---|---|
| "Which customers are about to go quiet, and when?" Customers who have not left yet still count | Survival analysis (Kaplan-Meier curves, Cox regression, time-varying covariates). It handles right-censored data, which is the reason to use it instead of a plain churn rate | **lifelines** (Python) | MIT (per its package page) | On a made-up history with a planted effect, the fitted curve recovers the planted median time within a stated margin | [docs](https://lifelines.readthedocs.io/), [package](https://pypi.org/project/lifelines/) |
| "Do deals move faster after a tour, across the same clients over time?" Many observations per client | Linear mixed effects models for repeated measures on the same subject | **statsmodels** `MixedLM` (Python) | BSD (unverified here; check the repo) | On planted data, the fixed effect is recovered and its confidence interval covers the planted value | [docs](https://www.statsmodels.org/dev/mixed_linear.html) |
| "Did the follow-up email cause more replies, or do keen clients just get more follow-ups?" | Causal inference with stated assumptions and refutation tests (backdoor, instrumental variables; conditional effects through EconML) | **DoWhy** (Python) | MIT (unverified here; check the repo) | A refutation test (placebo treatment) returns an effect near zero, and a planted confounder is shown to change the naive answer | [docs](https://py-why.github.io/dowhy/main/index.html), [repo](https://github.com/py-why/dowhy) |
| "Is response time related to deal size?" inside the app, with no second runtime | Sample correlation and simple regression in the server's own language | **simple-statistics** (JavaScript) | ISC (unverified here; check the package) | A unit test on a fixed series matches a hand-worked value | [site](https://simple-statistics.github.io) |
| Fast aggregates over the whole history of an account for a report | In-process analytical SQL | **DuckDB** | MIT for the core; bundled parts carry their own licences | A report over 1 million made-up rows returns inside a stated time on a laptop | [packaging review](https://dfsg-new-queue.debian.org/reviews/duckdb/1.5.1-1) |

Two cautions the roadmap respects. First, correlation is not cause: any such answer in Cram must say which it is and how many records it rests on. Second, Cram's rule is that code computes and the model only words the result; a statistic is never written by the model.

## 5. The gap list

### What the best ones do that Cram does not do yet

1. **A research agent that enriches records from the web with citations and confidence** (Attio, Comp AI CRM). Cram has web research tools, but none writes cited facts into typed fields on a schedule.
2. **AI fields the user defines** ("AI attributes", Attio). Cram lets a user add a typed field from chat but not a field that keeps itself filled.
3. **A visible agent trail per record**: what it tried, what it discarded and why (Comp AI CRM). Cram logs changes and model calls; it has no per-record view of the reasoning.
4. **A full MCP surface** with read and write tools (Relaticle lists 30; Twenty and NextCRM ship one). Cram's connector is read-only.
5. **Polished core CRM screens**: pipeline boards, custom views, bulk edit, import and export wizards (Twenty and the traditional CRMs).
6. **A proven Docker and one-click deploy** (most of the above). Cram's Docker path is written and not yet run.
7. **Many model vendors.** Cram calls one vendor only.
8. **Speed.** Cram's answers have taken 20 to 130 seconds in past use. No source gives a comparable number for the others, so the size of this gap is unknown.
9. **Analysis over time**: no project above was found doing survival or mixed-effects analysis either, so this is an open field, not a gap against a named rival.
10. **A community**: stars, contributors, plugins. Cram is unpublished.

### What Cram does that we did not find in the others

1. **Messy files into typed rows**, each value with unit, basis, the raw words and the page, with a parser per layout that is cached.
2. **Honesty rules in code**: a failed read is not "none", figures the turn did not read are cut from a reply, a "sent" that did not happen is caught.
3. **A typed approval for every send**, a send-once ledger, strict opt-out reading, and a rule that a server not marked live sends only to its own inbox.
4. **An account wall enforced by the database** on every account table, on by default, with a test.
5. **Filling the user's own Word forms from records** with no model call after the blanks are linked once.
6. **Plain MIT for the whole product.** Twenty is AGPL with a commercial part; Comp AI CRM is MIT.
7. **A demo that runs with no key and no database server.**

"We did not find" means exactly that. It is not a claim that no one else does it.

## 6. What could not be verified

- Licences marked "per a listing" or "unverified" above. Check each repo's LICENSE file before repeating them.
- Any star count, revenue figure or pricing detail. None is relied on.
- Whether Twenty has built-in AI agents beyond its MCP server.
- Whether Comp AI CRM supports many walled accounts in one install.
- How fast any of these products answer.
