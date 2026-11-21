import { safeZone } from "./timezone";
/**
 * THE TEAM VIEW (New feature 83): each person on the account, the work they have, and what
 * they did lately. The same answer for the web's Team page, the phone's Team screen, and the
 * chat's team tool, all read from records:
 *
 *   the work they have   the trade's open work with its holder (verticalModule, team seam)
 *   what they did        lines in the done list, changes to records, messages sent on their
 *                        yes, files uploaded, documents made, each with the person's id on it
 *
 * Chats are not a source: each person's chats are their own. Every line is composed here from
 * the rows; nothing is worded by a model.
 *
 * Shared code: it names no trade.
 */
import { and, desc, eq, gte, isNotNull, isNull } from "drizzle-orm";
import { businessDocuments, deliverables, doneLog, recordChanges, sentMessages } from "../drizzle/schema";
import { getDb } from "./db";
import { UPLOAD } from "./entities/horizontal/upload";
import { DOCUMENTS_MADE } from "./entities/horizontal/document";
import { rowsOf } from "./entities/store";
import { listPeople, type Person } from "./people";
import { moduleTeamWorkFor, type TeamWorkItem } from "./verticalModule";

export type DidLine = { userId: number; what: string; at: string };

export type TeamPerson = {
  userId: number;
  name: string;
  roleLabel: string;
  you: boolean;
  lastSignedIn: string | null;
  work: Array<Pick<TeamWorkItem, "kind" | "kindLabel" | "id" | "label" | "stage" | "link">>;
  did: Array<{ what: string; at: string }>;
};

export type TeamView = {
  people: TeamPerson[];
  /** Work held by someone on the team who has no login (a name only). */
  others: Array<{ who: string; work: TeamPerson["work"] }>;
  sinceLabel: string;
};


const iso = (v: unknown): string => new Date(v as never).toISOString();
// parse-only: our own key or enum shown as words, or words back to the key
const spaced = (s: string) => s.replace(/_/g, " ");
const titleOf = (v: unknown): string => {
  const o = (v ?? {}) as Record<string, unknown>;
  const t = o.title ?? o.name ?? o.label;
  return typeof t === "string" && t.trim() ? t.trim().slice(0, 80) : "";
};

/** Everything people on the account did since a moment, newest first, each with who. */
export async function whatPeopleDid(businessId: number, since: Date): Promise<DidLine[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [done, changes, sent, uploads, made] = await Promise.all([
    db.select({ userId: doneLog.userId, what: doneLog.what, at: doneLog.createdAt }).from(doneLog)
      .where(and(eq(doneLog.businessId, businessId), isNotNull(doneLog.userId), isNull(doneLog.undoneAt), gte(doneLog.createdAt, since)))
      .orderBy(desc(doneLog.createdAt)),
    db.select({ userId: recordChanges.userId, kind: recordChanges.kind, op: recordChanges.op, after: recordChanges.after, at: recordChanges.createdAt })
      .from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), isNotNull(recordChanges.userId), eq(recordChanges.status, "applied"), gte(recordChanges.createdAt, since)))
      .orderBy(desc(recordChanges.createdAt)),
    db.select({ userId: sentMessages.userId, channel: sentMessages.channel, to: sentMessages.recipient, at: sentMessages.createdAt }).from(sentMessages)
      .where(and(eq(sentMessages.businessId, businessId), isNotNull(sentMessages.userId), eq(sentMessages.status, "sent"), gte(sentMessages.createdAt, since)))
      .orderBy(desc(sentMessages.createdAt)),
    // His files, through their contract (none he took off): who put each on file and when.
    rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, {}, { where: [isNotNull(businessDocuments.uploadedBy), gte(businessDocuments.createdAt, since)] })
      .then((rows) => rows.map((r) => ({ userId: r.uploadedBy, name: r.fileName, label: r.label, at: r.createdAt }))),
    // The documents each made, through the document's contract (its named view DOCUMENTS_MADE).
    DOCUMENTS_MADE.rows(businessId, [isNotNull(deliverables.createdBy), gte(deliverables.createdAt, since)]),
  ]);
  const out: DidLine[] = [
    ...done.map((r) => ({ userId: r.userId!, what: r.what, at: iso(r.at) })),
    ...changes.map((r) => {
      const t = titleOf(r.after);
      return { userId: r.userId!, what: `Changed ${spaced(r.kind)}${t ? ` ${t}` : ""} (${spaced(r.op)})`, at: iso(r.at) };
    }),
    ...sent.map((r) => ({ userId: r.userId!, what: `Sent ${r.channel === "sms" ? "a text" : "an email"}${r.to ? ` to ${r.to}` : ""}`, at: iso(r.at) })),
    ...uploads.map((r) => ({ userId: r.userId!, what: `Uploaded ${r.label || r.name}`, at: iso(r.at) })),
    ...made.map((r) => ({ userId: r.userId!, what: `Made ${r.title}`, at: iso(r.at) })),
  ];
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** The whole view, for the person reading it (`viewer`), over a window. */
export async function teamView(businessId: number, viewer: number | null, days = 7, sinceLabel = "the last 7 days"): Promise<TeamView> {
  const since = new Date(Date.now() - days * 86_400_000);
  const [{ people }, work, did] = await Promise.all([
    listPeople(businessId), moduleTeamWorkFor(businessId), whatPeopleDid(businessId, since),
  ]);
  const shown = (w: TeamWorkItem) => ({ kind: w.kind, kindLabel: w.kindLabel, id: w.id, label: w.label, stage: w.stage, link: w.link ?? null });
  const onAccount = new Set(people.map((p) => p.userId));
  const personOf = (p: Person): TeamPerson => ({
    userId: p.userId, name: p.name, roleLabel: p.roleLabel, you: p.userId === viewer, lastSignedIn: p.lastSignedIn,
    // Work whose holder is no longer on the account shows under the owner, who has it now.
    work: work.filter((w) => w.userId === p.userId || (p.holder && w.userId != null && !onAccount.has(w.userId))).map(shown),
    did: did.filter((d) => d.userId === p.userId).map(({ what, at }) => ({ what, at })),
  });
  const others = new Map<string, TeamPerson["work"]>();
  for (const w of work) {
    if (w.userId != null) continue;
    others.set(w.who, [...(others.get(w.who) ?? []), shown(w)]);
  }
  return {
    people: people.map(personOf),
    others: Array.from(others.entries()).map(([who, items]) => ({ who, work: items })),
    sinceLabel,
  };
}

/** The view as plain lines, for the chat's team tool. Pure. */
export function sayTeamView(v: TeamView, only?: number, tz?: string | null): string {
  const lines: string[] = [];
  for (const p of v.people) {
    if (only != null && p.userId !== only) continue;
    lines.push(`${p.you ? `You (${p.name})` : p.name}, ${p.roleLabel.toLowerCase()}: ${p.work.length ? `${p.work.length} open` : "nothing open"}${p.work.length ? ":" : "."}`);
    for (const w of p.work) lines.push(`- ${w.kindLabel} #${w.id} ${w.label}${w.stage ? ` (${w.stage})` : ""}`);
    lines.push(p.did.length ? `What ${p.you ? "you" : p.name} did in ${v.sinceLabel}:` : `Nothing on record from ${p.you ? "you" : p.name} in ${v.sinceLabel}.`);
    for (const d of p.did) lines.push(`- ${d.what} (${new Date(d.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: safeZone(tz) })})`);
  }
  if (only == null) {
    for (const o of v.others) {
      lines.push(`${o.who} (on the team, no login): ${o.work.length} open:`);
      for (const w of o.work) lines.push(`- ${w.kindLabel} #${w.id} ${w.label}${w.stage ? ` (${w.stage})` : ""}`);
    }
  }
  return lines.join("\n");
}
