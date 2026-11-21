/**
 * KEY RUNNER TYPES (R3, build-1030). A key is one workflow's answer key from the brief (~/Downloads/build-1030/BRIEF.md), run against
 * the laptop's frozen copy of a test account with no model. A key names the function it checks by module and export; until that function
 * is on the branch the key is NOT BUILT, which the runner prints and counts, and which fails a run with --all.
 */
export type Target = { module: string; export: string };

export type KeyCase = {
  /** The workflow, in the brief's words. */
  name: string;
  /** The brief item that builds the function (M4, F2, F4, ...). */
  item: string;
  /** The function under test; null while no lane has named it. */
  target: Target | null;
  /** Calls the function on the frozen copy and returns what is compared. */
  run: (fn: (...args: never[]) => Promise<unknown>) => Promise<unknown>;
  /** The key: what run() must return, exactly. */
  expect: () => Promise<unknown> | unknown;
  /** When the key and a record disagree, the item stops here and says why (brief: "if a record disagrees, stop that item and report"). */
  held?: string;
};

/** Every difference between two plain values, as "path: key … / got …" lines. Arrays compare element by element, in order. */
export function differences(want: unknown, got: unknown, path = "$"): string[] {
  if (Object.is(want, got)) return [];
  if (Array.isArray(want) && Array.isArray(got)) {
    const out: string[] = [];
    for (let i = 0; i < Math.max(want.length, got.length); i++) {
      if (i >= got.length) out.push(`${path}[${i}]: key ${JSON.stringify(want[i])} / got nothing`);
      else if (i >= want.length) out.push(`${path}[${i}]: key nothing / got ${JSON.stringify(got[i])}`);
      else out.push(...differences(want[i], got[i], `${path}[${i}]`));
    }
    return out;
  }
  if (want && got && typeof want === "object" && typeof got === "object" && !Array.isArray(want) && !Array.isArray(got)) {
    const keys = new Set([...Object.keys(want as object), ...Object.keys(got as object)]);
    return Array.from(keys).flatMap((k) => differences((want as Record<string, unknown>)[k], (got as Record<string, unknown>)[k], `${path}.${k}`));
  }
  return [`${path}: key ${JSON.stringify(want)} / got ${JSON.stringify(got)}`];
}
