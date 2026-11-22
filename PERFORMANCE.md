# Performance

Measured on 2026-11-22 from this repo. Every figure below comes from the command shown.

## Real chat turns

Measured on 2026-11-22 with `pnpm run eval` at commit 7cf4395: 12 turns on Claude Haiku 4.5, made-up data, one at a time.

| | Median | 95th percentile |
|---|---|---|
| Time for a turn | 10.2 s | 32.1 s |
| Cost of a turn | $0.0144 | $0.0313 |

Twelve turns is a small sample. A larger model costs more and may take longer. File reading is not measured.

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
