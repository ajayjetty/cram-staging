/**
 * HOW LONG THE APP TAKES, MEASURED AGAINST A RUNNING SERVER.
 *
 *   BASE_URL=http://localhost:3000 DEMO_EMAIL=demo@example.com DEMO_PASSWORD=<from data/demo-login.txt> pnpm run perf -- 30
 *
 * Each demo button is pressed that many times through the real chat route, one at a time. With no model key this
 * measures everything except the model. Prints a Markdown table with the median and the 95th percentile.
 */
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const n = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 30;
const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD }) });
if (!login.ok) throw new Error(`sign-in failed: ${login.status}`);
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];

const timed = async (fn: () => Promise<Response>): Promise<number> => {
  const t0 = performance.now();
  const r = await fn();
  await r.text();
  if (!r.ok) throw new Error(`a request failed: ${r.status}`);
  return performance.now() - t0;
};
const press = (demoAction: string, i: number) => () => fetch(`${base}/api/trpc/dashboard.chat`, { method: "POST", headers: { "content-type": "application/json", cookie },
  body: JSON.stringify({ json: { message: `perf ${demoAction}`, timezone: "UTC", runId: `perf-${Date.now()}-${demoAction}-${i}`, demoAction } }) });
const row = (name: string, ms: number[]) => {
  const s = [...ms].sort((a, b) => a - b);
  const at = (p: number) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(0);
  console.log(`| ${name} | ${s.length} | ${at(0.5)} | ${at(0.95)} |`);
};
console.log("| What | Times | Median ms | 95th percentile ms |\n|---|---|---|---|");
const health: number[] = [];
for (let i = 0; i < n; i++) health.push(await timed(() => fetch(`${base}/api/health`)));
row("Health address", health);
for (const [action, name] of [["contacts", "Chat turn: read contacts"], ["buildings", "Chat turn: read buildings"], ["searches", "Chat turn: read searches"]]) {
  const ms: number[] = [];
  for (let i = 0; i < n; i++) ms.push(await timed(press(action, i)));
  row(name, ms);
}
