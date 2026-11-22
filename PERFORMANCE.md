# Performance

Measured on 2026-11-22 from this repo. Every figure below comes from the command shown.

**What this does not measure: the model.** No model key was used, so these are the app's own time around a call (routes, the account wall, the tool loop, the database). The time and cost of a real model turn are **not measured yet**, and adding a key adds that time on top. Cost per turn is therefore unknown.

## The app without the model

```bash
BASE_URL=http://localhost:3000 DEMO_EMAIL=demo@example.com DEMO_PASSWORD=<from data/demo-login.txt> pnpm run perf -- 30
```

| What | Times | Median ms | 95th percentile ms |
|---|---|---|---|
| Health address | 30 | 3 | 7 |
| Chat turn: read contacts | 30 | 406 | 740 |
| Chat turn: read buildings | 30 | 366 | 590 |
| Chat turn: read searches | 30 | 531 | 863 |

Conditions: `pnpm demo` on made-up data (9 contacts, 9 buildings, 3 searches), one request at a time, on a 10-core Apple laptop that was also running other work (load average about 9 to 15). The database was the in-process demo Postgres (PGlite), which is slower than a real Postgres server. Treat these as an upper bound for this data size, not a benchmark. Nothing was measured under concurrent users or with a large account.
