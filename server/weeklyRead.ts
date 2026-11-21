/**
 * THE WEEKLY READ OF REAL USE (Improvement 124).
 *
 * A person reads a sample of last week's real turns and writes, for each, the first thing that
 * went wrong. This gathers them: the owner's sentence, the tools that ran, how the turn ended, and
 * the first lines of the reply. No scores and no model call: the judging is the person's.
 *
 * Never the realtor's account (35) or the owner's own test account (36), and never a turn by our
 * own staff or on an account a staff login owns. READ ONLY: it selects, and writes nothing to the
 * database. It reads across accounts on purpose, so it runs outside any account's scope.
 */
import { and, asc, desc, eq, gte, or } from "drizzle-orm";
import { inList, notInList } from "./inList";
import { businesses, chatMessages, chatTraces, users } from "../drizzle/schema";
import { ACCOUNT_KEYS } from "./entities/horizontal/business";
import { getDb } from "./db";
import { outsideScope } from "./tenant";

/** The two accounts nobody samples: the realtor's live account and the owner's own test account. */
export const NEVER_READ = [35, 36];

export type ReadTurn = {
  traceId: number; businessId: number; businessName: string; at: Date;
  said: string; tools: string[]; outcome: string; reason: string | null; reply: string | null; flagged: boolean;
};

/** Up to `max` of the turns, spread evenly over the week (oldest first), the same pick every time for the same rows. Pure. */
export function spread<T>(rows: T[], max: number): T[] {
  if (rows.length <= max) return rows;
  const step = rows.length / max;
  return Array.from({ length: max }, (_, i) => rows[Math.floor(i * step)]);
}

/** The reply's first lines, for the page. Pure. */
export function firstLines(text: string | null, lines = 4, max = 600): string {
  if (!text) return "(no reply on file)";
  const kept = text.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()).slice(0, lines).join("\n");
  return kept.length > max ? `${kept.slice(0, max)}…` : kept;
}

/** The tools a trace's steps name, in order, each once. Pure. */
export function toolsOf(steps: unknown): string[] {
  const out: string[] = [];
  for (const s of Array.isArray(steps) ? steps : []) {
    const t = typeof (s as { tool?: unknown })?.tool === "string" ? (s as { tool: string }).tool : "";
    if (t && !out.includes(t)) out.push(t); // parse-only: a list of our own strings, each once
  }
  return out;
}

/** The last `days` days of real turns, read from the records. */
export async function realTurns(opts: { days?: number; now?: Date } = {}): Promise<ReadTurn[]> {
  return outsideScope(async () => {
    const db = await getDb();
    if (!db) throw new Error("No database: DATABASE_URL is not set, or the connection was refused.");
    const since = new Date((opts.now ?? new Date()).getTime() - (opts.days ?? 7) * 86_400_000); // rule4-ok: a function option, the read window in days
    // Our own staff: their logins, and the accounts those logins own.
    const staff = (await db.select({ id: users.id }).from(users).where(or(eq(users.role, "admin"), eq(users.isSuperAdmin, true)))).map((u) => u.id);
    const staffBiz = staff.length ? (await ACCOUNT_KEYS.acrossAccounts([inList(businesses.userId, staff)])).map((b) => b.id) : [];
    const skip = Array.from(new Set([...NEVER_READ, ...staffBiz]));
    const traces = await db.select().from(chatTraces)
      .where(and(gte(chatTraces.createdAt, since), notInList(chatTraces.businessId, skip)))
      .orderBy(asc(chatTraces.createdAt));
    const real = traces.filter((t) => t.userId == null || !staff.includes(t.userId)); // parse-only: a list of user ids
    if (!real.length) return [];
    const ids = Array.from(new Set(real.map((t) => t.businessId)));
    const names = new Map((await ACCOUNT_KEYS.acrossAccounts([inList(businesses.id, ids)])).map((b) => [b.id, b.name]));
    // The reply is the first answer on that account at or after the turn, and before its next turn.
    const replies = await db.select({ businessId: chatMessages.businessId, content: chatMessages.content, createdAt: chatMessages.createdAt })
      .from(chatMessages)
      .where(and(inList(chatMessages.businessId, ids), eq(chatMessages.role, "assistant"), gte(chatMessages.createdAt, new Date(since.getTime() - 60_000))))
      .orderBy(desc(chatMessages.createdAt));
    const byBiz = new Map<number, typeof real>();
    for (const t of real) byBiz.set(t.businessId, [...(byBiz.get(t.businessId) ?? []), t]);
    return real.map((t) => {
      const mine = byBiz.get(t.businessId)!;
      const next = mine[mine.indexOf(t) + 1];
      const at = new Date(t.createdAt as unknown as string).getTime();
      const until = next ? new Date(next.createdAt as unknown as string).getTime() : Infinity;
      const reply = replies
        .filter((r) => r.businessId === t.businessId)
        .map((r) => ({ ...r, ms: new Date(r.createdAt as unknown as string).getTime() }))
        .filter((r) => r.ms >= at - 5_000 && r.ms < until)
        .sort((a, b) => a.ms - b.ms)[0];
      return {
        traceId: t.id, businessId: t.businessId, businessName: names.get(t.businessId) ?? `account ${t.businessId}`,
        at: new Date(at), said: t.message, tools: toolsOf(t.steps), outcome: t.outcome, reason: t.reason ?? null,
        reply: reply?.content ?? null, flagged: t.flaggedAt != null,
      };
    });
  });
}

/** The page a person reads and fills in. Pure. */
export function readPage(turns: ReadTurn[], opts: { date: string; days: number; total: number }): string {
  const head = [
    `# Weekly read of real use, ${opts.date}`,
    "",
    `The last ${opts.days} days: ${opts.total} real turn${opts.total === 1 ? "" : "s"} on file, ${turns.length} here${turns.length < opts.total ? ", spread evenly over the week" : ""}. Never the realtor's account or the owner's test account, never our own staff. Nothing is graded here: for each turn, write the first thing that went wrong, or "nothing".`,
    "",
  ];
  const body = turns.flatMap((t, i) => [
    `## ${i + 1}. ${t.businessName}, ${t.at.toISOString().replace("T", " ").slice(0, 16)} UTC (trace ${t.traceId})${t.flagged ? " · flagged by the owner" : ""}`,
    "",
    `- He said: ${t.said.replace(/\s+/g, " ").trim()}`, // parse-only: whitespace tidy
    `- Tools that ran: ${t.tools.length ? t.tools.join(", ") : "none"}`,
    `- Outcome: ${t.outcome}${t.reason ? ` (${t.reason.replace(/\s+/g, " ").slice(0, 160)})` : ""}`, // parse-only: whitespace tidy
    "- The reply began:",
    "",
    ...firstLines(t.reply).split("\n").map((l) => `  > ${l}`),
    "",
    "- First thing that went wrong: ",
    "",
  ]);
  return [...head, ...(turns.length ? body : ["No real turns in this window."])].join("\n") + "\n";
}
