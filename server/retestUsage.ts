/**
 * WHICH FIXES A REAL CONVERSATION HAS USED SINCE (Testing 9, part one; the owner 09-29).
 *
 * Every fix passes the unit tests before it goes live, but only a real conversation proves it.
 * For each bug the roadmap marks fixed but not yet tested, this lists the real turns on live
 * accounts, after that fix's tag went live, that ran the same tool: the tool named in the
 * bug's row, the time from its tag. It shows USE only and never judges whether it worked;
 * a person reads the turns (plans/RETEST.md is part two).
 *
 * Pure: the roadmap text, the tool names, the tags' times and the turns come in; the page comes
 * out. scripts/retest-usage.ts reads git and the database and writes plans/RETEST-USAGE.md.
 */

import { TEAM_ZONE } from "./timezone";

export type FixedBug = { bug: number; title: string; tag: string | null; tools: string[] };
export type Turn = { id: number; businessId: number; at: Date; tools: string[] };

/** The tool names a catalog text lists ("- name: ..." lines). Pure. */
export function catalogNames(catalog: string): string[] {
  return Array.from(new Set((catalog.match(/^- ([a-z][a-z0-9_]+):/gm) ?? []).map((l) => l.slice(2, -1)))); // parse-only: our own catalog line format and tool ids
}

/**
 * The bug rows marked fixed and not yet tested, with the tag the fix went live in (the first
 * stable tag in the status cell) and the tools the row names. Reads our own table's cells. Pure.
 */
export function fixedButUntested(roadmap: string, toolNames: string[]): FixedBug[] {
  const out: FixedBug[] = [];
  for (const line of roadmap.split("\n")) {
    const cells = line.split(" | ");
    const head = /^\| Bug (\d+)$/.exec(cells[0] ?? "");
    if (!head || cells.length < 4) continue;
    const status = cells[3] ?? "";
    if (!status.includes("FIXED (not yet tested)")) continue; // parse-only: our own tracker status marker
    const tag = /stable-\d{4}-\d{2}-\d{2}-\d+/.exec(status)?.[0] ?? null;
    const text = cells.slice(1, 4).join(" ");
    const tools = toolNames.filter((n) => new RegExp(`(^|[^a-z0-9_])${n}([^a-z0-9_]|$)`).test(text)); // parse-only: our own tool ids
    out.push({ bug: Number(head[1]), title: (cells[1] ?? "").trim(), tag, tools });
  }
  return out;
}

// Our team's own report, stamped in the team's zone as its header says (timezone.ts TEAM_ZONE); not a business's zone.
const stamp = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: TEAM_ZONE, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", "");

/** The page: one line per fixed bug, the turns that used its tool since its tag. Pure. */
export function usagePage(bugs: FixedBug[], tagTimes: Map<string, Date>, turns: Turn[], now = new Date()): string {
  const lines = [
    "# Fixes used since they went live",
    "",
    `Generated ${stamp(now)} PT by scripts/retest-usage.ts, read only. For each bug marked FIXED (not yet`,
    "tested) in ROADMAP.md: the real turns on live accounts, after the fix's tag went live, that ran a tool",
    "the bug's row names. This shows use only; it never says whether the fix worked. Read the turn",
    "(`pnpm chat:trace <business>`) to judge it.",
    "",
  ];
  for (const b of bugs.sort((x, y) => x.bug - y.bug)) {
    const since = b.tag ? tagTimes.get(b.tag) : undefined;
    const head = `- **Bug ${b.bug}** (${b.title})`;
    if (!b.tag) { lines.push(`${head}: no fix tag in its row.`); continue; }
    if (!since) { lines.push(`${head}: its tag ${b.tag} is not in this checkout.`); continue; }
    if (!b.tools.length) { lines.push(`${head}: its row names no tool, so its use cannot be listed (fixed in ${b.tag}); name the tool in its row.`); continue; }
    const used = turns
      .filter((t) => t.at.getTime() > since.getTime() && t.tools.some((x) => b.tools.includes(x))) // parse-only: membership in a typed list, our own keys or ids
      .sort((x, y) => x.at.getTime() - y.at.getTime());
    lines.push(used.length
      ? `${head}: used since the fix (${b.tag}, ${b.tools.join(", ")}): ${used.slice(0, 12).map((t) => `#${t.id} (biz ${t.businessId}, ${stamp(t.at)})`).join(", ")}${used.length > 12 ? `, and ${used.length - 12} more` : ""}.`
      : `${head}: not used since the fix (${b.tag}, ${b.tools.join(", ")}).`);
  }
  return `${lines.join("\n")}\n`;
}
