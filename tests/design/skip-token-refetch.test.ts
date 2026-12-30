/**
 * SKIPPED CHAT QUERIES ARE NEVER REFETCHED (issue #10).
 *
 * On a fresh full-page load the thread id is not known yet, so the chat files query
 * (deliverables.chatReads) and the workspace query (dashboard.chatWorkspace) are created with
 * skipToken. Their mount effects used to call refetch() unconditionally. TanStack Query then
 * invokes the skipToken queryFn, logs "Attempted to invoke queryFn when set to skipToken" and
 * rejects with "Missing queryFn", which the global query-cache subscriber logs again as
 * [API Query Error]. The fix guards every imperative refetch with the query's enabled state and
 * keeps automatic focus/interval refetches off while the workspace query is skipped.
 *
 * This is a source-reading test in the same style as panel-sticky-usage.test.ts: the bug is a
 * wiring mistake in effects/options, and the repo's design suite has no React renderer.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const shell = readFileSync("client/src/shell/Shell.tsx", "utf8");
const workspace = readFileSync("client/src/shell/Workspace.tsx", "utf8");

/** The exact body of useChatWorkspace, line-ending tolerant. */
function workspaceHook(): string {
  const m = workspace.match(/export function useChatWorkspace[\s\S]*?\n\}\r?\n/);
  expect(m, "useChatWorkspace hook exists").not.toBeNull();
  return m?.[0] ?? "";
}

describe("the skipped chat workspace query", () => {
  it("keeps focus and interval refetches off until a real thread id exists", () => {
    const hook = workspaceHook();
    // The skipToken input itself is unchanged (scripts/check-links-ids.ts greps this ternary).
    expect(hook).toContain("thread != null ? { thread } : skipToken");
    // The old unconditional options are gone.
    expect(hook).not.toContain("refetchOnWindowFocus: true");
    expect(hook).not.toMatch(/refetchInterval:\s*running \? 4000 : 20000/);
    // Readiness gates both automatic refetch paths.
    expect(hook).toMatch(/const ready = thread != null/);
    expect(hook).toMatch(/refetchOnWindowFocus:\s*ready/);
    expect(hook).toMatch(/refetchInterval:\s*ready \? \(running \? 4000 : 20000\) : false/);
  });
});

describe("imperative refetch calls in Shell", () => {
  it("routes every refetch through an enabled check", () => {
    // The old one-line mount effects fired unconditionally even with skipToken.
    expect(shell).not.toContain("useEffect(() => { void reads.refetch();");
    expect(shell).not.toContain("useEffect(() => { void ws.refetch();");
    expect(shell).not.toContain("refresh: () => { void reads.refetch(); }");
    expect(shell).not.toContain("onAnswered={() => void ws.refetch()}");
    // Two helpers guard all callers: effects, buttons and answer handlers.
    expect(shell).toContain("const refreshReads = () => { if (reads.isEnabled) void reads.refetch(); };");
    expect(shell).toContain("const refreshWorkspace = () => { if (ws.isEnabled) void ws.refetch(); };");
    expect(shell).toMatch(/useEffect\(\(\) => \{\s*refreshReads\(\);/);
    expect(shell).toMatch(/useEffect\(\(\) => \{\s*refreshWorkspace\(\);/);
    expect(shell).toContain("refresh: refreshReads");
    expect(shell).toContain("onAnswered={refreshWorkspace}");
    // Confirm the only refetch calls are the two guarded ones above.
    expect(shell.match(/void (reads|ws)\.refetch\(\)/g)?.length ?? 0).toBe(2);
  });

  it("does not poll the reads query on an interval before the thread id is known", () => {
    expect(shell).toMatch(/refetchInterval:\s*\(q\) => \(chatThread != null &&/);
  });
});
