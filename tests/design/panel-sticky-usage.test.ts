/**
 * THE STICKY ASK BLOCK DOES NOT COVER THE USAGE METER (issue #9).
 *
 * The "This chat" scroll box pads its top by 16px (py-4). The sticky Ask block pulls itself up over
 * that padding (-mt-4) and pads the gap back (pt-4). Its sticky top offset must cancel the same
 * padding (-top-4): with top-0 the browser holds the block 16px below the scroll box's top, which
 * puts its bottom 12px over the Usage meter that follows (measured at 1440x900 and 375x812).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("client/src/shell/Panel.tsx", "utf8");
const PX = 4; // Tailwind's spacing step: 4 = 1rem = 16px

/** The className tokens of the one tag matching `pattern` in Panel.tsx. */
function classesOf(pattern: RegExp, what: string): string[] {
  const tag = source.match(pattern)?.[0] ?? "";
  const m = tag.match(/className="([^"]+)"/);
  expect(m, `${what} has a className`).not.toBeNull();
  return (m?.[1] ?? "").split(/\s+/).filter(Boolean);
}

function step(classes: string[], pattern: RegExp): number {
  for (const c of classes) {
    const m = c.match(pattern);
    if (m) return Number(m[1]);
  }
  return NaN;
}

function topOffset(classes: string[]): number {
  for (const c of classes) {
    const neg = c.match(/^-top-(\d+)$/);
    if (neg) return -Number(neg[1]) * PX;
    const pos = c.match(/^top-(\d+)$/);
    if (pos) return Number(pos[1]) * PX;
  }
  return NaN;
}

describe("the chat panel's sticky Ask block and the Usage meter", () => {
  it("cancels the scroll box top padding in its sticky offset, leaving a gap above Usage", () => {
    const scroller = classesOf(/<div[^>]*ref=\{scroller\}[^>]*>/, "the scroll box");
    const sticky = classesOf(/<div[^>]*>\{now\}<\/div>/, "the sticky Ask block");

    expect(sticky).toContain("sticky");
    const paddingTop = step(scroller, /^py-(\d+)$/) * PX;
    const marginTop = -step(sticky, /^-mt-(\d+)$/) * PX;
    const stickyTop = topOffset(sticky);
    const marginBottom = step(sticky, /^mb-(\d+)$/) * PX;

    expect(paddingTop).toBeGreaterThan(0);
    // The block's flow is pulled up over the scroll box's top padding, and it pads its own inside back.
    expect(marginTop).toBe(-paddingTop);
    // The sticky offset must pull it up by the same amount, or it sits paddingTop lower than its flow.
    expect(stickyTop).toBe(marginTop);
    // Visual bottom over the next block: 0 means touching, negative means a gap, positive covers Usage.
    const overlap = stickyTop - marginTop - marginBottom;
    expect(overlap).toBeLessThanOrEqual(0);
  });
});
