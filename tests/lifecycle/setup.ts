/**
 * EVERY LIFECYCLE TEST FILE, BEFORE ANY APP CODE IS IMPORTED:
 *  - the app's database is the throwaway one (globalSetup.ts), with the tenant wall ON, as production runs;
 *  - no model, mail, text or payment key is set, and nothing can leave this machine: every request to a host other than
 *    this one is refused and recorded (a paid API is never reached; the owner runs the real model himself).
 */
import { inject } from "vitest";
import http from "node:http";
import https from "node:https";
import net from "node:net";

process.env.DATABASE_URL = inject("lifecycleDb");
process.env.TENANT_RLS = "on";
process.env.TZ = "America/Los_Angeles";
process.env.SCHEDULER_DISABLED = "1";
process.env.DISABLE_BRIEFING_JOB = "1";
process.env.AI_USAGE_OFF = "1";
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "PERPLEXITY_API_KEY", "RESEND_API_KEY", "SENDGRID_API_KEY",
  "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "STRIPE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_URL", "TENANT_OPS_LIVE_SEND", "CUSTOMER_TEXT_LIVE", "PAID_ADS_LIVE"]) delete process.env[k];

/** Every attempt to reach another host, for the test that checks none was made. */
export const outside: string[] = [];
(globalThis as { __lifecycleOutside?: string[] }).__lifecycleOutside = outside;
const local = (h: unknown) => /^(127\.0\.0\.1|localhost|::1|\[::1\])$/.test(String(h ?? "").replace(/:\d+$/, ""));
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String((input as { url?: string })?.url ?? input);
  let host = ""; try { host = new URL(url).hostname; } catch { /* not a URL: refused below */ }
  if (local(host)) return realFetch(input as never, init);
  outside.push(`fetch ${url.slice(0, 200)}`);
  throw new TypeError(`no network in the lifecycle tests (${host})`);
}) as typeof fetch;
for (const mod of [http, https]) {
  const real = mod.request;
  (mod as { request: unknown }).request = function (...a: unknown[]) {
    const o = (typeof a[0] === "string" || a[0] instanceof URL ? new URL(String(a[0])) : a[0] ?? {}) as { hostname?: string; host?: string };
    const host = o.hostname ?? o.host;
    if (!local(host)) { outside.push(`http ${host}`); throw new Error(`no network in the lifecycle tests (${host})`); }
    return (real as (...x: unknown[]) => unknown).apply(this, a);
  };
}
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...a: unknown[]) {
  const o = (typeof a[0] === "object" ? a[0] : { port: a[0], host: a[1] }) as { path?: string; host?: string; port?: unknown };
  if (o && !o.path && o.host && !local(o.host)) { outside.push(`socket ${o.host}:${String(o.port)}`); this.destroy(new Error(`no network in the lifecycle tests (${o.host})`)); return this; }
  return (realConnect as (...x: unknown[]) => net.Socket).apply(this, a);
} as typeof net.Socket.prototype.connect;
